import type { ISODate, Task } from './types';

/** Not in the trash. */
export const isLive = (task: Task) => task.deletedAt === null;

/** Has a day in the calendar: live and out of the inbox. */
export const isScheduled = (task: Task) => isLive(task) && !task.inbox;

/** Still to be done. */
export const isOpen = (task: Task) => task.status === 'planned' || task.status === 'in_progress' || task.status === 'moved';

/**
 * Takes time in its day and counts in the statistics. Cancelled and paused tasks do neither,
 * so cancelling or pausing never makes the numbers worse.
 */
export const countsInPlan = (task: Task) => isScheduled(task) && task.status !== 'skipped' && task.status !== 'paused';

export const subtaskProgress = (task: Task) => ({ done: task.subtasks.filter((s) => s.done).length, total: task.subtasks.length });

/** Open tasks whose deadline is on or before `until` (overdue ones included), nearest first. */
export function upcomingDeadlines(tasks: Task[], until: ISODate): Task[] {
  return tasks
    .filter((t) => isLive(t) && isOpen(t) && t.deadline !== null && t.deadline <= until)
    .sort((a, b) => a.deadline!.localeCompare(b.deadline!) || a.id.localeCompare(b.id));
}

export function normalizeTags(text: string): string[] {
  return [...new Set(text.split(',').map((t) => t.trim().toLocaleLowerCase()).filter(Boolean))].slice(0, 12);
}
