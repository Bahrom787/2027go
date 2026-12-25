import { planYear, type PlanInput } from './schedule';
import { isLive, isOpen } from './tasks';
import type { AppData, Goal, GoalChange, GoalState, ISODate, Metric, Milestone } from './types';

export const isActive = (goal: Goal) => goal.state === 'active';

/** Stages reached, counted by weight. `percent` is null when the goal has no stages: there is nothing to show. */
export function milestoneProgress(goal: Goal): { done: number; total: number; percent: number | null } {
  const total = goal.milestones.length;
  const done = goal.milestones.filter((m) => m.done).length;
  const weight = goal.milestones.reduce((sum, m) => sum + m.weight, 0);
  const reached = goal.milestones.reduce((sum, m) => sum + (m.done ? m.weight : 0), 0);
  return { done, total, percent: weight > 0 ? (reached / weight) * 100 : null };
}

/** The latest recorded value of an indicator, or its starting value when nothing is recorded yet. */
export const metricValue = (metric: Metric): number => metric.log.at(-1)?.value ?? metric.start;

/** How far the indicator has come from its start to its target, 0–100; null when start and target coincide. */
export function metricProgress(metric: Metric): number | null {
  if (metric.target === metric.start) return null;
  const part = (metricValue(metric) - metric.start) / (metric.target - metric.start);
  return Math.min(100, Math.max(0, part * 100));
}

/** Stages of active goals that have a day and are not reached yet, up to a date, nearest first. */
export function milestonesDue(goals: Goal[], until: ISODate): { goal: Goal; milestone: Milestone }[] {
  return goals
    .filter(isActive)
    .flatMap((goal) => goal.milestones.filter((m) => !m.done && m.due !== null && m.due <= until).map((milestone) => ({ goal, milestone })))
    .sort((a, b) => a.milestone.due!.localeCompare(b.milestone.due!) || a.milestone.id.localeCompare(b.milestone.id));
}

export const milestonesOn = (goals: Goal[], date: ISODate) => goals.filter(isActive).flatMap((goal) => goal.milestones.filter((m) => m.due === date).map((milestone) => ({ goal, milestone })));

const HISTORY_LIMIT = 200;
export const withChange = (goal: Goal, change: GoalChange): Goal => ({ ...goal, history: [...goal.history, change].slice(-HISTORY_LIMIT) });

/** The history entry a change of state leaves. */
export function stateChange(from: GoalState, to: GoalState): GoalChange['kind'] {
  if (to === 'paused') return 'paused';
  if (to === 'done') return 'done';
  if (to === 'archived') return 'archived';
  return from === 'paused' ? 'resumed' : 'restored';
}

export interface StatePreview {
  /** Planned sessions from today on that leave the schedule. */
  removed: number;
  removedMinutes: number;
  /** Sessions the person moved or made by hand: they stay where they are. */
  kept: number;
  /** Sessions that come back to the schedule. */
  added: number;
  /** Sessions that do not fit their weeks within the limits. */
  unplaced: number;
}

/**
 * What changing the state of a goal does to the schedule, worked out by the real planner on a copy of the data.
 * Nothing is changed until the person confirms.
 */
export function previewState(data: AppData, goalId: string, state: GoalState, today: ISODate): StatePreview {
  const mine = (plan: Pick<PlanInput, 'tasks'>) => plan.tasks.filter((t) => t.goalId === goalId && t.date >= today && isLive(t) && isOpen(t));
  const before = mine(data);
  const next = planYear({ ...data, goals: data.goals.map((g) => (g.id === goalId ? { ...g, state } : g)) }, today);
  const after = mine(next);
  const afterIds = new Set(after.map((t) => t.id));
  const beforeIds = new Set(before.map((t) => t.id));
  const gone = before.filter((t) => !afterIds.has(t.id));
  return {
    removed: gone.length,
    removedMinutes: gone.reduce((sum, t) => sum + t.minutes, 0),
    kept: state === 'active' ? 0 : after.length,
    added: after.filter((t) => !beforeIds.has(t.id)).length,
    unplaced: state === 'active' ? next.unplaced.filter((u) => u.goalId === goalId && u.date >= today).length : 0,
  };
}
