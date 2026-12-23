import { describe, expect, it } from 'vitest';
import { weekdayOf } from './dates';
import { DEFAULT_SETTINGS } from './defaults';
import { busyMinutes, freeMinutes, sleepConflicts, weekdayCapacity } from './profile';
import { planYear } from './schedule';
import { dataWith, goal } from './testkit';
import type { Profile } from './types';

// An invented routine: study on weekdays with a commute each way, late training two evenings.
const profile: Profile = {
  wakeTime: '06:00',
  sleepTargetHours: 8,
  updatedAt: '2026-12-01T00:00:00.000Z',
  commitments: [
    { id: 'way-in', title: 'Дорога', weekdays: [0, 1, 2, 3, 4], start: '07:00', end: '08:00' },
    { id: 'study', title: 'Учёба', weekdays: [0, 1, 2, 3, 4], start: '08:00', end: '17:30' },
    { id: 'way-out', title: 'Дорога', weekdays: [0, 1, 2, 3, 4], start: '17:30', end: '18:30' },
    { id: 'training', title: 'Тренировка', weekdays: [1, 3], start: '19:30', end: '22:30' },
  ],
};

describe('profile: free time and sleep protection', () => {
  it('counts commitments only inside the waking day and merges overlaps', () => {
    // Awake 06:00–22:00 with an 8-hour target. Study and commutes take 11 h 30 min.
    expect(busyMinutes(profile, 0)).toBe(690);
    // Training 19:30–22:30 counts until the 22:00 bedtime: 150 more minutes.
    expect(busyMinutes(profile, 1)).toBe(840);
    expect(busyMinutes(profile, 5)).toBe(0);
    const overlapping = { ...profile, commitments: [...profile.commitments, { id: 'x', title: 'Кружок', weekdays: [0 as const], start: '16:00', end: '19:00' }] };
    expect(busyMinutes(overlapping, 0)).toBe(720);
    expect(freeMinutes(profile, 0)).toBe(270);
  });

  it('leaves no room for goal sessions on the fullest days and never exceeds the daily limit', () => {
    const capacity = weekdayCapacity(profile, DEFAULT_SETTINGS);
    expect(capacity).toEqual([90, 0, 90, 0, 90, 180, 180]);
    expect(weekdayCapacity(null, DEFAULT_SETTINGS)).toEqual(Array(7).fill(180));
  });

  it('detects that a late evening leaves less sleep than the target', () => {
    // Ending at 22:30 and waking at 06:00 leaves 7 h 30 min even before winding down.
    expect(sleepConflicts(profile)).toEqual([
      { weekday: 1, lastEnd: '22:30', availableMinutes: 450, targetMinutes: 480 },
      { weekday: 3, lastEnd: '22:30', availableMinutes: 450, targetMinutes: 480 },
    ]);
    expect(sleepConflicts({ ...profile, sleepTargetHours: 7 })).toEqual([]);
  });

  it('keeps the generator off days without free time', () => {
    const data = { ...dataWith([goal({ weekdays: [0, 1, 2, 3, 4], minutesPerSession: 45 })]), profile };
    const { tasks, unplaced } = planYear(data, '2026-12-23');
    // Tuesday and Thursday have no capacity: their sessions move to the weekend of the same week.
    expect(tasks.some((t) => [1, 3].includes(weekdayOf(t.date)))).toBe(false);
    const perDay = new Map<string, number>();
    for (const t of tasks) perDay.set(t.date, (perDay.get(t.date) ?? 0) + t.minutes);
    expect(Math.max(...perDay.values())).toBeLessThanOrEqual(180);
    expect(tasks.filter((t) => [0, 2, 4].includes(weekdayOf(t.date))).every((t) => (perDay.get(t.date) ?? 0) <= 90)).toBe(true);
    expect(tasks.length + unplaced.length).toBe(261);
    expect(unplaced.length).toBeGreaterThan(0);
  });
});
