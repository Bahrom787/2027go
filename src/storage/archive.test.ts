// @vitest-environment node
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { emptyData, TASK_EXTRAS } from '../domain/defaults';
import type { AppData, KbMaterial } from '../domain/types';
import { buildFullBackup, fileRefs, openBackup, restoreFiles } from './archive';
import { encryptFile } from './crypto';
import { files, readSnapshot, readStored, writeStored } from './db';
import { DATA_VERSION, exportData, parseStored } from './storage';
import { entryText, readZip, writeZip } from './zip';

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  // The storage falls back to localStorage when IndexedDB is missing; in this environment there is neither need nor a localStorage.
  (globalThis as { localStorage?: unknown }).localStorage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
});

const material = (extra: Partial<KbMaterial> = {}): KbMaterial => ({ id: 'm1', kind: 'txt', title: 'Книга', author: '', category: '', tags: [], source: '', note: '', state: 'reading', parts: 1, position: 0, size: 6, fileName: 'a.txt', chars: 6, goalId: null, addedAt: '2027-01-04', openedAt: null, finishedAt: null, ...extra });

function sample(): AppData {
  const data = emptyData();
  return {
    ...data,
    tasks: [{ ...TASK_EXTRAS, id: 't1', goalId: null, projectId: null, title: 'Реферат', date: '2027-01-04', minutes: 30, slot: 'day', time: null, status: 'planned', doneMinutes: null, origin: 'manual', locked: false, patternDate: null, attachments: [{ id: 'att-1', name: 'план.txt', size: 4, type: 'text/plain' }] } as AppData['tasks'][number]],
    kb: { ...data.kb, materials: [material(), material({ id: 'paper', kind: 'paper', size: 0, fileName: '' })] },
  };
}

async function fill() {
  await files.put('att-1', new Blob(['план'], { type: 'text/plain' }));
  await files.put('kb:m1', new Blob(['Привет'], { type: 'text/plain' }));
  await files.put('kbtext:m1', new Blob([JSON.stringify([{ title: 'Глава', blocks: [{ t: 'p', text: 'Привет' }] }])], { type: 'application/json' }));
}

describe('full backup', () => {
  it('lists the files the records point to, and none for a paper book', () => {
    expect([...fileRefs(sample()).keys()].sort()).toEqual(['att-1', 'kb:m1', 'kbtext:m1']);
  });

  it('carries records and files, and puts them back on an empty device', async () => {
    const data = sample();
    await fill();
    const { blob, count, missing } = await buildFullBackup(data, new Date('2027-01-04T10:00:00Z'));
    expect([count, missing]).toEqual([3, 0]);
    // The archive is an ordinary ZIP whose first file is a plain backup of the records.
    const entries = await readZip(blob);
    expect(entries.map((e) => e.name)).toEqual(['backup.json', 'files.json', 'files/0001', 'files/0002', 'files/0003']);
    expect(JSON.parse(await entryText(blob, entries[0]!))).toMatchObject({ app: '2027go', formatVersion: DATA_VERSION });

    globalThis.indexedDB = new IDBFactory();
    const opened = await openBackup(blob);
    expect(opened.full).toBe(true);
    expect(opened.data).toEqual(data);
    expect(opened.files.map((f) => f.id).sort()).toEqual(['att-1', 'kb:m1', 'kbtext:m1']);
    expect(await restoreFiles(opened.data, opened.files, emptyData())).toEqual({ restored: 3, refused: 0 });
    expect(await (await files.get('att-1'))!.text()).toBe('план');
    expect((await files.get('att-1'))!.type).toBe('text/plain');
    expect(await (await files.get('kb:m1'))!.text()).toBe('Привет');
    expect(JSON.parse(await (await files.get('kbtext:m1'))!.text())).toEqual([{ title: 'Глава', blocks: [{ t: 'p', text: 'Привет' }] }]);
  });

  it('says how many files the device no longer has', async () => {
    await files.put('att-1', new Blob(['план']));
    expect(await buildFullBackup(sample())).toMatchObject({ count: 1, missing: 2 });
  });

  it('opens a backup of records alone and keeps the files already on the device', async () => {
    const data = sample();
    await fill();
    const opened = await openBackup(new Blob([exportData(data)]));
    expect(opened).toMatchObject({ full: false, files: [] });
    expect(await restoreFiles(opened.data, opened.files, data)).toEqual({ restored: 0, refused: 0 });
    expect(await files.get('kb:m1')).toBeDefined();
  });

  it('removes files that the restored records no longer point to', async () => {
    await fill();
    await restoreFiles(emptyData(), [], sample());
    expect(await files.get('att-1')).toBeUndefined();
    expect(await files.get('kb:m1')).toBeUndefined();
    expect(await files.get('kbtext:m1')).toBeUndefined();
  });

  it('takes from an archive only what the records point to, and drops text of a wrong shape', async () => {
    const data = sample();
    const index = { app: '2027go', kind: 'files', items: [
      { id: 'att-1', path: 'files/0001', type: 'text/html<script>' },
      { id: 'stranger', path: 'files/0002', type: 'text/plain' },
      { id: 'kbtext:m1', path: 'files/0003', type: 'application/json' },
      { id: 'att-1', path: 'files/0002', type: 'text/plain' },
      { id: 'kb:m1', path: '../../etc/passwd', type: 'text/plain' },
    ] };
    const blob = await writeZip([
      { name: 'backup.json', data: new Blob([exportData(data)]) },
      { name: 'files.json', data: new Blob([JSON.stringify(index)]) },
      { name: 'files/0001', data: new Blob(['план']) },
      { name: 'files/0002', data: new Blob(['чужое']) },
      { name: 'files/0003', data: new Blob([JSON.stringify([{ title: 7, blocks: [{ t: 'script', text: 'x' }, { t: 'p', text: 'ok' }] }, 'junk'])]) },
    ]);
    const opened = await openBackup(blob);
    expect(opened.files.map((f) => [f.id, f.type])).toEqual([['att-1', 'application/octet-stream'], ['kbtext:m1', 'application/json']]);
    await restoreFiles(opened.data, opened.files, emptyData());
    expect(await files.get('stranger')).toBeUndefined();
    expect(JSON.parse(await (await files.get('kbtext:m1'))!.text())).toEqual([{ title: '', blocks: [{ t: 'p', text: 'ok' }] }]);
  });

  it('opens a sealed backup only with its password', async () => {
    const data = sample();
    await fill();
    const { blob } = await buildFullBackup(data);
    const sealed = await encryptFile(blob, 'correct horse battery', 1000);
    await expect(openBackup(sealed)).rejects.toThrow('need-password');
    await expect(openBackup(sealed, 'something else')).rejects.toThrow('wrong-password');
    expect((await openBackup(sealed, 'correct horse battery')).data).toEqual(data);
    const records = await encryptFile(new Blob([exportData(data)]), 'correct horse battery', 1000);
    expect(await openBackup(records, 'correct horse battery')).toMatchObject({ full: false });
  });

  it('refuses what is not a backup and a backup of a newer version, changing nothing', async () => {
    await expect(openBackup(new Blob(['hello']))).rejects.toThrow('not-a-backup');
    await expect(openBackup(new Blob(['{"app":"other"}']))).rejects.toThrow('not-a-backup');
    await expect(openBackup(await writeZip([{ name: 'readme.txt', data: new Blob(['x']) }]))).rejects.toThrow('not-a-backup');
    const newer = JSON.stringify({ app: '2027go', formatVersion: DATA_VERSION + 1, data: { ...emptyData(), version: DATA_VERSION + 1 } });
    await expect(openBackup(new Blob([newer]))).rejects.toThrow('unsupported-data');
  });
});

describe('data across updates of the app', () => {
  const raw = (text: string) =>
    new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('2027go', 2);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('kv');
        request.result.createObjectStore('files');
      };
      request.onsuccess = () => {
        const tx = request.result.transaction('kv', 'readwrite');
        tx.objectStore('kv').put(text, 'data');
        tx.oncomplete = () => {
          request.result.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
      request.onerror = () => reject(request.error);
    });

  it('keeps the data as it was before an update changes its format', async () => {
    const old = JSON.stringify({ ...sample(), version: 12, kb: undefined });
    await raw(old);
    const loaded = await readStored();
    expect(loaded.data.version).toBe(DATA_VERSION);
    expect(loaded.data.tasks).toHaveLength(1);
    const snapshot = await readSnapshot();
    expect(snapshot).toMatchObject({ version: 12, text: old });
    // The kept copy reads as a backup of the old version.
    expect((await openBackup(new Blob([`{"app":"2027go","formatVersion":12,"data":${snapshot!.text}}`]))).data.tasks).toHaveLength(1);
  });

  it('makes no such copy when the format did not change', async () => {
    await writeStored(sample());
    await readStored();
    expect(await readSnapshot()).toBeNull();
  });

  it('does not open, and reports, data written by a newer version of the app', async () => {
    const future = JSON.stringify({ ...sample(), version: DATA_VERSION + 1, somethingNew: [1, 2, 3] });
    expect(parseStored(future)).toMatchObject({ newer: true, recovered: false, unreadable: null });
    await raw(future);
    expect(await readStored()).toMatchObject({ newer: true, recovered: false });
    expect(await readSnapshot()).toBeNull();
  });
});
