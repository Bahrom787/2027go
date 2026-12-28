import { describe, expect, it } from 'vitest';
import { weekdayOf, weekStart, yearDays } from './dates';
import { autoId, dayLoad, planYear } from './schedule';
import { dataWith, event, goal, task } from './testkit';
import type { Task } from './types';

const BEFORE = '2026-12-23';

function loads(tasks: Task[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const t of tasks) map.set(t.date, (map.get(t.date) ?? 0) + t.minutes);
  return map;
}

describe('year schedule generator', () => {
  it('fills the whole year automatically from one goal', () => {
    const { tasks, unplaced } = planYear(dataWith([goal()]), BEFORE);
    // 2027 has 52 Mondays, 52 Wednesdays and 53 Fridays.
    expect(tasks).toHaveLength(157);
    expect(unplaced).toHaveLength(0);
    expect(tasks[0]!.date).toBe('2027-01-01');
    expect(tasks.at(-1)!.date).toBe('2027-12-31');
    expect(tasks.every((t) => [0, 2, 4].includes(weekdayOf(t.date)))).toBe(true);
    expect(tasks.every((t) => t.origin === 'auto' && t.status === 'planned' && t.minutes === 60)).toBe(true);
  });

  it('covers every one of the 365 days for a daily goal', () => {
    const { tasks } = planYear(dataWith([goal({ weekdays: [0, 1, 2, 3, 4, 5, 6] })]), BEFORE);
    expect(tasks.map((t) => t.date)).toEqual(yearDays());
  });

  it('respects the dates of a goal', () => {
    const { tasks } = planYear(dataWith([goal({ startDate: '2027-03-01', endDate: '2027-03-31' })]), BEFORE);
    expect(tasks.every((t) => t.date >= '2027-03-01' && t.date <= '2027-03-31')).toBe(true);
    expect(tasks).toHaveLength(14);
  });

  it('never plans more than the daily limit', () => {
    const goals = [
      goal({ id: 'a', minutesPerSession: 90, weekdays: [0, 1, 2, 3, 4] }),
      goal({ id: 'b', minutesPerSession: 60, weekdays: [0, 2, 4] }),
      goal({ id: 'c', minutesPerSession: 45, weekdays: [0, 1, 2, 3, 4, 5, 6] }),
    ];
    const { tasks } = planYear(dataWith(goals, { dailyLimitMinutes: 150 }), BEFORE);
    expect(Math.max(...loads(tasks).values())).toBeLessThanOrEqual(150);
  });

  it('moves a session that does not fit to a free day of the same week', () => {
    const goals = [
      goal({ id: 'a', minutesPerSession: 60, weekdays: [0], priority: 3 }),
      goal({ id: 'b', minutesPerSession: 60, weekdays: [0], priority: 1 }),
    ];
    const { tasks, unplaced } = planYear(dataWith(goals, { dailyLimitMinutes: 90 }), BEFORE);
    expect(unplaced).toHaveLength(0);
    const a = tasks.filter((t) => t.goalId === 'a');
    const b = tasks.filter((t) => t.goalId === 'b');
    expect(a.every((t) => weekdayOf(t.date) === 0)).toBe(true);
    // The lower priority goal gives way: its Monday session lands on Tuesday of the same week.
    expect(b.every((t) => weekdayOf(t.date) === 1 && weekStart(t.date) === t.patternDate)).toBe(true);
    expect(b).toHaveLength(52);
  });

  it('reports what cannot fit instead of overloading a day', () => {
    const goals = [
      goal({ id: 'a', minutesPerSession: 60, weekdays: [0, 1, 2, 3, 4, 5, 6], priority: 3 }),
      goal({ id: 'b', minutesPerSession: 60, weekdays: [0, 1, 2, 3, 4, 5, 6], priority: 1 }),
    ];
    const { tasks, unplaced } = planYear(dataWith(goals, { dailyLimitMinutes: 90 }), BEFORE);
    expect(tasks.filter((t) => t.goalId === 'a')).toHaveLength(365);
    expect(tasks.filter((t) => t.goalId === 'b')).toHaveLength(0);
    expect(unplaced).toHaveLength(365);
    expect(unplaced.every((u) => u.goalId === 'b' && u.reason === 'overload')).toBe(true);
  });

  it('keeps rest days free and moves their sessions into the week', () => {
    const data = dataWith([goal({ weekdays: [5, 6], minutesPerSession: 30 })], { restWeekdays: [6] });
    const { tasks } = planYear(data, BEFORE);
    expect(tasks.some((t) => weekdayOf(t.date) === 6)).toBe(false);
    // A Sunday session moves to the nearest free day of its week, which is Friday (Saturday is taken).
    const moved = tasks.filter((t) => t.patternDate !== t.date);
    expect(moved.length).toBeGreaterThan(50);
    expect(moved.every((t) => weekdayOf(t.patternDate!) === 6 && weekdayOf(t.date) === 4)).toBe(true);
  });

  it('is repeatable: planning twice changes nothing', () => {
    const first = planYear(dataWith([goal(), goal({ id: 'g2', weekdays: [1, 3] })]), BEFORE);
    const data = { ...dataWith([goal(), goal({ id: 'g2', weekdays: [1, 3] })]), ...first };
    expect(planYear(data, BEFORE)).toEqual(first);
  });

  it('never rewrites history: done, skipped and hand-edited tasks survive replanning', () => {
    const base = dataWith([goal()]);
    const planned = planYear(base, BEFORE).tasks;
    const done = { ...planned[0]!, status: 'done' as const, doneMinutes: 50 };
    const edited = { ...planned[1]!, minutes: 20, date: '2027-01-05', locked: true };
    const skipped = { ...planned[2]!, status: 'skipped' as const, locked: true };
    const manual: Task = { ...planned[3]!, id: 'm1', goalId: null, title: 'Врач', origin: 'manual', patternDate: null, date: '2027-01-08' };
    const tasks = [done, edited, skipped, manual, ...planned.slice(3)];

    const next = planYear({ ...base, goals: [goal({ minutesPerSession: 90 })], tasks }, BEFORE).tasks;
    const byId = new Map(next.map((t) => [t.id, t]));
    expect(byId.get(done.id)).toEqual(done);
    expect(byId.get(edited.id)).toEqual(edited);
    expect(byId.get(skipped.id)).toEqual(skipped);
    expect(byId.get('m1')).toEqual(manual);
    expect(next).toHaveLength(158);
    expect(byId.get(autoId('g1', '2027-01-11'))!.minutes).toBe(90);
  });

  it('leaves a missed session where it was when its pattern day is still ahead', () => {
    // The Friday session was placed on Wednesday because Friday was full. On Thursday the plan is made again.
    const data = dataWith([goal({ weekdays: [4] })]);
    const early = task({ id: autoId('g1', '2027-01-08'), goalId: 'g1', title: '', date: '2027-01-06', minutes: 60, origin: 'auto', patternDate: '2027-01-08' });
    const { tasks } = planYear({ ...data, tasks: [early] }, '2027-01-07');
    expect(tasks.filter((t) => t.date <= '2027-01-10')).toEqual([early]);
    expect(tasks.filter((t) => t.id === early.id)).toHaveLength(1);
  });

  it('replans only from the given day forward', () => {
    const base = dataWith([goal()]);
    const tasks = planYear(base, BEFORE).tasks;
    const next = planYear({ ...base, goals: [goal({ minutesPerSession: 30 })], tasks }, '2027-07-01').tasks;
    expect(next.filter((t) => t.date < '2027-07-01').every((t) => t.minutes === 60)).toBe(true);
    expect(next.filter((t) => t.date >= '2027-07-01').every((t) => t.minutes === 30)).toBe(true);
    expect(next).toHaveLength(157);
  });

  it('counts hand-made tasks towards the load of a day', () => {
    const base = dataWith([goal({ weekdays: [0], minutesPerSession: 60 })], { dailyLimitMinutes: 90 });
    const manual = task({ id: 'm1', title: 'Переезд', date: '2027-01-04', minutes: 60 });
    const { tasks } = planYear({ ...base, tasks: [manual] }, BEFORE);
    expect(dayLoad(tasks, '2027-01-04')).toBe(60);
    expect(tasks.find((t) => t.id === autoId('g1', '2027-01-04'))!.date).toBe('2027-01-05');
  });

  it('never plans more than the weekly limit', () => {
    const data = dataWith([goal({ weekdays: [0, 1, 2, 3, 4, 5, 6], minutesPerSession: 60 })], { weeklyLimitMinutes: 240 });
    const { tasks, unplaced } = planYear(data, BEFORE);
    const perWeek = new Map<string, number>();
    for (const t of tasks) perWeek.set(weekStart(t.date), (perWeek.get(weekStart(t.date)) ?? 0) + t.minutes);
    expect(Math.max(...perWeek.values())).toBe(240);
    expect(tasks.length + unplaced.length).toBe(365);
  });

  it('gives a day only the time its events leave, and follows study weeks and holidays', () => {
    const study = event({ start: '08:00', end: '21:00', repeat: { weekdays: [0, 1, 2, 3, 4], everyWeeks: 1, from: '2027-01-01', until: '2027-12-31', period: 'school', skip: [] } });
    const base = { ...dataWith([goal({ weekdays: [1], minutesPerSession: 60 })]), events: [study] };
    // Awake 07:00–23:00; a 13-hour day leaves 3 h, the reserve takes them all: Tuesdays are full.
    const busy = planYear(base, BEFORE).tasks;
    expect(busy.some((t) => weekdayOf(t.date) === 1)).toBe(false);
    // In a confirmed holiday the study event is off, so that Tuesday is free again.
    const withHoliday = planYear({ ...base, holidays: [{ id: 'h', title: 'Каникулы', from: '2027-03-22', to: '2027-03-28' }] }, BEFORE).tasks;
    expect(withHoliday.find((t) => t.patternDate === '2027-03-23')!.date).toBe('2027-03-23');
  });
});
