import type { AppData, Profile, Settings } from './types';

/** Routine assumed until the person fills the profile in. */
export const DEFAULT_ROUTINE: Profile = { wakeTime: '07:00', sleepTargetHours: 8, windDownMinutes: 0, updatedAt: '' };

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
  weeklyLimitMinutes: 900,
  restWeekdays: [],
  reserveMinutes: 180,
  timeZone: 'Asia/Tashkent',
  reduceMotion: false,
};

export function emptyData(): AppData {
  return { version: 3, profile: null, onboarded: false, goals: [], events: [], holidays: [], dayModes: {}, monthPlans: {}, tasks: [], unplaced: [], settings: { ...DEFAULT_SETTINGS } };
}

export function newId(): string {
  return globalThis.crypto.randomUUID();
}
