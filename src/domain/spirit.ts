import { toHijri } from './hijri';
import { METHODS, type Moment, type PrayerInput, prayerTimes, utcOffsetOn } from './prayer';
import type { ISODate, Spirit } from './types';

/** What the calculation needs on a date, from the person's settings. Call only when a place is set. */
export function prayerInput(spirit: Spirit, date: ISODate, timeZone: string): PrayerInput {
  const place = spirit.place ?? { lat: 0, lon: 0 };
  const base = spirit.method === 'custom' ? spirit.custom : METHODS[spirit.method];
  // Umm al-Qura sets Isha 120 minutes after Maghrib during Ramadan and 90 minutes in other months.
  const method = spirit.method === 'makkah' && toHijri(date, spirit.hijriShift).month === 9 ? { ...base, ishaMinutes: 120 } : base;
  return { lat: place.lat, lon: place.lon, utcOffset: utcOffsetOn(date, timeZone), method, asrFactor: spirit.asr === 'hanafi' ? 2 : 1, adjust: spirit.adjust };
}

/** Prayer times of a date by the person's settings, as minutes from local midnight. */
export const prayerTimesOn = (spirit: Spirit, date: ISODate, timeZone: string): Record<Moment, number | null> => prayerTimes(date, prayerInput(spirit, date, timeZone));
