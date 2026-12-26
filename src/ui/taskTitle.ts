import type { Goal, Task } from '../domain/types';

/** A task's title, or its goal's when the task has none of its own. */
export function taskTitle(task: Task, goals: Map<string, Goal>): string {
  return task.title || (task.goalId ? (goals.get(task.goalId)?.title ?? '') : '');
}
