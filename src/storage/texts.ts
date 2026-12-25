import type { AppData, ImportedText } from '../domain/types';
import { files } from './db';

/** Key of an added Quran text in the file store. */
export const textFileId = (id: string) => `quran:${id}`;

/** Longest text accepted from a backup file, in characters: several times the size of any real text. */
const MAX_TEXT = 12_000_000;

/** Reads the added texts of the data from the device, to put them into a backup file. Missing files are left out. */
export async function collectTexts(data: AppData): Promise<Record<string, string>> {
  const texts: Record<string, string> = {};
  for (const item of data.spirit.texts) {
    const blob = await files.get(textFileId(item.id));
    if (blob) texts[item.id] = await blob.text();
  }
  return texts;
}

/**
 * Puts texts that came in a backup file back on the device. Each one is checked the same way as a file
 * the person adds by hand and is written as it is; a text that fails the check is not written.
 * Files of texts that the new data no longer lists are removed.
 */
export async function restoreTexts(next: AppData, texts: Record<string, string>, previous: ImportedText[] = []): Promise<{ restored: number; refused: number }> {
  const { SURAHS } = await import('../content/quran');
  const { parseQuranText } = await import('../domain/quran');
  let restored = 0;
  let refused = 0;
  const listed = new Set(next.spirit.texts.map((x) => x.id));
  for (const old of previous) if (!listed.has(old.id)) await files.remove(textFileId(old.id));
  for (const item of next.spirit.texts) {
    const raw = texts[item.id];
    if (typeof raw !== 'string') continue;
    if (raw.length <= MAX_TEXT && parseQuranText(raw, SURAHS, item.kind).ok && (await files.put(textFileId(item.id), new Blob([raw], { type: 'text/plain' })))) restored++;
    else refused++;
  }
  return { restored, refused };
}
