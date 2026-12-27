import { addDays, diffDays, weekdayOf, weekOf, weekStart, weekDays } from './dates';
import type { Habit, HabitStage, ISODate, Life, WeekStartDay } from './types';

export const RHYTHM_KINDS = ['daily', 'weekdays', 'perWeek', 'interval'] as const;

/** A paused habit asks for nothing: no day of the pause is ever shown as open. */
export function isPaused(habit: Habit, date: ISODate): boolean {
  return habit.pausedFrom !== null && date >= habit.pausedFrom && (habit.pausedUntil === null || date <= habit.pausedUntil);
}

const marksOf = (life: Pick<Life, 'marks'>, habitId: string): ISODate[] => life.marks[habitId] ?? [];
export const isMarked = (life: Pick<Life, 'marks'>, habitId: string, date: ISODate) => marksOf(life, habitId).includes(date);

/** How many times a habit was marked within the week of a date. */
export function marksInWeek(life: Pick<Life, 'marks'>, habitId: string, date: ISODate): number {
  const week = new Set(weekOf(date));
  return marksOf(life, habitId).filter((d) => week.has(d)).length;
}

/**
 * Whether a habit asks for attention on a day. A habit "a few times a week" is offered every day
 * until the week's number is reached; after that the week is complete and it stops asking.
 */
export function isDueOn(habit: Habit, date: ISODate, life: Pick<Life, 'marks'>): boolean {
  if (habit.archived || date < habit.from || isPaused(habit, date)) return false;
  const rhythm = habit.rhythm;
  if (rhythm.kind === 'daily') return true;
  if (rhythm.kind === 'weekdays') return rhythm.weekdays.includes(weekdayOf(date));
  if (rhythm.kind === 'interval') return diffDays(habit.from, date) % rhythm.every === 0;
  return isMarked(life, habit.id, date) || marksInWeek(life, habit.id, date) < rhythm.times;
}

export interface HabitToday {
  habit: Habit;
  done: boolean;
  stage: HabitStage | null;
}

/** The step of a habit in force on a day: the latest one that has started. */
export function stageOn(habit: Habit, date: ISODate): HabitStage | null {
  return habit.stages.filter((s) => s.from <= date).sort((a, b) => b.from.localeCompare(a.from))[0] ?? null;
}

/** Habits of a day, those with a time first and in the order of that time. A done habit stays in the list. */
export function habitsOn(life: Life, date: ISODate): HabitToday[] {
  return life.habits
    .filter((habit) => isDueOn(habit, date, life) || (isMarked(life, habit.id, date) && !habit.archived))
    .map((habit) => ({ habit, done: isMarked(life, habit.id, date), stage: stageOn(habit, date) }))
    .sort((a, b) => (a.habit.time ?? '99').localeCompare(b.habit.time ?? '99') || a.habit.title.localeCompare(b.habit.title));
}

export function toggleMark(marks: Life['marks'], habitId: string, date: ISODate): Life['marks'] {
  const days = marks[habitId] ?? [];
  return { ...marks, [habitId]: days.includes(date) ? days.filter((d) => d !== date) : [...days, date].sort() };
}

/** `done` — marked; `open` — was offered and not marked; `off` — not a day of this habit; `paused`; `ahead` — after today. */
export type HistoryState = 'done' | 'open' | 'off' | 'paused' | 'ahead';
export const HISTORY_WEEKS = 5;

/**
 * The last weeks of a habit, day by day, Monday first. An unmarked day is only "open":
 * there are no streaks to lose and nothing is counted against the person.
 */
export function historyOf(habit: Habit, life: Pick<Life, 'marks'>, today: ISODate, weeks: number = HISTORY_WEEKS, start: WeekStartDay = 'monday'): { date: ISODate; state: HistoryState }[][] {
  const first = addDays(weekDays(today, start)[0]!, -7 * (weeks - 1));
  return Array.from({ length: weeks }, (_, w) =>
    weekDays(addDays(first, 7 * w), start).map((date) => {
      const state: HistoryState = isMarked(life, habit.id, date) ? 'done' : date > today ? 'ahead' : isPaused(habit, date) ? 'paused' : isDueOn(habit, date, life) ? 'open' : 'off';
      return { date, state };
    }),
  );
}

/** How many times a habit was marked from a day to another, both included. A plain count, not a score. */
export function marksBetween(life: Pick<Life, 'marks'>, habitId: string, from: ISODate, to: ISODate): number {
  return marksOf(life, habitId).filter((d) => d >= from && d <= to).length;
}

/**
 * Minutes that habits with a stated length take on a day. Only habits tied to days count here:
 * a habit "a few times a week" has no fixed day, so its time is counted for the week as a whole.
 */
export function habitMinutesOn(life: Pick<Life, 'habits'>, date: ISODate): number {
  return life.habits
    .filter((h) => h.minutes !== null && h.rhythm.kind !== 'perWeek' && isDueOn(h, date, { marks: {} }))
    .reduce((sum, h) => sum + (h.minutes ?? 0), 0);
}

/** Minutes a week of habits takes in all, including those done on any day of the week. */
export function habitMinutesInWeek(life: Pick<Life, 'habits'>, date: ISODate): number {
  const flexible = life.habits
    .filter((h) => h.minutes !== null && h.rhythm.kind === 'perWeek' && !h.archived && h.from <= addDays(weekStart(date), 6) && !isPaused(h, date))
    .reduce((sum, h) => sum + (h.minutes ?? 0) * (h.rhythm.kind === 'perWeek' ? h.rhythm.times : 0), 0);
  return weekOf(date).reduce((sum, d) => sum + habitMinutesOn(life, d), flexible);
}

/** Removes a habit together with its marks. */
export function withoutHabit(life: Life, id: string): Life {
  const { [id]: _gone, ...marks } = life.marks;
  return { ...life, habits: life.habits.filter((h) => h.id !== id), marks };
}
