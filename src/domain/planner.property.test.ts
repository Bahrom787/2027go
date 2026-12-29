import { describe, expect, it } from 'vitest';
import { earlyStartOn, freeOn, gapsOn, layoutDay, routineOf, sleepConflictOn } from './day';
import { overlapsOn } from './events';
import { dataWith, event, task } from './testkit';
import { DAY_MINUTES, fromMinutes, toMinutes } from './time';
import type { AppData, Profile } from './types';

// Regression and property tests for the day planner (Phase 1 of the ecosystem audit): a task with
// a set time was flagged only against events, so overlapping tasks, tasks in the night and tasks
// past midnight showed no warning; an early event or task before wake-up was not reported; and a
// day whose close fell after midnight counted, and filled, minutes of the next date.
const DAY = '2027-01-04';
const profile: Profile = { wakeTime: '06:00', sleepTargetHours: 8, windDownMinutes: 30, updatedAt: '' };
const base = (events = [] as ReturnType<typeof event>[], p = profile): AppData => ({ ...dataWith([]), profile: p, events });
const at = (time: string, minutes: number, id = time) => task({ id, date: DAY, time, minutes });

describe('tasks with a set time', () => {
  it('two overlapping tasks are both marked', () => {
    const { placed } = layoutDay(base(), DAY, [at('18:00', 60, 'a'), at('18:30', 60, 'b'), at('20:00', 30, 'c')]);
    const byId = Object.fromEntries(placed.map((p) => [p.task.id, p]));
    expect(byId.a!.clashes).toEqual(['task']);
    expect(byId.b!.clashes).toEqual(['task']);
    expect(byId.c!.clash).toBe(false);
  });

  it('a task that runs past midnight is marked as both night and midnight', () => {
    const [p] = layoutDay(base(), DAY, [at('23:30', 120)]).placed;
    expect(p!.clashes).toEqual(['sleep', 'midnight']);
  });

  it('a task before wake-up or after the close of the day is marked as night', () => {
    expect(layoutDay(base(), DAY, [at('05:00', 30)]).placed[0]!.clashes).toEqual(['sleep']);
    expect(layoutDay(base(), DAY, [at('21:45', 30)]).placed[0]!.clashes).toEqual(['sleep']); // close is 21:30
  });

  it('a task on top of an event is marked, as before', () => {
    const data = base([event({ date: DAY, repeat: null, start: '10:00', end: '12:00' })]);
    expect(layoutDay(data, DAY, [at('11:00', 30)]).placed[0]!.clashes).toEqual(['event']);
  });
});

describe('sleep', () => {
  it('a late task counts for the sleep conflict when tasks are given', () => {
    expect(sleepConflictOn(base(), DAY)).toBeNull();
    expect(sleepConflictOn(base(), DAY, [at('22:00', 60)])).toMatchObject({ lastEnd: '23:00' });
  });

  it('an event or task before wake-up is reported', () => {
    expect(earlyStartOn(base([event({ date: DAY, repeat: null, start: '04:30', end: '05:30' })]), DAY)).toMatchObject({ firstStart: '04:30', wake: '06:00' });
    expect(earlyStartOn(base(), DAY, [at('05:15', 15)])).toMatchObject({ firstStart: '05:15' });
    expect(earlyStartOn(base(), DAY, [at('07:00', 15)])).toBeNull();
  });
});

describe('free time when the day closes after midnight', () => {
  // Wake at 09:00 with 7 h of sleep: bedtime 02:00, close 01:30 of the next date.
  const late = base([], { ...profile, wakeTime: '09:00', sleepTargetHours: 7 });
  it('stops at 24:00 of this date', () => {
    expect(routineOf(late).close).toBeGreaterThan(DAY_MINUTES);
    expect(gapsOn(late, DAY)).toEqual([[9 * 60, DAY_MINUTES]]);
    expect(freeOn(late, DAY)).toBe(15 * 60);
  });

  it('never places a task past midnight', () => {
    const tasks = Array.from({ length: 12 }, (_, i) => task({ id: `t${i}`, date: DAY, minutes: 90, time: null, slot: 'evening' }));
    for (const p of layoutDay(late, DAY, tasks).placed) expect(p.end).toBeLessThanOrEqual(DAY_MINUTES);
  });
});

describe('planner properties (3000 random days)', () => {
  let seed = 20270101;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    return seed / 2 ** 31;
  };
  const pick = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));

  it('agrees with a minute-by-minute reference', () => {
    for (let round = 0; round < 3000; round++) {
      const p: Profile = { wakeTime: fromMinutes(pick(240, 540)), sleepTargetHours: pick(6, 10), windDownMinutes: pick(0, 60), updatedAt: '' };
      const events = Array.from({ length: pick(0, 6) }, (_, i) => {
        const s = pick(0, 1430);
        return event({ id: `e${i}`, date: DAY, repeat: null, start: fromMinutes(s), end: fromMinutes(Math.min(1439, s + pick(5, 240))) });
      });
      const data = base(events, p);
      const { wake, close } = routineOf(data);
      const span = (e: { start: string; end: string }) => [toMinutes(e.start), toMinutes(e.end)] as const;

      // Free time: waking minutes of this date not covered by an event.
      // Spans are computed once per day: parsing them inside the minute loop made this test slow on CI.
      const spans = events.map(span);
      let free = 0;
      for (let m = wake; m < Math.min(close, DAY_MINUTES); m++) if (!spans.some(([s, e]) => m >= s && m < e)) free++;
      expect(freeOn(data, DAY)).toBe(free);

      // Every pair of overlapping events is reported.
      let pairs = 0;
      for (let i = 0; i < events.length; i++)
        for (let j = i + 1; j < events.length; j++) {
          const [a0, a1] = span(events[i]!);
          const [b0, b1] = span(events[j]!);
          if (a0 < b1 && b0 < a1) pairs++;
        }
      expect(overlapsOn(data, DAY)).toHaveLength(pairs);

      const tasks = Array.from({ length: pick(0, 6) }, (_, i) =>
        task({ id: `t${i}`, date: DAY, minutes: pick(10, 180), time: rnd() < 0.5 ? fromMinutes(pick(0, 1430)) : null, slot: (['morning', 'day', 'evening'] as const)[pick(0, 2)] }),
      );
      const { placed, unplaced } = layoutDay(data, DAY, tasks);
      expect(placed.length + unplaced.length).toBe(tasks.length); // no task is lost
      for (const t of placed) {
        const hitsEvent = spans.some(([s, e]) => t.start < e && t.end > s);
        const hitsTask = placed.some((o) => o !== t && o.start < t.end && o.end > t.start);
        const night = t.start < wake || t.end > close;
        const bad = hitsEvent || hitsTask || night || t.end > DAY_MINUTES;
        if (t.task.time === null) expect(bad).toBe(false); // placed automatically: always fits
        else expect(t.clash).toBe(bad); // set by the person: marked exactly when it does not fit
      }
      // A start before wake-up is reported, from events and from tasks with a set time.
      const early = [...events.map((e) => span(e)[0]), ...placed.filter((t) => t.task.time !== null).map((t) => t.start)].some((s) => s < wake);
      expect(earlyStartOn(data, DAY, tasks) !== null).toBe(early);
    }
  });
});
