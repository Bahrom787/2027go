import type { AppData, Capsule, DiaryEntry, JournalEntry, Level, LifeNote } from './types';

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

// ——— Mood and energy marks ———
// Numbers cannot hold a ciphertext, so under the protection both marks of an entry travel as one text,
// `m1|<entry id>|<mood>|<energy>`, encrypted into `marks`. The entry's id inside it makes the ciphertexts of two days
// with equal marks different (nothing tells which days felt alike) and keeps marks moved to another entry from
// opening there.
const MARKS = 'm1|';
const levelOf = (s: string): Level | null => (/^[1-5]$/.test(s) ? (Number(s) as Level) : null);

/** The marks of an entry as one text: its encrypted form, the plain form, or empty when there are none. */
export function marksText(j: JournalEntry): string {
  if (j.marks) return j.marks;
  return j.mood !== null || j.energy !== null ? `${MARKS}${j.id}|${j.mood ?? ''}|${j.energy ?? ''}` : '';
}

/** Reads the plain form of the marks; null when it is not one or belongs to another entry. */
export function parseMarks(text: string, id: string): { mood: Level | null; energy: Level | null } | null {
  if (!text.startsWith(MARKS)) return null;
  const parts = text.slice(MARKS.length).split('|');
  if (parts.length < 3) return null;
  const energy = parts.pop() as string;
  const mood = parts.pop() as string;
  return parts.join('|') === id ? { mood: levelOf(mood), energy: levelOf(energy) } : null;
}

/** Puts a new form of the marks into an entry: encrypted into `marks`, or plain back into the two numbers. */
export function withMarks(j: JournalEntry, text: string): JournalEntry {
  if (text === marksText(j)) return j;
  if (isSealed(text)) return { ...j, marks: text, mood: null, energy: null };
  const { marks: _sealed, ...rest } = j;
  // Marks that do not belong to this entry are dropped rather than shown as someone else's.
  return { ...rest, ...(parseMarks(text, j.id) ?? { mood: null, energy: null }) };
}

/**
 * The entry as screens use it: the marks as numbers when they are plain or opened with `read`, otherwise none.
 * `read` returns an empty text for a ciphertext that is not open (locked device).
 */
export function openMarks(j: JournalEntry, read: (text: string) => string): JournalEntry {
  if (!j.marks) return j;
  const { marks, ...rest } = j;
  const open = parseMarks(isSealed(marks) ? read(marks) : marks, j.id);
  return { ...rest, mood: open?.mood ?? null, energy: open?.energy ?? null };
}

/** True when some marks are encrypted and not open on this device. */
export const marksLocked = (journal: JournalEntry[], read: (text: string) => string) => journal.some((j) => j.marks !== undefined && isSealed(j.marks) && !read(j.marks));

/**
 * The protected fields: the diary's title and text; the wellbeing journal's free texts and its mood and energy
 * marks; the text of a letter to the future; the text of a personal note. Dates, sleep, the titles of notes and
 * letters stay as they are: lists, the calendar and reviews work without the password.
 */
function mapFields(texts: ProtectedTexts, f: (text: string) => string): ProtectedTexts {
  return {
    diary: texts.diary.map((d) => ({ ...d, title: f(d.title), text: f(d.text) })),
    journal: texts.journal.map((j) => withMarks({ ...j, stress: f(j.stress), good: f(j.good), gratitude: f(j.gratitude), text: f(j.text) }, f(marksText(j)))),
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
