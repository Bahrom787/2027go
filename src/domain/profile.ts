import type { Profile, Settings, Weekday } from './types';

const DAY = 1440;

export function isTime(value: unknown): value is string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function toMinutes(time: string): number {
  const [h, m] = time.split(':').map(Number) as [number, number];
  return h * 60 + m;
}

export function fromMinutes(minutes: number): string {
  const m = ((Math.round(minutes) % DAY) + DAY) % DAY;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** Minutes a person is awake when the sleep target is met. */
export function awakeMinutes(profile: Profile): number {
  return DAY - Math.round(profile.sleepTargetHours * 60);
}

/**
 * Minutes of a weekday taken by fixed commitments, counted only inside the waking window
 * (from wake-up until the bedtime the sleep target requires). Overlaps are counted once.
 */
export function busyMinutes(profile: Profile, weekday: Weekday): number {
  const from = toMinutes(profile.wakeTime);
  const to = from + awakeMinutes(profile);
  const spans = profile.commitments
    .filter((c) => c.weekdays.includes(weekday))
    .map((c) => {
      let start = toMinutes(c.start);
      let end = toMinutes(c.end);
      // A commitment before wake-up belongs to the next waking day's early hours: shift it past midnight.
      if (end <= from) {
        start += DAY;
        end += DAY;
      }
      return [Math.max(start, from), Math.min(end, to)] as [number, number];
    })
    .filter(([start, end]) => end > start)
    .sort((a, b) => a[0] - b[0]);
  let total = 0;
  let cursor = from;
  for (const [start, end] of spans) {
    if (end <= cursor) continue;
    total += end - Math.max(start, cursor);
    cursor = end;
  }
  return total;
}

/** Waking minutes of a weekday left after fixed commitments. */
export function freeMinutes(profile: Profile, weekday: Weekday): number {
  return Math.max(0, awakeMinutes(profile) - busyMinutes(profile, weekday));
}

type LoadSettings = Pick<Settings, 'dailyLimitMinutes' | 'reserveMinutes'>;

/**
 * How many minutes of goal sessions each weekday can take, Monday first.
 * Sleep is never traded for tasks: the capacity is what remains of the waking day after
 * commitments and the personal reserve, and never more than the daily limit.
 */
export function weekdayCapacity(profile: Profile | null, settings: LoadSettings): number[] {
  return Array.from({ length: 7 }, (_, day) => {
    if (!profile) return settings.dailyLimitMinutes;
    const room = freeMinutes(profile, day as Weekday) - settings.reserveMinutes;
    return Math.max(0, Math.min(settings.dailyLimitMinutes, Math.floor(room / 5) * 5));
  });
}

export interface SleepConflict {
  weekday: Weekday;
  /** When the last commitment of the day ends. */
  lastEnd: string;
  /** Minutes from that moment until the next wake-up, before any time to wind down. */
  availableMinutes: number;
  targetMinutes: number;
}

/** Days whose last commitment ends too late to reach the sleep target before the next wake-up. */
export function sleepConflicts(profile: Profile): SleepConflict[] {
  const wake = toMinutes(profile.wakeTime);
  const targetMinutes = Math.round(profile.sleepTargetHours * 60);
  const conflicts: SleepConflict[] = [];
  for (let day = 0; day < 7; day++) {
    const ends = profile.commitments
      .filter((c) => c.weekdays.includes(day as Weekday))
      .map((c) => toMinutes(c.end))
      .filter((end) => end > wake);
    if (ends.length === 0) continue;
    const last = Math.max(...ends);
    const availableMinutes = wake + DAY - last;
    if (availableMinutes < targetMinutes) {
      conflicts.push({ weekday: day as Weekday, lastEnd: fromMinutes(last), availableMinutes, targetMinutes });
    }
  }
  return conflicts;
}
