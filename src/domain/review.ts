import { knowledgeFacts } from './kb';
import { addDays, daysInMonth, isInYear, monthOf, toISO, weekStart, YEAR } from './dates';
import { capacityOn, isRestDay, modeOn } from './day';
import { summarize, type Progress } from './progress';
import { dayLoad } from './schedule';
import { isScheduled } from './tasks';
import { projectMinutes } from './dev';
import type { AppData, DevProject, Goal, ISODate, Metric, Milestone, MockResult, ReviewKind, ReviewSnapshot } from './types';
import { sleepMinutes } from './wellbeing';

export type { ReviewKind } from './types';

export interface Period {
  kind: ReviewKind;
  start: ISODate;
  end: ISODate;
}

/** The day, the week (Monday to Sunday), the month, the quarter or the year a date belongs to. */
export function periodOf(kind: ReviewKind, date: ISODate): Period {
  if (kind === 'day') return { kind, start: date, end: date };
  if (kind === 'week') {
    const start = weekStart(date);
    return { kind, start, end: addDays(start, 6) };
  }
  if (kind === 'year') return { kind, start: toISO(YEAR, 1, 1), end: toISO(YEAR, 12, 31) };
  const month = monthOf(date);
  if (kind === 'quarter') {
    const last = Math.ceil(month / 3) * 3;
    return { kind, start: toISO(YEAR, last - 2, 1), end: toISO(YEAR, last, daysInMonth(last)) };
  }
  return { kind, start: toISO(YEAR, month, 1), end: toISO(YEAR, month, daysInMonth(month)) };
}

export const quarterOf = (date: ISODate) => Math.ceil(monthOf(date) / 3);

export function reviewId(period: Pick<Period, 'kind' | 'start'>): string {
  if (period.kind === 'day') return `d-${period.start}`;
  if (period.kind === 'week') return `w-${period.start}`;
  if (period.kind === 'quarter') return `q-${YEAR}-${quarterOf(period.start)}`;
  if (period.kind === 'year') return `y-${YEAR}`;
  return `m-${period.start.slice(0, 7)}`;
}

/** The period before or after; null where it would leave the year. */
export function shiftPeriod(period: Period, step: -1 | 1): Period | null {
  if (period.kind === 'year') return null;
  if (period.kind === 'day') {
    const date = addDays(period.start, step);
    return isInYear(date) ? periodOf('day', date) : null;
  }
  const date = period.kind === 'week' ? addDays(period.start, step * 7) : step === 1 ? addDays(period.end, 1) : addDays(period.start, -1);
  if (period.kind !== 'week' && !isInYear(date)) return null;
  const next = periodOf(period.kind, date);
  return isInYear(next.start) || isInYear(next.end) ? next : null;
}

export interface ReviewFacts {
  period: Period;
  /** The plan of the period: everything scheduled and what was marked done. Cancelled and paused tasks are not in it. */
  plan: Progress;
  /** Tasks the person moved to another day, and tasks they cancelled or paused: changes, not failures. */
  moved: number;
  released: number;
  goals: { goal: Goal; plan: Progress }[];
  milestones: { goal: Goal; milestone: Milestone }[];
  /** Indicators with a value recorded in the period: where they stood before it and where they stand at its end. */
  metrics: { goal: Goal; metric: Metric; from: number; to: number }[];
  /** Projects worked on in the period: minutes from done tasks and journal entries, and stages finished. */
  projects: { project: DevProject; minutes: number; stages: string[] }[];
  knowledge: ReturnType<typeof knowledgeFacts>;
  mocks: MockResult[];
  practicesDone: number;
  sleep: { nights: number; averageMinutes: number } | null;
  trainings: { count: number; minutes: number } | null;
  /** Days of rest by the person's own settings, and days they marked as easy or as recovery. */
  restDays: number;
  easyDays: number;
  /** Days of the period with nothing scheduled at all. */
  freeDays: number;
  /** The period that follows: how much is planned against what the person allows themselves. Null past the end of the year. */
  ahead: { plannedMinutes: number; roomMinutes: number; unplaced: number } | null;
  /** For a day: minutes that stayed free within what the person allows themselves; null for longer periods. */
  freeMinutes: number | null;
  /** False when the period holds no records of any kind: the review then says so instead of showing zeros. */
  hasData: boolean;
}

/** Everything a review shows, read from the data as it is now. Nothing here is stored or estimated. */
export function reviewFacts(data: AppData, period: Period, today: ISODate): ReviewFacts {
  const inside = (date: ISODate) => date >= period.start && date <= period.end;
  const days: ISODate[] = [];
  for (let d = period.start; d <= period.end; d = addDays(d, 1)) if (isInYear(d)) days.push(d);
  const tasks = data.tasks.filter((t) => isScheduled(t) && inside(t.date));
  const nights = data.life.sleep.filter((e) => inside(e.date));
  const sessions = data.karate.log.filter((e) => inside(e.date));
  const goals = data.goals
    .map((goal) => ({ goal, plan: summarize(tasks.filter((t) => t.goalId === goal.id), today) }))
    .filter((x) => x.plan.sessions > 0);
  const metrics = data.goals.flatMap((goal) =>
    goal.metrics.flatMap((metric) => {
      const within = metric.log.filter((e) => inside(e.date));
      if (within.length === 0) return [];
      const before = metric.log.filter((e) => e.date < period.start).at(-1)?.value ?? metric.start;
      return [{ goal, metric, from: before, to: within.at(-1)!.value }];
    }),
  );
  const next = shiftPeriod(period, 1);
  const nextDays: ISODate[] = [];
  if (next) for (let d = next.start; d <= next.end; d = addDays(d, 1)) if (isInYear(d)) nextDays.push(d);
  const facts: Omit<ReviewFacts, 'hasData'> = {
    period,
    plan: summarize(tasks, today),
    moved: tasks.filter((t) => t.status !== 'skipped' && t.status !== 'paused' && t.patternDate !== null && t.patternDate !== t.date).length,
    released: tasks.filter((t) => t.status === 'skipped' || t.status === 'paused').length,
    goals,
    milestones: data.goals.flatMap((goal) => goal.milestones.filter((m) => m.done && m.doneAt !== null && inside(m.doneAt)).map((milestone) => ({ goal, milestone }))),
    metrics,
    knowledge: knowledgeFacts(data.kb, period.start, period.end),
    projects: data.dev.projects
      .map((project) => ({ project, minutes: projectMinutes(project, data.tasks, period.start, period.end), stages: project.stages.filter((s) => s.state === 'done' && s.doneAt !== null && inside(s.doneAt)).map((s) => s.title) }))
      .filter((x) => x.minutes > 0 || x.stages.length > 0),
    mocks: data.study.results.filter((r) => inside(r.date)).sort((a, b) => a.date.localeCompare(b.date)),
    practicesDone: data.study.practice.filter((p) => p.correct !== null && inside(p.date)).length,
    sleep: nights.length > 0 ? { nights: nights.length, averageMinutes: Math.round(nights.reduce((sum, e) => sum + sleepMinutes(e), 0) / nights.length) } : null,
    trainings: sessions.length > 0 ? { count: sessions.length, minutes: sessions.reduce((sum, e) => sum + e.minutes, 0) } : null,
    restDays: days.filter((d) => isRestDay(data, d)).length,
    easyDays: days.filter((d) => modeOn(data, d) !== 'normal').length,
    freeDays: days.filter((d) => dayLoad(data.tasks, d) === 0).length,
    freeMinutes: period.kind === 'day' && isInYear(period.start) ? Math.max(0, capacityOn(data, period.start) - dayLoad(data.tasks, period.start)) : null,
    ahead: next && nextDays.length > 0
      ? {
          plannedMinutes: nextDays.reduce((sum, d) => sum + dayLoad(data.tasks, d), 0),
          roomMinutes: Math.min(
            nextDays.reduce((sum, d) => sum + (isRestDay(data, d) ? 0 : capacityOn(data, d)), 0),
            next.kind === 'week' ? data.settings.weeklyLimitMinutes : Number.POSITIVE_INFINITY,
          ),
          unplaced: data.unplaced.filter((u) => u.date >= next.start && u.date <= next.end).length,
        }
      : null,
  };
  const hasData = facts.plan.sessions + facts.released + facts.milestones.length + facts.metrics.length + facts.projects.length + facts.knowledge.cards + facts.knowledge.finished.length + facts.knowledge.notes + facts.knowledge.quotes + facts.mocks.length + facts.practicesDone + nights.length + sessions.length > 0;
  return { ...facts, hasData };
}

/** The numbers of a review as they stand now, to be kept with the person's words. */
export function snapshotOf(facts: ReviewFacts, today: ISODate): ReviewSnapshot {
  return {
    takenAt: today,
    sessions: facts.plan.sessions,
    sessionsDone: facts.plan.sessionsDone,
    plannedMinutes: facts.plan.plannedMinutes,
    doneMinutes: facts.plan.doneMinutes,
    moved: facts.moved,
    released: facts.released,
    milestones: facts.milestones.length,
    projectMinutes: facts.projects.reduce((sum, p) => sum + p.minutes, 0),
    mocks: facts.mocks.length,
    cards: facts.knowledge.cards,
    notes: facts.knowledge.notes,
    finished: facts.knowledge.finished.length,
    trainings: facts.trainings?.count ?? 0,
    trainingMinutes: facts.trainings?.minutes ?? 0,
    sleepNights: facts.sleep?.nights ?? 0,
    sleepAverage: facts.sleep?.averageMinutes ?? 0,
    restDays: facts.restDays,
    freeDays: facts.freeDays,
  };
}

/** The fields of a snapshot that differ from the numbers as they stand now: the records were edited after the review was saved. */
export function snapshotDrift(snapshot: ReviewSnapshot, facts: ReviewFacts, today: ISODate): (keyof Omit<ReviewSnapshot, 'takenAt'>)[] {
  const now = snapshotOf(facts, today);
  return (Object.keys(now) as (keyof ReviewSnapshot)[]).filter((key): key is keyof Omit<ReviewSnapshot, 'takenAt'> => key !== 'takenAt' && now[key] !== snapshot[key]);
}
