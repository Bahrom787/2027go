/** The list of surahs, texts the person imports, and ways to look through them. */

export interface Surah {
  n: number;
  ar: string;
  ayahs: number;
  meccan: boolean;
  /** Order of revelation. */
  order: number;
  en: [string, string];
  ru: [string, string];
}

export const AYAH_TOTAL = 6236;

export interface QuranText {
  /** Ayahs by surah: `ayahs[1][0]` is 1:1. Index 0 is unused. */
  ayahs: string[][];
  /** The comment block of the file, kept word for word: it carries the source and the licence. */
  notice: string;
}

export type ParseResult = { ok: true; text: QuranText } | { ok: false; reason: 'format' | 'incomplete' | 'counts'; line?: number };

/**
 * Reads a text in the form Tanzil distributes: one ayah per line as `surah|ayah|text`, comments after `#`.
 * The text is taken as it is, never changed; a file whose ayah counts do not match the Quran is refused.
 * A translation may leave an ayah empty (some join two ayahs into one); the Arabic text may not.
 */
export function parseQuranText(raw: string, surahs: Surah[], kind: 'arabic' | 'translation' = 'arabic'): ParseResult {
  const ayahs: string[][] = Array.from({ length: 115 }, () => []);
  const notice: string[] = [];
  let count = 0;
  const lines = raw.replace(/^\uFEFF/, '').split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.trim() === '') continue;
    if (line.startsWith('#')) {
      notice.push(line);
      continue;
    }
    const m = /^(\d{1,3})\|(\d{1,3})\|(.*)$/.exec(line);
    if (!m || (kind === 'arabic' && m[3]!.trim() === '')) return { ok: false, reason: 'format', line: i + 1 };
    const sura = Number(m[1]);
    const aya = Number(m[2]);
    if (sura < 1 || sura > 114 || aya !== ayahs[sura]!.length + 1) return { ok: false, reason: 'format', line: i + 1 };
    ayahs[sura]!.push(m[3]!);
    count++;
  }
  if (count !== AYAH_TOTAL) return { ok: false, reason: 'incomplete' };
  if (surahs.some((s) => ayahs[s.n]!.length !== s.ayahs)) return { ok: false, reason: 'counts' };
  return { ok: true, text: { ayahs, notice: notice.join('\n') } };
}

/**
 * Checks a file that is to be shown as the embedded Tanzil text: it must be complete and must still carry
 * the block that names the project, the licence and the site. A copy without that block is not shown.
 */
export function checkOfficialText(raw: string, surahs: Surah[]): ParseResult | { ok: false; reason: 'notice' } {
  const parsed = parseQuranText(raw, surahs, 'arabic');
  if (!parsed.ok) return parsed;
  const notice = parsed.text.notice;
  const kept = /Tanzil/.test(notice) && /Creative Commons Attribution 3\.0/.test(notice) && /tanzil\.net/.test(notice);
  return kept ? parsed : { ok: false, reason: 'notice' };
}

/** Arabic without the marks of vowels and elongation, so that a word can be found typed plainly. */
export const bare = (text: string) => text.replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '').replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627');

const plain = (text: string) => bare(text).toLowerCase().replace(/ё/g, 'е');

export function findSurahs(surahs: Surah[], query: string): Surah[] {
  const q = plain(query.trim());
  if (!q) return surahs;
  return surahs.filter((s) => String(s.n) === q || [s.ar, ...s.en, ...s.ru].some((name) => plain(name).replace(/[‘’'`-]/g, ' ').includes(q.replace(/[‘’'`-]/g, ' '))));
}

export interface AyahHit {
  sura: number;
  aya: number;
  text: string;
}

/** Ayahs of a text that contain the query, in order; at most `limit` of them. */
export function findAyahs(text: QuranText, query: string, limit = 50): AyahHit[] {
  const q = plain(query.trim());
  if (q.length < 2) return [];
  const hits: AyahHit[] = [];
  for (let sura = 1; sura <= 114 && hits.length < limit; sura++) {
    const list = text.ayahs[sura] ?? [];
    for (let i = 0; i < list.length && hits.length < limit; i++) if (plain(list[i]!).includes(q)) hits.push({ sura, aya: i + 1, text: list[i]! });
  }
  return hits;
}

export const ayahRef = (sura: number, aya: number) => `${sura}:${aya}`;
