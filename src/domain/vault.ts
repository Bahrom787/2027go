import type { AppData, Capsule, DiaryEntry, JournalEntry, LifeNote } from './types';

/** The texts the password protection covers, as they are stored. */
export interface ProtectedTexts {
  diary: DiaryEntry[];
  journal: JournalEntry[];
  capsules: Capsule[];
  notes: LifeNote[];
}

/** An encrypted text starts with this mark; anything else is plain text. */
export const SEALED = 'enc1:';
export const isSealed = (text: string) => text.startsWith(SEALED);
/** For places that must never show or send an encrypted text (search, the assistant): it reads as empty. */
export const plainOrEmpty = (text: string) => (isSealed(text) ? '' : text);

export const protectedOf = (data: AppData): ProtectedTexts => ({ diary: data.tools.diary, journal: data.life.journal, capsules: data.tools.capsules, notes: data.life.notes });

/**
 * The protected text fields: the diary's title and text; the wellbeing journal's free texts; the text of a letter
 * to the future; the text of a personal note. Dates, mood and energy marks, the titles of notes and letters stay
 * as they are: lists, summaries and gentle hints work without the password.
 */
function mapFields(texts: ProtectedTexts, f: (text: string) => string): ProtectedTexts {
  return {
    diary: texts.diary.map((d) => ({ ...d, title: f(d.title), text: f(d.text) })),
    journal: texts.journal.map((j) => ({ ...j, stress: f(j.stress), good: f(j.good), gratitude: f(j.gratitude), text: f(j.text) })),
    capsules: texts.capsules.map((c) => ({ ...c, text: f(c.text) })),
    notes: texts.notes.map((n) => ({ ...n, text: f(n.text) })),
  };
}

/** Every non-empty protected text, each once. */
export function protectedFields(texts: ProtectedTexts): string[] {
  const all = new Set<string>();
  mapFields(texts, (text) => {
    if (text) all.add(text);
    return text;
  });
  return [...all];
}

/** Every encrypted text in the data, for opening them in one go. */
export const sealedTexts = (texts: ProtectedTexts) => protectedFields(texts).filter(isSealed);
/** True when some protected text is still stored as plain text. */
export const hasPlainText = (texts: ProtectedTexts) => protectedFields(texts).some((text) => !isSealed(text));

/**
 * Works out the new form of each protected text: encrypted, decrypted or encrypted again. The result is a list of
 * pairs "old text → new text"; it is applied to the data as it is at that moment, so an entry written or synced in
 * the meantime is never overwritten by an older copy. Throws when `change` fails on any text.
 */
export async function pairsFor(texts: ProtectedTexts, change: (text: string) => Promise<string>, only: (text: string) => boolean = () => true): Promise<[string, string][]> {
  const out: [string, string][] = [];
  for (const text of protectedFields(texts)) if (only(text)) out.push([text, await change(text)]);
  return out;
}

/** Puts the new form of every text listed in `pairs` in place; any other text stays as it is. */
export function swapTexts(texts: ProtectedTexts, pairs: readonly (readonly [string, string])[]): ProtectedTexts {
  if (pairs.length === 0) return texts;
  const map = new Map(pairs);
  return mapFields(texts, (text) => map.get(text) ?? text);
}
