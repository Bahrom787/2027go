import { describe, expect, it } from 'vitest';
import { addDays, clampToYear, diffDays, isTimeZone, isValidISO, monthDays, todayISO, weekdayOf, weekOf, yearDays } from './dates';

describe('calendar of 2027', () => {
  it('has 365 days from 1 January to 31 December', () => {
    const days = yearDays();
    expect(days).toHaveLength(365);
    expect(days[0]).toBe('2027-01-01');
    expect(days[364]).toBe('2027-12-31');
    expect(new Set(days).size).toBe(365);
  });

  it('knows the real weekdays: the year starts and ends on a Friday', () => {
    expect(weekdayOf('2027-01-01')).toBe(4);
    expect(weekdayOf('2027-12-31')).toBe(4);
    expect(weekdayOf('2027-01-04')).toBe(0);
    expect(weekdayOf('2027-03-08')).toBe(0);
  });

  it('is not a leap year', () => {
    expect(monthDays(2)).toHaveLength(28);
    expect(isValidISO('2027-02-29')).toBe(false);
    expect(isValidISO('2027-02-28')).toBe(true);
    expect(isValidISO('27-2-1')).toBe(false);
  });

  it('adds and subtracts days across month borders', () => {
    expect(addDays('2027-01-31', 1)).toBe('2027-02-01');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
    expect(diffDays('2027-01-01', '2027-12-31')).toBe(364);
  });

  it('builds a Monday-to-Sunday week', () => {
    expect(weekOf('2027-01-01')).toEqual([
      '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03',
    ]);
  });

  it('clamps dates outside the year and reads today from the device clock', () => {
    expect(clampToYear('2026-12-23')).toBe('2027-01-01');
    expect(clampToYear('2028-01-05')).toBe('2027-12-31');
    expect(todayISO(new Date(2027, 4, 9, 23, 59))).toBe('2027-05-09');
  });

  it('decides the day by the Asia/Tashkent time zone (UTC+5)', () => {
    // 19:30 UTC on 31 December 2026 is already 00:30 on 1 January 2027 in Tashkent.
    expect(todayISO(new Date('2026-12-31T19:30:00Z'), 'Asia/Tashkent')).toBe('2027-01-01');
    expect(todayISO(new Date('2026-12-31T18:59:00Z'), 'Asia/Tashkent')).toBe('2026-12-31');
    expect(todayISO(new Date('2027-12-31T18:59:00Z'), 'Asia/Tashkent')).toBe('2027-12-31');
    expect(todayISO(new Date('2027-06-15T12:00:00Z'), 'America/Los_Angeles')).toBe('2027-06-15');
    expect(isTimeZone('Asia/Tashkent')).toBe(true);
    expect(isTimeZone('Mars/Olympus')).toBe(false);
  });
});
