import { addDays } from './dates';
import type { ISODate } from './types';

/** A date of the Islamic calendar as the Umm al-Qura tables give it. */
export interface HijriDate {
  year: number;
  /** 1 — Muharram … 12 — Dhu al-Hijjah. */
  month: number;
  day: number;
}

const format = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { timeZone: 'UTC', year: 'numeric', month: 'numeric', day: 'numeric' });

/** False where the browser has no Umm al-Qura tables and would quietly answer in another calendar. */
export const hijriSupported = format.resolvedOptions().calendar === 'islamic-umalqura';

/**
 * The Hijri date of a day by the Umm al-Qura calendar built into the browser. The real start of a month
 * depends on the sighting of the moon and on the local religious board, so the person may shift it by a day or two.
 */
export function toHijri(date: ISODate, shift = 0): HijriDate {
  const parts = format.formatToParts(new Date(`${addDays(date, shift)}T12:00:00Z`));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: get('year'), month: get('month'), day: get('day') };
}

/** Days of the Hijri year that many keep in mind, by month and day. The dates follow the calendar; the observance is the person's own matter. */
export const HIJRI_DAYS: readonly { id: string; month: number; day: number }[] = [
  { id: 'newYear', month: 1, day: 1 },
  { id: 'ashura', month: 1, day: 10 },
  { id: 'mawlid', month: 3, day: 12 },
  { id: 'ramadan', month: 9, day: 1 },
  { id: 'qadr', month: 9, day: 27 },
  { id: 'fitr', month: 10, day: 1 },
  { id: 'arafah', month: 12, day: 9 },
  { id: 'adha', month: 12, day: 10 },
];

export const hijriDayOf = (h: HijriDate) => HIJRI_DAYS.find((d) => d.month === h.month && d.day === h.day)?.id ?? null;

/** Notable days of the Hijri calendar that fall between two Gregorian dates, in order. */
export function hijriDaysBetween(from: ISODate, to: ISODate, shift = 0): { date: ISODate; id: string; hijri: HijriDate }[] {
  const out: { date: ISODate; id: string; hijri: HijriDate }[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const hijri = toHijri(date, shift);
    const id = hijriDayOf(hijri);
    if (id) out.push({ date, id, hijri });
  }
  return out;
}
