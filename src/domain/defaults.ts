import type { AppData, Settings } from './types';

export const DAILY_LIMIT_MIN = 30;
export const DAILY_LIMIT_MAX = 720;
export const SESSION_MIN = 5;
export const SESSION_MAX = 480;

export const DEFAULT_SETTINGS: Settings = {
  locale: 'ru',
  theme: 'system',
  accent: 'ultramarine',
  density: 'comfortable',
  textSize: 'medium',
  dailyLimitMinutes: 180,
  restWeekdays: [],
  reduceMotion: false,
};

export function emptyData(): AppData {
  return { version: 1, goals: [], tasks: [], unplaced: [], settings: { ...DEFAULT_SETTINGS } };
}

export function newId(): string {
  return globalThis.crypto.randomUUID();
}
