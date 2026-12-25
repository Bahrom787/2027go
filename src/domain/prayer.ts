/**
 * Prayer times worked out on the device from the position of the sun: no service is asked.
 * The formulas are the standard astronomical ones (solar declination and the equation of time);
 * a method only says how far below the horizon the sun is at dawn and at nightfall.
 */

export const PRAYERS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const;
export type Prayer = (typeof PRAYERS)[number];
export const MOMENTS = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'] as const;
export type Moment = (typeof MOMENTS)[number];

export type MethodId = 'mwl' | 'isna' | 'egypt' | 'makkah' | 'karachi' | 'custom';

/** Angles of the sun below the horizon for Fajr and Isha; `ishaMinutes` replaces the Isha angle with minutes after Maghrib. */
export interface Method {
  fajr: number;
  isha: number;
  ishaMinutes?: number;
}

export const METHODS: Record<Exclude<MethodId, 'custom'>, Method> = {
  mwl: { fajr: 18, isha: 17 },
  isna: { fajr: 15, isha: 15 },
  egypt: { fajr: 19.5, isha: 17.5 },
  makkah: { fajr: 18.5, isha: 0, ishaMinutes: 90 },
  karachi: { fajr: 18, isha: 18 },
};
export const METHOD_IDS: readonly MethodId[] = ['mwl', 'isna', 'egypt', 'makkah', 'karachi', 'custom'];

export interface PrayerInput {
  lat: number;
  lon: number;
  /** Minutes the place's clock is ahead of UTC on that day. */
  utcOffset: number;
  method: Method;
  /** Asr when a shadow is as long as the object (1, the majority) or twice as long (2, Hanafi), plus the noon shadow. */
  asrFactor: 1 | 2;
  /** Minutes added to each time by hand, to match the local mosque. */
  adjust?: Partial<Record<Prayer, number>>;
}

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
const wrap = (x: number, n: number) => ((x % n) + n) % n;

function julian(year: number, month: number, day: number): number {
  const m = month <= 2 ? month + 12 : month;
  const y = month <= 2 ? year - 1 : year;
  const a = Math.floor(y / 100);
  return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + day + (2 - a + Math.floor(a / 4)) - 1524.5;
}

/** Declination of the sun (degrees) and the equation of time (hours) at a Julian date. */
function sun(jd: number): { decl: number; eqt: number } {
  const d = jd - 2451545.0;
  const g = wrap(357.529 + 0.98560028 * d, 360);
  const q = wrap(280.459 + 0.98564736 * d, 360);
  const l = wrap(q + 1.915 * Math.sin(rad(g)) + 0.02 * Math.sin(rad(2 * g)), 360);
  const e = 23.439 - 0.00000036 * d;
  const ra = wrap(deg(Math.atan2(Math.cos(rad(e)) * Math.sin(rad(l)), Math.cos(rad(l)))) / 15, 24);
  return { decl: deg(Math.asin(Math.sin(rad(e)) * Math.sin(rad(l)))), eqt: q / 15 - ra };
}

/**
 * Times of a day as minutes from local midnight. A time is null where the sun never reaches the needed
 * angle on that day (far north in summer): the app says so instead of inventing a time.
 */
export function prayerTimes(date: string, input: PrayerInput): Record<Moment, number | null> {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  const jd0 = julian(year, month, day) - input.lon / 360;
  const zone = input.utcOffset / 60 - input.lon / 15;
  const noonAt = (t: number) => wrap(12 - sun(jd0 + t / 24).eqt, 24);
  /** Hours when the sun stands `angle` degrees below the horizon, before (-1) or after (+1) noon. */
  const angleTime = (angle: number, guess: number, side: -1 | 1): number | null => {
    const { decl } = sun(jd0 + guess / 24);
    const cos = (-Math.sin(rad(angle)) - Math.sin(rad(decl)) * Math.sin(rad(input.lat))) / (Math.cos(rad(decl)) * Math.cos(rad(input.lat)));
    if (cos < -1 || cos > 1) return null;
    return noonAt(guess) + (side * deg(Math.acos(cos))) / 15;
  };
  const asrTime = (guess: number): number | null => {
    const { decl } = sun(jd0 + guess / 24);
    const angle = -deg(Math.atan(1 / (input.asrFactor + Math.tan(rad(Math.abs(input.lat - decl))))));
    return angleTime(angle, guess, 1);
  };
  // Two passes: the second uses the first result as the moment the sun's position is taken at.
  const refine = (first: number, of: (guess: number) => number | null) => {
    const once = of(first);
    return once === null ? null : of(once);
  };
  const horizon = 0.833;
  const sunset = refine(18, (g) => angleTime(horizon, g, 1));
  const local: Record<Moment, number | null> = {
    fajr: refine(5, (g) => angleTime(input.method.fajr, g, -1)),
    sunrise: refine(6, (g) => angleTime(horizon, g, -1)),
    dhuhr: noonAt(noonAt(12)),
    asr: refine(15, asrTime),
    maghrib: sunset,
    isha: input.method.ishaMinutes !== undefined ? (sunset === null ? null : sunset + input.method.ishaMinutes / 60) : refine(19, (g) => angleTime(input.method.isha, g, 1)),
  };
  const out = {} as Record<Moment, number | null>;
  for (const moment of MOMENTS) {
    const hours = local[moment];
    const shift = moment === 'sunrise' ? 0 : (input.adjust?.[moment] ?? 0);
    out[moment] = hours === null ? null : Math.round(wrap(hours + zone, 24) * 60 + shift);
  }
  return out;
}

/** Minutes a time zone is ahead of UTC at noon of a date, read from the browser's own time zone data. */
export function utcOffsetOn(date: string, timeZone: string): number {
  const at = new Date(`${date}T12:00:00Z`);
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(at);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return Math.round((Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute')) - at.getTime()) / 60000);
}

/** The prayer that comes next after a minute of the day; null when the last one has passed. */
export function nextPrayer(times: Record<Moment, number | null>, minute: number): Prayer | null {
  return PRAYERS.find((p) => times[p] !== null && times[p]! > minute) ?? null;
}

/** Places offered for a quick start; any other place is entered by its coordinates. */
export const PLACES: readonly { id: string; lat: number; lon: number }[] = [
  { id: 'tashkent', lat: 41.2995, lon: 69.2401 },
  { id: 'samarkand', lat: 39.6542, lon: 66.9597 },
  { id: 'bukhara', lat: 39.7681, lon: 64.4556 },
  { id: 'namangan', lat: 40.9983, lon: 71.6726 },
  { id: 'andijan', lat: 40.7821, lon: 72.3442 },
  { id: 'makkah', lat: 21.4225, lon: 39.8262 },
  { id: 'madinah', lat: 24.4672, lon: 39.6112 },
  { id: 'istanbul', lat: 41.0082, lon: 28.9784 },
  { id: 'moscow', lat: 55.7558, lon: 37.6173 },
  { id: 'kazan', lat: 55.7963, lon: 49.1088 },
];
