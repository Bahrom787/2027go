// @vitest-environment node
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { files } from './db';

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('files beside the data', () => {
  it('are kept as plain bytes where the browser refuses a Blob, and come back as the same file', async () => {
    const put = IDBObjectStore.prototype.put;
    const refused = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
      if (value instanceof Blob) throw new DOMException('Error preparing Blob/File data to be stored in object store', 'UnknownError');
      return put.call(this, value, key);
    });
    expect(await files.put('syncsnap:1', new Blob(['{"цель":1}'], { type: 'application/json' }))).toBe(true);
    expect(refused).toHaveBeenCalledTimes(2);
    expect(await files.keys('syncsnap:')).toEqual(['syncsnap:1']);
    const back = (await files.get('syncsnap:1'))!;
    expect(back).toBeInstanceOf(Blob);
    expect(back.type).toBe('application/json');
    expect(await back.text()).toBe('{"цель":1}');
  });

  it('says so when the browser keeps neither', async () => {
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('no room', 'QuotaExceededError');
    });
    expect(await files.put('a', new Blob(['x']))).toBe(false);
    expect(await files.get('a')).toBeUndefined();
  });
});
