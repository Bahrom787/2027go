import { marksText, SEALED } from '../domain/vault';
import type { JournalEntry, Vault } from '../domain/types';
import { decryptWithKey, encryptWithKey, sealedParams } from './crypto';
import { files, LEGACY_COPIES, legacyCopy, readSnapshot, writeSnapshot } from './db';
import { loadAuto } from './autobackup';
import { sealText } from './vault';

/**
 * The protection encrypts the private texts of the live data, but older copies of the data on the device still
 * hold them as plain text: the copy kept before the last update of the format, the copies kept before a sync merge,
 * the daily automatic copies and the old browser store. This re-encrypts the same fields in each of them with the
 * protection's key and adds the protection itself to the copy, so that a restored copy opens with the same
 * password. Every other field of a copy stays exactly as it was.
 *
 * Not reachable from here: files the person saved themselves and copies in a chosen folder of the computer, and
 * the versions kept by the sync server (they are encrypted with the sync key; the sync panel can delete them).
 */

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
// The mood and energy marks of the journal are handled after the texts (see sealRaw).
const FIELDS: [string, string, string[]][] = [
  ['tools', 'diary', ['title', 'text']],
  ['tools', 'capsules', ['text']],
  ['life', 'journal', ['stress', 'good', 'gratitude', 'text']],
  ['life', 'notes', ['text']],
];

/** Re-encrypts the private texts of stored data of any version (the raw object, not checked). Returns how many changed. */
export async function sealRaw(data: unknown, seal: (text: string) => Promise<string>, vault: Vault): Promise<number> {
  if (!isRec(data)) return 0;
  let changed = 0;
  for (const [part, list, fields] of FIELDS) {
    const holder = data[part];
    const items = isRec(holder) ? holder[list] : undefined;
    if (!Array.isArray(items)) continue;
    for (const item of items) {
      if (!isRec(item)) continue;
      for (const field of fields) {
        const text = item[field];
        if (typeof text === 'string' && text !== '' && !text.startsWith(SEALED)) {
          item[field] = await seal(text);
          changed += 1;
        }
      }
      // Mood and energy marks of a wellbeing entry: both numbers go into one encrypted text, as in the live data.
      if (list === 'journal' && typeof item.id === 'string' && !(typeof item.marks === 'string' && item.marks.startsWith(SEALED))) {
        const mood = typeof item.mood === 'number' ? item.mood : null;
        const energy = typeof item.energy === 'number' ? item.energy : null;
        if (mood !== null || energy !== null) {
          item.marks = await seal(marksText({ id: item.id, mood, energy } as JournalEntry));
          item.mood = null;
          item.energy = null;
          changed += 1;
        }
      }
    }
  }
  if (changed > 0) data.vault = vault;
  return changed;
}

/** A backup file or a stored record: the data sits at the top or under `data`. */
async function sealCopy(json: unknown, seal: (text: string) => Promise<string>, vault: Vault): Promise<number> {
  return isRec(json) && isRec(json.data) && json.app === '2027go' ? sealRaw(json.data, seal, vault) : sealRaw(json, seal, vault);
}

export interface CopiesReport {
  /** Copies in which plain private texts were found and encrypted. */
  sealed: number;
  /** Automatic copies made with an earlier password of automatic copies, which this device cannot open any more. */
  unopened: number;
}

export async function sealStoredCopies(key: CryptoKey, vault: Vault): Promise<CopiesReport> {
  const seal = (text: string) => sealText(key, text);
  const report: CopiesReport = { sealed: 0, unopened: 0 };
  // The copy kept before the last update of the format.
  const before = await readSnapshot();
  if (before) {
    try {
      const json = JSON.parse(before.text) as unknown;
      if ((await sealCopy(json, seal, vault)) > 0 && (await writeSnapshot({ ...before, text: JSON.stringify(json) }))) report.sealed += 1;
    } catch {
      // A copy that is not JSON has no fields to encrypt.
    }
  }
  // Copies kept before a sync merge or a restore.
  for (const name of await files.keys('syncsnap:')) {
    const blob = await files.get(name);
    if (!blob) continue;
    try {
      const json = JSON.parse(await blob.text()) as unknown;
      if ((await sealCopy(json, seal, vault)) > 0 && (await files.put(name, new Blob([JSON.stringify(json)], { type: 'application/json' })))) report.sealed += 1;
    } catch {
      // Skipped: not readable.
    }
  }
  // Daily automatic copies: opened with the stored key, the texts encrypted, sealed again with the same key.
  const auto = await loadAuto();
  for (const name of await files.keys('auto:')) {
    const blob = await files.get(name);
    if (!blob) continue;
    if (!auto) {
      report.unopened += 1;
      continue;
    }
    try {
      const params = await sealedParams(blob);
      const json = JSON.parse(await (await decryptWithKey(blob, auto.key)).text()) as unknown;
      if ((await sealCopy(json, seal, vault)) > 0) {
        const again = await encryptWithKey(new Blob([JSON.stringify(json)], { type: 'application/json' }), auto.key, params.salt, params.iterations);
        if (await files.put(name, again)) report.sealed += 1;
      }
    } catch {
      report.unopened += 1;
    }
  }
  // The old browser store.
  for (const name of LEGACY_COPIES) {
    const text = legacyCopy.get(name);
    if (!text) continue;
    try {
      const json = JSON.parse(text) as unknown;
      if ((await sealCopy(json, seal, vault)) > 0 && legacyCopy.set(name, JSON.stringify(json))) report.sealed += 1;
    } catch {
      // Skipped: not readable.
    }
  }
  return report;
}
