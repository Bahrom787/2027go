import { DAILY_LIMIT_MAX, DAILY_LIMIT_MIN, DEFAULT_SETTINGS, emptyData, SESSION_MAX, SESSION_MIN } from '../domain/defaults';
import { isInYear, isTimeZone, isValidISO } from '../domain/dates';
import { isTime, toMinutes } from '../domain/profile';
import { GOAL_CATEGORIES } from '../domain/templates';
import type { Accent, AppData, Commitment, Goal, Profile, Settings, Slot, Task, Unplaced, Weekday } from '../domain/types';

export const STORAGE_KEY = '2027go:data';
const EXPORT_MARK = '2027go';

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, fallback = '') => (typeof v === 'string' ? v : fallback);
const clamp = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;
const oneOf = <T extends string>(v: unknown, options: readonly T[], fallback: T): T =>
  options.includes(v as T) ? (v as T) : fallback;
const yearDate = (v: unknown) => (isValidISO(v) && isInYear(v) ? v : null);
const weekdays = (v: unknown): Weekday[] =>
  Array.isArray(v)
    ? ([...new Set(v)].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6) as Weekday[]).sort()
    : [];

const SLOTS: readonly Slot[] = ['morning', 'day', 'evening'];
const ACCENTS: readonly Accent[] = ['ultramarine', 'emerald', 'plum', 'amber', 'rose', 'graphite'];

function settingsFrom(raw: unknown): Settings {
  const r = isRec(raw) ? raw : {};
  return {
    locale: oneOf(r.locale, ['ru', 'en'] as const, DEFAULT_SETTINGS.locale),
    theme: oneOf(r.theme, ['system', 'light', 'dark'] as const, DEFAULT_SETTINGS.theme),
    accent: oneOf(r.accent, ACCENTS, DEFAULT_SETTINGS.accent),
    density: oneOf(r.density, ['comfortable', 'compact'] as const, DEFAULT_SETTINGS.density),
    textSize: oneOf(r.textSize, ['small', 'medium', 'large'] as const, DEFAULT_SETTINGS.textSize),
    dailyLimitMinutes: clamp(r.dailyLimitMinutes, DAILY_LIMIT_MIN, DAILY_LIMIT_MAX, DEFAULT_SETTINGS.dailyLimitMinutes),
    restWeekdays: weekdays(r.restWeekdays),
    reserveMinutes: clamp(r.reserveMinutes, 0, 600, DEFAULT_SETTINGS.reserveMinutes),
    timeZone: isTimeZone(r.timeZone) ? r.timeZone : DEFAULT_SETTINGS.timeZone,
    reduceMotion: r.reduceMotion === true,
  };
}

function goalFrom(raw: unknown): Goal | null {
  if (!isRec(raw)) return null;
  const id = str(raw.id);
  const title = str(raw.title).trim();
  const startDate = yearDate(raw.startDate);
  const endDate = yearDate(raw.endDate);
  if (!id || !title || !startDate || !endDate || startDate > endDate) return null;
  return {
    id,
    title,
    note: str(raw.note),
    category: oneOf(raw.category, GOAL_CATEGORIES, 'personal'),
    hue: clamp(raw.hue, 0, 359, 268),
    minutesPerSession: clamp(raw.minutesPerSession, SESSION_MIN, SESSION_MAX, 30),
    weekdays: weekdays(raw.weekdays),
    startDate,
    endDate,
    priority: clamp(raw.priority, 1, 3, 2) as Goal['priority'],
    slot: oneOf(raw.slot, SLOTS, 'day'),
    createdAt: str(raw.createdAt, new Date(0).toISOString()),
  };
}

function taskFrom(raw: unknown, goalIds: Set<string>): Task | null {
  if (!isRec(raw)) return null;
  const id = str(raw.id);
  const date = yearDate(raw.date);
  const goalId = typeof raw.goalId === 'string' ? raw.goalId : null;
  if (!id || !date) return null;
  if (goalId && !goalIds.has(goalId)) return null;
  const origin = oneOf(raw.origin, ['auto', 'manual'] as const, 'manual');
  if (origin === 'auto' && !goalId) return null;
  const title = str(raw.title).trim();
  if (!goalId && !title) return null;
  const status = oneOf(raw.status, ['planned', 'done', 'skipped'] as const, 'planned');
  return {
    id,
    goalId,
    title,
    date,
    minutes: clamp(raw.minutes, SESSION_MIN, SESSION_MAX, 30),
    slot: oneOf(raw.slot, SLOTS, 'day'),
    status,
    doneMinutes: status === 'done' && typeof raw.doneMinutes === 'number' ? clamp(raw.doneMinutes, 0, 1440, 0) : null,
    origin,
    locked: raw.locked === true,
    patternDate: origin === 'auto' ? (yearDate(raw.patternDate) ?? date) : null,
  };
}

function unplacedFrom(raw: unknown, goalIds: Set<string>): Unplaced | null {
  if (!isRec(raw)) return null;
  const goalId = str(raw.goalId);
  const date = yearDate(raw.date);
  if (!goalIds.has(goalId) || !date) return null;
  return {
    goalId,
    date,
    minutes: clamp(raw.minutes, SESSION_MIN, SESSION_MAX, 30),
    reason: oneOf(raw.reason, ['overload', 'rest'] as const, 'overload'),
  };
}

function commitmentFrom(raw: unknown): Commitment | null {
  if (!isRec(raw)) return null;
  const id = str(raw.id);
  const title = str(raw.title).trim();
  const days = weekdays(raw.weekdays);
  if (!id || !title || days.length === 0 || !isTime(raw.start) || !isTime(raw.end)) return null;
  if (toMinutes(raw.end) <= toMinutes(raw.start)) return null;
  return { id, title, weekdays: days, start: raw.start, end: raw.end };
}

function profileFrom(raw: unknown): Profile | null {
  if (!isRec(raw) || !isTime(raw.wakeTime)) return null;
  const hours = typeof raw.sleepTargetHours === 'number' && Number.isFinite(raw.sleepTargetHours) ? raw.sleepTargetHours : 8;
  return {
    wakeTime: raw.wakeTime,
    sleepTargetHours: Math.min(12, Math.max(4, Math.round(hours * 2) / 2)),
    commitments: (Array.isArray(raw.commitments) ? raw.commitments : []).map(commitmentFrom).filter((c): c is Commitment => c !== null),
    updatedAt: str(raw.updatedAt, new Date(0).toISOString()),
  };
}

/** Current version of stored data and of backup files. */
export const DATA_VERSION = 2;

/**
 * Brings data written by an older version up to the current shape, one step at a time.
 * Version 1 had no profile, no onboarding flag, no goal categories and no time zone;
 * the missing settings and categories get their defaults in the sanitising pass.
 */
export function migrate(raw: Rec): Rec {
  let data = raw;
  if (data.version === 1) {
    const hasContent = (Array.isArray(data.goals) && data.goals.length > 0) || (Array.isArray(data.tasks) && data.tasks.length > 0);
    data = { ...data, version: 2, profile: null, onboarded: hasContent };
  }
  return data;
}

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const present = <T,>(v: T | null): v is T => v !== null;

/**
 * Turns anything read from disk or from an imported file into valid app data.
 * Entries that cannot be understood are dropped rather than trusted.
 */
export function sanitize(input: unknown): AppData {
  if (!isRec(input)) throw new Error('unsupported-data');
  const raw = migrate(input);
  if (raw.version !== DATA_VERSION) throw new Error('unsupported-data');
  const goals = list(raw.goals).map(goalFrom).filter(present);
  const seenGoals = new Set<string>();
  const uniqueGoals = goals.filter((g) => !seenGoals.has(g.id) && seenGoals.add(g.id));
  const seenTasks = new Set<string>();
  const tasks = list(raw.tasks)
    .map((t) => taskFrom(t, seenGoals))
    .filter(present)
    .filter((t) => !seenTasks.has(t.id) && seenTasks.add(t.id));
  const unplaced = list(raw.unplaced).map((u) => unplacedFrom(u, seenGoals)).filter(present);
  return {
    version: 2,
    profile: profileFrom(raw.profile),
    onboarded: raw.onboarded === true,
    goals: uniqueGoals,
    tasks,
    unplaced,
    settings: settingsFrom(raw.settings),
  };
}

export interface LoadResult {
  data: AppData;
  /** True when stored data was unreadable and has been set aside. */
  recovered: boolean;
}

export function loadData(storage: Storage = localStorage): LoadResult {
  let text: string | null = null;
  try {
    text = storage.getItem(STORAGE_KEY);
    if (text === null) return { data: emptyData(), recovered: false };
    return { data: sanitize(JSON.parse(text)), recovered: false };
  } catch {
    // Never throw unreadable data away: keep a copy next to the main record.
    try {
      if (text !== null) storage.setItem(`${STORAGE_KEY}:unreadable`, text);
    } catch {
      /* storage unavailable: nothing more can be done */
    }
    return { data: emptyData(), recovered: text !== null };
  }
}

/** Returns false when the browser refused to store the data (for example, storage is full). */
export function saveData(data: AppData, storage: Storage = localStorage): boolean {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export function exportData(data: AppData, now: Date = new Date()): string {
  return JSON.stringify({ app: EXPORT_MARK, formatVersion: DATA_VERSION, exportedAt: now.toISOString(), data }, null, 2);
}

/** Reads a backup made by `exportData`. Throws when the file is not such a backup. */
export function importData(text: string): AppData {
  const parsed: unknown = JSON.parse(text);
  if (!isRec(parsed) || parsed.app !== EXPORT_MARK) throw new Error('not-a-backup');
  return sanitize(parsed.data);
}
