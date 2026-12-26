/**
 * The synchronisation server: a small store of encrypted states, one line of revisions per vault.
 *
 * It runs as a Cloudflare Pages Function or Worker next to the app, on the same address, and keeps its
 * records in a D1 database. It never sees the person's data, the passphrase or the encryption key:
 * what arrives is ciphertext, and the access token is kept only as a SHA-256 hash.
 *
 * The code uses nothing but the standard Request, Response and Web Crypto, so the very same module is
 * exercised by the tests (over SQLite) and by the scenarios in the browser.
 */

/** The part of Cloudflare D1 that is used here. */
export interface SqlStatement {
  bind(...values: unknown[]): SqlStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<{ meta?: { changes?: number } }>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
}
export interface SqlDb {
  prepare(sql: string): SqlStatement;
  batch(statements: SqlStatement[]): Promise<{ meta?: { changes?: number } }[]>;
}
export interface SyncEnv {
  DB?: SqlDb;
  /** A secret of the deployment: only someone who knows it can create a vault. Set in the Cloudflare dashboard. */
  SYNC_SETUP_CODE?: string;
  /** How many vaults may exist; a personal deployment needs one. */
  SYNC_MAX_VAULTS?: string;
}

export const SYNC_LIMITS = {
  /** D1 keeps at most 2,000,000 bytes in one value; the rest is room for the row's other columns. */
  body: 1_900_000,
  /** Revisions kept per vault, so that an earlier state can be brought back. */
  revisions: 30,
  /** Failed attempts allowed per vault and per address within the window. */
  attempts: 10,
  windowMs: 15 * 60 * 1000,
  vaults: 3,
} as const;

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS vaults (id TEXT PRIMARY KEY, verifier TEXT NOT NULL, created_at INTEGER NOT NULL, head INTEGER NOT NULL DEFAULT 0, head_change TEXT NOT NULL DEFAULT \'\')',
  'CREATE TABLE IF NOT EXISTS revisions (vault TEXT NOT NULL, rev INTEGER NOT NULL, saved_at INTEGER NOT NULL, device TEXT NOT NULL, change_id TEXT NOT NULL, size INTEGER NOT NULL, body BLOB NOT NULL, PRIMARY KEY (vault, rev))',
  'CREATE TABLE IF NOT EXISTS attempts (key TEXT PRIMARY KEY, count INTEGER NOT NULL, since INTEGER NOT NULL)',
];
const ready = new WeakSet<object>();

const HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'X-Robots-Tag': 'noindex, nofollow',
};
const json = (status: number, body: unknown, extra: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { ...HEADERS, 'Content-Type': 'application/json', ...extra } });
const fail = (status: number, error: string, extra: Record<string, string> = {}) => json(status, { error }, extra);

const VAULT = /^[0-9a-f]{32}$/;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const CHANGE = /^[0-9a-f-]{36}$/;
const DEVICE = /^[0-9a-f]{8,32}$/;

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
/** Compares two strings in a time that does not depend on where they differ. */
function same(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i % Math.max(1, b.length));
  return diff === 0;
}

async function blocked(db: SqlDb, key: string, now: number): Promise<boolean> {
  const row = await db.prepare('SELECT count, since FROM attempts WHERE key = ?').bind(key).first<{ count: number; since: number }>();
  return row !== null && now - row.since < SYNC_LIMITS.windowMs && row.count >= SYNC_LIMITS.attempts;
}
async function strike(db: SqlDb, key: string, now: number): Promise<void> {
  await db.batch([
    // Marks whose window has run out are removed, so nothing about a caller outlives the window.
    db.prepare('DELETE FROM attempts WHERE ?1 - since >= ?2').bind(now, SYNC_LIMITS.windowMs),
    // One statement: a new window starts when the old one has run out.
    db
      .prepare('INSERT INTO attempts (key, count, since) VALUES (?1, 1, ?2) ON CONFLICT(key) DO UPDATE SET count = CASE WHEN ?2 - since >= ?3 THEN 1 ELSE count + 1 END, since = CASE WHEN ?2 - since >= ?3 THEN ?2 ELSE since END')
      .bind(key, now, SYNC_LIMITS.windowMs),
  ]);
}

interface Vault {
  id: string;
  head: number;
  head_change: string;
}

/** Answers one request to /api/sync/…; `now` is passed in by the tests. */
export async function handleSync(request: Request, env: SyncEnv, now: number = Date.now()): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  if (!path.startsWith('/api/sync')) return fail(404, 'not-found');
  // The app talks to its own address only; a request sent from another site's page is turned away.
  const origin = request.headers.get('Origin');
  if (origin !== null && origin !== url.origin) return fail(403, 'foreign-origin');
  const route = `${request.method} ${path.slice('/api/sync'.length) || '/'}`;
  const db = env.DB;
  const configured = db !== undefined && typeof env.SYNC_SETUP_CODE === 'string' && env.SYNC_SETUP_CODE.length >= 12;
  if (route === 'GET /health') return json(200, { service: '2027-sync', version: 1, ready: configured });
  if (!db || !configured) return fail(503, 'not-configured');
  try {
    if (!ready.has(db)) {
      await db.batch(SCHEMA.map((sql) => db.prepare(sql)));
      ready.add(db);
    }
    return await serve(route, request, url, db, env, now);
  } catch {
    // Nothing about the failure is told to the caller; the details are in the platform's own logs.
    return fail(500, 'server-error');
  }
}

async function serve(route: string, request: Request, url: URL, db: SqlDb, env: SyncEnv, now: number): Promise<Response> {
  const vaultId = request.headers.get('X-Vault') ?? '';
  const token = (request.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
  if (!VAULT.test(vaultId) || !TOKEN.test(token)) return fail(401, 'unauthorized');
  // The network address is never stored as it is: only a hash of it, and only until the window runs out.
  const address = `ip:${(await sha256(`2027go-sync:${request.headers.get('CF-Connecting-IP') ?? 'local'}`)).slice(0, 32)}`;
  const keys = [`v:${vaultId}`, address];
  const tooMany = () => fail(429, 'too-many-attempts', { 'Retry-After': String(Math.ceil(SYNC_LIMITS.windowMs / 1000)) });
  if (await blocked(db, address, now)) return tooMany();
  const verifier = await sha256(token);
  const row = await db.prepare('SELECT id, verifier, head, head_change FROM vaults WHERE id = ?').bind(vaultId).first<Vault & { verifier: string }>();

  if (route === 'POST /vault') {
    // Creating a vault takes the deployment's own secret, so a stranger cannot fill the owner's database.
    if (!same(await sha256(request.headers.get('X-Setup-Code') ?? ''), await sha256(env.SYNC_SETUP_CODE as string))) {
      await strike(db, address, now);
      return fail(403, 'wrong-setup-code');
    }
    if (row) return same(row.verifier, verifier) ? json(200, { created: false, rev: row.head }) : fail(409, 'vault-exists');
    const count = await db.prepare('SELECT COUNT(*) AS n FROM vaults').first<{ n: number }>();
    const max = Math.max(1, Number(env.SYNC_MAX_VAULTS) || SYNC_LIMITS.vaults);
    if ((count?.n ?? 0) >= max) return fail(507, 'no-room');
    await db.prepare('INSERT INTO vaults (id, verifier, created_at) VALUES (?, ?, ?)').bind(vaultId, verifier, now).run();
    return json(201, { created: true, rev: 0 });
  }

  // An unknown vault and a wrong token get the same answer.
  if (!row || !same(row.verifier, verifier)) {
    // Guessing is slowed down per vault and per address; the owner's right token is never locked out by someone else's guesses.
    if (await blocked(db, keys[0] as string, now)) return tooMany();
    for (const key of keys) await strike(db, key, now);
    return fail(401, 'unauthorized');
  }

  if (route === 'GET /state') {
    const asked = url.searchParams.get('rev');
    const rev = asked === null ? row.head : Number(asked);
    if (!Number.isInteger(rev) || rev < 0) return fail(400, 'bad-revision');
    if (rev === 0) return new Response(null, { status: 204, headers: { ...HEADERS, 'X-Rev': '0' } });
    if (asked === null && request.headers.get('If-None-Match') === `"${rev}"`) return new Response(null, { status: 304, headers: { ...HEADERS, 'X-Rev': String(rev), ETag: `"${rev}"` } });
    const found = await db.prepare('SELECT saved_at, device, body FROM revisions WHERE vault = ? AND rev = ?').bind(vaultId, rev).first<{ saved_at: number; device: string; body: ArrayBuffer | ArrayLike<number> }>();
    if (!found) return fail(404, 'no-such-revision');
    const body = found.body instanceof ArrayBuffer ? new Uint8Array(found.body) : Uint8Array.from(found.body);
    return new Response(body, { status: 200, headers: { ...HEADERS, 'Content-Type': 'application/octet-stream', 'X-Rev': String(rev), 'X-Head': String(row.head), 'X-Saved-At': String(found.saved_at), 'X-Device': found.device, ETag: `"${rev}"` } });
  }

  if (route === 'PUT /state') {
    const expected = Number((request.headers.get('If-Match') ?? '').replace(/"/g, ''));
    const change = request.headers.get('X-Change-Id') ?? '';
    const device = request.headers.get('X-Device') ?? '';
    if (!Number.isInteger(expected) || expected < 0 || !CHANGE.test(change) || !DEVICE.test(device)) return fail(400, 'bad-request');
    if (Number(request.headers.get('Content-Length') ?? 0) > SYNC_LIMITS.body) return fail(413, 'too-large');
    const body = new Uint8Array(await request.arrayBuffer());
    if (body.length === 0) return fail(400, 'bad-request');
    if (body.length > SYNC_LIMITS.body) return fail(413, 'too-large');
    const next = expected + 1;
    // One transaction: the head moves only if nobody moved it first, and the new state is stored only if it did.
    const [moved] = await db.batch([
      db.prepare('UPDATE vaults SET head = ?1, head_change = ?2 WHERE id = ?3 AND head = ?4').bind(next, change, vaultId, expected),
      db.prepare('INSERT OR IGNORE INTO revisions (vault, rev, saved_at, device, change_id, size, body) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7 WHERE EXISTS (SELECT 1 FROM vaults WHERE id = ?1 AND head = ?2 AND head_change = ?5)').bind(vaultId, next, now, device, change, body.length, body),
      db.prepare('DELETE FROM revisions WHERE vault = ?1 AND rev <= (SELECT head FROM vaults WHERE id = ?1) - ?2').bind(vaultId, SYNC_LIMITS.revisions),
    ]);
    if ((moved?.meta?.changes ?? 0) === 1) return json(200, { rev: next }, { 'X-Rev': String(next) });
    // The same upload sent twice (the first answer was lost on the way) is acknowledged, not stored again.
    if (row.head_change === change) return json(200, { rev: row.head, repeated: true }, { 'X-Rev': String(row.head) });
    return fail(412, 'changed', { 'X-Rev': String(row.head) });
  }

  if (route === 'GET /history') {
    const list = await db.prepare('SELECT rev, saved_at, device, size FROM revisions WHERE vault = ? ORDER BY rev DESC LIMIT ?').bind(vaultId, SYNC_LIMITS.revisions).all<{ rev: number; saved_at: number; device: string; size: number }>();
    return json(200, { head: row.head, revisions: list.results.map((r) => ({ rev: r.rev, savedAt: r.saved_at, device: r.device, size: r.size })) });
  }

  // Older versions can be dropped at the person's request (for example after they turned on the password
  // protection of private entries, whose earlier versions still hold those texts). The latest state stays.
  if (route === 'DELETE /history') {
    const done = await db.prepare('DELETE FROM revisions WHERE vault = ?1 AND rev < (SELECT head FROM vaults WHERE id = ?1)').bind(vaultId).run();
    return json(200, { deleted: done.meta?.changes ?? 0 });
  }

  if (route === 'DELETE /vault') {
    await db.batch([db.prepare('DELETE FROM revisions WHERE vault = ?').bind(vaultId), db.prepare('DELETE FROM vaults WHERE id = ?').bind(vaultId), db.prepare('DELETE FROM attempts WHERE key = ?').bind(`v:${vaultId}`)]);
    return json(200, { deleted: true });
  }

  return fail(404, 'not-found');
}
