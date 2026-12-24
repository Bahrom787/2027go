import { describe, expect, it } from 'vitest';
import { capacityOn, freeOn, layoutDay, sleepConflictOn } from './day';
import { eventsOn, occursOn, overlapsOn } from './events';
import { dataWith, event, task } from './testkit';
import type { AppData, Profile } from './types';

const profile: Profile = { wakeTime: '06:00', sleepTargetHours: 8, windDownMinutes: 30, updatedAt: '' };
const weekly = (weekdays: number[], extra = {}) => ({ weekdays: weekdays as never, everyWeeks: 1, from: '2027-01-01', until: '2027-12-31', period: 'always' as const, skip: [], ...extra });

// An invented routine: study on weekdays with a commute each way, late training two evenings.
const data: AppData = {
  ...dataWith([]),
  profile,
  events: [
    event({ id: 'in', title: 'Дорога', category: 'commute', start: '07:00', end: '08:00' }),
    event({ id: 'study', start: '08:00', end: '17:30' }),
    event({ id: 'out', title: 'Дорога', category: 'commute', start: '17:30', end: '18:30' }),
    event({ id: 'train', title: 'Тренировка', category: 'sport', start: '19:30', end: '22:30', repeat: weekly([1, 3]) }),
  ],
};
const MON = '2027-01-04';
const TUE = '2027-01-05';
const SAT = '2027-01-09';

describe('events', () => {
  it('repeat weekly, every second week, within their dates, minus cancelled days', () => {
    const barber = event({ repeat: weekly([5], { everyWeeks: 2, from: '2027-01-09', until: '2027-03-31', skip: ['2027-02-06'] }) });
    expect(['2027-01-09', '2027-01-16', '2027-01-23', '2027-02-06', '2027-04-03'].map((d) => occursOn(barber, d, false))).toEqual([true, false, true, false, false]);
    expect(occursOn(event({ date: MON, repeat: null }), MON, false)).toBe(true);
    expect(occursOn(event({ date: MON, repeat: null }), TUE, false)).toBe(false);
  });

  it('follow study weeks or holidays when asked to', () => {
    const school = event({ repeat: weekly([0], { period: 'school' }) });
    const vacation = event({ repeat: weekly([0], { period: 'holiday' }) });
    expect([occursOn(school, MON, false), occursOn(school, MON, true)]).toEqual([true, false]);
    expect([occursOn(vacation, MON, false), occursOn(vacation, MON, true)]).toEqual([false, true]);
  });

  it('are listed in time order and overlapping ones are reported', () => {
    expect(eventsOn(data, TUE).map((e) => e.id)).toEqual(['in', 'study', 'out', 'train']);
    expect(overlapsOn(data, TUE)).toEqual([]);
    const clash = { ...data, events: [...data.events, event({ id: 'errand', title: 'Поручение', date: TUE, repeat: null, start: '17:00', end: '18:00' })] };
    expect(overlapsOn(clash, TUE).map(([a, b]) => [a.id, b.id])).toEqual([['study', 'errand'], ['errand', 'out']]);
  });
});

describe('day capacity and sleep protection', () => {
  it('counts free time only inside the waking day, before winding down', () => {
    // Awake 06:00–22:00, winding down from 21:30. Study and commutes take 11 h 30 min.
    expect(freeOn(data, MON)).toBe(930 - 690);
    // Training 19:30–22:30 counts until 21:30.
    expect(freeOn(data, TUE)).toBe(930 - 690 - 120);
    expect(freeOn(data, SAT)).toBe(930);
  });

  it('leaves the reserve untouched and respects the daily limit and the day mode', () => {
    expect([MON, TUE, SAT].map((d) => capacityOn(data, d))).toEqual([60, 0, 180]);
    expect(capacityOn({ ...data, dayModes: { [SAT]: 'low' } }, SAT)).toBe(90);
    expect(capacityOn({ ...data, dayModes: { [SAT]: 'recovery' } }, SAT)).toBe(0);
    expect(capacityOn({ ...data, settings: { ...data.settings, reserveMinutes: 0 } }, MON)).toBe(180);
  });

  it('reports an evening that leaves less sleep than the target instead of hiding it', () => {
    expect(sleepConflictOn(data, TUE)).toEqual({ date: TUE, lastEnd: '22:30', availableMinutes: 450, targetMinutes: 480 });
    expect(sleepConflictOn(data, MON)).toBeNull();
    expect(sleepConflictOn(data, SAT)).toBeNull();
  });

  it('lays tasks out by the hour in free gaps and never into the night', () => {
    const tasks = [task({ id: 'a', slot: 'evening', minutes: 45 }), task({ id: 'b', slot: 'morning', minutes: 30 }), task({ id: 'c', time: '07:30', minutes: 30 })];
    const { placed, unplaced } = layoutDay(data, MON, tasks);
    expect(placed.map((p) => [p.task.id, p.start, p.end, p.clash])).toEqual([
      ['b', 360, 390, false], // 06:00, the first free gap of the morning
      ['c', 450, 480, true], // the person's own time, flagged because it collides with the commute
      ['a', 1110, 1155, false], // 18:30, right after the way home
    ]);
    expect(unplaced).toEqual([]);
    // On the training day only 18:30–19:30 is left in the evening.
    const tight = layoutDay(data, TUE, [task({ id: 'x', slot: 'evening', minutes: 90 }), task({ id: 'y', slot: 'evening', minutes: 60 })]);
    expect(tight.placed.map((p) => [p.task.id, p.start])).toEqual([['y', 1110]]);
    expect(tight.unplaced.map((t) => t.id)).toEqual(['x']);
  });
});
