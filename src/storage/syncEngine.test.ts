// @vitest-environment node
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handleSync, type SyncEnv } from '../../server/sync';
import { memoryDb } from '../../server/testing/sqlite';
import { emptyData, TASK_EXTRAS } from '../domain/defaults';
import { mergeData } from '../domain/merge';
import { sanitize } from './storage';
import type { AppData, Review, ReviewSnapshot, Task } from '../domain/types';

/**
 * Two devices and the real server, in one process: each device has its own storage and its own copy of the
 * engine; the server is the same code that runs on Cloudflare, over SQLite.
 */
const SETUP = 'setup-code-for-tests';
const PASS = 'четыре слова для теста';
let env: SyncEnv & { DB: ReturnType<typeof memoryDb> };
let online = true;
let beforePut: (() => Promise<void>) | null = null;
let loseAnswer = false;
const requests: { method: string; path: string }[] = [];

const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
  if (!online) throw new TypeError('Failed to fetch');
  const request = new Request(String(input), init);
  requests.push({ method: request.method, path: new URL(request.url).pathname });
  if (request.method === 'PUT' && beforePut) {
    const first = beforePut;
    beforePut = null;
    await first();
  }
  const answer = await handleSync(request, env);
  if (request.method === 'PUT' && loseAnswer) {
    loseAnswer = false;
    throw new TypeError('Failed to fetch');
  }
  return answer;
}) as typeof fetch;

const task = (id: string, title: string, extra: Partial<Task> = {}): Task => ({ ...TASK_EXTRAS, id, goalId: null, title, date: '2027-01-04', minutes: 30, slot: 'day', time: null, status: 'planned', doneMinutes: null, origin: 'manual', locked: false, patternDate: null, ...extra });
const withTasks = (...tasks: Task[]): AppData => ({ ...emptyData(), onboarded: true, tasks });

async function device(data: AppData = emptyData()) {
  const idb = new IDBFactory();
  globalThis.indexedDB = idb;
  vi.resetModules();
  const engine = await import('./syncEngine');
  const state = { data };
  const host = { read: () => state.data, write: (next: AppData) => {
      state.data = next;
    },
    base: 'https://app.example', fetcher, iterations: 1000 };
  /** Every action of a device runs against its own storage. */
  const on = <T,>(work: () => Promise<T>): Promise<T> => {
    globalThis.indexedDB = idb;
    return work();
  };
  return {
    idb,
    engine,
    host,
    state,
    edit: (change: (data: AppData) => AppData) => {
      state.data = change(state.data);
    },
    sync: () => on(() => engine.syncNow(host)),
    on,
    titles: () => state.data.tasks.map((t) => t.title).sort(),
  };
}
type Device = Awaited<ReturnType<typeof device>>;

/** Device A creates the vault, device B joins it; both end up with A's records. */
async function pair(first: AppData = withTasks(task('t1', 'Алгебра')), second: AppData = emptyData()): Promise<[Device, Device]> {
  const a = await device(first);
  expect(await a.on(() => a.engine.startSync(a.host, PASS, SETUP, 'Компьютер'))).toEqual({ kind: 'pushed' });
  const code = a.engine.syncStatus().vaultId;
  const b = await device(second);
  const joined = await b.on(() => b.engine.joinSync(b.host, code, PASS, 'Телефон'));
  expect(joined.kind).not.toBe('failed');
  return [a, b];
}

beforeEach(() => {
  (globalThis as { localStorage?: unknown }).localStorage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
  env = { DB: memoryDb(), SYNC_SETUP_CODE: SETUP };
  online = true;
  beforePut = null;
  loseAnswer = false;
  requests.length = 0;
});

describe('synchronisation between two devices', () => {
  it('does nothing and asks nothing while it is off', async () => {
    const a = await device(withTasks(task('t1', 'Алгебра')));
    expect(await a.sync()).toEqual({ kind: 'off' });
    expect(a.engine.syncStatus().state).toBe('off');
    expect(requests).toEqual([]);
  });

  it('a new device joins with the code and the passphrase and receives the records', async () => {
    const [a, b] = await pair();
    expect(b.titles()).toEqual(['Алгебра']);
    expect(b.state.data.onboarded).toBe(true);
    expect(b.engine.syncStatus()).toMatchObject({ state: 'idle', rev: 1, deviceName: 'Телефон', unsent: 0 });
    // Nothing changed since: a round finds nothing to do and stores nothing.
    expect(await a.sync()).toEqual({ kind: 'idle' });
    expect(await b.sync()).toEqual({ kind: 'idle' });
    expect(a.engine.syncStatus().rev).toBe(1);
  });

  it('the server never holds anything readable: neither records, nor the passphrase, nor the key', async () => {
    const [a] = await pair(withTasks(task('t1', 'Очень личная задача')));
    a.edit((d) => ({ ...d, tasks: [...d.tasks, task('t2', 'Вторая личная задача')] }));
    await a.sync();
    const rows = env.DB.raw.prepare('SELECT body, device FROM revisions').all() as { body: Uint8Array; device: string }[];
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      const text = new TextDecoder('utf-8', { fatal: false }).decode(row.body);
      expect(text).not.toContain('личная');
      expect(text).not.toContain('tasks');
      expect(text.startsWith('2027SY')).toBe(true);
      expect(row.device).toMatch(/^[0-9a-f]{16}$/);
    }
    const everything = JSON.stringify(env.DB.raw.prepare('SELECT id, verifier FROM vaults').all());
    expect(everything).not.toContain(PASS);
    const setup = (await a.on(() => a.engine.loadSync()))!;
    expect(everything).not.toContain(setup.token);
    expect(setup.key.extractable).toBe(false);
  });

  it('a wrong passphrase or a wrong code connects nothing', async () => {
    const [a] = await pair();
    const code = a.engine.syncStatus().vaultId;
    const b = await device();
    expect(await b.on(() => b.engine.joinSync(b.host, code, 'совсем другая фраза', 'Телефон'))).toEqual({ kind: 'failed', problem: 'unauthorized' });
    expect(await b.on(() => b.engine.joinSync(b.host, 'не код', PASS, 'Телефон'))).toEqual({ kind: 'failed', problem: 'bad-code' });
    expect(await b.on(() => b.engine.loadSync())).toBeNull();
    expect(b.state.data.tasks).toEqual([]);
    const c = await device(withTasks(task('x', 'Чужое')));
    expect(await c.on(() => c.engine.startSync(c.host, PASS, 'wrong-setup-code', 'Чужой'))).toEqual({ kind: 'failed', problem: 'wrong-setup-code' });
    expect(c.engine.syncStatus().state).toBe('off');
  });

  it('records added on each device reach the other, once', async () => {
    const [a, b] = await pair();
    a.edit((d) => ({ ...d, tasks: [...d.tasks, task('t2', 'Физика')] }));
    b.edit((d) => ({ ...d, tasks: [...d.tasks, task('t3', 'Чтение')] }));
    expect(await a.sync()).toEqual({ kind: 'pushed' });
    expect(await b.sync()).toEqual({ kind: 'merged' });
    expect(await a.sync()).toEqual({ kind: 'pulled' });
    expect(a.titles()).toEqual(['Алгебра', 'Физика', 'Чтение']);
    expect(b.titles()).toEqual(a.titles());
    // Further rounds change nothing and add no duplicates.
    for (const d of [a, b, a, b]) expect(await d.sync()).toEqual({ kind: 'idle' });
    expect(a.state.data.tasks).toHaveLength(3);
  });

  it('different fields of one record changed on two devices are both kept', async () => {
    const [a, b] = await pair();
    a.edit((d) => ({ ...d, tasks: d.tasks.map((t) => ({ ...t, title: 'Алгебра, глава 2' })) }));
    b.edit((d) => ({ ...d, tasks: d.tasks.map((t) => ({ ...t, date: '2027-01-06' })) }));
    await a.sync();
    expect(await b.sync()).toEqual({ kind: 'merged' });
    await a.sync();
    for (const d of [a, b]) expect(d.state.data.tasks[0]).toMatchObject({ title: 'Алгебра, глава 2', date: '2027-01-06' });
  });

  it('the same field changed on two devices waits for the person; until then nothing changes anywhere', async () => {
    const [a, b] = await pair();
    a.edit((d) => ({ ...d, tasks: d.tasks.map((t) => ({ ...t, title: 'Алгебра на компьютере' })) }));
    b.edit((d) => ({ ...d, tasks: [...d.tasks.map((t) => ({ ...t, title: 'Алгебра на телефоне' })), task('t9', 'Новая на телефоне')] }));
    await a.sync();
    const before = b.state.data;
    expect(await b.sync()).toEqual({ kind: 'conflicts' });
    expect(b.state.data).toBe(before);
    expect(b.engine.syncStatus()).toMatchObject({ state: 'conflicts', conflicts: [{ path: 'tasks', id: 't1', fields: ['title'] }] });
    expect(a.engine.syncStatus().rev).toBe(2);
    expect(env.DB.raw.prepare('SELECT head FROM vaults').get()).toEqual({ head: 2 });

    // The person takes the other device's title; the task added here stays and travels on.
    expect(await b.on(() => b.engine.resolveSync(b.host, ['theirs']))).toEqual({ kind: 'merged' });
    expect(b.titles()).toEqual(['Алгебра на компьютере', 'Новая на телефоне']);
    await a.sync();
    expect(a.titles()).toEqual(b.titles());
  });

  it('keeping this device\'s version sends it to the other device', async () => {
    const [a, b] = await pair();
    a.edit((d) => ({ ...d, tasks: d.tasks.map((t) => ({ ...t, minutes: 45 })) }));
    b.edit((d) => ({ ...d, tasks: d.tasks.map((t) => ({ ...t, minutes: 90 })) }));
    await a.sync();
    expect(await b.sync()).toEqual({ kind: 'conflicts' });
    expect(await b.on(() => b.engine.resolveSync(b.host, ['mine']))).toEqual({ kind: 'pushed' });
    await a.sync();
    expect([a.state.data.tasks[0]!.minutes, b.state.data.tasks[0]!.minutes]).toEqual([90, 90]);
  });

  it('a deletion travels; a record deleted here and changed there is asked about', async () => {
    const [a, b] = await pair(withTasks(task('t1', 'Алгебра'), task('t2', 'Физика')));
    a.edit((d) => ({ ...d, tasks: d.tasks.filter((t) => t.id !== 't1') }));
    await a.sync();
    expect(await b.sync()).toEqual({ kind: 'pulled' });
    expect(b.titles()).toEqual(['Физика']);
    a.edit((d) => ({ ...d, tasks: [] }));
    b.edit((d) => ({ ...d, tasks: d.tasks.map((t) => ({ ...t, status: 'done' as const, doneMinutes: 30 })) }));
    await a.sync();
    expect(await b.sync()).toEqual({ kind: 'conflicts' });
    expect(b.engine.syncStatus().conflicts[0]).toMatchObject({ kind: 'changed-here-deleted-there', id: 't2' });
    await b.on(() => b.engine.resolveSync(b.host, ['mine']));
    await a.sync();
    expect(a.state.data.tasks).toMatchObject([{ id: 't2', status: 'done' }]);
  });

  it('without a network changes wait on the device and go out when it is back', async () => {
    const [a, b] = await pair();
    online = false;
    a.edit((d) => ({ ...d, tasks: [...d.tasks, task('t2', 'Сделано в самолёте'), task('t3', 'И это тоже')] }));
    expect(await a.sync()).toEqual({ kind: 'failed', problem: 'offline' });
    expect(a.engine.syncStatus()).toMatchObject({ state: 'failed', problem: 'offline' });
    expect(a.titles()).toHaveLength(3);
    expect(await a.on(() => a.engine.countUnsent(a.state.data))).toBe(2);
    online = true;
    expect(await a.sync()).toEqual({ kind: 'pushed' });
    expect(a.engine.syncStatus()).toMatchObject({ state: 'idle', unsent: 0 });
    await b.sync();
    expect(b.titles()).toEqual(['Алгебра', 'И это тоже', 'Сделано в самолёте']);
  });

  it('when another device stores a state in the middle of a round, nothing is overwritten and nothing is lost', async () => {
    const [a, b] = await pair();
    a.edit((d) => ({ ...d, tasks: [...d.tasks, task('t2', 'С компьютера')] }));
    b.edit((d) => ({ ...d, tasks: [...d.tasks, task('t3', 'С телефона')] }));
    // The phone gets in just before the computer's upload reaches the server.
    beforePut = async () => {
      expect(await b.sync()).toEqual({ kind: 'pushed' });
      globalThis.indexedDB = a.idb;
    };
    expect(await a.sync()).toEqual({ kind: 'merged' });
    await b.sync();
    expect(a.titles()).toEqual(['Алгебра', 'С компьютера', 'С телефона']);
    expect(b.titles()).toEqual(a.titles());
  });

  it('an upload whose answer was lost is not stored twice', async () => {
    const [a] = await pair();
    a.edit((d) => ({ ...d, tasks: [...d.tasks, task('t2', 'Физика')] }));
    loseAnswer = true;
    expect(await a.sync()).toEqual({ kind: 'pushed' });
    expect(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM revisions').get()).toEqual({ n: 2 });
    expect(a.engine.syncStatus().rev).toBe(2);
  });

  it('an edit made while a round is under way is not lost', async () => {
    const [a, b] = await pair();
    b.edit((d) => ({ ...d, tasks: [...d.tasks, task('t3', 'С телефона')] }));
    await b.sync();
    let edited = false;
    const original = a.host.read;
    a.host.read = () => {
      const data = original();
      // The person adds a task right after the round has read the data.
      if (!edited) {
        edited = true;
        a.state.data = { ...data, tasks: [...data.tasks, task('t2', 'Добавлено во время синхронизации')] };
      }
      return data;
    };
    await a.sync();
    expect(a.titles()).toEqual(['Алгебра', 'Добавлено во время синхронизации', 'С телефона']);
    await b.sync();
    expect(b.titles()).toEqual(a.titles());
  });

  it('counts of the same day are added up and the further reading place wins, without a question', async () => {
    const start = { ...withTasks(task('t1', 'Алгебра')), kb: { ...emptyData().kb, reviewed: { '2027-01-04': 3 }, materials: [{ id: 'm', kind: 'paper' as const, title: 'Книга', author: '', category: '', tags: [], source: '', note: '', state: 'reading' as const, parts: 300, position: 10, size: 0, fileName: '', chars: 0, goalId: null, addedAt: '2027-01-01', openedAt: null, finishedAt: null }] } };
    const [a, b] = await pair(start);
    a.edit((d) => ({ ...d, kb: { ...d.kb, reviewed: { '2027-01-04': 8 }, materials: d.kb.materials.map((m) => ({ ...m, position: 40 })) } }));
    b.edit((d) => ({ ...d, kb: { ...d.kb, reviewed: { '2027-01-04': 5 }, materials: d.kb.materials.map((m) => ({ ...m, position: 25 })) } }));
    await a.sync();
    expect(await b.sync()).toEqual({ kind: 'merged' });
    await a.sync();
    for (const d of [a, b]) {
      expect(d.state.data.kb.reviewed).toEqual({ '2027-01-04': 10 });
      expect(d.state.data.kb.materials[0]!.position).toBe(40);
    }
  });

  it('records kept one a day are merged by their day', async () => {
    const [a, b] = await pair();
    const night = (date: string) => ({ date, bed: '22:30', wake: '06:30', quality: null, napMinutes: 0, note: '' });
    a.edit((d) => ({ ...d, life: { ...d.life, sleep: [night('2027-01-04')] } }));
    b.edit((d) => ({ ...d, life: { ...d.life, sleep: [night('2027-01-05')] } }));
    await a.sync();
    expect(await b.sync()).toEqual({ kind: 'merged' });
    await a.sync();
    for (const d of [a, b]) expect(d.state.data.life.sleep.map((s) => s.date).sort()).toEqual(['2027-01-04', '2027-01-05']);
  });

  it('choices that belong to one device stay on it: the assistant and the agreements to send data out', async () => {
    const [a, b] = await pair();
    const provider = { id: 'p', kind: 'openrouter' as const, name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'm', temperature: null, maxTokens: null, timeoutSec: 120, stream: true, consent: true };
    a.edit((d) => ({ ...d, ai: { ...d.ai, enabled: true, sensitiveConsent: true, providers: [provider], activeId: 'p' } }));
    await a.sync();
    await b.sync();
    expect(b.state.data.ai).toMatchObject({ enabled: false, sensitiveConsent: false, providers: [{ id: 'p', consent: false }] });
    expect(a.state.data.ai).toMatchObject({ enabled: true, sensitiveConsent: true, providers: [{ id: 'p', consent: true }] });
    for (const d of [a, b, a]) expect(await d.sync()).toEqual({ kind: 'idle' });
    expect(a.state.data.ai.enabled).toBe(true);
  });

  it('an earlier version can be looked at and brought back; the present records are kept as a copy first', async () => {
    const [a, b] = await pair();
    a.edit((d) => ({ ...d, tasks: [...d.tasks, task('t2', 'Лишнее')] }));
    await a.sync();
    a.edit((d) => ({ ...d, tasks: [] }));
    await a.sync();
    const versions = await a.on(() => a.engine.listVersions(a.host));
    expect(versions.map((v) => v.rev)).toEqual([3, 2, 1]);
    const first = await a.on(() => a.engine.readVersion(a.host, 1));
    expect(first.tasks.map((t) => t.title)).toEqual(['Алгебра']);
    // Looking changes nothing.
    expect(a.state.data.tasks).toEqual([]);
    expect(await a.on(() => a.engine.restoreState(a.host, first))).toEqual({ kind: 'pushed' });
    expect(a.titles()).toEqual(['Алгебра']);
    const copies = await a.on(() => a.engine.listSnapshots());
    expect(copies).toHaveLength(1);
    expect((await a.on(() => a.engine.readSnapshot(copies[0]!)))!.tasks).toEqual([]);
    await b.sync();
    expect(b.titles()).toEqual(['Алгебра']);
  });

  it('keeps a copy of this device\'s records before a merge changes them, and only the last few', async () => {
    const [a, b] = await pair();
    for (let n = 0; n < 7; n++) {
      a.edit((d) => ({ ...d, tasks: [...d.tasks, task(`n${n}`, `Задача ${n}`)] }));
      await a.sync();
      await b.sync();
      await new Promise((r) => setTimeout(r, 2));
    }
    const copies = await b.on(() => b.engine.listSnapshots());
    expect(copies).toHaveLength(b.engine.SNAPSHOTS_KEPT);
    expect((await b.on(() => b.engine.readSnapshot(copies[0]!)))!.tasks).toHaveLength(7);
  });

  it('a state written by a newer version of the app is left alone', async () => {
    const [a, b] = await pair();
    const { seal } = await import('./syncCrypto');
    const setup = (await a.on(() => a.engine.loadSync()))!;
    const bytes = await seal(JSON.stringify({ app: '2027go', kind: 'sync', formatVersion: 99, data: {} }), setup.key, setup.vaultId);
    await handleSync(new Request('https://app.example/api/sync/state', { method: 'PUT', headers: { 'X-Vault': setup.vaultId, Authorization: `Bearer ${setup.token}`, 'If-Match': '"1"', 'X-Change-Id': '00000000-0000-4000-8000-000000000001', 'X-Device': 'abcdef0123456789' }, body: bytes as BodyInit }), env);
    const before = b.state.data;
    expect(await b.sync()).toEqual({ kind: 'failed', problem: 'newer-app' });
    expect(b.state.data).toBe(before);
  });

  it('switching off leaves the records on the device and stops every request', async () => {
    const [a, b] = await pair();
    await b.on(() => b.engine.stopSync());
    requests.length = 0;
    b.edit((d) => ({ ...d, tasks: [...d.tasks, task('t5', 'Только здесь')] }));
    expect(await b.sync()).toEqual({ kind: 'off' });
    expect(requests).toEqual([]);
    expect(b.titles()).toEqual(['Алгебра', 'Только здесь']);
    await a.sync();
    expect(a.titles()).toEqual(['Алгебра']);
    // Deleting the vault removes everything from the server; the records stay on the device.
    expect(await a.on(() => a.engine.eraseRemote(a.host))).toBeNull();
    expect(env.DB.raw.prepare('SELECT (SELECT COUNT(*) FROM vaults) + (SELECT COUNT(*) FROM revisions) AS n').get()).toEqual({ n: 0 });
    expect(a.engine.syncStatus().state).toBe('off');
    expect(a.titles()).toEqual(['Алгебра']);
  });

  it('tiles moved on one device and a tile hidden on the other: both changes reach both devices', async () => {
    const [a, b] = await pair();
    await b.sync();
    const ids = a.state.data.settings.widgets.map((w) => w.id);
    // The computer moves the last tile to the top and synchronises first; the phone hides the second tile.
    a.edit((d) => ({ ...d, settings: { ...d.settings, widgets: [d.settings.widgets.at(-1)!, ...d.settings.widgets.slice(0, -1)] } }));
    b.edit((d) => ({ ...d, settings: { ...d.settings, widgets: d.settings.widgets.map((w, i) => (i === 1 ? { ...w, visible: false } : w)) } }));
    await a.sync();
    expect((await b.sync()).kind).toBe('merged');
    await a.sync();
    for (const d of [a, b]) {
      expect(d.state.data.settings.widgets.map((w) => w.id)).toEqual([ids.at(-1), ...ids.slice(0, -1)]);
      expect(d.state.data.settings.widgets.find((w) => w.id === ids[1])!.visible).toBe(false);
    }
  });

  it('two devices that both hold records meet for the first time: everything is kept, and what differs is asked about', async () => {
    const [a, b] = await pair(withTasks(task('t1', 'С компьютера')), withTasks(task('t2', 'С телефона')));
    expect(b.engine.syncStatus().state).toBe('idle');
    await a.sync();
    expect(a.titles()).toEqual(['С компьютера', 'С телефона']);
    expect(b.titles()).toEqual(a.titles());
  });
});

/** A small seeded random source, so that a failing run can be repeated exactly. */
function random(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('three devices changing records at the same time', () => {
  // Each device owns one field of every task, so no edit should ever need the person's decision:
  // the computer changes the length, the phone the title, the tablet the time of day.
  const FIELDS = ['minutes', 'title', 'time'] as const;
  const value = (field: (typeof FIELDS)[number], n: number) => (field === 'minutes' ? 15 + (n % 12) * 5 : field === 'title' ? `Задача ${n}` : `${String(6 + (n % 14)).padStart(2, '0')}:${n % 2 ? '30' : '00'}`);

  for (const seed of [1, 7, 42, 2027, 31337]) {
    it(`loses nothing, never asks without reason and ends with the same records everywhere (seed ${seed})`, async () => {
      const next = random(seed);
      const pick = <T,>(items: readonly T[]) => items[Math.floor(next() * items.length)]!;
      const [a, b] = await pair(withTasks(task('t0', 'Первая')));
      const c = await device();
      expect((await c.on(() => c.engine.joinSync(c.host, a.engine.syncStatus().vaultId, PASS, 'Планшет'))).kind).not.toBe('failed');
      const devices = [a, b, c];
      const added = new Set(['t0']);
      const expected = new Map<string, unknown>();
      let counter = 0;
      const results: string[] = [];

      for (let step = 0; step < 70; step++) {
        const who = Math.floor(next() * 3);
        const d = devices[who]!;
        const roll = next();
        if (roll < 0.3) {
          counter++;
          const id = `s${seed}-${counter}`;
          added.add(id);
          d.edit((data) => ({ ...data, tasks: [...data.tasks, task(id, `Новая ${counter}`)] }));
        } else if (roll < 0.6 && d.state.data.tasks.length > 0) {
          counter++;
          const field = FIELDS[who]!;
          const target = pick(d.state.data.tasks);
          const v = value(field, counter);
          expected.set(`${target.id}.${field}`, v);
          d.edit((data) => ({ ...data, tasks: data.tasks.map((t) => (t.id === target.id ? { ...t, [field]: v } : t)) }));
        } else {
          // A round under bad conditions: no network, a lost answer, or another device storing first.
          const trouble = next();
          if (trouble < 0.15) online = false;
          else if (trouble < 0.25) loseAnswer = true;
          else if (trouble < 0.4) {
            const other = devices[(who + 1 + Math.floor(next() * 2)) % 3]!;
            beforePut = async () => {
              await other.sync();
              globalThis.indexedDB = d.idb;
            };
          }
          const result = await d.sync();
          results.push(result.kind === 'failed' ? `failed:${result.problem}` : result.kind);
          online = true;
          loseAnswer = false;
          beforePut = null;
        }
      }

      // The network comes back for good and every device synchronises a few times.
      for (let round = 0; round < 3; round++) for (const d of devices) results.push((await d.sync()).kind);

      expect(results).not.toContain('conflicts');
      for (const d of devices) {
        expect(new Set(d.state.data.tasks.map((t) => t.id))).toEqual(added);
        expect(d.state.data.tasks).toHaveLength(added.size);
        for (const [key, v] of expected) {
          const [id, field] = key.split('.') as [string, (typeof FIELDS)[number]];
          expect(d.state.data.tasks.find((t) => t.id === id)![field]).toBe(v);
        }
        expect(await d.on(() => d.engine.countUnsent(d.state.data))).toBe(0);
        expect((await d.on(() => d.engine.listSnapshots())).length).toBeLessThanOrEqual(5);
      }
      const order = (data: AppData) => JSON.stringify({ ...a.engine.shared(data), tasks: [...data.tasks].sort((x, y) => x.id.localeCompare(y.id)) });
      expect(order(b.state.data)).toBe(order(a.state.data));
      expect(order(c.state.data)).toBe(order(a.state.data));
      // What the server holds, opened with the key, is the same state.
      const head = a.engine.syncStatus().rev;
      expect(order(await a.on(() => a.engine.readVersion(a.host, head)))).toBe(order(a.state.data));
    });
  }

  it('the same field changed on three devices: nothing is chosen for the person, and after the choices all agree', async () => {
    const [a, b] = await pair(withTasks(task('t1', 'Алгебра')));
    const c = await device();
    await c.on(() => c.engine.joinSync(c.host, a.engine.syncStatus().vaultId, PASS, 'Планшет'));
    a.edit((d) => ({ ...d, tasks: d.tasks.map((t) => ({ ...t, title: 'С компьютера' })) }));
    b.edit((d) => ({ ...d, tasks: d.tasks.map((t) => ({ ...t, title: 'С телефона' })) }));
    c.edit((d) => ({ ...d, tasks: d.tasks.map((t) => ({ ...t, title: 'С планшета' })) }));
    expect((await a.sync()).kind).toBe('pushed');
    expect((await b.sync()).kind).toBe('conflicts');
    expect((await c.sync()).kind).toBe('conflicts');
    // While the question is open, neither device's title is overwritten.
    expect([b.titles(), c.titles()]).toEqual([['С телефона'], ['С планшета']]);
    expect((await b.on(() => b.engine.resolveSync(b.host, ['mine']))).kind).toBe('pushed');
    // The tablet now meets the phone's title, not the computer's: it is asked again.
    expect((await c.sync()).kind).toBe('conflicts');
    expect(c.engine.syncStatus().conflicts[0]).toMatchObject({ id: 't1', fields: ['title'] });
    // Taking the other version with nothing new to send is a plain pull.
    expect((await c.on(() => c.engine.resolveSync(c.host, ['theirs']))).kind).toBe('pulled');
    await a.sync();
    expect([a.titles(), b.titles(), c.titles()]).toEqual([['С телефона'], ['С телефона'], ['С телефона']]);
  });
});

describe('restoring a copy on a device that synchronises', () => {
  it('records made after the copy are not deleted anywhere: both sides are kept and what differs is asked about', async () => {
    const [a, b] = await pair(withTasks(task('t1', 'Алгебра')));
    await b.sync();
    const copy = a.state.data; // the copy saved on the computer
    // Later the phone adds a task and changes the first one; the computer receives both.
    b.edit((d) => ({ ...d, tasks: [...d.tasks.map((t) => ({ ...t, minutes: 60 })), task('t2', 'Физика')] }));
    await b.sync();
    await a.sync();
    expect(a.titles()).toEqual(['Алгебра', 'Физика']);
    // Now the computer restores the old copy.
    await a.on(() => a.engine.afterRestore());
    a.edit(() => copy);
    expect((await a.sync()).kind).toBe('conflicts');
    // The task made after the copy is back; the changed one is a question, and nothing has gone to the server yet.
    expect(a.engine.syncStatus().conflicts).toMatchObject([{ path: 'tasks', id: 't1', fields: ['minutes'] }]);
    expect(a.titles()).toEqual(['Алгебра']);
    expect((await a.on(() => a.engine.resolveSync(a.host, ['mine']))).kind).toBe('merged');
    expect(a.titles()).toEqual(['Алгебра', 'Физика']);
    await b.sync();
    expect(b.titles()).toEqual(['Алгебра', 'Физика']);
    expect(b.state.data.tasks.find((t) => t.id === 't1')!.minutes).toBe(30);
  });

  it('a restore on a device that does not synchronise changes nothing in the settings', async () => {
    const lone = await device(withTasks(task('t1', 'Алгебра')));
    await lone.on(() => lone.engine.afterRestore());
    expect(lone.engine.syncStatus().state).toBe('off');
    expect(await lone.on(() => lone.engine.loadSync())).toBeNull();
  });
});

describe('reviews and analytics between devices', () => {
  const numbers = (n: number): ReviewSnapshot => ({ takenAt: '2027-01-10', sessions: n, sessionsDone: n, plannedMinutes: n * 30, doneMinutes: n * 25, moved: 0, released: 0, milestones: 0, projectMinutes: 0, mocks: 0, cards: 0, notes: 0, finished: 0, trainings: 0, trainingMinutes: 0, sleepNights: 0, sleepAverage: 0, restDays: 1, freeDays: 1 });
  const review = (extra: Partial<Review> = {}): Review => ({ id: 'w-2027-01-04', kind: 'week', start: '2027-01-04', good: 'Спокойная неделя', hard: '', next: '', savedAt: '2027-01-10', snapshot: numbers(3), ...extra });

  it('a saved review travels with its snapshot; words changed on one device and blocks moved on the other both survive', async () => {
    const [a, b] = await pair();
    a.edit((d) => ({ ...d, reviews: [review()] }));
    await a.sync();
    await b.sync();
    expect(b.state.data.reviews).toEqual([review()]);
    const ids = a.state.data.settings.analytics.map((w) => w.id);
    // The phone adds words to the review; the computer moves the sleep block up and hides the calendar.
    b.edit((d) => ({ ...d, reviews: d.reviews.map((r) => ({ ...r, next: 'Меньше задач в среду' })) }));
    a.edit((d) => {
      const sleep = d.settings.analytics.find((w) => w.id === 'sleep')!;
      const rest = d.settings.analytics.filter((w) => w.id !== 'sleep').map((w) => (w.id === 'calendar' ? { ...w, visible: false } : w));
      return { ...d, settings: { ...d.settings, analytics: [sleep, ...rest] } };
    });
    await a.sync();
    expect((await b.sync()).kind).toBe('merged');
    await a.sync();
    for (const d of [a, b]) {
      expect(d.state.data.reviews).toEqual([review({ next: 'Меньше задач в среду' })]);
      expect(d.state.data.settings.analytics.map((w) => w.id)).toEqual(['sleep', ...ids.filter((id) => id !== 'sleep')]);
      expect(d.state.data.settings.analytics.find((w) => w.id === 'calendar')!.visible).toBe(false);
    }
  });

  it('the same review saved again on two devices: the snapshot differs, so the person decides; nothing is averaged', async () => {
    const [a, b] = await pair();
    a.edit((d) => ({ ...d, reviews: [review()] }));
    await a.sync();
    await b.sync();
    a.edit((d) => ({ ...d, reviews: [review({ snapshot: numbers(4), savedAt: '2027-01-11' })] }));
    b.edit((d) => ({ ...d, reviews: [review({ snapshot: numbers(5), savedAt: '2027-01-12' })] }));
    await a.sync();
    expect((await b.sync()).kind).toBe('conflicts');
    expect(b.engine.syncStatus().conflicts[0]).toMatchObject({ path: 'reviews', id: 'w-2027-01-04' });
    expect(b.state.data.reviews[0]!.snapshot!.sessions).toBe(5);
    await b.on(() => b.engine.resolveSync(b.host, ['theirs']));
    expect(b.state.data.reviews[0]!.snapshot).toEqual(numbers(4));
  });

  it('a state written by the previous version of the app is brought up to date before merging, and nothing of the new fields is lost', () => {
    const mine: AppData = { ...emptyData(), onboarded: true, reviews: [review()], settings: { ...emptyData().settings, analytics: [...emptyData().settings.analytics].reverse() } };
    // What a device still on data version 14 writes: no snapshots, no analytics blocks.
    const old = (data: AppData) => {
      const copy = JSON.parse(JSON.stringify({ ...data, version: 14 }));
      delete copy.settings.analytics;
      for (const r of copy.reviews) delete r.snapshot;
      return copy;
    };
    const base = sanitize(old({ ...emptyData(), onboarded: true, reviews: [review({ snapshot: null })] }));
    const theirs = sanitize(old({ ...emptyData(), onboarded: true, reviews: [review({ snapshot: null })], tasks: [task('t1', 'С телефона')] }));
    expect(theirs.version).toBe(17);
    const merged = mergeData(base, mine, theirs);
    expect(merged.conflicts).toEqual([]);
    expect(merged.data.reviews).toEqual([review()]);
    expect(merged.data.settings.analytics).toEqual(mine.settings.analytics);
    expect(merged.data.tasks.map((t) => t.title)).toEqual(['С телефона']);
  });
});

describe('the tools between devices', () => {
  it('a diary entry travels encrypted; shopping items ticked on two devices are both kept', async () => {
    const [a, b] = await pair();
    a.edit((d) => ({ ...d, tools: { ...d.tools, diary: [{ id: 'j1', date: '2027-01-05', title: '', text: 'Только моё', updatedAt: '2027-01-05' }], shopping: [{ id: 's1', title: 'Базар', items: [{ id: 'i1', text: 'Яблоки', amount: '', done: false }, { id: 'i2', text: 'Хлеб', amount: '', done: false }] }] } }));
    await a.sync();
    await b.sync();
    expect(b.state.data.tools.diary.map((d) => d.text)).toEqual(['Только моё']);
    const stored = JSON.stringify(env.DB.raw.prepare('SELECT * FROM revisions').all());
    expect(stored).not.toContain('Только моё');
    const tick = (id: string) => (d: AppData) => ({ ...d, tools: { ...d.tools, shopping: d.tools.shopping.map((l) => ({ ...l, items: l.items.map((i) => (i.id === id ? { ...i, done: true } : i)) })) } });
    a.edit(tick('i1'));
    b.edit(tick('i2'));
    await a.sync();
    expect((await b.sync()).kind).toBe('merged');
    await a.sync();
    for (const d of [a, b]) expect(d.state.data.tools.shopping[0]!.items.map((i) => i.done)).toEqual([true, true]);
  });
});
