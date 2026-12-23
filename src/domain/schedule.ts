import { diffDays, isInYear, weekOf, weekdayOf, yearDays, YEAR_END, YEAR_START } from './dates';
import { weekdayCapacity } from './profile';
import type { Goal, ISODate, Profile, Settings, Task, Unplaced } from './types';

export interface PlanInput {
  goals: Goal[];
  tasks: Task[];
  unplaced: Unplaced[];
  profile?: Profile | null;
  settings: Pick<Settings, 'dailyLimitMinutes' | 'restWeekdays' | 'reserveMinutes'>;
}

export interface PlanResult {
  tasks: Task[];
  unplaced: Unplaced[];
}

/** Stable id of a generated session: one per goal per pattern date. */
export function autoId(goalId: string, patternDate: ISODate): string {
  return `auto:${goalId}:${patternDate}`;
}

/** Minutes that count towards a day's load. A skipped task takes no time. */
export function loadOf(task: Task): number {
  return task.status === 'skipped' ? 0 : task.minutes;
}

const byPriority = (a: Goal, b: Goal) =>
  b.priority - a.priority || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);

/**
 * Fills the year with sessions for every goal, from `fromDate` to 31 December 2027.
 *
 * Rules:
 * - history is never rewritten: done, skipped, hand-made and hand-edited tasks stay as they are;
 * - a day never receives more generated minutes than its capacity: the daily limit,
 *   lowered on days whose fixed commitments and sleep leave less free time;
 * - rest days receive no generated sessions;
 * - when a day is full, a session moves to the nearest free day of the same week;
 * - a session that fits nowhere in its week is reported in `unplaced` instead of
 *   being squeezed in, so the plan stays honest about what does not fit.
 */
export function planYear(input: PlanInput, fromDate: ISODate): PlanResult {
  const from = fromDate < YEAR_START ? YEAR_START : fromDate;
  const goalIds = new Set(input.goals.map((g) => g.id));
  const keptUnplaced = input.unplaced.filter((u) => u.date < from && goalIds.has(u.goalId));
  if (from > YEAR_END) return { tasks: input.tasks, unplaced: keptUnplaced };

  const capacity = weekdayCapacity(input.profile ?? null, input.settings);
  const rest = new Set<number>(input.settings.restWeekdays);

  const kept = input.tasks.filter(
    (t) =>
      !(t.origin === 'auto' && !t.locked && t.status === 'planned' && (t.patternDate ?? t.date) >= from),
  );
  const keptIds = new Set(kept.map((t) => t.id));
  const load = new Map<ISODate, number>();
  const goalOnDay = new Set<string>();
  for (const t of kept) {
    load.set(t.date, (load.get(t.date) ?? 0) + loadOf(t));
    if (t.goalId) goalOnDay.add(`${t.goalId}|${t.date}`);
  }

  const created: Task[] = [];
  const place = (goal: Goal, patternDate: ISODate, date: ISODate) => {
    created.push({
      id: autoId(goal.id, patternDate),
      goalId: goal.id,
      title: '',
      date,
      minutes: goal.minutesPerSession,
      slot: goal.slot,
      status: 'planned',
      doneMinutes: null,
      origin: 'auto',
      locked: false,
      patternDate,
    });
    load.set(date, (load.get(date) ?? 0) + goal.minutesPerSession);
    goalOnDay.add(`${goal.id}|${date}`);
  };
  const fits = (goal: Goal, date: ISODate) =>
    !rest.has(weekdayOf(date)) &&
    !goalOnDay.has(`${goal.id}|${date}`) &&
    (load.get(date) ?? 0) + goal.minutesPerSession <= capacity[weekdayOf(date)]!;

  // Pass 1: put every session on the day its weekly pattern asks for.
  const goals = [...input.goals].sort(byPriority);
  const overflow: { goal: Goal; date: ISODate }[] = [];
  for (const date of yearDays()) {
    if (date < from) continue;
    const weekday = weekdayOf(date);
    for (const goal of goals) {
      if (date < goal.startDate || date > goal.endDate) continue;
      if (!goal.weekdays.includes(weekday)) continue;
      if (keptIds.has(autoId(goal.id, date))) continue;
      if (fits(goal, date)) place(goal, date, date);
      else overflow.push({ goal, date });
    }
  }

  // Pass 2: sessions that did not fit look for the nearest free day of their week.
  const unplaced: Unplaced[] = [...keptUnplaced];
  overflow.sort((a, b) => byPriority(a.goal, b.goal) || a.date.localeCompare(b.date));
  for (const { goal, date } of overflow) {
    const options = weekOf(date)
      .filter((d) => d !== date && d >= from && isInYear(d) && d >= goal.startDate && d <= goal.endDate)
      .sort((a, b) => Math.abs(diffDays(date, a)) - Math.abs(diffDays(date, b)) || b.localeCompare(a));
    const target = options.find((d) => fits(goal, d));
    if (target) place(goal, date, target);
    else {
      unplaced.push({
        goalId: goal.id,
        date,
        minutes: goal.minutesPerSession,
        reason: rest.has(weekdayOf(date)) ? 'rest' : 'overload',
      });
    }
  }

  const tasks = [...kept, ...created].sort(
    (a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id),
  );
  return { tasks, unplaced };
}

/** Planned minutes on a day, optionally ignoring one task (used while editing it). */
export function dayLoad(tasks: Task[], date: ISODate, exceptId?: string): number {
  let sum = 0;
  for (const t of tasks) if (t.date === date && t.id !== exceptId) sum += loadOf(t);
  return sum;
}
