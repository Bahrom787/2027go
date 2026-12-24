import { emptyData } from '../domain/defaults';
import { applyProposal, applyRequest, type PlanRequest, type Proposal } from '../domain/adaptive';
import { planYear } from '../domain/schedule';
import type { AppData, Goal, Holiday, ISODate, MonthItem, Profile, ScheduleEvent, Settings, Task, TaskStatus } from '../domain/types';

export type Action =
  | { type: 'goal/save'; goal: Goal }
  | { type: 'goal/delete'; id: string }
  /** Saves the profile (null = skipped) and ends onboarding; goals picked there are added and planned. */
  | { type: 'profile/save'; profile: Profile | null; goals?: Goal[]; events?: ScheduleEvent[] }
  | { type: 'event/save'; event: ScheduleEvent }
  | { type: 'event/delete'; id: string }
  | { type: 'holidays/set'; holidays: Holiday[] }
  /** Applies what the person confirmed in "Plans changed": the request itself and the proposed task changes. */
  | { type: 'plan/apply'; request: PlanRequest | null; proposal: Proposal }
  | { type: 'month/set'; month: number; items: MonthItem[] }
  | { type: 'task/add'; task: Task }
  | { type: 'task/update'; id: string; patch: Partial<Pick<Task, 'title' | 'date' | 'minutes' | 'slot' | 'time' | 'goalId' | 'doneMinutes'>> }
  | { type: 'task/status'; id: string; status: TaskStatus }
  | { type: 'task/delete'; id: string }
  | { type: 'settings/update'; patch: Partial<Settings> }
  | { type: 'data/replace'; data: AppData }
  | { type: 'data/erase' };

function replan(data: AppData, today: ISODate): AppData {
  const { tasks, unplaced } = planYear(data, today);
  return { ...data, tasks, unplaced };
}

export function reduce(data: AppData, action: Action, today: ISODate): AppData {
  switch (action.type) {
    case 'goal/save': {
      const exists = data.goals.some((g) => g.id === action.goal.id);
      const goals = exists
        ? data.goals.map((g) => (g.id === action.goal.id ? action.goal : g))
        : [...data.goals, action.goal];
      return replan({ ...data, goals }, today);
    }
    case 'goal/delete': {
      const goals = data.goals.filter((g) => g.id !== action.id);
      const tasks = data.tasks.filter((t) => t.goalId !== action.id);
      const unplaced = data.unplaced.filter((u) => u.goalId !== action.id);
      return replan({ ...data, goals, tasks, unplaced }, today);
    }
    case 'profile/save':
      return replan(
        { ...data, profile: action.profile, onboarded: true, goals: [...data.goals, ...(action.goals ?? [])], events: [...data.events, ...(action.events ?? [])] },
        today,
      );
    case 'event/save': {
      const exists = data.events.some((e) => e.id === action.event.id);
      const events = exists ? data.events.map((e) => (e.id === action.event.id ? action.event : e)) : [...data.events, action.event];
      return replan({ ...data, events }, today);
    }
    case 'event/delete':
      return replan({ ...data, events: data.events.filter((e) => e.id !== action.id) }, today);
    case 'holidays/set':
      return replan({ ...data, holidays: action.holidays }, today);
    case 'plan/apply': {
      // Only what was shown and confirmed is applied; the rest of the year is left alone.
      const base = action.request ? applyRequest(data, action.request) : data;
      return applyProposal(base, action.proposal);
    }
    case 'month/set': {
      const monthPlans = { ...data.monthPlans, [String(action.month)]: action.items };
      if (action.items.length === 0) delete monthPlans[String(action.month)];
      return { ...data, monthPlans };
    }
    case 'task/add':
      return { ...data, tasks: [...data.tasks, action.task] };
    case 'task/update': {
      const tasks = data.tasks.map((t) => {
        if (t.id !== action.id) return t;
        // An edited generated task is locked so the generator keeps the person's version.
        return { ...t, ...action.patch, locked: t.origin === 'auto' ? true : t.locked };
      });
      return { ...data, tasks };
    }
    case 'task/status': {
      const tasks = data.tasks.map((t) => {
        if (t.id !== action.id) return t;
        return {
          ...t,
          status: action.status,
          doneMinutes: action.status === 'done' ? (t.doneMinutes ?? t.minutes) : null,
          locked: t.origin === 'auto' && action.status === 'skipped' ? true : t.locked,
        };
      });
      return { ...data, tasks };
    }
    case 'task/delete':
      return { ...data, tasks: data.tasks.filter((t) => t.id !== action.id || t.origin === 'auto') };
    case 'settings/update': {
      const settings = { ...data.settings, ...action.patch };
      const next = { ...data, settings };
      const affectsPlan = ['dailyLimitMinutes', 'weeklyLimitMinutes', 'restWeekdays', 'reserveMinutes'].some((key) => key in action.patch);
      return affectsPlan ? replan(next, today) : next;
    }
    case 'data/replace':
      // A configuration file may carry goals without a schedule: plan them. Existing history is kept as is.
      return replan(action.data, today);
    case 'data/erase':
      return emptyData();
  }
}
