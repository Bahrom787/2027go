import type { AppData } from '../domain/types';
import { DATA_VERSION, type LoadResult, parseStored, STORAGE_KEY, storedVersion } from './storage';

const DB_NAME = '2027go';
const STORE = 'kv';
const FILES = 'files';
const RECORD = 'data';
/** Where the pre-IndexedDB copy is kept after a successful move, as a safety net. */
export const LEGACY_BACKUP_KEY = `${STORAGE_KEY}:before-indexeddb`;
const UNREADABLE_KEY = `${STORAGE_KEY}:unreadable`;
/**
 * The last change when IndexedDB refused it (no room, a blocked database). It is newer than the record in
 * IndexedDB for as long as it exists: the next successful save removes it. A key of its own, because the record
 * from before IndexedDB under STORAGE_KEY is older, not newer.
 */
export const FALLBACK_KEY = `${STORAGE_KEY}:unsaved`;
/** The data exactly as it was stored before the last update of the app changed its format. */
const SNAPSHOT = 'before-update';
/** Stored text that could not be read, set aside untouched. */
const UNREADABLE = 'unreadable';

export interface Snapshot {
  version: number;
  savedAt: string;
  text: string;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 2);
    // Each step only adds what is missing, so an upgrade never touches stored data.
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      if (!db.objectStoreNames.contains(FILES)) db.createObjectStore(FILES);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('blocked'));
  });
}

function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>, name: string = STORE): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(name, mode);
        const request = work(tx.objectStore(name));
        tx.oncomplete = () => {
          db.close();
          resolve(request.result);
        };
        tx.onabort = tx.onerror = () => {
          db.close();
          reject(tx.error);
        };
      }),
  );
}

const legacy = {
  get: () => {
    try {
      return localStorage.getItem(STORAGE_KEY);
    } catch {
      return null;
    }
  },
  set: (key: string, value: string) => {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  },
  remove: (key: string) => {
    try {
      localStorage.removeItem(key);
    } catch {
      // Nothing to remove when the old store is closed.
    }
  },
  fallback: () => {
    try {
      return localStorage.getItem(FALLBACK_KEY);
    } catch {
      return null;
    }
  },
};

/**
 * Loads the data from IndexedDB. On the first run after the move from localStorage the old
 * record is read, upgraded and written to IndexedDB; only after that write succeeds is the old
 * record renamed, so an interrupted move loses nothing and simply repeats next time.
 */
export async function readStored(): Promise<LoadResult> {
  const fallback = legacy.fallback();
  if (fallback !== null) {
    const result = parseStored(fallback);
    if (result.newer) return { data: result.data, recovered: false, newer: true };
    if (result.unreadable === null) {
      await keepBeforeUpgrade(fallback);
      // Back into IndexedDB; if it still refuses, the change stays where it is and is read again next time.
      await writeStored(result.data);
      return { data: result.data, recovered: result.recovered };
    }
    // A damaged fallback is set aside, and the record in IndexedDB is used.
    legacy.set(UNREADABLE_KEY, fallback);
    legacy.remove(FALLBACK_KEY);
  }
  let text: string | null;
  try {
    text = (await run<string | undefined>('readonly', (store) => store.get(RECORD))) ?? null;
  } catch {
    // IndexedDB is unavailable (some private modes): keep working on localStorage.
    const result = parseStored(legacy.get());
    return { data: result.data, recovered: result.recovered, ...(result.newer ? { newer: true } : {}) };
  }
  if (text === null) {
    const old = legacy.get();
    if (old !== null) {
      const result = parseStored(old);
      if (result.newer) return { data: result.data, recovered: false, newer: true };
      if (result.unreadable !== null) legacy.set(UNREADABLE_KEY, result.unreadable);
      else if (await writeStored(result.data)) {
        legacy.set(LEGACY_BACKUP_KEY, old);
        localStorage.removeItem(STORAGE_KEY);
      }
      return { data: result.data, recovered: result.recovered };
    }
  }
  const result = parseStored(text);
  if (result.newer) return { data: result.data, recovered: false, newer: true };
  if (result.unreadable !== null) {
    // Kept in both places: the old spot is small and may refuse a large record.
    legacy.set(UNREADABLE_KEY, result.unreadable);
    await run('readwrite', (store) => store.put(result.unreadable, UNREADABLE)).catch(() => undefined);
  }
  if (text !== null && result.unreadable === null) await keepBeforeUpgrade(text);
  return { data: result.data, recovered: result.recovered };
}

/**
 * When an update of the app is about to rewrite the data in a new format, the old text is kept as it was,
 * so that a mistake in the upgrade can be undone by hand. One such copy is kept: the latest.
 */
async function keepBeforeUpgrade(text: string): Promise<void> {
  const version = storedVersion(text);
  if (version === null || version >= DATA_VERSION) return;
  const snapshot: Snapshot = { version, savedAt: new Date().toISOString(), text };
  await run('readwrite', (store) => store.put(snapshot, SNAPSHOT)).catch(() => undefined);
}

/** Replaces the text of the copy made before the last update (the protection re-encrypts private texts in it). */
export const writeSnapshot = (snapshot: Snapshot) => run('readwrite', (store) => store.put(snapshot, SNAPSHOT)).then(() => true, () => false);

/** Copies kept in the browser's small old store: the record from before IndexedDB and a record that could not be read. */
export const LEGACY_COPIES = [LEGACY_BACKUP_KEY, UNREADABLE_KEY, FALLBACK_KEY, STORAGE_KEY] as const;
export const legacyCopy = {
  get: (key: string) => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set: (key: string, value: string) => legacy.set(key, value),
};

/** The copy of the data made before the last update that changed its format, if there was one. */
export const readSnapshot = () => run<Snapshot | undefined>('readonly', (store) => store.get(SNAPSHOT)).then((s) => (s && typeof s.text === 'string' && typeof s.version === 'number' ? s : null), () => null);

let saving: Promise<unknown> = Promise.resolve();

/** Remembers a save that is under way, so that switching to a new version can wait for it. */
export function trackSave(save: Promise<unknown>): void {
  saving = save.catch(() => undefined);
}

/**
 * Resolves once every save started so far has landed, or after `limit` ms at most. Switching to a new
 * version reloads the page, and a reload in the middle of a write would lose the last change.
 */
export function whenSaved(limit = 5000): Promise<void> {
  return Promise.race([saving.then(() => undefined), new Promise<void>((resolve) => setTimeout(resolve, limit))]);
}

/** Returns false when the data could not be stored anywhere. */
export async function writeStored(data: AppData): Promise<boolean> {
  const text = JSON.stringify(data);
  try {
    await run('readwrite', (store) => store.put(text, RECORD));
    legacy.remove(FALLBACK_KEY);
    return true;
  } catch {
    return legacy.set(FALLBACK_KEY, text);
  }
}

/**
 * Small records that belong to this device only and never travel in a backup file:
 * the GitHub access token, the last answers of GitHub, the day of the last backup.
 */
export const local = {
  get: <T,>(key: string): Promise<T | undefined> => run<T | undefined>('readonly', (store) => store.get(`local:${key}`)).catch(() => undefined),
  set: (key: string, value: unknown) => run('readwrite', (store) => store.put(value, `local:${key}`)).then(() => true, () => false),
  remove: (key: string) => run('readwrite', (store) => store.delete(`local:${key}`)).then(() => true, () => false),
};

/** A file as plain bytes: how it is kept where the browser refuses to put a Blob into IndexedDB. */
interface PlainFile {
  type: string;
  /** Not called `bytes`: a Blob has a method of that name. */
  plain: ArrayBuffer;
}

/** Files live beside the data, keyed by id: task attachments (not part of backup files) and added Quran texts (which are). */
export const files = {
  put: async (id: string, file: Blob): Promise<boolean> => {
    try {
      await run('readwrite', (store) => store.put(file, id), FILES);
      return true;
    } catch {
      // Safari's engine can refuse a Blob (a private window does) and take the same bytes. Without this the copy
      // kept before a merge would be missing there without a word.
      try {
        const plain: PlainFile = { type: file.type, plain: await file.arrayBuffer() };
        await run('readwrite', (store) => store.put(plain, id), FILES);
        return true;
      } catch {
        return false;
      }
    }
  },
  get: async (id: string): Promise<Blob | undefined> => {
    const kept = await run<Blob | PlainFile | undefined>('readonly', (store) => store.get(id), FILES).catch(() => undefined);
    return kept && 'plain' in kept ? new Blob([kept.plain], { type: kept.type }) : kept;
  },
  remove: (id: string) => run('readwrite', (store) => store.delete(id), FILES).then(() => true, () => false),
  clear: () => run('readwrite', (store) => store.clear(), FILES).then(() => true, () => false),
  /** Ids of the stored files that start with the prefix. */
  keys: (prefix: string) => run<IDBValidKey[]>('readonly', (store) => store.getAllKeys(IDBKeyRange.bound(prefix, `${prefix}\uffff`)), FILES).then((keys) => keys.filter((k): k is string => typeof k === 'string'), () => [] as string[]),
};
