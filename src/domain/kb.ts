import { addDays } from './dates';
import type { CardGrade, ISODate, KbCard, KbNote, Knowledge, KbMaterial, MaterialKind, MaterialState } from './types';

export const MATERIAL_KINDS: readonly MaterialKind[] = ['pdf', 'epub', 'txt', 'article', 'paper'];
export const MATERIAL_STATES: readonly MaterialState[] = ['planned', 'reading', 'paused', 'done'];
export const CARD_GRADES: readonly CardGrade[] = ['again', 'hard', 'good', 'easy'];

/** Limits of what one item may hold; the same numbers guard forms and files read from disk. */
export const KB_LIMITS = { title: 200, quote: 4000, note: 100_000, card: 2000, tags: 12, file: 300 * 1024 * 1024, text: 30_000_000 } as const;

/** One readable piece of a material: a chapter of a book, a page of a PDF, a part of a long text. */
export interface Section {
  title: string;
  blocks: Block[];
}
/** `h` heading, `p` paragraph, `q` quotation, `li` list item, `pre` preformatted text, `img` picture inside an EPUB file. */
export type Block = { t: 'h' | 'p' | 'q' | 'li' | 'pre'; text: string } | { t: 'img'; src: string; text: string };

export const sectionText = (section: Section) => section.blocks.map((b) => b.text).filter(Boolean).join('\n');

/** Lower case, `ё` as `е`, no accents: the form in which texts are compared when searching. */
export const fold = (text: string) => text.toLowerCase().replace(/ё/g, 'е').normalize('NFKD').replace(/[\u0300-\u036f]/g, '');

const words = (query: string) => fold(query).split(/\s+/).filter(Boolean).slice(0, 8);

/** True when the text holds every word of the query. */
export function matches(text: string, query: string): boolean {
  const hay = fold(text);
  const all = words(query);
  return all.length > 0 && all.every((w) => hay.includes(w));
}

/** A piece of the text around the first word found, for showing under a search result. */
export function snippet(text: string, query: string, radius = 70): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const hay = fold(flat);
  const at = words(query).map((w) => hay.indexOf(w)).filter((i) => i >= 0).sort((a, b) => a - b)[0];
  // Folding keeps the length for everything but a few composed letters; a slip of a character or two does not matter here.
  if (at === undefined) return flat.slice(0, radius * 2);
  const from = Math.max(0, at - radius);
  const to = Math.min(flat.length, at + radius);
  return `${from > 0 ? '…' : ''}${flat.slice(from, to)}${to < flat.length ? '…' : ''}`;
}

export interface Hit {
  type: 'material' | 'text' | 'note' | 'quote' | 'card';
  id: string;
  title: string;
  snippet: string;
  /** Page or section of a material, counted from 0. */
  part?: number;
}

/** Searches titles, notes, quotes and cards. The text of materials is searched separately, see `searchSections`. */
export function searchKb(kb: Knowledge, query: string): Hit[] {
  if (words(query).length === 0) return [];
  const hits: Hit[] = [];
  const titleOf = (id: string | null) => kb.materials.find((m) => m.id === id)?.title ?? '';
  for (const m of kb.materials) {
    const all = [m.title, m.author, m.category, m.tags.join(' '), m.note, m.source].join('\n');
    if (matches(all, query)) hits.push({ type: 'material', id: m.id, title: m.title, snippet: snippet([m.author, m.category, m.note].filter(Boolean).join(' · '), query) });
  }
  for (const n of kb.notes) {
    const all = [n.title, n.body, n.category, n.tags.join(' ')].join('\n');
    if (matches(all, query)) hits.push({ type: 'note', id: n.id, title: n.title, snippet: snippet(n.body, query) });
  }
  for (const q of kb.quotes) {
    if (matches([q.text, q.note, q.tags.join(' ')].join('\n'), query)) hits.push({ type: 'quote', id: q.id, title: titleOf(q.materialId), snippet: snippet(q.text, query), ...(q.part === null ? {} : { part: q.part }) });
  }
  for (const c of kb.cards) {
    if (matches([c.front, c.back, c.deck].join('\n'), query)) hits.push({ type: 'card', id: c.id, title: c.deck, snippet: snippet(`${c.front} — ${c.back}`, query) });
  }
  return hits;
}

/** Places in the text of one material where every word of the query stands in the same section. */
export function searchSections(material: KbMaterial, sections: Section[], query: string, limit = 20): Hit[] {
  const hits: Hit[] = [];
  for (let i = 0; i < sections.length && hits.length < limit; i++) {
    const text = sectionText(sections[i] as Section);
    if (matches(text, query)) hits.push({ type: 'text', id: material.id, title: material.title, snippet: snippet(text, query), part: i });
  }
  return hits;
}

const LINK = /\[\[([^[\]\n]{1,200})\]\]/g;

/** Titles a note links to with `[[Title]]`, in order, without repeats. */
export function linkTitles(body: string): string[] {
  const out: string[] = [];
  for (const m of body.matchAll(LINK)) {
    const title = (m[1] as string).trim();
    if (title && !out.some((x) => fold(x) === fold(title))) out.push(title);
  }
  return out;
}

/** The note a title points to: titles are compared without regard to case. */
export const noteByTitle = (notes: KbNote[], title: string) => notes.find((n) => fold(n.title) === fold(title.trim()));

/** Notes that link to this one. */
export const backlinks = (notes: KbNote[], note: KbNote) => notes.filter((n) => n.id !== note.id && linkTitles(n.body).some((t) => fold(t) === fold(note.title)));

/** The body cut into plain text and links, for showing links as buttons. */
export function bodyParts(body: string): ({ text: string } | { link: string })[] {
  const parts: ({ text: string } | { link: string })[] = [];
  let last = 0;
  for (const m of body.matchAll(LINK)) {
    const at = m.index ?? 0;
    if (at > last) parts.push({ text: body.slice(last, at) });
    parts.push({ link: (m[1] as string).trim() });
    last = at + m[0].length;
  }
  if (last < body.length) parts.push({ text: body.slice(last) });
  return parts;
}

/** When a title changes, links to the old title in other notes follow it. */
export function renameLinks(notes: KbNote[], from: string, to: string): KbNote[] {
  if (fold(from) === fold(to)) return notes;
  return notes.map((n) => {
    const body = n.body.replace(LINK, (whole, title: string) => (fold(title.trim()) === fold(from) ? `[[${to}]]` : whole));
    return body === n.body ? n : { ...n, body };
  });
}

/**
 * The next gap of a card. A forgotten card simply comes back tomorrow; nothing is counted against the person.
 * A remembered card comes back after a gap that grows, up to a year.
 */
export function nextInterval(card: Pick<KbCard, 'interval' | 'reviews'>, grade: CardGrade): number {
  const fresh = card.interval === 0;
  const days =
    grade === 'again' ? 1
    : grade === 'hard' ? (fresh ? 1 : Math.max(card.interval + 1, Math.round(card.interval * 1.2)))
    : grade === 'good' ? (fresh ? 2 : Math.max(card.interval + 1, Math.round(card.interval * 2.2)))
    : fresh ? 4 : Math.max(card.interval + 2, Math.round(card.interval * 3.2));
  return Math.min(365, days);
}

export function gradeCard(card: KbCard, grade: CardGrade, today: ISODate): KbCard {
  const interval = nextInterval(card, grade);
  return { ...card, interval, due: addDays(today, interval), reviews: card.reviews + 1, lastAt: today };
}

/** Cards waiting for a review today, oldest first. A card that waited long is not treated differently. */
export const dueCards = (cards: KbCard[], today: ISODate, deck = '') =>
  cards.filter((c) => !c.paused && c.due <= today && (deck === '' || c.deck === deck)).sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0));

/** How far a material is read, 0–100, or null when its length is unknown. */
export function readPercent(m: KbMaterial): number | null {
  if (m.state === 'done') return 100;
  if (m.parts <= 0) return null;
  // The last page or section counts as read only when the person says so by marking the material done.
  return Math.min(99, Math.round((Math.min(m.position, m.parts) / m.parts) * 100));
}

/** The material the person opened last and has not finished. */
export const currentReading = (materials: KbMaterial[]) =>
  materials.filter((m) => m.state === 'reading' && m.openedAt).sort((a, b) => ((a.openedAt as string) < (b.openedAt as string) ? 1 : -1))[0] ?? null;

export const categoriesOf = (kb: Knowledge) => [...new Set([...kb.materials.map((m) => m.category), ...kb.notes.map((n) => n.category)].filter(Boolean))].sort((a, b) => a.localeCompare(b));
export const tagsOf = (kb: Knowledge) => [...new Set([...kb.materials.flatMap((m) => m.tags), ...kb.notes.flatMap((n) => n.tags), ...kb.quotes.flatMap((q) => q.tags)])].sort((a, b) => a.localeCompare(b));
export const decksOf = (cards: KbCard[]) => [...new Set(cards.map((c) => c.deck).filter(Boolean))].sort((a, b) => a.localeCompare(b));

/** What happened in the knowledge centre between two days, for the weekly and monthly review. */
export function knowledgeFacts(kb: Knowledge, from: ISODate, to: ISODate) {
  const inside = (d: ISODate | null) => d !== null && d >= from && d <= to;
  return {
    cards: Object.entries(kb.reviewed).reduce((sum, [date, n]) => (inside(date) ? sum + n : sum), 0),
    finished: kb.materials.filter((m) => inside(m.finishedAt)).map((m) => m.title),
    notes: kb.notes.filter((n) => inside(n.createdAt)).length,
    quotes: kb.quotes.filter((q) => inside(q.createdAt)).length,
  };
}

/** Ids of files that belong to a material: the file the person added and the text read from it. */
export const materialFileId = (id: string) => `kb:${id}`;
export const materialTextId = (id: string) => `kbtext:${id}`;

export const parseTags = (text: string) => [...new Set(text.split(/[,;\n]/).map((t) => t.trim().replace(/^#/, '')).filter(Boolean))].slice(0, KB_LIMITS.tags);
