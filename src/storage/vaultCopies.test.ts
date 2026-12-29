// @vitest-environment node
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { dataWith } from '../domain/testkit';
import type { AppData } from '../domain/types';
import { parseMarks, protectedOf } from '../domain/vault';
import { enableAuto, readAuto, runAuto } from './autobackup';
import { decryptFile } from './crypto';
import { files, LEGACY_BACKUP_KEY, readSnapshot, writeSnapshot } from './db';
import { importData, sanitize } from './storage';
import { createVault, openText } from './vault';
import { sealStoredCopies } from './vaultCopies';

const FAST = 1000;
const AUTO_PASSWORD = 'пароль автокопий 2027';
const SECRETS = ['Личное', 'Трудный день', 'экзамен', 'маме', 'устал', 'Письмо', 'тайна'];
let store: Map<string, string>;

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  store = new Map();
  (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
});

function withPrivate(): AppData {
  const data = dataWith([]);
  return {
    ...data,
    tools: { ...data.tools, diary: [{ id: 'd1', date: '2027-02-01', title: 'Трудный день', text: 'Личное', updatedAt: '2027-02-01' }], capsules: [{ id: 'c1', writtenAt: '2027-01-02', openOn: '2027-12-31', title: 'Себе', text: 'Письмо', openedAt: null }] },
    life: { ...data.life, journal: [{ id: 'j1', date: '2027-02-01', mood: 3, energy: 2, stress: 'экзамен', good: '', gratitude: 'маме', text: 'устал' }], notes: [{ id: 'n1', title: 'Заметка', text: 'тайна', updatedAt: '2027-02-01' }] },
  };
}
const plainIn = (text: string) => SECRETS.filter((word) => text.includes(word));

describe('turning on the protection re-encrypts the copies kept on the device', () => {
  it('reaches the copy before an update, the copies before a sync merge, the daily copies and the old browser store', async () => {
    const data = withPrivate();
    // Copies as they exist before the protection: a version-16 copy kept before an update, a merge snapshot,
    // today's automatic copy and the record kept from before IndexedDB.
    const old = { ...JSON.parse(JSON.stringify(data)), version: 16 } as Record<string, unknown>;
    delete old.vault;
    await writeSnapshot({ version: 16, savedAt: '2027-01-01T00:00:00.000Z', text: JSON.stringify(old) });
    await files.put('syncsnap:2027-01-02T00:00:00.000Z', new Blob([JSON.stringify(data)], { type: 'application/json' }));
    await enableAuto(AUTO_PASSWORD, FAST);
    expect(await runAuto(data, '2027-01-03')).toBe('saved');
    store.set(LEGACY_BACKUP_KEY, JSON.stringify(data));

    const { vault, key } = await createVault('пароль защиты 2027', 15, FAST);
    const report = await sealStoredCopies(key, vault);
    expect(report).toEqual({ sealed: 4, unopened: 0 });

    const snapshot = (await readSnapshot())!;
    expect(snapshot.version).toBe(16);
    expect(plainIn(snapshot.text)).toEqual([]);
    expect(snapshot.text).not.toContain('"mood":3');
    const merged = await (await files.get('syncsnap:2027-01-02T00:00:00.000Z'))!.text();
    expect(plainIn(merged)).toEqual([]);
    expect(plainIn(store.get(LEGACY_BACKUP_KEY)!)).toEqual([]);
    const autoText = await (await decryptFile((await readAuto('2027-01-03'))!, AUTO_PASSWORD)).text();
    expect(plainIn(autoText)).toEqual([]);

    // Every copy restores with the protection on, and the same password opens the texts word for word.
    for (const restored of [importData(autoText), sanitize(JSON.parse(snapshot.text)), sanitize(JSON.parse(merged))]) {
      expect(restored.vault).toEqual(vault);
      expect(await openText(key, restored.tools.diary[0]!.text)).toBe('Личное');
      expect(await openText(key, restored.life.journal[0]!.gratitude)).toBe('маме');
      // The marks are encrypted in copies as well, and open with the same password.
      expect(restored.life.journal[0]!.mood).toBeNull();
      expect(parseMarks(await openText(key, restored.life.journal[0]!.marks!), 'j1')).toEqual({ mood: 3, energy: 2 });
      expect(restored.life.notes[0]!.title).toBe('Заметка');
    }
    // Running again finds nothing more to encrypt.
    expect(await sealStoredCopies(key, vault)).toEqual({ sealed: 0, unopened: 0 });
  });

  it('reports daily copies made with an earlier password of automatic copies instead of guessing', async () => {
    await enableAuto(AUTO_PASSWORD, FAST);
    await runAuto(withPrivate(), '2027-01-03');
    await enableAuto('другой пароль 2027', FAST);
    const { vault, key } = await createVault('пароль защиты 2027', 15, FAST);
    expect(await sealStoredCopies(key, vault)).toEqual({ sealed: 0, unopened: 1 });
  });

  it('leaves copies without private texts exactly as they were', async () => {
    const empty = dataWith([]);
    await files.put('syncsnap:2027-01-02T00:00:00.000Z', new Blob([JSON.stringify(empty)]));
    const { vault, key } = await createVault('пароль защиты 2027', 15, FAST);
    expect(await sealStoredCopies(key, vault)).toEqual({ sealed: 0, unopened: 0 });
    expect(JSON.parse(await (await files.get('syncsnap:2027-01-02T00:00:00.000Z'))!.text()).vault).toBeNull();
    expect(protectedOf(empty).diary).toEqual([]);
  });
});
