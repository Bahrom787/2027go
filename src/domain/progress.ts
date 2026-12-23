import { diffDays, YEAR_END, YEAR_START } from './dates';
import { loadOf } from './schedule';
import type { ISODate, Task } from './types';

/** Minutes actually spent on a task. Only a task marked done counts. */
export function doneOf(task: Task): number {
  return task.status === 'done' ? (task.doneMinutes ?? task.minutes) : 0;
}

export interface Progress {
  plannedMinutes: number;
  doneMinutes: number;
  /** 0–100, share of the plan that is actually done. */
  percent: number;
  /** Minutes the plan expected to be done before today. */
  dueMinutes: number;
  /** doneMinutes − dueMinutes: above zero means ahead of the plan. */
  paceMinutes: number;
  sessions: number;
  sessionsDone: number;
  /** Planned sessions whose day has passed without being done. */
  missed: number;
}

/**
 * Progress is computed from the tasks themselves and nothing else:
 * the plan is every scheduled minute (skipped ones included — skipping is not doing),
 * the result is the minutes of tasks marked done.
 */
export function summarize(tasks: Task[], today: ISODate): Progress {
  let plannedMinutes = 0;
  let doneMinutes = 0;
  let dueMinutes = 0;
  let sessionsDone = 0;
  let missed = 0;
  for (const t of tasks) {
    plannedMinutes += t.minutes;
    doneMinutes += doneOf(t);
    if (t.date < today) dueMinutes += t.minutes;
    if (t.status === 'done') sessionsDone++;
    else if (t.date < today) missed++;
  }
  const percent = plannedMinutes === 0 ? 0 : Math.min(100, (doneMinutes / plannedMinutes) * 100);
  return {
    plannedMinutes,
    doneMinutes,
    percent,
    dueMinutes,
    paceMinutes: doneMinutes - dueMinutes,
    sessions: tasks.length,
    sessionsDone,
    missed,
  };
}

/** Number of most recent sessions done in a row, not counting ones still ahead. */
export function streak(tasks: Task[], today: ISODate): number {
  const past = tasks.filter((t) => t.date <= today).sort((a, b) => b.date.localeCompare(a.date));
  let count = 0;
  for (const t of past) {
    if (t.status === 'done') count++;
    else if (t.date === today && t.status === 'planned') continue;
    else break;
  }
  return count;
}

export function groupByDate(tasks: Task[]): Map<ISODate, Task[]> {
  const map = new Map<ISODate, Task[]>();
  for (const t of tasks) {
    const list = map.get(t.date);
    if (list) list.push(t);
    else map.set(t.date, [t]);
  }
  return map;
}

export function groupByGoal(tasks: Task[]): Map<string, Task[]> {
  const map = new Map<string, Task[]>();
  for (const t of tasks) {
    if (!t.goalId) continue;
    const list = map.get(t.goalId);
    if (list) list.push(t);
    else map.set(t.goalId, [t]);
  }
  return map;
}

export type DayState = 'empty' | 'upcoming' | 'partial' | 'done' | 'missed';

export interface DayStats {
  plannedMinutes: number;
  doneMinutes: number;
  count: number;
  doneCount: number;
  /** 0–1, share of the day's planned minutes that is done. */
  ratio: number;
  state: DayState;
  overloaded: boolean;
}

export function dayStats(tasks: Task[] | undefined, date: ISODate, today: ISODate, limit: number): DayStats {
  let plannedMinutes = 0;
  let doneMinutes = 0;
  let count = 0;
  let doneCount = 0;
  for (const t of tasks ?? []) {
    if (t.status === 'skipped') continue;
    count++;
    plannedMinutes += loadOf(t);
    if (t.status === 'done') {
      doneCount++;
      doneMinutes += doneOf(t);
    }
  }
  let state: DayState;
  if (count === 0) state = 'empty';
  else if (doneCount === count) state = 'done';
  else if (doneCount > 0) state = 'partial';
  else state = date < today ? 'missed' : 'upcoming';
  const ratio = plannedMinutes === 0 ? 0 : Math.min(1, doneMinutes / plannedMinutes);
  return { plannedMinutes, doneMinutes, count, doneCount, ratio, state, overloaded: plannedMinutes > limit };
}

/** Where today stands relative to 2027. */
export function yearPosition(today: ISODate): { daysUntilStart: number; elapsedDays: number; percent: number } {
  if (today < YEAR_START) return { daysUntilStart: diffDays(today, YEAR_START), elapsedDays: 0, percent: 0 };
  const elapsedDays = today > YEAR_END ? 365 : diffDays(YEAR_START, today) + 1;
  return { daysUntilStart: 0, elapsedDays, percent: (elapsedDays / 365) * 100 };
}
