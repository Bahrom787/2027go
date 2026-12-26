import { applyProposal, applyRequest, rebalance, type PlanRequest, type Proposal } from './adaptive';
import { addDays, clampToYear, isInYear, YEAR_END } from './dates';
import { capacityOn } from './day';
import { loadOf } from './schedule';
import type { AppData, DayMode, ISODate, ScheduleEvent } from './types';

/** A change of plans the person wants to try out before deciding. */
export type Scenario =
  | { kind: 'mode'; mode: Exclude<DayMode, 'normal'>; from: ISODate; to: ISODate }
  | { kind: 'event'; event: ScheduleEvent }
  | { kind: 'cancel'; eventId: string; date: ISODate }
  | { kind: 'limit'; minutes: number };

export interface GoalEffect {
  goalId: string | null;
  title: string;
  moved: number;
  dropped: number;
}

export interface WhatIf {
  /** What would be applied if the person agreed: the request (or new settings) and the moves of tasks. */
  request: PlanRequest | null;
  limit: number | null;
  proposal: Proposal;
  moved: number;
  /** Tasks with no room within two weeks: they would leave the plan rather than pile up. */
  dropped: number;
  /** Days whose tasks change. */
  days: ISODate[];
  goals: GoalEffect[];
  /** Days of the period that would still hold more than they can, for example because of fixed times. */
  overloaded: ISODate[];
}

function requestOf(scenario: Scenario): PlanRequest | null {
  if (scenario.kind === 'mode') return { kind: 'mode', mode: scenario.mode, from: scenario.from, to: scenario.to };
  if (scenario.kind === 'event') return { kind: 'event', event: scenario.event };
  if (scenario.kind === 'cancel') return { kind: 'cancel', eventId: scenario.eventId, date: scenario.date };
  return null;
}

/** The days a scenario touches directly: where tasks may no longer fit. */
function spanOf(scenario: Scenario, today: ISODate): { from: ISODate; to: ISODate } {
  const start = clampToYear(today);
  // Days already past are not planned again.
  if (scenario.kind === 'mode') return { from: [scenario.from, start].sort()[1] as ISODate, to: scenario.to };
  if (scenario.kind === 'event') return { from: scenario.event.date ?? start, to: scenario.event.date ?? YEAR_END };
  if (scenario.kind === 'cancel') return { from: scenario.date, to: scenario.date };
  return { from: start, to: YEAR_END };
}

/**
 * Plays a scenario on a copy of the data and reports what would change. Nothing is saved: the person sees the
 * result and decides. The same limits as everywhere apply — the day's and the week's limit, the protected
 * reserve, sleep and rest — so the planner never "solves" a scenario by overloading other days.
 */
export function simulate(data: AppData, scenario: Scenario, today: ISODate): WhatIf {
  const request = requestOf(scenario);
  const limit = scenario.kind === 'limit' ? Math.round(scenario.minutes) : null;
  let next = request ? applyRequest(data, request) : data;
  if (limit !== null) next = { ...next, settings: { ...next.settings, dailyLimitMinutes: limit } };
  const span = spanOf(scenario, today);
  const proposal = isInYear(span.from) ? rebalance(next, span.from, span.to, today) : { changes: [] };
  const after = applyProposal(next, proposal);

  const byGoal = new Map<string, GoalEffect>();
  const days = new Set<ISODate>();
  let moved = 0;
  let dropped = 0;
  for (const change of proposal.changes) {
    const task = data.tasks.find((t) => t.id === change.taskId);
    if (!task) continue;
    const key = task.goalId ?? '';
    const goal = data.goals.find((g) => g.id === task.goalId);
    const effect = byGoal.get(key) ?? { goalId: task.goalId, title: goal?.title ?? task.title, moved: 0, dropped: 0 };
    if (change.kind === 'move') {
      moved++;
      effect.moved++;
      days.add(change.from);
      days.add(change.to);
    } else {
      dropped++;
      effect.dropped++;
      days.add(change.date);
    }
    byGoal.set(key, effect);
  }

  const overloaded: ISODate[] = [];
  for (let date = span.from; date <= span.to && isInYear(date); date = addDays(date, 1)) {
    const load = after.tasks.filter((t) => t.date === date).reduce((sum, t) => sum + loadOf(t), 0);
    if (load > Math.max(0, capacityOn(after, date))) overloaded.push(date);
  }
  return { request, limit, proposal, moved, dropped, days: [...days].sort(), goals: [...byGoal.values()].sort((a, b) => b.moved + b.dropped - (a.moved + a.dropped)), overloaded };
}
