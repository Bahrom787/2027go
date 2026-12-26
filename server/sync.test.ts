// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import { handleSync, SYNC_LIMITS, type SyncEnv } from './sync';
import { memoryDb } from './testing/sqlite';

const SETUP = 'setup-code-for-tests';
const VAULT = 'a'.repeat(32);
const TOKEN = 'T'.repeat(43);
const OTHER = 'U'.repeat(43);
const CHANGE = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let env: SyncEnv & { DB: ReturnType<typeof memoryDb> };
let now = 1_800_000_000_000;

beforeEach(() => {
  env = { DB: memoryDb(), SYNC_SETUP_CODE: SETUP };
  now = 1_800_000_000_000;
});

interface Call {
  token?: string;
  vault?: string;
  headers?: Record<string, string>;
  body?: Uint8Array;
  ip?: string;
}
const call = (method: string, path: string, { token = TOKEN, vault = VAULT, headers = {}, body, ip = '10.0.0.1' }: Call = {}) =>
  handleSync(new Request(`https://app.example${path}`, { method, headers: { 'X-Vault': vault, Authorization: `Bearer ${token}`, 'CF-Connecting-IP': ip, ...headers }, ...(body ? { body: body as BodyInit } : {}) }), env, now);
const create = (extra: Call = {}) => call('POST', '/api/sync/vault', { headers: { 'X-Setup-Code': SETUP }, ...extra });
const put = (expected: number, text: string, change: number, extra: Call = {}) => call('PUT', '/api/sync/state', { headers: { 'If-Match': `"${expected}"`, 'X-Change-Id': CHANGE(change), 'X-Device': 'abcdef0123456789' }, body: new TextEncoder().encode(text), ...extra });
const text = async (response: Response) => new TextDecoder().decode(await response.arrayBuffer());

describe('the synchronisation server', () => {
  it('says whether it is set up, and does nothing else until it is', async () => {
    expect(await (await call('GET', '/api/sync/health')).json()).toEqual({ service: '2027-sync', version: 1, ready: true });
    for (const broken of [{ SYNC_SETUP_CODE: SETUP }, { DB: memoryDb() }, { DB: memoryDb(), SYNC_SETUP_CODE: 'short' }] as SyncEnv[]) {
      const health = await handleSync(new Request('https://app.example/api/sync/health'), broken);
      expect(await health.json()).toMatchObject({ ready: false });
      const state = await handleSync(new Request('https://app.example/api/sync/state', { headers: { 'X-Vault': VAULT, Authorization: `Bearer ${TOKEN}` } }), broken);
      expect(state.status).toBe(503);
    }
  });

  it('answers only its own app: a request from another site\'s page is refused', async () => {
    await create();
    expect((await call('GET', '/api/sync/state', { headers: { Origin: 'https://evil.example' } })).status).toBe(403);
    expect((await call('GET', '/api/sync/state', { headers: { Origin: 'https://app.example' } })).status).toBe(204);
    const answer = await call('GET', '/api/sync/health');
    expect(answer.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(answer.headers.get('Cache-Control')).toBe('no-store');
    expect(answer.headers.get('X-Content-Type-Options')).toBe('nosniff');
  });

  it('creates a vault only for someone who knows the deployment\'s setup code, and only so many', async () => {
    expect((await call('POST', '/api/sync/vault', { headers: { 'X-Setup-Code': 'wrong-code-wrong' } })).status).toBe(403);
    expect((await call('POST', '/api/sync/vault')).status).toBe(403);
    expect((await create()).status).toBe(201);
    expect(await (await create()).json()).toEqual({ created: false, rev: 0 });
    expect((await create({ token: OTHER })).status).toBe(409);
    for (const id of ['b', 'c']) expect((await create({ vault: id.repeat(32) })).status).toBe(201);
    expect((await create({ vault: 'd'.repeat(32) })).status).toBe(507);
    env.SYNC_MAX_VAULTS = '4';
    expect((await create({ vault: 'd'.repeat(32) })).status).toBe(201);
  });

  it('keeps only a hash of the access token', async () => {
    await create();
    await put(0, 'sealed bytes', 1);
    const dump = JSON.stringify([env.DB.raw.prepare('SELECT id, verifier, head_change FROM vaults').all(), env.DB.raw.prepare('SELECT vault, rev, device, change_id FROM revisions').all()]);
    expect(dump).not.toContain(TOKEN);
    expect(dump).not.toContain(SETUP);
    expect((env.DB.raw.prepare('SELECT verifier FROM vaults').get() as { verifier: string }).verifier).toMatch(/^[0-9a-f]{64}$/);
  });

  it('gives the same refusal for a vault that does not exist and for a wrong token', async () => {
    await create();
    const unknown = await call('GET', '/api/sync/state', { vault: 'f'.repeat(32) });
    const wrong = await call('GET', '/api/sync/state', { token: OTHER });
    expect([unknown.status, wrong.status]).toEqual([401, 401]);
    expect(await unknown.json()).toEqual(await wrong.json());
    for (const bad of [{ token: 'short' }, { vault: 'not-a-vault' }]) expect((await call('GET', '/api/sync/state', bad)).status).toBe(401);
  });

  it('slows guessing down without locking the owner out', async () => {
    await create();
    for (let i = 0; i < SYNC_LIMITS.attempts; i++) expect((await call('GET', '/api/sync/state', { token: OTHER, ip: '203.0.113.9' })).status).toBe(401);
    // The guesser is turned away, even with what would be a right token from the same address.
    expect((await call('GET', '/api/sync/state', { token: OTHER, ip: '203.0.113.9' })).status).toBe(429);
    expect((await call('GET', '/api/sync/state', { ip: '203.0.113.9' })).status).toBe(429);
    // Another address guessing at the same vault is stopped at once; the owner is not.
    expect((await call('GET', '/api/sync/state', { token: OTHER, ip: '198.51.100.7' })).status).toBe(429);
    expect((await call('GET', '/api/sync/state')).status).toBe(204);
    // The addresses themselves are not kept: only hashes.
    const marks = () => (env.DB.raw.prepare('SELECT key FROM attempts').all() as { key: string }[]).map((row) => row.key);
    expect(marks().join(' ')).not.toMatch(/203\.0\.113\.9|198\.51\.100\.7/);
    expect(marks().filter((key) => key.startsWith('ip:')).every((key) => /^ip:[0-9a-f]{32}$/.test(key))).toBe(true);
    now += SYNC_LIMITS.windowMs + 1;
    expect((await call('GET', '/api/sync/state', { token: OTHER, ip: '203.0.113.9' })).status).toBe(401);
    // Marks of the window that has run out are gone: only the new attempt is remembered.
    expect(marks()).toHaveLength(2);
  });

  it('stores a state only on top of the revision the device has seen', async () => {
    await create();
    const empty = await call('GET', '/api/sync/state');
    expect([empty.status, empty.headers.get('X-Rev')]).toEqual([204, '0']);
    const first = await put(0, 'state one', 1);
    expect(await first.json()).toEqual({ rev: 1 });
    const read = await call('GET', '/api/sync/state');
    expect([read.status, read.headers.get('X-Rev'), read.headers.get('X-Device'), await text(read)]).toEqual([200, '1', 'abcdef0123456789', 'state one']);
    expect((await call('GET', '/api/sync/state', { headers: { 'If-None-Match': '"1"' } })).status).toBe(304);
    // A device that has not seen revision 1 cannot overwrite it.
    const late = await put(0, 'state from a device that is behind', 2);
    expect([late.status, late.headers.get('X-Rev')]).toEqual([412, '1']);
    expect(await text(await call('GET', '/api/sync/state'))).toBe('state one');
    expect(await (await put(1, 'state two', 3)).json()).toEqual({ rev: 2 });
  });

  it('does not store the same upload twice when it is sent again', async () => {
    await create();
    await put(0, 'state one', 1);
    const again = await put(0, 'state one', 1);
    expect([again.status, await again.json()]).toEqual([200, { rev: 1, repeated: true }]);
    const history = (await (await call('GET', '/api/sync/history')).json()) as { head: number; revisions: unknown[] };
    expect([history.head, history.revisions.length]).toEqual([1, 1]);
  });

  it('refuses what is too large, empty or malformed', async () => {
    await create();
    expect((await call('PUT', '/api/sync/state', { headers: { 'If-Match': '"0"', 'X-Change-Id': CHANGE(1), 'X-Device': 'abcdef0123456789' }, body: new Uint8Array(SYNC_LIMITS.body + 1) })).status).toBe(413);
    expect((await call('PUT', '/api/sync/state', { headers: { 'If-Match': '"0"', 'X-Change-Id': CHANGE(1), 'X-Device': 'abcdef0123456789' } })).status).toBe(400);
    expect((await call('PUT', '/api/sync/state', { headers: { 'If-Match': '"0"', 'X-Change-Id': 'x', 'X-Device': 'abcdef0123456789' }, body: new Uint8Array(3) })).status).toBe(400);
    expect((await call('PUT', '/api/sync/state', { headers: { 'If-Match': '"-1"', 'X-Change-Id': CHANGE(1), 'X-Device': 'abcdef0123456789' }, body: new Uint8Array(3) })).status).toBe(400);
    expect((await call('GET', '/api/sync/state?rev=abc')).status).toBe(400);
    expect((await call('PATCH', '/api/sync/state')).status).toBe(404);
    expect((await call('GET', '/api/sync/unknown')).status).toBe(404);
    expect((await (await call('GET', '/api/sync/history')).json()) as object).toEqual({ head: 0, revisions: [] });
  });

  it('keeps the last revisions so that an earlier state can be brought back', async () => {
    await create();
    const total = SYNC_LIMITS.revisions + 5;
    for (let n = 0; n < total; n++) expect((await put(n, `state ${n + 1}`, n + 1)).status).toBe(200);
    const history = (await (await call('GET', '/api/sync/history')).json()) as { head: number; revisions: { rev: number; size: number; savedAt: number; device: string }[] };
    expect(history.head).toBe(total);
    expect(history.revisions.map((r) => r.rev)).toEqual(Array.from({ length: SYNC_LIMITS.revisions }, (_, i) => total - i));
    expect(history.revisions[0]).toMatchObject({ size: `state ${total}`.length, device: 'abcdef0123456789' });
    expect(await text(await call('GET', `/api/sync/state?rev=${total - 3}`))).toBe(`state ${total - 3}`);
    expect((await call('GET', '/api/sync/state?rev=2')).status).toBe(404);
    // A nonsensical revision number from a client removes nothing.
    expect((await put(100_000, 'bogus', 999)).status).toBe(412);
    expect(((await (await call('GET', '/api/sync/history')).json()) as { revisions: unknown[] }).revisions).toHaveLength(SYNC_LIMITS.revisions);
  });

  it('deletes older versions on request and keeps the latest state; another vault is untouched', async () => {
    await create();
    await create({ vault: 'b'.repeat(32), token: OTHER });
    for (let n = 0; n < 4; n++) await put(n, `state ${n + 1}`, n + 1);
    await put(0, 'other vault', 9, { vault: 'b'.repeat(32), token: OTHER });
    expect((await call('DELETE', '/api/sync/history', { token: OTHER })).status).toBe(401);
    expect(await (await call('DELETE', '/api/sync/history')).json()).toEqual({ deleted: 3 });
    const history = (await (await call('GET', '/api/sync/history')).json()) as { head: number; revisions: { rev: number }[] };
    expect([history.head, history.revisions.map((r) => r.rev)]).toEqual([4, [4]]);
    expect(await text(await call('GET', '/api/sync/state'))).toBe('state 4');
    expect((await call('GET', '/api/sync/state?rev=3')).status).toBe(404);
    // Saving goes on from the same head.
    expect(await (await put(4, 'state 5', 5)).json()).toEqual({ rev: 5 });
    expect(await text(await call('GET', '/api/sync/state', { vault: 'b'.repeat(32), token: OTHER }))).toBe('other vault');
  });

  it('one vault never sees or changes another', async () => {
    await create();
    await create({ vault: 'b'.repeat(32), token: OTHER });
    await put(0, 'first vault', 1);
    expect((await call('GET', '/api/sync/state', { vault: 'b'.repeat(32), token: OTHER })).status).toBe(204);
    expect((await call('GET', '/api/sync/state', { vault: 'b'.repeat(32) })).status).toBe(401);
    expect((await call('DELETE', '/api/sync/vault', { vault: 'b'.repeat(32), token: OTHER })).status).toBe(200);
    expect(await text(await call('GET', '/api/sync/state'))).toBe('first vault');
  });

  it('deletes a vault with everything in it at its owner\'s request', async () => {
    await create();
    await put(0, 'state one', 1);
    expect((await call('DELETE', '/api/sync/vault', { token: OTHER })).status).toBe(401);
    expect(await (await call('DELETE', '/api/sync/vault')).json()).toEqual({ deleted: true });
    expect((await call('GET', '/api/sync/state')).status).toBe(401);
    expect(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM revisions').get()).toEqual({ n: 0 });
  });
});
