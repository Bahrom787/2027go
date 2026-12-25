import { addDays, clampToYear, isInYear, weekStart } from './dates';
import { capacityOn, isRestDay } from './day';
import { dayLoad, loadOf } from './schedule';
import { TASK_EXTRAS } from './defaults';
import type { AppData, ISODate, Task } from './types';

/** Minutes one review is expected to take. An estimate, shown to the person next to the plan. */
export const REVIEW_COST = { card: 1, mistake: 3 } as const;
/** A review session is never longer than this; what does not fit simply waits for the next one. */
export const REVIEW_SESSION_MAX = 30;
/** How far ahead reviews are planned, and how many days a session may be put off to find free time. */
export const REVIEW_HORIZON = 14;
export const REVIEW_SHIFT = 3;

const PREFIX = 'review:';
export const isReviewTask = (task: Pick<Task, 'id'>) => task.id.startsWith(PREFIX);

export interface ReviewSession {
  date: ISODate;
  items: number;
  minutes: number;
}

export interface ReviewPlan {
  sessions: ReviewSession[];
  /** Days whose reviews found no free time nearby. They are not owed: the items wait in the review queue. */
  waiting: { date: ISODate; items: number }[];
}

/**
 * Finds time for the reviews that are already due or fall due within the horizon.
 *
 * A session goes to the day its items fall due or, when that day is full, to one of the next few days.
 * It never goes to a rest day, never above what the day can take after sleep, events, the reserve and
 * the daily limit, and never above the weekly limit. Nothing is saved here: the plan is shown first.
 */
export function planReviews(data: AppData, today: ISODate): ReviewPlan {
  const start = clampToYear(today);
  const due = new Map<ISODate, { items: number; minutes: number }>();
  const count = (date: ISODate, minutes: number) => {
    const day = date < start ? start : date;
    if (!isInYear(day) || day > addDays(start, REVIEW_HORIZON - 1)) return;
    const sum = due.get(day) ?? { items: 0, minutes: 0 };
    due.set(day, { items: sum.items + 1, minutes: sum.minutes + minutes });
  };
  for (const card of data.study.cards) count(card.due, REVIEW_COST.card);
  for (const mistake of data.study.mistakes) if (!mistake.resolved) count(mistake.due, REVIEW_COST.mistake);

  // Sessions planned earlier are being replaced, so their time counts as free.
  const others = data.tasks.filter((t) => !(isReviewTask(t) && t.status === 'planned' && t.date >= start));
  const week = new Map<ISODate, number>();
  for (const task of others) week.set(weekStart(task.date), (week.get(weekStart(task.date)) ?? 0) + loadOf(task));
  const taken = new Map<ISODate, ReviewSession>();
  const fits = (date: ISODate, minutes: number) => {
    if (!isInYear(date) || isRestDay(data, date)) return false;
    const mine = taken.get(date)?.minutes ?? 0;
    if (mine + minutes > REVIEW_SESSION_MAX) return false;
    if (dayLoad(others, date) + mine + minutes > capacityOn(data, date)) return false;
    return (week.get(weekStart(date)) ?? 0) + minutes <= data.settings.weeklyLimitMinutes;
  };

  const waiting: ReviewPlan['waiting'] = [];
  for (const [date, { items, minutes }] of [...due].sort(([a], [b]) => a.localeCompare(b))) {
    const length = Math.min(REVIEW_SESSION_MAX, Math.max(5, Math.ceil(minutes / 5) * 5));
    const day = Array.from({ length: REVIEW_SHIFT + 1 }, (_, i) => addDays(date, i)).find((d) => fits(d, length));
    if (!day) {
      waiting.push({ date, items });
      continue;
    }
    const session = taken.get(day) ?? { date: day, items: 0, minutes: 0 };
    taken.set(day, { date: day, items: session.items + items, minutes: session.minutes + length });
    week.set(weekStart(day), (week.get(weekStart(day)) ?? 0) + length);
  }
  return { sessions: [...taken.values()].sort((a, b) => a.date.localeCompare(b.date)), waiting };
}

/** Turns an accepted plan into tasks of the person's own, one per day. */
export function reviewTasks(plan: ReviewPlan, title: (items: number) => string): Task[] {
  return plan.sessions.map((s) => ({
    ...TASK_EXTRAS, id: `${PREFIX}${s.date}`, goalId: null, title: title(s.items), date: s.date, minutes: s.minutes, slot: 'day', time: null,
    status: 'planned', doneMinutes: null, origin: 'manual', locked: false, patternDate: null,
  }));
}

/** Replaces review sessions that are still planned with the accepted ones. Finished ones stay in the history. */
export function withReviewTasks(tasks: Task[], next: Task[], today: ISODate): Task[] {
  const start = clampToYear(today);
  const kept = tasks.filter((t) => !(isReviewTask(t) && t.status === 'planned' && t.date >= start));
  return [...kept, ...next.filter((t) => !kept.some((k) => k.id === t.id))];
}
