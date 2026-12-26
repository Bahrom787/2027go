import type { ToolTab } from './tools';
import { plainOrEmpty } from './vault';
import type { AppData, ISODate } from './types';

export type HitKind = 'task' | 'event' | 'goal' | 'milestone' | 'note' | 'kbNote' | 'material' | 'quote' | 'topic' | 'project' | 'decision' | 'dump' | 'timeline' | 'achievement' | 'capsule' | 'diary' | 'shopping';

/** Where a hit opens: a section, and inside it a tab or a day. */
export interface HitTarget {
  view: 'calendar' | 'tasks' | 'goals' | 'study' | 'life' | 'dev' | 'kb' | 'tools';
  tab?: ToolTab | 'notes' | 'library' | 'quotes';
  date?: ISODate;
  id?: string;
}

export interface Hit {
  kind: HitKind;
  id: string;
  title: string;
  snippet: string;
  date: ISODate | null;
  target: HitTarget;
}

export interface SearchOptions {
  /** The private diary is searched only when the person allows it on this device. */
  diary: boolean;
  today: ISODate;
  limit?: number;
}

/** Lower case, ё as е, spaces collapsed: "Ёлка  Рядом" and "елка рядом" are the same. */
export const fold = (text: string) => text.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();

/** A piece of the text around the first word found, so the person sees why it matched. */
function snippetOf(text: string, words: string[]): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= 120) return flat;
  const at = Math.max(0, ...words.map((w) => fold(flat).indexOf(w)).filter((i) => i >= 0).slice(0, 1));
  const from = Math.max(0, at - 40);
  return `${from > 0 ? '…' : ''}${flat.slice(from, from + 120)}${from + 120 < flat.length ? '…' : ''}`;
}

/**
 * Searches the whole app: every word of the query must occur in the record's title or text. Titles that match
 * come first. A letter to the future is found by its title only until it may be opened, and the diary only when
 * the person allowed it. Nothing leaves the device.
 */
export function searchAll(data: AppData, query: string, options: SearchOptions): Hit[] {
  const words = fold(query).split(' ').filter((w) => w.length > 0);
  if (words.length === 0) return [];
  const scored: { hit: Hit; score: number }[] = [];
  const consider = (kind: HitKind, id: string, rawTitle: string, rawText: string, date: ISODate | null, target: HitTarget) => {
    // Texts under password protection are never searched: they read as empty.
    const title = plainOrEmpty(rawTitle);
    const text = plainOrEmpty(rawText);
    const t = fold(title);
    const all = `${t} ${fold(text)}`;
    if (!words.every((w) => all.includes(w))) return;
    const score = (words.every((w) => t.includes(w)) ? 2 : 0) + (t.startsWith(words[0]!) ? 1 : 0);
    scored.push({ hit: { kind, id, title: title || text.slice(0, 60), snippet: text && !words.every((w) => t.includes(w)) ? snippetOf(text, words) : '', date, target }, score });
  };

  for (const t of data.tasks) if (!t.deletedAt) consider('task', t.id, t.title, `${t.note} ${t.tags.join(' ')}`, t.date, t.inbox ? { view: 'tasks' } : { view: 'calendar', date: t.date });
  for (const e of data.events) consider('event', e.id, e.title, '', e.date, { view: 'calendar', ...(e.date ? { date: e.date } : {}) });
  for (const g of data.goals) {
    consider('goal', g.id, g.title, g.note, null, { view: 'goals', id: g.id });
    for (const m of g.milestones) consider('milestone', m.id, m.title, g.title, m.due, { view: 'goals', id: g.id });
  }
  for (const n of data.life.notes) consider('note', n.id, n.title, n.text, n.updatedAt, { view: 'life', tab: 'notes' });
  for (const n of data.kb.notes) consider('kbNote', n.id, n.title, `${n.body} ${n.tags.join(' ')}`, null, { view: 'kb', tab: 'notes', id: n.id });
  for (const m of data.kb.materials) consider('material', m.id, m.title, `${m.author} ${m.category} ${m.tags.join(' ')} ${m.note}`, m.finishedAt, { view: 'kb', tab: 'library', id: m.id });
  for (const q of data.kb.quotes) consider('quote', q.id, '', `${q.text} ${q.note}`, null, { view: 'kb', tab: 'quotes' });
  for (const tp of data.study.topics) consider('topic', tp.id, tp.title, tp.note, null, { view: 'study' });
  for (const p of data.dev.projects) consider('project', p.id, p.name, `${p.summary} ${p.repo ?? ''}`, null, { view: 'dev', id: p.id });
  const tools = data.tools;
  for (const d of tools.decisions) consider('decision', d.id, d.title, [d.context, d.chosen, d.reasons, d.outcome, d.lesson, ...d.options].join(' '), d.date, { view: 'tools', tab: 'decisions', id: d.id });
  for (const n of tools.dump) consider('dump', n.id, '', n.text, n.createdAt, { view: 'tools', tab: 'dump' });
  for (const e of tools.timeline) consider('timeline', e.id, e.title, e.note, e.date, { view: 'tools', tab: 'timeline' });
  for (const a of tools.achievements) consider('achievement', a.id, a.title, a.note, a.date, { view: 'tools', tab: 'achievements' });
  for (const c of tools.capsules) consider('capsule', c.id, c.title, c.openedAt || c.openOn <= options.today ? c.text : '', c.openOn, { view: 'tools', tab: 'capsules' });
  if (options.diary) for (const d of tools.diary) consider('diary', d.id, d.title, d.text, d.date, { view: 'tools', tab: 'diary', id: d.id });
  for (const l of tools.shopping) consider('shopping', l.id, l.title, l.items.map((i) => i.text).join(' '), null, { view: 'tools', tab: 'shopping' });

  return scored
    .sort((a, b) => b.score - a.score || (b.hit.date ?? '').localeCompare(a.hit.date ?? '') || a.hit.title.localeCompare(b.hit.title))
    .slice(0, options.limit ?? 50)
    .map((s) => s.hit);
}
