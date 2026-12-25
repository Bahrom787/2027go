import type { Surah } from '../../domain/quran';
import data from './surahs.json';

export const SURAHS = data.surahs as unknown as Surah[];
export const SURAH_SOURCE: string = data.source;

// The official Tanzil file, when the owner of the project has put it into `tanzil/` unchanged (see the README there).
// Nothing is bundled until then: the list below is empty and the app works with texts the person adds.
const official = import.meta.glob<string>('./tanzil/*.txt', { query: '?raw', import: 'default' });

/** The embedded Arabic text exactly as distributed, or null when the build carries none. */
export async function loadOfficialArabic(): Promise<string | null> {
  const load = Object.values(official)[0];
  return load ? load() : null;
}
