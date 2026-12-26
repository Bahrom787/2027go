// @vitest-environment node
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { emptyData, TASK_EXTRAS } from '../domain/defaults';
import type { AppData } from '../domain/types';
import { AUTO_KEEP, autoName, clearAuto, disableAuto, enableAuto, listAuto, loadAuto, readAuto, runAuto, saveToFolder } from './autobackup';
import { decryptFile, isEncrypted } from './crypto';
import { local } from './db';
import { importData } from './storage';

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  (globalThis as { localStorage?: unknown }).localStorage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
});

const PASSWORD = 'длинный пароль 2027';
// The real count makes every test wait; the format is the same with a small one.
const FAST = 1000;

function sample(title = 'Реферат'): AppData {
  return { ...emptyData(), onboarded: true, tasks: [{ ...TASK_EXTRAS, id: 't1', goalId: null, title, date: '2027-01-04', minutes: 30, slot: 'day', time: null, status: 'planned', doneMinutes: null, origin: 'manual', locked: false, patternDate: null }] };
}

/** Stands in for a folder of the computer the person chose. */
function folder(permission: 'granted' | 'prompt' | 'denied' = 'granted') {
  const stored = new Map<string, Blob>();
  const handle = {
    name: 'Копии',
    queryPermission: async () => permission,
    requestPermission: async () => permission,
    getFileHandle: async (name: string) => ({ createWritable: async () => ({ write: async (data: Blob) => void stored.set(name, data), close: async () => undefined }) }),
    removeEntry: async (name: string) => void stored.delete(name),
    keys: async function* () {
      yield* [...stored.keys()];
    },
  };
  return { handle, stored };
}

describe('automatic encrypted backups', () => {
  it('does nothing until the person switches them on', async () => {
    expect(await runAuto(sample(), '2027-01-04')).toBe('off');
    expect(await listAuto()).toEqual([]);
  });

  it('makes one sealed copy a day that opens with the password and holds the records', async () => {
    await enableAuto(PASSWORD, FAST);
    expect(await runAuto(sample(), '2027-01-04', new Date('2027-01-04T05:00:00Z'))).toBe('saved');
    expect(await runAuto(sample('Позже в тот же день'), '2027-01-04')).toBe('fresh');
    expect(await listAuto()).toEqual(['2027-01-04']);
    const copy = (await readAuto('2027-01-04'))!;
    expect(await isEncrypted(copy)).toBe(true);
    expect(await copy.text()).not.toContain('Реферат');
    await expect(decryptFile(copy, 'не тот пароль')).rejects.toThrow('wrong-password');
    const opened = importData(await (await decryptFile(copy, PASSWORD)).text());
    expect(opened.tasks.map((t) => t.title)).toEqual(['Реферат']);
  });

  it('keeps the key in a form that cannot be read out, and never the password', async () => {
    await enableAuto(PASSWORD, FAST);
    const setup = (await loadAuto())!;
    expect(setup.key.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('raw', setup.key)).rejects.toThrow();
    const stored = await local.get<Record<string, unknown>>('auto-backup');
    expect(Object.keys(stored!).sort()).toEqual(['folder', 'iterations', 'key', 'lastDay', 'salt']);
    expect(Object.values(stored!).some((v) => typeof v === 'string' && v.includes('пароль'))).toBe(false);
  });

  it('keeps the newest copies and lets go of the oldest', async () => {
    await enableAuto(PASSWORD, FAST);
    for (let day = 1; day <= AUTO_KEEP + 3; day++) expect(await runAuto(sample(), `2027-01-${String(day).padStart(2, '0')}`)).toBe('saved');
    const days = await listAuto();
    expect(days).toHaveLength(AUTO_KEEP);
    expect(days[0]).toBe('2027-01-10');
    expect(days.at(-1)).toBe('2027-01-04');
  });

  it('writes into the chosen folder and removes only its own oldest copies there', async () => {
    const { handle, stored } = folder();
    stored.set('Диплом.docx', new Blob(['не трогать']));
    stored.set('2027-auto-2026-12-01.2027go.bak', new Blob(['чужое имя']));
    for (let day = 1; day <= AUTO_KEEP + 2; day++) expect(await saveToFolder(handle, `2027-02-${String(day).padStart(2, '0')}`, new Blob([`копия ${day}`]))).toBe(true);
    const names = [...stored.keys()].sort();
    expect(names.filter((n) => n.startsWith('2027-auto-2027-02'))).toHaveLength(AUTO_KEEP);
    expect(names).toContain('Диплом.docx');
    expect(names).toContain('2027-auto-2026-12-01.2027go.bak');
    expect(names).not.toContain(autoName('2027-02-01'));
    expect(await stored.get(autoName('2027-02-09'))!.text()).toBe('копия 9');
  });

  it('does not write when the browser wants the folder confirmed again', async () => {
    for (const state of ['prompt', 'denied'] as const) {
      const { handle, stored } = folder(state);
      expect(await saveToFolder(handle, '2027-03-01', new Blob(['x']))).toBe(false);
      expect(stored.size).toBe(0);
    }
  });

  it('has nothing to copy on an untouched device, and stops when switched off', async () => {
    await enableAuto(PASSWORD, FAST);
    expect(await runAuto(emptyData(), '2027-01-04')).toBe('nothing');
    expect(await runAuto(sample(), '2027-01-04')).toBe('saved');
    await disableAuto();
    expect(await runAuto(sample(), '2027-01-05')).toBe('off');
    // Copies made earlier stay until the person removes them.
    expect(await listAuto()).toEqual(['2027-01-04']);
    await clearAuto();
    expect(await listAuto()).toEqual([]);
  });
});
