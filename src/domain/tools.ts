import { addDays } from './dates';
import { isTime, toMinutes } from './time';
import { TASK_EXTRAS } from './defaults';
import type { AppData, Capsule, Decision, ISODate, Task, ToolArea } from './types';

export const TOOL_TABS = ['dump', 'diary', 'decisions', 'timeline', 'achievements', 'capsules', 'vision', 'whatif', 'shopping'] as const;
export type ToolTab = (typeof TOOL_TABS)[number];
export const TOOL_AREAS: readonly ToolArea[] = ['education', 'university', 'programming', 'sport', 'spiritual', 'health', 'personal', 'family'];

/** The device's file store keeps the picture of a vision card under this key. */
export const visionImageId = (cardId: string) => `vision:${cardId}`;
/** Pictures larger than this are refused: the board is for a few pictures, not an album. */
export const VISION_IMAGE_MAX = 2 * 1024 * 1024;

export type AchievementSource = 'manual' | 'goal' | 'milestone' | 'grading' | 'award' | 'book' | 'exam' | 'project';

/** One achievement in the archive: written by the person, or taken from a record that says something was reached. */
export interface AchievementItem {
  key: string;
  source: AchievementSource;
  /** null when the record does not say when (a finished project without dated stages). */
  date: ISODate | null;
  title: string;
  detail: string;
  area: ToolArea;
  /** The id of the manual record; empty for achievements taken from records. */
  id: string;
}

/**
 * The archive of achievements. It lists what the records say was reached and what the person added. There are no
 * points, levels or badges, and nothing is compared with anyone.
 */
export function achievements(data: AppData): AchievementItem[] {
  const out: AchievementItem[] = [];
  for (const g of data.goals) {
    if (g.state === 'done') {
      const at = [...g.history].reverse().find((h) => h.kind === 'done')?.at ?? null;
      out.push({ key: `goal:${g.id}`, source: 'goal', date: at, title: g.title, detail: '', area: g.category, id: '' });
    }
    for (const m of g.milestones) if (m.done) out.push({ key: `milestone:${m.id}`, source: 'milestone', date: m.doneAt, title: m.title, detail: g.title, area: g.category, id: '' });
  }
  for (const gr of data.karate.gradings) if (gr.result === 'passed') out.push({ key: `grading:${gr.id}`, source: 'grading', date: gr.date, title: gr.rank, detail: gr.organization, area: 'sport', id: '' });
  for (const a of data.karate.awards) out.push({ key: `award:${a.id}`, source: 'award', date: a.date, title: a.title, detail: a.event, area: 'sport', id: '' });
  for (const m of data.kb.materials) if (m.state === 'done') out.push({ key: `book:${m.id}`, source: 'book', date: m.finishedAt, title: m.title, detail: m.author, area: 'personal', id: '' });
  for (const r of data.study.results) out.push({ key: `exam:${r.id}`, source: 'exam', date: r.date, title: r.exam, detail: Object.entries(r.scores).map(([k, v]) => `${k} ${v}`).join(', '), area: 'education', id: '' });
  for (const p of data.dev.projects) {
    if (p.state !== 'done') continue;
    const dates = p.stages.map((s) => s.doneAt).filter((d): d is ISODate => d !== null).sort();
    out.push({ key: `project:${p.id}`, source: 'project', date: dates.at(-1) ?? null, title: p.name, detail: p.summary, area: 'programming', id: '' });
  }
  for (const a of data.tools.achievements) out.push({ key: `manual:${a.id}`, source: 'manual', date: a.date, title: a.title, detail: a.note, area: a.area, id: a.id });
  // Newest first; records without a date at the end.
  return out.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || a.title.localeCompare(b.title));
}

export interface TimelineItem {
  key: string;
  date: ISODate;
  title: string;
  note: string;
  area: ToolArea;
  /** 'event' for what the person wrote into the timeline; otherwise where the achievement came from. */
  source: 'event' | AchievementSource;
  id: string;
}

/** The story of the year: significant events the person wrote down, and dated achievements, in order of time. */
export function timeline(data: AppData): TimelineItem[] {
  const items: TimelineItem[] = data.tools.timeline.map((e) => ({ key: `event:${e.id}`, date: e.date, title: e.title, note: e.note, area: e.area, source: 'event' as const, id: e.id }));
  for (const a of achievements(data)) if (a.date) items.push({ key: a.key, date: a.date, title: a.title, note: a.detail, area: a.area, source: a.source, id: a.id });
  return items.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}

/** A letter is sealed until its day; on that day or later it may be opened; once opened it stays open. */
export function capsuleState(capsule: Capsule, today: ISODate): 'sealed' | 'ready' | 'opened' {
  if (capsule.openedAt) return 'opened';
  return capsule.openOn <= today ? 'ready' : 'sealed';
}

/** Decisions whose day to look again has come and that have no outcome written yet. Shown quietly, never pressed. */
export function decisionsToRevisit(decisions: Decision[], today: ISODate): Decision[] {
  return decisions.filter((d) => d.reviewOn !== null && d.reviewOn <= today && d.outcome.trim() === '');
}

export interface FatigueSignal {
  /** What the records say: a low energy mark in today's journal, or a short night. */
  reason: 'energy' | 'sleep';
  /** The energy mark (1–5) or the length of the night in minutes. */
  value: number;
}

/** Less sleep than this counts as a short night. */
export const SHORT_NIGHT = 6 * 60;

function nightMinutes(bed: string, wake: string): number | null {
  if (!isTime(bed) || !isTime(wake)) return null;
  const b = toMinutes(bed);
  const w = toMinutes(wake);
  return w > b ? w - b : w + 24 * 60 - b;
}

/**
 * A gentle hint for Smart Recovery: today the records point to tiredness and the day is still a normal one.
 * It only offers to look at a lighter day; nothing changes until the person agrees. Nothing is said when the day
 * is already light or when there is no record for today.
 */
export function fatigueSignal(data: AppData, today: ISODate): FatigueSignal | null {
  if (data.dayModes[today]) return null;
  const entry = data.life.journal.find((j) => j.date === today);
  if (entry?.energy != null && entry.energy <= 2) return { reason: 'energy', value: entry.energy };
  const night = data.life.sleep.find((s) => s.date === today);
  const minutes = night ? nightMinutes(night.bed, night.wake) : null;
  if (minutes !== null && minutes < SHORT_NIGHT) return { reason: 'sleep', value: minutes };
  return null;
}

/** Days of a recovery period starting today, for the what-if planner's presets. */
export const recoveryDays = (today: ISODate, days: number) => ({ from: today, to: addDays(today, Math.max(0, days - 1)) });

/** A task in the inbox, made from a caught thought: no day of its own until the person plans it. */
export const inboxTask = (id: string, title: string, day: ISODate): Task => ({
  ...TASK_EXTRAS,
  id,
  goalId: null,
  title: title.trim().slice(0, 200),
  note: title.trim().length > 200 ? title.trim() : '',
  date: day,
  minutes: 30,
  slot: 'day',
  time: null,
  status: 'planned',
  doneMinutes: null,
  origin: 'manual',
  locked: false,
  patternDate: null,
  inbox: true,
});
