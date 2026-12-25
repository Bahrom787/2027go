import { METHODS, type PrayerInput } from './prayer';
import type { Spirit } from './types';

/** What the calculation needs, from the person's settings. Call only when a place is set. */
export function prayerInput(spirit: Spirit, utcOffset: number): PrayerInput {
  const place = spirit.place ?? { lat: 0, lon: 0 };
  return {
    lat: place.lat, lon: place.lon, utcOffset,
    method: spirit.method === 'custom' ? spirit.custom : METHODS[spirit.method],
    asrFactor: spirit.asr === 'hanafi' ? 2 : 1,
    adjust: spirit.adjust,
  };
}
