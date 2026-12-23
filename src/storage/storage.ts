import { DAILY_LIMIT_MAX, DAILY_LIMIT_MIN, DEFAULT_SETTINGS, emptyData, SESSION_MAX, SESSION_MIN } from '../domain/defaults';
import { isInYear, isTimeZone, isValidISO, YEAR_END, YEAR_START } from '../domain/dates';
import { GOAL_CATEGORIES } from '../domain/templates';
import { isTime, toMinutes } from '../domain/time';
import type {
  Accent, AppData, DayMode, EventCategory, Goal, Holiday, ISODate, MonthItem, Profile, Repeat, ScheduleEvent, Settings, Slot, Task, Unplaced, Weekday,
} from '../domain/types';

export const STORAGE_KEY = '2027go:data';
const EXPORT_MARK = '2027go';

/** Current version of stored data and of backup files. */
export const DATA_VERSION = 3;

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
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const present = <T,>(v: T | null): v is T => v !== null;
const epoch = new Date(0).toISOString();

const SLOTS: readonly Slot[] = ['morning', 'day', 'evening'];
const ACCENTS: readonly Accent[] = ['ultramarine', 'emerald', 'plum', 'amber', 'rose', 'graphite'];
export const EVENT_CATEGORIES: readonly EventCategory[] = [
  'study', 'commute', 'sport', 'family', 'home', 'meal', 'rest', 'spiritual', 'admission', 'personal',
];

function settingsFrom(raw: unknown): Settings {
  const r = isRec(raw) ? raw : {};
  return {
    locale: oneOf(r.locale, ['ru', 'en'] as const, DEFAULT_SETTINGS.locale),
    theme: oneOf(r.theme, ['system', 'light', 'dark'] as const, DEFAULT_SETTINGS.theme),
    accent: oneOf(r.accent, ACCENTS, DEFAULT_SETTINGS.accent),
    density: oneOf(r.density, ['comfortable', 'compact'] as const, DEFAULT_SETTINGS.density),
    textSize: oneOf(r.textSize, ['small', 'medium', 'large'] as const, DEFAULT_SETTINGS.textSize),
    dailyLimitMinutes: clamp(r.dailyLimitMinutes, DAILY_LIMIT_MIN, DAILY_LIMIT_MAX, DEFAULT_SETTINGS.dailyLimitMinutes),
    weeklyLimitMinutes: clamp(r.weeklyLimitMinutes, 60, 5040, DEFAULT_SETTINGS.weeklyLimitMinutes),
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
    createdAt: str(raw.createdAt, epoch),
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
  const status = oneOf(raw.status, ['planned', 'in_progress', 'done', 'skipped'] as const, 'planned');
  return {
    id,
    goalId,
    title,
    date,
    minutes: clamp(raw.minutes, SESSION_MIN, SESSION_MAX, 30),
    slot: oneOf(raw.slot, SLOTS, 'day'),
    time: isTime(raw.time) ? raw.time : null,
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
  return { goalId, date, minutes: clamp(raw.minutes, SESSION_MIN, SESSION_MAX, 30), reason: oneOf(raw.reason, ['overload', 'rest'] as const, 'overload') };
}

function repeatFrom(raw: unknown): Repeat | null {
  if (!isRec(raw)) return null;
  const days = weekdays(raw.weekdays);
  const from = yearDate(raw.from) ?? YEAR_START;
  const until = yearDate(raw.until) ?? YEAR_END;
  if (days.length === 0 || from > until) return null;
  return {
    weekdays: days,
    everyWeeks: clamp(raw.everyWeeks, 1, 8, 1),
    from,
    until,
    period: oneOf(raw.period, ['always', 'school', 'holiday'] as const, 'always'),
    skip: list(raw.skip).map(yearDate).filter(present),
  };
}

function eventFrom(raw: unknown): ScheduleEvent | null {
  if (!isRec(raw)) return null;
  const id = str(raw.id);
  const title = str(raw.title).trim();
  if (!id || !title || !isTime(raw.start) || !isTime(raw.end) || toMinutes(raw.end) <= toMinutes(raw.start)) return null;
  const repeat = repeatFrom(raw.repeat);
  const date = repeat ? null : yearDate(raw.date);
  if (!repeat && !date) return null;
  return {
    id, title, category: oneOf(raw.category, EVENT_CATEGORIES, 'personal'), start: raw.start, end: raw.end, date, repeat,
    createdAt: str(raw.createdAt, epoch), updatedAt: str(raw.updatedAt, epoch),
  };
}

function holidayFrom(raw: unknown): Holiday | null {
  if (!isRec(raw)) return null;
  const id = str(raw.id);
  const from = yearDate(raw.from);
  const to = yearDate(raw.to);
  if (!id || !from || !to || from > to) return null;
  return { id, title: str(raw.title).trim(), from, to };
}

function profileFrom(raw: unknown): Profile | null {
  if (!isRec(raw) || !isTime(raw.wakeTime)) return null;
  const hours = typeof raw.sleepTargetHours === 'number' && Number.isFinite(raw.sleepTargetHours) ? raw.sleepTargetHours : 8;
  return {
    wakeTime: raw.wakeTime,
    sleepTargetHours: Math.min(12, Math.max(4, Math.round(hours * 2) / 2)),
    windDownMinutes: clamp(raw.windDownMinutes, 0, 180, 0),
    updatedAt: str(raw.updatedAt, epoch),
  };
}

function dayModesFrom(raw: unknown): Record<ISODate, DayMode> {
  const out: Record<ISODate, DayMode> = {};
  if (isRec(raw)) for (const [date, mode] of Object.entries(raw)) if (yearDate(date) && (mode === 'low' || mode === 'recovery')) out[date] = mode;
  return out;
}

function monthPlansFrom(raw: unknown): Record<string, MonthItem[]> {
  const out: Record<string, MonthItem[]> = {};
  if (!isRec(raw)) return out;
  for (let month = 1; month <= 12; month++) {
    const items = list(raw[String(month)])
      .map((item): MonthItem | null => {
        if (!isRec(item)) return null;
        const id = str(item.id);
        const text = str(item.text).trim();
        return id && text ? { id, text, done: item.done === true } : null;
      })
      .filter(present);
    if (items.length > 0) out[String(month)] = items;
  }
  return out;
}

/**
 * Brings data written by an older version up to the current shape, one step at a time.
 * - 1 → 2: profile, onboarding flag, goal categories, time zone (defaults come from the sanitising pass).
 * - 2 → 3: weekly commitments of the profile become repeating events; holidays, day modes,
 *   month plans and the weekly limit appear. Nothing is dropped.
 */
export function migrate(raw: Rec): Rec {
  let data = raw;
  if (data.version === 1) {
    const hasContent = list(data.goals).length > 0 || list(data.tasks).length > 0;
    data = { ...data, version: 2, profile: null, onboarded: hasContent };
  }
  if (data.version === 2) {
    const profile = isRec(data.profile) ? data.profile : null;
    const events = list(profile?.commitments)
      .filter(isRec)
      .map((c) => ({
        id: c.id, title: c.title, category: 'personal', start: c.start, end: c.end, date: null,
        repeat: { weekdays: c.weekdays, everyWeeks: 1, from: YEAR_START, until: YEAR_END, period: 'always', skip: [] },
      }));
    data = { ...data, version: 3, events: [...list(data.events), ...events], holidays: [], dayModes: {}, monthPlans: {} };
  }
  return data;
}

/**
 * Turns anything read from disk or from an imported file into valid app data.
 * Entries that cannot be understood are dropped rather than trusted.
 */
export function sanitize(input: unknown): AppData {
  if (!isRec(input)) throw new Error('unsupported-data');
  const raw = migrate(input);
  if (raw.version !== DATA_VERSION) throw new Error('unsupported-data');
  const unique = <T extends { id: string }>(items: T[]) => {
    const seen = new Set<string>();
    return items.filter((item) => !seen.has(item.id) && seen.add(item.id));
  };
  const goals = unique(list(raw.goals).map(goalFrom).filter(present));
  const goalIds = new Set(goals.map((g) => g.id));
  return {
    version: 3,
    profile: profileFrom(raw.profile),
    onboarded: raw.onboarded === true,
    goals,
    events: unique(list(raw.events).map(eventFrom).filter(present)),
    holidays: unique(list(raw.holidays).map(holidayFrom).filter(present)),
    dayModes: dayModesFrom(raw.dayModes),
    monthPlans: monthPlansFrom(raw.monthPlans),
    tasks: unique(list(raw.tasks).map((t) => taskFrom(t, goalIds)).filter(present)),
    unplaced: list(raw.unplaced).map((u) => unplacedFrom(u, goalIds)).filter(present),
    settings: settingsFrom(raw.settings),
  };
}

export interface LoadResult {
  data: AppData;
  /** True when stored data was unreadable and has been set aside. */
  recovered: boolean;
}

/** Parses stored text. Unreadable text is reported, never silently replaced. */
export function parseStored(text: string | null): LoadResult & { unreadable: string | null } {
  if (text === null) return { data: emptyData(), recovered: false, unreadable: null };
  try {
    return { data: sanitize(JSON.parse(text)), recovered: false, unreadable: null };
  } catch {
    return { data: emptyData(), recovered: true, unreadable: text };
  }
}

export function exportData(data: AppData, now: Date = new Date()): string {
  return JSON.stringify({ app: EXPORT_MARK, formatVersion: DATA_VERSION, exportedAt: now.toISOString(), data }, null, 2);
}

/** Reads a backup or configuration file of any supported format version. Throws when the file is not one. */
export function importData(text: string): AppData {
  const parsed: unknown = JSON.parse(text);
  if (!isRec(parsed) || parsed.app !== EXPORT_MARK) throw new Error('not-a-backup');
  return sanitize(parsed.data);
}
