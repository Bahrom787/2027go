import { addDays, daysInMonth, diffDays, isInYear, monthOf, toISO, weekStart, YEAR, YEAR_END, YEAR_START } from './dates';
import { isRestDay } from './day';
import { projectMinutes } from './dev';
import { eventsOn } from './events';
import { metricProgress, milestoneProgress } from './goals';
import { summarize } from './progress';
import { periodOf, reviewFacts, type ReviewFacts } from './review';
import { dayLoad } from './schedule';
import { isScheduled } from './tasks';
import { toMinutes } from './time';
import type { AppData, EventCategory, Goal, GoalCategory, ISODate } from './types';
import { sleepMinutes } from './wellbeing';

/**
 * Analytics: what the person's own records add up to. Everything here is counted from records that exist;
 * where there are none the answer is "no data", never a guess. Nothing is scored: there is no rating of the
 * person, of a day or of a life, and less of something is never reported as worse.
 */

export const AREAS = ['study', 'coding', 'training', 'family', 'rest', 'spirit', 'personal'] as const;
export type Area = (typeof AREAS)[number];

const GOAL_AREA: Record<GoalCategory, Area> = { education: 'study', university: 'study', programming: 'coding', sport: 'training', spiritual: 'spirit', health: 'personal', personal: 'personal' };
/** Travel and meals belong to no area of life and are left out. */
const EVENT_AREA: Partial<Record<EventCategory, Area>> = { study: 'study', admission: 'study', sport: 'training', family: 'family', home: 'family', rest: 'rest', spiritual: 'spirit', personal: 'personal' };

export interface AreaTime {
  area: Area;
  /** Minutes of sessions and tasks marked done, and of trainings written in the diary. */
  done: number;
  /** Minutes of events in the schedule: what the timetable held, whether or not it was attended. */
  scheduled: number;
}

const days = (from: ISODate, to: ISODate) => {
  const out: ISODate[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (isInYear(d)) out.push(d);
  return out;
};

/** How the time of a period was spread over the areas of life, from done sessions, the training diary and the schedule. */
export function lifeBalance(data: AppData, from: ISODate, to: ISODate): AreaTime[] {
  const done = Object.fromEntries(AREAS.map((a) => [a, 0])) as Record<Area, number>;
  const scheduled = { ...done };
  const goals = new Map(data.goals.map((g) => [g.id, g]));
  for (const t of data.tasks) {
    if (t.status !== 'done' || !isScheduled(t) || t.date < from || t.date > to) continue;
    const goal = t.goalId ? goals.get(t.goalId) : undefined;
    const area: Area = t.projectId ? 'coding' : goal ? GOAL_AREA[goal.category] : 'personal';
    done[area] += t.doneMinutes ?? t.minutes;
  }
  for (const e of data.karate.log) if (e.date >= from && e.date <= to) done.training += e.minutes;
  for (const p of data.dev.projects) for (const note of p.notes) if (note.kind === 'journal' && note.date >= from && note.date <= to) done.coding += note.minutes;
  for (const d of days(from, to)) {
    for (const e of eventsOn(data, d)) {
      const area = EVENT_AREA[e.category];
      if (area) scheduled[area] += Math.max(0, toMinutes(e.end) - toMinutes(e.start));
    }
  }
  return AREAS.map((area) => ({ area, done: done[area], scheduled: scheduled[area] }));
}

export interface CalendarProgress {
  year: number;
  month: number;
  week: number;
  elapsedDays: number;
  remainingDays: number;
}

/** How much of the year, the month and the week has passed, counting today as passed. All zeros before the year starts. */
export function calendarProgress(today: ISODate): CalendarProgress {
  if (today < YEAR_START) return { year: 0, month: 0, week: 0, elapsedDays: 0, remainingDays: 365 };
  if (today > YEAR_END) return { year: 100, month: 100, week: 100, elapsedDays: 365, remainingDays: 0 };
  const elapsedDays = diffDays(YEAR_START, today) + 1;
  const month = monthOf(today);
  const dayOfMonth = Number(today.slice(8, 10));
  return { year: (elapsedDays / 365) * 100, month: (dayOfMonth / daysInMonth(month)) * 100, week: ((diffDays(weekStart(today), today) + 1) / 7) * 100, elapsedDays, remainingDays: 365 - elapsedDays };
}

export interface Bucket {
  start: ISODate;
  end: ISODate;
  plannedMinutes: number;
  doneMinutes: number;
  sessions: number;
  sessionsDone: number;
  studyMinutes: number;
  projectMinutes: number;
  trainings: number;
  trainingMinutes: number;
  /** Average minutes of sleep over the nights that were written down; null when none was. */
  sleepAverage: number | null;
  sleepNights: number;
  restDays: number;
  freeDays: number;
  cards: number;
}

export type BucketUnit = 'week' | 'month';

/** The last `count` weeks or months up to the one that holds `today`, oldest first, each with what the records show. */
export function buckets(data: AppData, unit: BucketUnit, today: ISODate, count: number): Bucket[] {
  const anchor = today < YEAR_START ? YEAR_START : today > YEAR_END ? YEAR_END : today;
  const periods = [];
  let period: ReturnType<typeof periodOf> | null = periodOf(unit, anchor);
  while (period && periods.length < count) {
    periods.unshift(period);
    const before: ISODate = unit === 'week' ? addDays(period.start, -7) : addDays(period.start, -1);
    period = (unit === 'week' ? addDays(before, 6) >= YEAR_START : isInYear(before)) ? periodOf(unit, before) : null;
  }
  const study = new Set(data.goals.filter((g) => GOAL_AREA[g.category] === 'study').map((g) => g.id));
  return periods.map(({ start, end }) => {
    const inside = (d: ISODate) => d >= start && d <= end;
    const tasks = data.tasks.filter((t) => isScheduled(t) && inside(t.date));
    const plan = summarize(tasks, today);
    const nights = data.life.sleep.filter((e) => inside(e.date));
    const trainings = data.karate.log.filter((e) => inside(e.date));
    const span = days(start, end);
    return {
      start,
      end,
      plannedMinutes: plan.plannedMinutes,
      doneMinutes: plan.doneMinutes,
      sessions: plan.sessions,
      sessionsDone: plan.sessionsDone,
      studyMinutes: tasks.filter((t) => t.status === 'done' && t.goalId !== null && study.has(t.goalId)).reduce((sum, t) => sum + (t.doneMinutes ?? t.minutes), 0),
      projectMinutes: data.dev.projects.reduce((sum, p) => sum + projectMinutes(p, data.tasks, start, end), 0),
      trainings: trainings.length,
      trainingMinutes: trainings.reduce((sum, e) => sum + e.minutes, 0),
      sleepAverage: nights.length > 0 ? Math.round(nights.reduce((sum, e) => sum + sleepMinutes(e), 0) / nights.length) : null,
      sleepNights: nights.length,
      restDays: span.filter((d) => isRestDay(data, d)).length,
      freeDays: span.filter((d) => dayLoad(data.tasks, d) === 0).length,
      cards: Object.entries(data.kb.reviewed).reduce((sum, [date, n]) => (inside(date) ? sum + n : sum), 0),
    };
  });
}

export interface GoalLine {
  goal: Goal;
  /** Share of the goal's stages that are done, by weight; null when the goal has no stages. */
  stages: number | null;
  /** Share of the way from the start value to the target, per indicator; only indicators that have one. */
  metrics: { name: string; percent: number }[];
  sessions: number;
  sessionsDone: number;
}

/** Where each goal that is still being worked on stands, by its own stages, indicators and sessions. */
export function goalLines(data: AppData, today: ISODate): GoalLine[] {
  return data.goals
    .filter((g) => g.state === 'active' || g.state === 'paused')
    .map((goal) => {
      const plan = summarize(data.tasks.filter((t) => t.goalId === goal.id && isScheduled(t)), today);
      return {
        goal,
        stages: milestoneProgress(goal).percent,
        metrics: goal.metrics.flatMap((m) => {
          const percent = metricProgress(m);
          return percent === null ? [] : [{ name: m.name, percent }];
        }),
        sessions: plan.sessions,
        sessionsDone: plan.sessionsDone,
      };
    });
}

export interface CompareRow {
  key: 'sessionsDone' | 'doneMinutes' | 'moved' | 'released' | 'milestones' | 'projectMinutes' | 'cards' | 'trainings' | 'sleepAverage' | 'restDays' | 'freeDays';
  now: number | null;
  before: number | null;
}

/**
 * Two periods side by side. A value is null where nothing was recorded, so the difference is shown only
 * when both sides have a number. No row says which side is better.
 */
export function comparePeriods(now: ReviewFacts, before: ReviewFacts): CompareRow[] {
  const side = (f: ReviewFacts): Record<CompareRow['key'], number | null> => ({
    sessionsDone: f.plan.sessions > 0 ? f.plan.sessionsDone : null,
    doneMinutes: f.plan.sessions > 0 ? f.plan.doneMinutes : null,
    moved: f.plan.sessions > 0 ? f.moved : null,
    released: f.plan.sessions > 0 || f.released > 0 ? f.released : null,
    milestones: f.hasData ? f.milestones.length : null,
    projectMinutes: f.projects.length > 0 ? f.projects.reduce((sum, p) => sum + p.minutes, 0) : null,
    cards: f.knowledge.cards > 0 ? f.knowledge.cards : null,
    trainings: f.trainings?.count ?? null,
    sleepAverage: f.sleep?.averageMinutes ?? null,
    restDays: f.restDays,
    freeDays: f.freeDays,
  });
  const a = side(now);
  const b = side(before);
  return (Object.keys(a) as CompareRow['key'][]).map((key) => ({ key, now: a[key], before: b[key] })).filter((row) => row.now !== null || row.before !== null);
}

export interface YearReplay {
  facts: ReviewFacts;
  goalsDone: Goal[];
  milestones: { goal: string; title: string; date: ISODate }[];
  projectsDone: string[];
  skills: { title: string; level: 'learning' | 'confident' }[];
  books: string[];
  exams: { date: ISODate; exam: string; scores: string }[];
  events: { date: ISODate; title: string }[];
  habits: { title: string; from: ISODate; archived: boolean; days: number }[];
  balance: AreaTime[];
  /** The person's own words from the reviews they saved during the year, oldest first. */
  words: { id: string; kind: string; start: ISODate; text: string }[];
}

/** The year as the records hold it. Lists are empty where nothing was recorded; nothing is filled in. */
export function yearReplay(data: AppData, today: ISODate): YearReplay {
  const facts = reviewFacts(data, periodOf('year', toISO(YEAR, 1, 1)), today);
  const inYear = (d: ISODate | null | undefined): d is ISODate => typeof d === 'string' && isInYear(d);
  return {
    facts,
    goalsDone: data.goals.filter((g) => g.state === 'done'),
    milestones: data.goals.flatMap((g) => g.milestones.filter((m) => m.done && inYear(m.doneAt)).map((m) => ({ goal: g.title, title: m.title, date: m.doneAt as ISODate }))).sort((a, b) => a.date.localeCompare(b.date)),
    projectsDone: data.dev.projects.filter((p) => p.state === 'done').map((p) => p.name),
    skills: data.dev.skills.filter((s) => s.level !== 'todo').map((s) => ({ title: s.title, level: s.level as 'learning' | 'confident' })),
    books: data.kb.materials.filter((m) => m.state === 'done' && inYear(m.finishedAt)).map((m) => m.title),
    exams: [...data.study.results].filter((r) => inYear(r.date)).sort((a, b) => a.date.localeCompare(b.date)).map((r) => ({ date: r.date, exam: r.exam, scores: Object.entries(r.scores).map(([k, v]) => `${k} ${v}`).join(', ') })),
    events: [
      ...data.karate.awards.filter((a) => inYear(a.date)).map((a) => ({ date: a.date, title: a.event ? `${a.title} — ${a.event}` : a.title })),
      ...data.karate.gradings.filter((g) => g.result === 'passed' && inYear(g.date)).map((g) => ({ date: g.date, title: g.rank })),
    ].sort((a, b) => a.date.localeCompare(b.date)),
    // Habits as they changed over the year: when each began, whether it was put away, and on how many days it was marked.
    // No runs of days are counted and no gaps are pointed out.
    habits: data.life.habits.filter((h) => h.from <= YEAR_END).map((h) => ({ title: h.title, from: h.from, archived: h.archived, days: (data.life.marks[h.id] ?? []).filter((d) => isInYear(d)).length })),
    balance: lifeBalance(data, YEAR_START, YEAR_END),
    words: [...data.reviews].sort((a, b) => a.start.localeCompare(b.start)).flatMap((r) => [r.good, r.hard, r.next].filter((text) => text.trim() !== '').map((text) => ({ id: r.id, kind: r.kind, start: r.start, text }))),
  };
}

/** A table as CSV text that spreadsheet programs open with Cyrillic intact (the mark at the start says UTF-8). */
export function toCsv(rows: (string | number | null)[][]): string {
  const cell = (v: string | number | null) => {
    const text = v === null ? '' : String(v);
    // A cell that starts with a formula sign is written as text, so a spreadsheet does not run it.
    const safe = /^[=+\-@\t\r]/.test(text) && typeof v === 'string' ? `'${text}` : text;
    return /[",\n\r;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return `\ufeff${rows.map((row) => row.map(cell).join(',')).join('\r\n')}\r\n`;
}
