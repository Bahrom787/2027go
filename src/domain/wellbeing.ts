import { addDays, isInYear, weekStart } from './dates';
import { capacityOn, modeOn, sleepConflictOn } from './day';
import { habitMinutesInWeek } from './habits';
import { dayLoad } from './schedule';
import { toMinutes } from './time';
import type { AppData, ISODate, JournalEntry, SleepEntry } from './types';

/** Length of a night in minutes; going to bed before midnight and waking after it is the usual case. */
export function sleepMinutes(entry: Pick<SleepEntry, 'bed' | 'wake'>): number {
  return (toMinutes(entry.wake) - toMinutes(entry.bed) + 1440) % 1440;
}

export interface SleepAverage {
  /** Average length of a night in minutes. */
  minutes: number;
  nights: number;
}

/** Average over the nights logged within the last `days` days, today included. Null when none was logged. */
export function sleepAverage(entries: SleepEntry[], today: ISODate, days: number): SleepAverage | null {
  const since = addDays(today, -(days - 1));
  const nights = entries.filter((e) => e.date >= since && e.date <= today);
  if (nights.length === 0) return null;
  return { minutes: Math.round(nights.reduce((sum, e) => sum + sleepMinutes(e), 0) / nights.length), nights: nights.length };
}

/** The last `days` days with the length of each logged night; null where nothing was logged. */
export function sleepSeries(entries: SleepEntry[], today: ISODate, days: number): { date: ISODate; minutes: number | null }[] {
  return Array.from({ length: days }, (_, i) => {
    const date = addDays(today, i - (days - 1));
    const entry = entries.find((e) => e.date === date);
    return { date, minutes: entry ? sleepMinutes(entry) : null };
  });
}

/** How a hard stretch is noticed: this many low days within this many. */
export const SUPPORT = { days: 14, lowDays: 5 } as const;

/**
 * True when the person's own notes say that many recent days were hard. It reads only the mood
 * the person chose themselves, never the text, and leads to a suggestion to talk to someone, not to a verdict.
 */
export function hardStretch(journal: JournalEntry[], today: ISODate): boolean {
  const since = addDays(today, -(SUPPORT.days - 1));
  const low = new Set(journal.filter((e) => e.date >= since && e.date <= today && e.mood !== null && e.mood <= 2).map((e) => e.date));
  return low.size >= SUPPORT.lowDays;
}

export const LOAD_DAYS = 14;
/** Less sleep than the target by this much, over at least this many nights, is worth saying aloud. */
export const SLEEP_SHORT = { minutes: 30, nights: 3 } as const;

export type LoadAdvice = 'overloaded' | 'weekFull' | 'noFreeDay' | 'sleepShort' | 'sleepConflict';

export interface LoadReport {
  week: { planned: number; limit: number };
  nextWeek: { planned: number; limit: number };
  /** Days of the next two weeks that hold more than they can take. */
  overloaded: ISODate[];
  /** Days of the next two weeks with nothing planned. */
  freeDays: number;
  /** The longest run of days in a row with something planned. */
  longestRun: number;
  /** Days already set aside for low energy or recovery. */
  easedDays: ISODate[];
  sleep: { average: number | null; nights: number; target: number };
  /** Minutes a week taken by habits the person gave a length to. */
  habitMinutes: number;
  /** Coming days whose fixed commitments leave less time for sleep than the target. */
  sleepConflicts: ISODate[];
  advice: LoadAdvice[];
}

/**
 * Reads the coming two weeks and the logged sleep, and says where the plan asks for too much.
 * Every piece of advice it gives lightens the plan; none of them takes time from sleep or rest.
 */
export function loadReport(data: AppData, today: ISODate): LoadReport {
  const days = Array.from({ length: LOAD_DAYS }, (_, i) => addDays(today, i)).filter(isInYear);
  const loads = days.map((date) => ({ date, load: dayLoad(data.tasks, date), capacity: capacityOn(data, date) }));
  const weekOfDay = (date: ISODate) => {
    const start = weekStart(date);
    const planned = Array.from({ length: 7 }, (_, i) => addDays(start, i)).reduce((sum, d) => sum + dayLoad(data.tasks, d), 0);
    return { planned, limit: data.settings.weeklyLimitMinutes };
  };
  let run = 0;
  let longestRun = 0;
  for (const { load } of loads) {
    run = load > 0 ? run + 1 : 0;
    longestRun = Math.max(longestRun, run);
  }
  const average = data.life.sleep.length > 0 ? sleepAverageOf(data, today) : null;
  const target = (data.profile?.sleepTargetHours ?? 8) * 60;
  const report: Omit<LoadReport, 'advice'> = {
    week: weekOfDay(today),
    nextWeek: weekOfDay(addDays(today, 7)),
    overloaded: loads.filter((d) => d.load > d.capacity).map((d) => d.date),
    freeDays: loads.filter((d) => d.load === 0).length,
    longestRun,
    easedDays: days.filter((date) => modeOn(data, date) !== 'normal'),
    sleep: { average: average?.minutes ?? null, nights: average?.nights ?? 0, target },
    habitMinutes: habitMinutesInWeek(data.life, today),
    sleepConflicts: days.slice(0, 7).filter((date) => sleepConflictOn(data, date) !== null),
  };
  const advice: LoadAdvice[] = [];
  if (report.overloaded.length > 0) advice.push('overloaded');
  if (report.week.planned > report.week.limit || report.nextWeek.planned > report.nextWeek.limit) advice.push('weekFull');
  if (days.length >= 7 && report.longestRun >= 7) advice.push('noFreeDay');
  if (average && average.nights >= SLEEP_SHORT.nights && average.minutes < target - SLEEP_SHORT.minutes) advice.push('sleepShort');
  if (report.sleepConflicts.length > 0) advice.push('sleepConflict');
  return { ...report, advice };
}

const sleepAverageOf = (data: AppData, today: ISODate) => sleepAverage(data.life.sleep, today, 7);
