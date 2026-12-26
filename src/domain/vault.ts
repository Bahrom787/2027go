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
 * Applies `change` to every protected text field: the diary's title and text; the wellbeing journal's free texts;
 * the text of a letter to the future; the text of a personal note. Dates, mood and energy marks, the titles of
 * notes and letters stay as they are: lists, summaries and gentle hints work without the password.
 */
export async function mapProtected(texts: ProtectedTexts, change: (text: string) => Promise<string>): Promise<ProtectedTexts> {
  const f = (text: string) => (text ? change(text) : Promise.resolve(text));
  return {
    diary: await Promise.all(texts.diary.map(async (d) => ({ ...d, title: await f(d.title), text: await f(d.text) }))),
    journal: await Promise.all(texts.journal.map(async (j) => ({ ...j, stress: await f(j.stress), good: await f(j.good), gratitude: await f(j.gratitude), text: await f(j.text) }))),
    capsules: await Promise.all(texts.capsules.map(async (c) => ({ ...c, text: await f(c.text) }))),
    notes: await Promise.all(texts.notes.map(async (n) => ({ ...n, text: await f(n.text) }))),
  };
}

/** Every encrypted text in the data, for opening them in one go. */
export function sealedTexts(texts: ProtectedTexts): string[] {
  const all = [...texts.diary.flatMap((d) => [d.title, d.text]), ...texts.journal.flatMap((j) => [j.stress, j.good, j.gratitude, j.text]), ...texts.capsules.map((c) => c.text), ...texts.notes.map((n) => n.text)];
  return all.filter(isSealed);
}
