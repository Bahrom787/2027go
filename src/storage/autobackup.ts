import type { AppData } from '../domain/types';
import { deriveKey, encryptWithKey, newSalt, PBKDF2_ITERATIONS } from './crypto';
import { files, local } from './db';
import { exportData } from './storage';
import { collectTexts } from './texts';

/**
 * Automatic encrypted backups. Once a day, when the app is open, the records are sealed with the person's
 * password and kept: always inside the browser, and also in a folder of the computer when the browser can
 * write to one and the person chose it. A copy inside the browser guards against a bad edit or a failed
 * update; only a copy in a folder (ideally one that a cloud drive mirrors) guards against losing the device.
 *
 * The password itself is not stored. What is stored is the key made from it, in a form the browser will
 * use but will not reveal, together with the salt that lets the same password open the copies later.
 */

const RECORD = 'auto-backup';
const PREFIX = 'auto:';
export const AUTO_KEEP = 7;
const NAME = /^2027-auto-(\d{4}-\d{2}-\d{2})\.2027go$/;

/** The small part of the File System Access API that is used here; absent from most browsers on phones. */
export interface FolderHandle {
  name: string;
  queryPermission(options: { mode: 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission(options: { mode: 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>;
  getFileHandle(name: string, options: { create: boolean }): Promise<{ createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void> }> }>;
  removeEntry(name: string): Promise<void>;
  keys(): AsyncIterable<string>;
}

export interface AutoSetup {
  key: CryptoKey;
  salt: Uint8Array;
  iterations: number;
  folder: FolderHandle | null;
  /** The day of the last automatic copy, in the person's time zone. */
  lastDay: string | null;
}

export const canPickFolder = () => typeof window !== 'undefined' && typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';

export async function loadAuto(): Promise<AutoSetup | null> {
  const stored = await local.get<Partial<AutoSetup>>(RECORD);
  if (!stored?.key || !(stored.salt instanceof Uint8Array) || typeof stored.iterations !== 'number') return null;
  return { key: stored.key, salt: stored.salt, iterations: stored.iterations, folder: stored.folder ?? null, lastDay: typeof stored.lastDay === 'string' ? stored.lastDay : null };
}

/** Switches automatic copies on with this password. Copies made earlier with another password keep that one. */
export async function enableAuto(password: string, iterations: number = PBKDF2_ITERATIONS): Promise<boolean> {
  const salt = newSalt();
  const previous = await loadAuto();
  return local.set(RECORD, { key: await deriveKey(password, salt, iterations), salt, iterations, folder: previous?.folder ?? null, lastDay: null } satisfies AutoSetup);
}

export const disableAuto = () => local.remove(RECORD);

export async function setFolder(folder: FolderHandle | null): Promise<boolean> {
  const setup = await loadAuto();
  return setup ? local.set(RECORD, { ...setup, folder, lastDay: null }) : false;
}

/** Asks the person for a folder. Resolves false when they closed the dialog or the browser has none. */
export async function pickFolder(): Promise<boolean> {
  if (!canPickFolder()) return false;
  try {
    const handle = await (window as unknown as { showDirectoryPicker(options: object): Promise<FolderHandle> }).showDirectoryPicker({ id: 'backups-2027', mode: 'readwrite' });
    return setFolder(handle);
  } catch {
    return false;
  }
}

export type FolderState = 'none' | 'granted' | 'ask' | 'denied';
export async function folderState(setup: AutoSetup | null): Promise<FolderState> {
  if (!setup?.folder) return 'none';
  try {
    const state = await setup.folder.queryPermission({ mode: 'readwrite' });
    return state === 'granted' ? 'granted' : state === 'prompt' ? 'ask' : 'denied';
  } catch {
    return 'denied';
  }
}
/** Must be called from a click: the browser shows its own question about the folder. */
export async function allowFolder(setup: AutoSetup): Promise<boolean> {
  try {
    return (await setup.folder?.requestPermission({ mode: 'readwrite' })) === 'granted';
  } catch {
    return false;
  }
}

/** Days of the copies kept inside the browser, newest first. */
export async function listAuto(): Promise<string[]> {
  return (await files.keys(PREFIX)).map((key) => key.slice(PREFIX.length)).sort().reverse();
}
export const readAuto = (day: string) => files.get(`${PREFIX}${day}`);
export const autoName = (day: string) => `2027-auto-${day}.2027go`;
export async function clearAuto(): Promise<void> {
  for (const day of await listAuto()) await files.remove(`${PREFIX}${day}`);
}

/**
 * Writes the day's copy into the folder and removes this app's own oldest automatic copies there, never any
 * other file. Resolves false when the browser wants the person to confirm access to the folder again.
 */
export async function saveToFolder(folder: FolderHandle, day: string, sealed: Blob): Promise<boolean> {
  if ((await folder.queryPermission({ mode: 'readwrite' }).catch(() => 'denied')) !== 'granted') return false;
  const handle = await folder.getFileHandle(autoName(day), { create: true });
  const writer = await handle.createWritable();
  await writer.write(sealed);
  await writer.close();
  const kept: string[] = [];
  for await (const name of folder.keys()) if (NAME.test(name)) kept.push(name);
  for (const name of kept.sort().reverse().slice(AUTO_KEEP)) await folder.removeEntry(name).catch(() => undefined);
  return true;
}

export type AutoResult = 'off' | 'nothing' | 'fresh' | 'saved' | 'saved-browser-only' | 'failed';

/**
 * Makes today's copy if there is none yet. `saved-browser-only` means a folder is chosen but the browser
 * wants the person's permission again, so the copy went only inside the browser this time.
 */
export async function runAuto(data: AppData, day: string, now: Date = new Date()): Promise<AutoResult> {
  const setup = await loadAuto();
  if (!setup) return 'off';
  if (setup.lastDay === day) return 'fresh';
  // An untouched, empty planner has nothing worth keeping.
  if (!data.onboarded && data.tasks.length === 0 && data.goals.length === 0) return 'nothing';
  try {
    const plain = new Blob([exportData(data, now, await collectTexts(data))], { type: 'application/json' });
    const sealed = await encryptWithKey(plain, setup.key, setup.salt, setup.iterations);
    if (!(await files.put(`${PREFIX}${day}`, sealed))) return 'failed';
    for (const old of (await listAuto()).slice(AUTO_KEEP)) await files.remove(`${PREFIX}${old}`);
    const inFolder = setup.folder === null || (await saveToFolder(setup.folder, day, sealed));
    await local.set(RECORD, { ...setup, lastDay: day });
    return inFolder ? 'saved' : 'saved-browser-only';
  } catch {
    return 'failed';
  }
}
