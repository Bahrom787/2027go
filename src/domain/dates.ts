import type { ISODate, WeekStartDay, Weekday } from './types';

export const YEAR = 2027;
export const YEAR_START: ISODate = '2027-01-01';
export const YEAR_END: ISODate = '2027-12-31';

const pad = (n: number) => String(n).padStart(2, '0');

export function toISO(year: number, month: number, day: number): ISODate {
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** Parses YYYY-MM-DD into a UTC timestamp, so no local time zone can shift the day. */
function toUTC(date: ISODate): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d);
}

export function isValidISO(value: unknown): value is ISODate {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const back = new Date(toUTC(value)).toISOString().slice(0, 10);
  return back === value;
}

export function addDays(date: ISODate, days: number): ISODate {
  return new Date(toUTC(date) + days * 86_400_000).toISOString().slice(0, 10);
}

export function diffDays(from: ISODate, to: ISODate): number {
  return Math.round((toUTC(to) - toUTC(from)) / 86_400_000);
}

/** Monday-first weekday: 0 = Monday … 6 = Sunday. */
export function weekdayOf(date: ISODate): Weekday {
  return ((new Date(toUTC(date)).getUTCDay() + 6) % 7) as Weekday;
}

export function monthOf(date: ISODate): number {
  return Number(date.slice(5, 7));
}

export function dayOf(date: ISODate): number {
  return Number(date.slice(8, 10));
}

export function daysInMonth(month: number, year = YEAR): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function monthDays(month: number): ISODate[] {
  return Array.from({ length: daysInMonth(month) }, (_, i) => toISO(YEAR, month, i + 1));
}

let cachedYear: ISODate[] | null = null;

/** All 365 days of 2027, 1 January to 31 December. */
export function yearDays(): ISODate[] {
  if (!cachedYear) {
    cachedYear = [];
    for (let m = 1; m <= 12; m++) cachedYear.push(...monthDays(m));
  }
  return cachedYear;
}

export function isInYear(date: ISODate): boolean {
  return date >= YEAR_START && date <= YEAR_END;
}

export function clampToYear(date: ISODate): ISODate {
  if (date < YEAR_START) return YEAR_START;
  if (date > YEAR_END) return YEAR_END;
  return date;
}

/** Monday of the week the date belongs to. */
export function weekStart(date: ISODate): ISODate {
  return addDays(date, -weekdayOf(date));
}

/** The seven days (Monday to Sunday) of the week the date belongs to. */
export function weekOf(date: ISODate): ISODate[] {
  const monday = weekStart(date);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** The Monday-first number of the day a week starts on. */
export const firstWeekday = (start: WeekStartDay): Weekday => (start === 'sunday' ? 6 : 0);

/** The weekday numbers (Monday-first numbering) in the order a week is shown. */
export function weekdayOrder(start: WeekStartDay): Weekday[] {
  const first = firstWeekday(start);
  return Array.from({ length: 7 }, (_, i) => ((first + i) % 7) as Weekday);
}

/** How many empty cells come before this date in a week row that starts on `start`. */
export const daysBefore = (date: ISODate, start: WeekStartDay) => (weekdayOf(date) - firstWeekday(start) + 7) % 7;

/** The seven days of the week the date belongs to, starting on the chosen day. */
export function weekDays(date: ISODate, start: WeekStartDay = 'monday'): ISODate[] {
  const first = addDays(date, -daysBefore(date, start));
  return Array.from({ length: 7 }, (_, i) => addDays(first, i));
}

export function isTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || !value) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** Today's date in the given IANA time zone; without one, in the device's local time. */
export function todayISO(now: Date = new Date(), timeZone?: string): ISODate {
  if (timeZone && isTimeZone(timeZone)) {
    const parts = new Intl.DateTimeFormat('en', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
    return toISO(get('year'), get('month'), get('day'));
  }
  return toISO(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

/** Minutes since midnight in the given IANA time zone. */
export function minuteOfDay(now: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en', { timeZone: isTimeZone(timeZone) ? timeZone : undefined, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return get('hour') * 60 + get('minute');
}

/** A Date at local noon for formatting with Intl; noon keeps it clear of DST edges. */
export function toLocalDate(date: ISODate): Date {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d, 12);
}
