/**
 * The home server: the built app and, optionally, the synchronisation server on the person's own computer.
 *
 * - It listens on 127.0.0.1 only. Nothing on the home network or the internet can reach it; the laptop and the
 *   phone reach it through Tailscale Serve, which ends an encrypted, authenticated connection on this computer
 *   and passes the request to 127.0.0.1.
 * - The app files are served with the same headers as on Cloudflare (read from the `_headers` file of the build):
 *   the Content-Security-Policy and the rest.
 * - /api/sync is the very code that runs on Cloudflare (`handleSync`), over a SQLite file in the data folder.
 *   It keeps only ciphertext; the passphrase and the key never leave the devices.
 * - The data folder holds the setup code (made on the first start), the database and its daily copies.
 *
 * Only Node's own modules are used, so the server needs nothing but Node.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { appendFile, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { homedir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileDb, type LocalDb } from './sqlite';
import { handleSync, SYNC_LIMITS, type SyncEnv } from './sync';

declare const __APP_VERSION__: string;
/** Set by the build of the server; the browser scenarios import the source, where it is not set. */
const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';

/** The address of the app on this computer. Browsers keep data per address, so the port never changes by itself. */
export const DEFAULT_PORT = 2027;
/** Daily copies of the database that are kept. */
export const KEEP_COPIES = 14;

/** Where the server keeps its files: outside the app folder, so replacing the app with a new version keeps them. */
export function dataDir(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, home: string = homedir()): string {
  if (env.GO2027_DATA) return env.GO2027_DATA;
  if (platform === 'win32') return join(env.LOCALAPPDATA ?? join(home, 'AppData', 'Local'), '2027go');
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', '2027go');
  return join(env.XDG_DATA_HOME ?? join(home, '.local', 'share'), '2027go');
}

export interface LocalConfig {
  /** Needed once, to create the vault: someone who reaches the server without it cannot. */
  setupCode: string;
  /** Lets the launcher stop a server it started earlier (for example after an update). */
  controlToken: string;
}

const BASE32 = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function readableCode(): string {
  const bytes = randomBytes(24);
  const chars = [...bytes].map((b) => BASE32[b % BASE32.length]).join('');
  return chars.match(/.{4}/g)!.join('-');
}

/** Reads the configuration, making it on the first start. The file is readable by its owner only. */
export async function loadConfig(dir: string): Promise<LocalConfig> {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, 'config.json');
  try {
    const saved = JSON.parse(await readFile(file, 'utf8')) as Partial<LocalConfig>;
    if (typeof saved.setupCode === 'string' && saved.setupCode.length >= 12 && typeof saved.controlToken === 'string' && saved.controlToken.length >= 32) return saved as LocalConfig;
  } catch {
    // No configuration yet, or a damaged one: a new one is made below. The database is not touched.
  }
  const config: LocalConfig = { setupCode: readableCode(), controlToken: randomBytes(32).toString('base64url') };
  await writeFile(file, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
  return config;
}

// ——— Headers ———

export interface HeaderRule {
  pattern: string;
  headers: [string, string][];
}

/** Reads a `_headers` file (the format Cloudflare Pages and Netlify use): a path line, then indented headers. */
export function parseHeaders(text: string): HeaderRule[] {
  const rules: HeaderRule[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === '' || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) rules.push({ pattern: line.trim(), headers: [] });
    else {
      const at = line.indexOf(':');
      const rule = rules.at(-1);
      if (rule && at > 0) rule.headers.push([line.slice(0, at).trim(), line.slice(at + 1).trim()]);
    }
  }
  return rules;
}

/** The headers for a path: every matching rule in order, a later one replacing a header of the same name. */
export function headersFor(rules: HeaderRule[], path: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rule of rules) {
    const match = rule.pattern.endsWith('*') ? path.startsWith(rule.pattern.slice(0, -1)) : path === rule.pattern;
    if (match) for (const [name, value] of rule.headers) out[name.toLowerCase()] = value;
  }
  return out;
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.mp3': 'application/octet-stream',
};

// ——— Who may talk to the server ———

const isTailnet = (host: string) => /^[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net$/.test(host);
const hostName = (host: string) => host.replace(/:\d+$/, '').replace(/^\[|\]$/g, '').toLowerCase();

/**
 * The names the server answers to: this computer at its own port, or its name in the person's tailnet. A page on
 * another site that tricks the browser into sending requests here under its own name (DNS rebinding) is refused.
 */
export function allowedHost(host: string | undefined, port: number): boolean {
  if (!host) return false;
  const h = host.toLowerCase();
  return h === `localhost:${port}` || h === `127.0.0.1:${port}` || h === `[::1]:${port}` || isTailnet(hostName(h));
}

/**
 * The origin a browser request comes from, when it is the app itself: this computer at this port, or the tailnet
 * name when the request really came through Tailscale Serve. Anything else is not the app.
 */
export function appOrigin(origin: string | undefined, host: string, port: number, viaTailscale: boolean): string | null {
  if (!origin) return null;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return null;
  }
  if (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && url.port === String(port)) return url.origin;
  if (url.protocol === 'https:' && isTailnet(url.hostname) && (viaTailscale || isTailnet(hostName(host)))) return url.origin;
  return null;
}

// ——— The server ———

export interface LocalServerOptions {
  /** The built app (`dist`). */
  root: string;
  /** The data folder. */
  dir: string;
  port?: number;
  /** Turns the synchronisation server off: the app is served, /api/sync answers "not configured". */
  sync?: boolean;
  log?: (line: string) => void;
  /** Told the method and path of every /api request (the tests watch what the app asks). */
  observe?: (call: string) => void;
}

export interface LocalServer {
  url: string;
  port: number;
  config: LocalConfig;
  db: LocalDb | null;
  build: string;
  close: () => Promise<void>;
}

/** The build of the app, from its service worker: it changes with every change to the app. */
export function buildOf(root: string): string {
  try {
    return /const VERSION = "([^"]+)"/.exec(readFileSync(join(root, 'sw.js'), 'utf8'))?.[1] ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

const json = (response: ServerResponse, status: number, body: unknown) => {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  response.end(JSON.stringify(body));
};

/** Reads a request body, refusing more than `limit` bytes. */
function readBody(request: IncomingMessage, limit: number): Promise<Buffer | null> {
  return new Promise((done, failed) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let over = false;
    request.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) over = true;
      else chunks.push(chunk);
    });
    request.on('end', () => done(over ? null : Buffer.concat(chunks)));
    request.on('error', failed);
  });
}

/** Copies the database once a day (a consistent copy made by SQLite itself) and keeps the last ones. */
export async function copyDatabase(db: LocalDb, dir: string, now: Date = new Date(), keep: number = KEEP_COPIES): Promise<string | null> {
  const folder = join(dir, 'backups');
  await mkdir(folder, { recursive: true, mode: 0o700 });
  const day = now.toISOString().slice(0, 10);
  const file = join(folder, `sync-${day}.sqlite`);
  let made: string | null = null;
  if (!existsSync(file)) {
    db.raw.prepare('VACUUM INTO ?').run(file);
    made = file;
  }
  const copies = (await readdir(folder)).filter((name) => /^sync-\d{4}-\d{2}-\d{2}\.sqlite$/.test(name)).sort();
  for (const old of copies.slice(0, Math.max(0, copies.length - keep))) await rm(join(folder, old), { force: true });
  return made;
}

export async function startLocalServer(options: LocalServerOptions): Promise<LocalServer> {
  // With port 0 the system picks one (the tests); the real port is known once the server listens.
  let port = options.port ?? DEFAULT_PORT;
  const root = resolve(options.root);
  const log = options.log ?? (() => undefined);
  if (!existsSync(join(root, 'index.html'))) throw Object.assign(new Error(`no app in ${root}`), { code: 'NO_APP' });
  const config = await loadConfig(options.dir);
  const rules = existsSync(join(root, '_headers')) ? parseHeaders(readFileSync(join(root, '_headers'), 'utf8')) : [];
  const build = buildOf(root);
  const db = options.sync === false ? null : fileDb(join(options.dir, 'sync.sqlite'));
  const env: SyncEnv = db ? { DB: db, SYNC_SETUP_CODE: config.setupCode } : {};
  let stopping: (() => void) | null = null;

  const serveFile = async (path: string, request: IncomingMessage, response: ServerResponse) => {
    const wanted = path === '/' ? '/index.html' : path;
    // Files of the host that are not part of the app.
    if (['/_headers', '/_routes.json'].includes(wanted)) return json(response, 404, { error: 'not-found' });
    const file = resolve(root, `.${wanted}`);
    if (!file.startsWith(root + sep)) return json(response, 404, { error: 'not-found' });
    let info: Awaited<ReturnType<typeof stat>>;
    try {
      info = await stat(file);
    } catch {
      return json(response, 404, { error: 'not-found' });
    }
    if (!info.isFile()) return json(response, 404, { error: 'not-found' });
    const headers = { ...headersFor(rules, path), ...(path === '/' ? headersFor(rules, '/index.html') : {}) };
    response.writeHead(200, { 'cache-control': 'no-cache', ...headers, 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'content-length': String(info.size) });
    if (request.method === 'HEAD') return response.end();
    createReadStream(file).pipe(response);
  };

  const server = createServer((request, response) => {
    void (async () => {
      const host = request.headers.host ?? '';
      if (!allowedHost(host, port)) return json(response, 421, { error: 'unknown-host' });
      const url = new URL(request.url ?? '/', 'http://localhost');
      let path: string;
      try {
        path = decodeURIComponent(url.pathname);
      } catch {
        return json(response, 400, { error: 'bad-path' });
      }
      if (path.includes('\0')) return json(response, 400, { error: 'bad-path' });
      const viaTailscale = typeof request.headers['tailscale-user-login'] === 'string';

      if (path === '/api/local/version' && request.method === 'GET') return json(response, 200, { service: '2027go-local', version: APP_VERSION, build, sync: db !== null });
      if (path === '/api/local/stop' && request.method === 'POST') {
        const given = Buffer.from(String(request.headers['x-local-control'] ?? ''));
        const own = Buffer.from(config.controlToken);
        // Only from this computer, never through the tailnet, and only with the token from the data folder.
        if (viaTailscale || given.length !== own.length || !timingSafeEqual(given, own)) return json(response, 403, { error: 'forbidden' });
        json(response, 200, { stopping: true });
        stopping?.();
        return;
      }
      if (path.startsWith('/api/')) options.observe?.(`${request.method} ${path}`);
      if (path.startsWith('/api/sync')) {
        const body = await readBody(request, SYNC_LIMITS.body + 64 * 1024);
        if (body === null) return json(response, 413, { error: 'too-large' });
        const headers = new Headers();
        for (const [name, value] of Object.entries(request.headers)) {
          if (typeof value === 'string' && !['host', 'connection', 'cf-connecting-ip', 'content-length', 'transfer-encoding'].includes(name)) headers.set(name, value);
        }
        // The sync server slows down guessing per address: the address Tailscale reports, or this computer.
        const forwarded = String(request.headers['x-forwarded-for'] ?? '').split(',').at(-1)?.trim();
        headers.set('CF-Connecting-IP', forwarded || request.socket.remoteAddress || 'local');
        const base = appOrigin(request.headers.origin, host, port, viaTailscale) ?? `http://${host}`;
        const method = request.method ?? 'GET';
        const answer = await handleSync(new Request(`${base}${url.pathname}${url.search}`, { method, headers, ...(body.length > 0 && method !== 'GET' && method !== 'HEAD' ? { body: new Uint8Array(body) } : {}) }), env);
        const out: Record<string, string> = { 'cache-control': 'no-store' };
        answer.headers.forEach((value, name) => {
          out[name] = value;
        });
        response.writeHead(answer.status, out);
        response.end(Buffer.from(await answer.arrayBuffer()));
        return;
      }
      if (path.startsWith('/api/')) return json(response, 404, { error: 'not-found' });
      if (request.method !== 'GET' && request.method !== 'HEAD') return json(response, 405, { error: 'method' });
      return serveFile(path, request, response);
    })().catch(() => {
      if (!response.headersSent) json(response, 500, { error: 'server-error' });
      else response.destroy();
    });
  });

  await new Promise<void>((done, failed) => {
    server.once('error', failed);
    server.listen(port, '127.0.0.1', () => done());
  });
  const actual = (server.address() as AddressInfo).port;
  port = actual;
  let timer: NodeJS.Timeout | null = null;
  if (db) {
    const copy = () =>
      copyDatabase(db, options.dir)
        .then((file) => file && log(`копия базы синхронизации: ${file}`))
        .catch(() => log('не удалось сделать копию базы синхронизации'));
    await copy();
    timer = setInterval(copy, 6 * 60 * 60 * 1000);
    timer.unref();
  }
  let closed: Promise<void> | null = null;
  const close = () => {
    closed ??= new Promise<void>((done) => {
      if (timer) clearInterval(timer);
      server.close(() => {
        db?.close();
        done();
      });
      server.closeAllConnections();
    });
    return closed;
  };
  stopping = () => void close();
  log(`2027go ${APP_VERSION}: http://localhost:${actual}/`);
  return { url: `http://localhost:${actual}/`, port: actual, config, db, build, close };
}

/** A log that also goes to a file in the data folder, kept small. Nothing from the person's data is written. */
export function fileLog(dir: string): (line: string) => void {
  const file = join(dir, 'server.log');
  return (line) => {
    const text = `${new Date().toISOString()} ${line}\n`;
    void stat(file)
      .then((info) => (info.size > 512 * 1024 ? writeFile(file, text) : appendFile(file, text)))
      .catch(() => appendFile(file, text).catch(() => undefined));
  };
}
