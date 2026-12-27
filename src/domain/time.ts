export const DAY_MINUTES = 1440;

export function isTime(value: unknown): value is string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function toMinutes(time: string): number {
  const [h, m] = time.split(':').map(Number) as [number, number];
  return h * 60 + m;
}

export function fromMinutes(minutes: number): string {
  const m = ((Math.round(minutes) % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

// ——— Showing a clock time: 24-hour by default, 12-hour when the person chooses it. Stored times stay HH:MM. ———

let format: '24' | '12' = '24';
let twelve: Intl.DateTimeFormat | null = null;

/** Set by the app whenever the settings change. */
export function setClockFormat(next: '24' | '12', locale: string): void {
  format = next;
  twelve = next === '12' ? new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'UTC' }) : null;
}

/** A clock time for the screen, from minutes of the day or from HH:MM. */
export function clock(value: number | string): string {
  const text = typeof value === 'number' ? fromMinutes(value) : value;
  if (format === '24' || !twelve || !isTime(text)) return text;
  const minutes = toMinutes(text);
  return twelve.format(Date.UTC(2000, 0, 1, Math.floor(minutes / 60), minutes % 60));
}
