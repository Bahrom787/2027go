import { describe, expect, it } from 'vitest';
import { dataWith, event, task } from './testkit';
import type { AppData, JournalEntry, Level, SleepEntry } from './types';
import { hardStretch, loadReport, sleepAverage, sleepMinutes, sleepSeries } from './wellbeing';

const night = (date: string, bed: string, wake: string): SleepEntry => ({ date, bed, wake, quality: null, napMinutes: 0, note: '' });
const entry = (date: string, mood: Level | null): JournalEntry => ({ id: date, date, mood, energy: null, stress: '', good: '', gratitude: '', text: '' });
const TODAY = '2027-01-11';

describe('sleep', () => {
  it('measures a night across midnight and one that starts after it', () => {
    expect(sleepMinutes({ bed: '22:30', wake: '06:30' })).toBe(480);
    expect(sleepMinutes({ bed: '00:15', wake: '07:00' })).toBe(405);
  });

  it('averages only the nights that were logged and says nothing when there are none', () => {
    const nights = [night('2027-01-05', '23:00', '07:00'), night('2027-01-10', '22:00', '07:00'), night('2027-01-11', '00:00', '07:00'), night('2026-12-20', '03:00', '07:00')];
    expect(sleepAverage(nights, TODAY, 7)).toEqual({ minutes: 480, nights: 3 });
    expect(sleepAverage(nights, TODAY, 30)).toEqual({ minutes: 420, nights: 4 });
    expect(sleepAverage([], TODAY, 7)).toBeNull();
    const series = sleepSeries(nights, TODAY, 3);
    expect(series).toEqual([{ date: '2027-01-09', minutes: null }, { date: '2027-01-10', minutes: 540 }, { date: '2027-01-11', minutes: 420 }]);
  });
});

describe('a hard stretch', () => {
  it('is noticed only from the mood the person chose, on five days of two weeks', () => {
    const low = ['2027-01-02', '2027-01-04', '2027-01-07', '2027-01-09'].map((d) => entry(d, 2));
    expect(hardStretch(low, TODAY)).toBe(false);
    expect(hardStretch([...low, entry('2027-01-11', 1)], TODAY)).toBe(true);
    // Old days, good days and days without a mood do not count; two entries of one day are one day.
    expect(hardStretch([...low, entry('2026-12-20', 1), entry('2027-01-10', 4), entry('2027-01-08', null), { ...entry('2027-01-09', 1), id: 'again' }], TODAY)).toBe(false);
  });
});

describe('load report', () => {
  const withSleep = (data: AppData, sleep: SleepEntry[]): AppData => ({ ...data, life: { ...data.life, sleep } });

  it('says nothing when the plan fits', () => {
    const report = loadReport(dataWith([]), TODAY);
    expect(report).toMatchObject({ overloaded: [], freeDays: 14, longestRun: 0, easedDays: [], sleepConflicts: [], advice: [] });
    expect(report.sleep).toEqual({ average: null, nights: 0, target: 480 });
  });

  it('names overloaded days, a week above its limit and a long run without a free day', () => {
    const tasks = Array.from({ length: 9 }, (_, i) => task({ id: `t${i}`, date: `2027-01-${String(11 + i).padStart(2, '0')}`, minutes: i === 0 ? 400 : 60 }));
    const report = loadReport({ ...dataWith([], { dailyLimitMinutes: 120, weeklyLimitMinutes: 600 }), tasks }, TODAY);
    expect(report.overloaded).toEqual(['2027-01-11']);
    expect(report.week).toEqual({ planned: 760, limit: 600 });
    expect(report.nextWeek.planned).toBe(120);
    expect(report.longestRun).toBe(9);
    expect(report.freeDays).toBe(5);
    expect(report.advice).toEqual(['overloaded', 'weekFull', 'noFreeDay']);
  });

  it('speaks of short sleep only after a few logged nights and of days that end too late', () => {
    const base = dataWith([]);
    const two = withSleep(base, [night('2027-01-10', '01:00', '07:00'), night('2027-01-11', '01:00', '07:00')]);
    expect(loadReport(two, TODAY).advice).toEqual([]);
    const three = withSleep(base, [...two.life.sleep, night('2027-01-09', '01:00', '07:00')]);
    expect(loadReport(three, TODAY)).toMatchObject({ sleep: { average: 360, nights: 3, target: 480 }, advice: ['sleepShort'] });
    // Twenty minutes under the target is not worth a remark.
    const close = withSleep(base, ['2027-01-09', '2027-01-10', '2027-01-11'].map((d) => night(d, '23:20', '07:00')));
    expect(loadReport(close, TODAY).advice).toEqual([]);

    const late = { ...base, events: [event({ id: 'late', start: '20:00', end: '23:30', repeat: null, date: '2027-01-12' })] };
    const report = loadReport(late, TODAY);
    expect(report.sleepConflicts).toEqual(['2027-01-12']);
    expect(report.advice).toEqual(['sleepConflict']);
  });

  it('lists the days already set aside for recovery', () => {
    const report = loadReport({ ...dataWith([]), dayModes: { '2027-01-12': 'recovery', '2027-01-13': 'low', '2027-03-01': 'low' } }, TODAY);
    expect(report.easedDays).toEqual(['2027-01-12', '2027-01-13']);
  });
});
