import { addDays, isInYear, weekStart } from './dates';
import { capacityOn, isRestDay } from './day';
import { loadOf } from './schedule';
import { countsInPlan, isScheduled } from './tasks';
import type { AppData, DayMode, ISODate, ScheduleEvent, Task } from './types';

/** What the person tells the app when plans change. */
export type PlanRequest =
  | { kind: 'event'; event: ScheduleEvent }
  | { kind: 'cancel'; eventId: string; date: ISODate }
  | { kind: 'mode'; from: ISODate; to: ISODate; mode: DayMode };

export type Change =
  | { kind: 'move'; taskId: string; from: ISODate; to: ISODate }
  | { kind: 'drop'; taskId: string; date: ISODate };

/** A set of changes shown to the person first and applied only after they agree. */
export interface Proposal {
  changes: Change[];
}

/** Applies the request itself (the new event, the cancellation, the mode) without touching tasks. */
export function applyRequest(data: AppData, request: PlanRequest): AppData {
  if (request.kind === 'event') return { ...data, events: [...data.events, request.event] };
  if (request.kind === 'cancel') {
    const events = data.events.flatMap((e) => {
      if (e.id !== request.eventId) return [e];
      if (!e.repeat) return [];
      return [{ ...e, repeat: { ...e.repeat, skip: [...e.repeat.skip, request.date] } }];
    });
    return { ...data, events };
  }
  const dayModes = { ...data.dayModes };
  for (let date = request.from; date <= request.to; date = addDays(date, 1)) {
    if (request.mode === 'normal') delete dayModes[date];
    else dayModes[date] = request.mode;
  }
  return { ...data, dayModes };
}

/** Days after `date` searched for room. Beyond this a task is taken off the plan instead of piling up. */
const HORIZON_DAYS = 14;

function priorityOf(data: AppData, task: Task): number {
  return data.goals.find((g) => g.id === task.goalId)?.priority ?? task.priority;
}

class Loads {
  private day = new Map<ISODate, number>();
  private week = new Map<ISODate, number>();
  private goalDay = new Set<string>();
  constructor(private data: AppData) {
    for (const t of data.tasks) this.add(t, t.date);
  }
  add(task: Task, date: ISODate) {
    this.day.set(date, (this.day.get(date) ?? 0) + loadOf(task));
    this.week.set(weekStart(date), (this.week.get(weekStart(date)) ?? 0) + loadOf(task));
    if (task.goalId && countsInPlan(task)) this.goalDay.add(`${task.goalId}|${date}`);
  }
  remove(task: Task, date: ISODate) {
    this.day.set(date, (this.day.get(date) ?? 0) - loadOf(task));
    this.week.set(weekStart(date), (this.week.get(weekStart(date)) ?? 0) - loadOf(task));
    if (task.goalId) this.goalDay.delete(`${task.goalId}|${date}`);
  }
  of(date: ISODate) {
    return this.day.get(date) ?? 0;
  }
  /** A session of a goal keeps the rules of the schedule: no rest days, nothing before the goal starts or after it ends. */
  private suitsGoal(task: Task, date: ISODate) {
    if (!task.goalId) return true;
    const goal = this.data.goals.find((g) => g.id === task.goalId);
    return !isRestDay(this.data, date) && (!goal || (date >= goal.startDate && date <= goal.endDate));
  }
  fits(task: Task, date: ISODate) {
    return (
      this.suitsGoal(task, date) &&
      !(task.goalId && this.goalDay.has(`${task.goalId}|${date}`)) &&
      this.of(date) + task.minutes <= capacityOn(this.data, date) &&
      (this.week.get(weekStart(date)) ?? 0) + task.minutes <= this.data.settings.weeklyLimitMinutes
    );
  }
}

/** A task the engine may move: still planned and without a time the person fixed. */
const waiting = (task: Task) => isScheduled(task) && (task.status === 'planned' || task.status === 'moved');
const movable = (task: Task) => waiting(task) && task.time === null;

function relocate(loads: Loads, task: Task, from: ISODate, searchFrom: ISODate): Change {
  // The task leaves its day first, so its own minutes do not count against the week it may stay in.
  loads.remove(task, from);
  for (let i = 0; i <= HORIZON_DAYS; i++) {
    const to = addDays(searchFrom, i);
    if (!isInYear(to)) break;
    if (to !== from && loads.fits(task, to)) {
      loads.add(task, to);
      return { kind: 'move', taskId: task.id, from, to };
    }
  }
  return { kind: 'drop', taskId: task.id, date: from };
}

/**
 * Brings the days from `from` to `to` back within their capacity.
 * The least important flexible tasks move to the nearest later day with room; a task that finds
 * none within two weeks is proposed for removal, so nothing accumulates as debt.
 * Sleep is never part of the room: capacity is computed inside the waking day only.
 */
export function rebalance(data: AppData, from: ISODate, to: ISODate, today: ISODate): Proposal {
  const loads = new Loads(data);
  const changes: Change[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const capacity = capacityOn(data, date);
    const candidates = data.tasks
      .filter((t) => t.date === date && movable(t))
      .sort((a, b) => priorityOf(data, a) - priorityOf(data, b) || b.minutes - a.minutes || a.id.localeCompare(b.id));
    for (const task of candidates) {
      if (loads.of(date) <= capacity) break;
      const start = addDays(date, 1) > today ? addDays(date, 1) : today;
      changes.push(relocate(loads, task, date, start));
    }
  }
  return { changes };
}

/** Days back from today whose unfinished tasks are offered for a new date. Older ones stay in history. */
export const CARRY_DAYS = 7;

export function missedTasks(data: AppData, today: ISODate): Task[] {
  const since = addDays(today, -CARRY_DAYS);
  return data.tasks.filter((t) => waiting(t) && t.date < today && t.date >= since);
}

/** Proposes new dates for last week's unfinished tasks, most important first. Applied only on confirmation. */
export function carryOver(data: AppData, today: ISODate): Proposal {
  const loads = new Loads(data);
  const tasks = missedTasks(data, today).sort((a, b) => priorityOf(data, b) - priorityOf(data, a) || a.date.localeCompare(b.date));
  return { changes: tasks.map((task) => relocate(loads, task, task.date, today)) };
}

export function applyProposal(data: AppData, proposal: Proposal): AppData {
  const byId = new Map(proposal.changes.map((c) => [c.taskId, c]));
  const tasks = data.tasks.map((t): Task => {
    const change = byId.get(t.id);
    if (!change) return t;
    const locked = t.origin === 'auto' ? true : t.locked;
    return change.kind === 'move' ? { ...t, date: change.to, status: 'moved', locked } : { ...t, status: 'skipped', locked };
  });
  return { ...data, tasks };
}
