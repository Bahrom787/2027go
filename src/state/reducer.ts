import { emptyData } from '../domain/defaults';
import { planYear } from '../domain/schedule';
import type { AppData, Goal, ISODate, Profile, Settings, Task, TaskStatus } from '../domain/types';

export type Action =
  | { type: 'goal/save'; goal: Goal }
  | { type: 'goal/delete'; id: string }
  /** Saves the profile (null = skipped) and ends onboarding; goals picked there are added and planned. */
  | { type: 'profile/save'; profile: Profile | null; goals?: Goal[] }
  | { type: 'task/add'; task: Task }
  | { type: 'task/update'; id: string; patch: Partial<Pick<Task, 'title' | 'date' | 'minutes' | 'slot' | 'goalId' | 'doneMinutes'>> }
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
      return replan({ ...data, profile: action.profile, onboarded: true, goals: [...data.goals, ...(action.goals ?? [])] }, today);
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
      const affectsPlan = 'dailyLimitMinutes' in action.patch || 'restWeekdays' in action.patch || 'reserveMinutes' in action.patch;
      return affectsPlan ? replan(next, today) : next;
    }
    case 'data/replace':
      // A configuration file may carry goals without a schedule: plan them. Existing history is kept as is.
      return replan(action.data, today);
    case 'data/erase':
      return emptyData();
  }
}
