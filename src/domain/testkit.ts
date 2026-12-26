import { YEAR_END, YEAR_START } from './dates';
import { emptyAi, emptyDev, emptyKnowledge, emptyTools, DEFAULT_SETTINGS, GOAL_EXTRAS, emptyAdmission, emptyKarate, emptyLife, emptySpirit, emptyStudy, TASK_EXTRAS } from './defaults';
import type { AppData, Goal, ScheduleEvent, Task } from './types';

export function goal(overrides: Partial<Goal> = {}): Goal {
  return {
    id: 'g1',
    title: 'Английский',
    note: '',
    category: 'education',
    hue: 268,
    minutesPerSession: 60,
    weekdays: [0, 2, 4],
    startDate: YEAR_START,
    endDate: YEAR_END,
    priority: 2,
    slot: 'day',
    section: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    ...GOAL_EXTRAS,
    ...overrides,
  };
}

export function task(overrides: Partial<Task> = {}): Task {
  return {
    id: 't1', goalId: null, title: 'Задача', date: '2027-01-04', minutes: 30, slot: 'day', time: null,
    status: 'planned', doneMinutes: null, origin: 'manual', locked: false, patternDate: null, ...TASK_EXTRAS, ...overrides,
  };
}

export function event(overrides: Partial<ScheduleEvent> = {}): ScheduleEvent {
  return {
    id: 'e1', title: 'Учёба', category: 'study', start: '08:00', end: '15:00', date: null,
    repeat: { weekdays: [0, 1, 2, 3, 4], everyWeeks: 1, from: YEAR_START, until: YEAR_END, period: 'always', skip: [] },
    remindMinutes: null, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', ...overrides,
  };
}

export function dataWith(goals: Goal[], settings: Partial<AppData['settings']> = {}): AppData {
  return { version: 17, ai: emptyAi(), kb: emptyKnowledge(), dev: emptyDev(), reviews: [], tools: emptyTools(), vault: null, study: emptyStudy(), admission: emptyAdmission(), life: emptyLife(), karate: emptyKarate(), spirit: emptySpirit(), profile: null, onboarded: true, goals, events: [], holidays: [], dayModes: {}, monthPlans: {}, templates: [], tasks: [], unplaced: [], settings: { ...DEFAULT_SETTINGS, ...settings } };
}
