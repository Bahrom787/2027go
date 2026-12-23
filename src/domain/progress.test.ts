import { describe, expect, it } from 'vitest';
import { dayStats, streak, summarize, yearPosition } from './progress';
import { planYear } from './schedule';
import { dataWith, goal } from './testkit';
import type { Task } from './types';

const plan = () => planYear(dataWith([goal()]), '2026-12-23').tasks;
const done = (t: Task, minutes = t.minutes): Task => ({ ...t, status: 'done', doneMinutes: minutes });

describe('progress from real data', () => {
  it('is zero for an untouched plan', () => {
    const p = summarize(plan(), '2027-01-01');
    expect(p).toMatchObject({ plannedMinutes: 157 * 60, doneMinutes: 0, percent: 0, sessions: 157, sessionsDone: 0, missed: 0 });
  });

  it('counts only what is marked done, with the minutes actually spent', () => {
    const tasks = plan();
    tasks[0] = done(tasks[0]!);
    tasks[1] = done(tasks[1]!, 30);
    const p = summarize(tasks, '2027-01-07');
    expect(p.doneMinutes).toBe(90);
    expect(p.sessionsDone).toBe(2);
    expect(p.percent).toBeCloseTo((90 / (157 * 60)) * 100, 6);
  });

  it('shows how far behind or ahead of the plan the person is', () => {
    const tasks = plan(); // sessions on 1, 4, 6, 8 January …
    expect(summarize(tasks, '2027-01-07')).toMatchObject({ dueMinutes: 180, paceMinutes: -180, missed: 3 });
    tasks[0] = done(tasks[0]!);
    tasks[1] = done(tasks[1]!);
    tasks[2] = done(tasks[2]!);
    tasks[3] = done(tasks[3]!);
    expect(summarize(tasks, '2027-01-07')).toMatchObject({ dueMinutes: 180, paceMinutes: 60, missed: 0 });
  });

  it('does not let skipping inflate the percentage', () => {
    const tasks = plan().map((t, i): Task => (i === 0 ? done(t) : { ...t, status: 'skipped' }));
    expect(summarize(tasks, '2028-01-01').percent).toBeCloseTo(100 / 157, 6);
  });

  it('reaches 100% only when everything is done', () => {
    expect(summarize(plan().map((t) => done(t)), '2028-01-01').percent).toBe(100);
  });

  it('counts sessions done in a row', () => {
    const tasks = plan();
    tasks[1] = done(tasks[1]!);
    tasks[2] = done(tasks[2]!);
    expect(streak(tasks, '2027-01-07')).toBe(2);
    expect(streak(tasks, '2027-01-08')).toBe(2); // today's session is still ahead
    expect(streak(tasks, '2027-01-09')).toBe(0); // 8 January was missed
  });

  it('describes a day for the calendar', () => {
    const tasks = plan().filter((t) => t.date === '2027-01-04');
    expect(dayStats(undefined, '2027-01-02', '2027-01-05', 180).state).toBe('empty');
    expect(dayStats(tasks, '2027-01-04', '2027-01-03', 180).state).toBe('upcoming');
    expect(dayStats(tasks, '2027-01-04', '2027-01-05', 180).state).toBe('missed');
    expect(dayStats(tasks.map((t) => done(t)), '2027-01-04', '2027-01-05', 180)).toMatchObject({ state: 'done', ratio: 1 });
    expect(dayStats(tasks, '2027-01-04', '2027-01-04', 45).overloaded).toBe(true);
    const extra: Task = { ...tasks[0]!, id: 'x', status: 'planned' };
    expect(dayStats([done(tasks[0]!), extra], '2027-01-04', '2027-01-04', 180)).toMatchObject({ state: 'partial', ratio: 0.5 });
  });

  it('places today within the year', () => {
    expect(yearPosition('2026-12-23')).toEqual({ daysUntilStart: 9, elapsedDays: 0, percent: 0 });
    expect(yearPosition('2027-01-01').elapsedDays).toBe(1);
    expect(yearPosition('2027-12-31')).toMatchObject({ elapsedDays: 365, percent: 100 });
    expect(yearPosition('2028-02-01').elapsedDays).toBe(365);
  });
});
