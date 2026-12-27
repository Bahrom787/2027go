// @vitest-environment node
import { request as httpRequest } from 'node:http';
import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { allowedHost, appOrigin, copyDatabase, dataDir, headersFor, loadConfig, parseHeaders, startLocalServer, type LocalServer } from './local';
import { fileDb } from './sqlite';

/** A small built app: what the server needs from `dist`. */
function app(): string {
  const root = mkdtempSync(join(tmpdir(), '2027go-dist-'));
  writeFileSync(join(root, 'index.html'), '<!doctype html><title>2027</title>');
  writeFileSync(join(root, 'sw.js'), 'const VERSION = "1.0.0-test-abc";');
  mkdirSync(join(root, 'assets'));
  writeFileSync(join(root, 'assets', 'app-1.js'), 'console.log(1)');
  writeFileSync(join(root, '_headers'), "/*\n  Content-Security-Policy: default-src 'self'\n  X-Frame-Options: DENY\n\n/sw.js\n  Cache-Control: no-cache\n\n/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n");
  return root;
}

/** A raw request, so that the Host and Origin headers can be set the way a browser or Tailscale would. */
function call(port: number, path: string, options: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: string }> {
  return new Promise((done, failed) => {
    const req = httpRequest({ host: '127.0.0.1', port, path, method: options.method ?? 'GET', headers: { host: `localhost:${port}`, ...options.headers } }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => done({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', failed);
    req.end(options.body);
  });
}

const servers: LocalServer[] = [];
afterEach(async () => {
  while (servers.length) await servers.pop()!.close();
});
async function start(dir = mkdtempSync(join(tmpdir(), '2027go-data-')), root = app()) {
  const server = await startLocalServer({ root, dir, port: 0 });
  servers.push(server);
  return { server, dir, root };
}

describe('home server', () => {
  it('serves the app with the headers of the build, and nothing outside it', async () => {
    const { server } = await start();
    const page = await call(server.port, '/');
    expect(page.status).toBe(200);
    expect(page.headers['content-security-policy']).toBe("default-src 'self'");
    expect(page.headers['x-frame-options']).toBe('DENY');
    expect(page.headers['content-type']).toMatch(/text\/html/);
    expect((await call(server.port, '/assets/app-1.js')).headers['cache-control']).toContain('immutable');
    expect((await call(server.port, '/sw.js')).headers['cache-control']).toBe('no-cache');
    for (const path of ['/_headers', '/../../etc/passwd', '/%2e%2e/%2e%2e/etc/passwd', '/assets', '/missing.js']) expect((await call(server.port, path)).status).toBe(404);
    expect((await call(server.port, '/', { method: 'POST' })).status).toBe(405);
  });

  it('answers only to this computer and to its tailnet name', async () => {
    const { server } = await start();
    expect((await call(server.port, '/', { headers: { host: `evil.example:${server.port}` } })).status).toBe(421);
    expect((await call(server.port, '/', { headers: { host: `127.0.0.1:${server.port}` } })).status).toBe(200);
    expect((await call(server.port, '/', { headers: { host: 'pc.tail1234.ts.net' } })).status).toBe(200);
    expect(allowedHost(`localhost:${server.port + 1}`, server.port)).toBe(false);
    expect(allowedHost('evil.ts.net.example.com', 2027)).toBe(false);
  });

  it('listens on 127.0.0.1 only', async () => {
    const { server } = await start();
    expect(server.url).toBe(`http://localhost:${server.port}/`);
    const own = (await import('node:os')).networkInterfaces();
    const outside = Object.values(own).flat().find((a) => a && a.family === 'IPv4' && !a.internal);
    if (outside) {
      await expect(
        new Promise((done, failed) => {
          const req = httpRequest({ host: outside.address, port: server.port, path: '/', timeout: 1000 }, done);
          req.on('error', failed);
          req.on('timeout', () => req.destroy(new Error('timeout')));
          req.end();
        }),
      ).rejects.toThrow();
    }
  });

  it('runs the synchronisation server over a file that outlives a restart', async () => {
    const { server, dir, root } = await start();
    const config = await loadConfig(dir);
    expect(config.setupCode).toMatch(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){5}$/);
    const origin = `http://localhost:${server.port}`;
    const health = JSON.parse((await call(server.port, '/api/sync/health')).body);
    expect(health).toEqual({ service: '2027-sync', version: 1, ready: true });
    // A wrong setup code creates nothing; the right one does.
    const vault = { origin, 'x-vault': 'a'.repeat(32), authorization: `Bearer ${'t'.repeat(43)}` };
    const wrong = await call(server.port, '/api/sync/vault', { method: 'POST', headers: { ...vault, 'x-setup-code': 'WRONG-CODE-0000' } });
    expect(wrong.status).toBe(403);
    const made = await call(server.port, '/api/sync/vault', { method: 'POST', headers: { ...vault, 'x-setup-code': config.setupCode } });
    expect([200, 201]).toContain(made.status);
    const port = server.port;
    await servers.pop()!.close();
    // The same data folder after a restart: the setup code and the vault are still there.
    const again = await startLocalServer({ root, dir, port });
    servers.push(again);
    expect((await loadConfig(dir)).setupCode).toBe(config.setupCode);
    const rows = again.db!.raw.prepare('SELECT COUNT(*) AS n FROM vaults').get() as { n: number };
    expect(rows.n).toBe(1);
  });

  it('turns away requests of another site and requests that are too large', async () => {
    const { server } = await start();
    const foreign = await call(server.port, '/api/sync/vault', { method: 'POST', headers: { origin: 'https://evil.example', 'content-type': 'application/json' }, body: '{}' });
    expect(foreign.status).toBe(403);
    // A tailnet origin counts only when the request really came through Tailscale Serve.
    expect(appOrigin('https://pc.tail1.ts.net', `localhost:${server.port}`, server.port, false)).toBeNull();
    expect(appOrigin('https://pc.tail1.ts.net', `localhost:${server.port}`, server.port, true)).toBe('https://pc.tail1.ts.net');
    expect(appOrigin('https://pc.tail1.ts.net', 'pc.tail1.ts.net', server.port, false)).toBe('https://pc.tail1.ts.net');
    expect(appOrigin(`http://localhost:${server.port + 1}`, `localhost:${server.port}`, server.port, false)).toBeNull();
    const big = await call(server.port, '/api/sync/state', { method: 'PUT', headers: { origin: `http://localhost:${server.port}` }, body: 'x'.repeat(2_100_000) });
    expect(big.status).toBe(413);
  });

  it('stops only for the launcher, with the token from the data folder, never through the tailnet', async () => {
    const { server } = await start();
    expect((await call(server.port, '/api/local/stop', { method: 'POST', headers: { 'x-local-control': 'nope' } })).status).toBe(403);
    expect((await call(server.port, '/api/local/stop', { method: 'POST', headers: { 'x-local-control': server.config.controlToken, 'tailscale-user-login': 'me@example.com' } })).status).toBe(403);
    const version = JSON.parse((await call(server.port, '/api/local/version')).body);
    expect(version).toMatchObject({ service: '2027go-local', build: '1.0.0-test-abc', sync: true });
    expect((await call(server.port, '/api/local/stop', { method: 'POST', headers: { 'x-local-control': server.config.controlToken } })).status).toBe(200);
    await expect(call(server.port, '/')).rejects.toThrow();
    servers.pop();
  });

  it('keeps the configuration readable by its owner only and makes a new one when it is damaged', async () => {
    const dir = mkdtempSync(join(tmpdir(), '2027go-data-'));
    const first = await loadConfig(dir);
    if (process.platform !== 'win32') expect(statSync(join(dir, 'config.json')).mode & 0o077).toBe(0);
    expect(await loadConfig(dir)).toEqual(first);
    writeFileSync(join(dir, 'config.json'), '{broken');
    expect((await loadConfig(dir)).setupCode).not.toBe(first.setupCode);
  });

  it('copies the database once a day and keeps the last fourteen', async () => {
    const dir = mkdtempSync(join(tmpdir(), '2027go-data-'));
    const db = fileDb(join(dir, 'sync.sqlite'));
    db.raw.exec('CREATE TABLE t (x); INSERT INTO t VALUES (1);');
    for (let day = 1; day <= 20; day++) await copyDatabase(db, dir, new Date(Date.UTC(2027, 0, day, 12)));
    expect(await copyDatabase(db, dir, new Date(Date.UTC(2027, 0, 20, 18)))).toBeNull();
    const copies = readdirSync(join(dir, 'backups')).sort();
    expect(copies).toHaveLength(14);
    expect(copies[0]).toBe('sync-2027-01-07.sqlite');
    const copy = fileDb(join(dir, 'backups', copies.at(-1)!));
    expect(copy.raw.prepare('SELECT x FROM t').get()).toEqual({ x: 1 });
    copy.close();
    db.close();
  });

  it('reads the _headers file the way the hosts do, and keeps its data outside the app folder', () => {
    const rules = parseHeaders(readFileSync(join(app(), '_headers'), 'utf8'));
    expect(headersFor(rules, '/assets/x.js')).toMatchObject({ 'content-security-policy': "default-src 'self'", 'cache-control': 'public, max-age=31536000, immutable' });
    expect(headersFor(rules, '/index.html')['cache-control']).toBeUndefined();
    expect(dataDir({ LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' }, 'win32', 'C:\\Users\\me')).toBe(join('C:\\Users\\me\\AppData\\Local', '2027go'));
    expect(dataDir({}, 'darwin', '/Users/me')).toBe(join('/Users/me', 'Library', 'Application Support', '2027go'));
    expect(dataDir({ GO2027_DATA: '/x' }, 'linux', '/home/me')).toBe('/x');
  });
});
