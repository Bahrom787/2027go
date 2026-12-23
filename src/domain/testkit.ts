import { YEAR_END, YEAR_START } from './dates';
import { DEFAULT_SETTINGS } from './defaults';
import type { AppData, Goal } from './types';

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
    createdAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

export function dataWith(goals: Goal[], settings: Partial<AppData['settings']> = {}): AppData {
  return { version: 2, profile: null, onboarded: true, goals, tasks: [], unplaced: [], settings: { ...DEFAULT_SETTINGS, ...settings } };
}
