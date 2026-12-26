import { describe, expect, it } from 'vitest';
import { capacityOn } from './day';
import { loadOf } from './schedule';
import { dataWith, goal, task } from './testkit';
import type { AppData } from './types';
import { simulate } from './whatif';

const TODAY = '2027-01-11';

function week(): AppData {
  const data = dataWith([goal({ id: 'g1', title: 'Английский' }), goal({ id: 'g2', title: 'Физика' })]);
  const tasks = [];
  for (let d = 11; d <= 17; d++) {
    const date = `2027-01-${d}`;
    tasks.push(task({ id: `a${d}`, goalId: 'g1', date, minutes: 60 }), task({ id: `b${d}`, goalId: 'g2', date, minutes: 60 }));
  }
  tasks.push(task({ id: 'fixed', date: '2027-01-12', minutes: 60, time: '18:00' }));
  return { ...data, tasks, settings: { ...data.settings, dailyLimitMinutes: 180, weeklyLimitMinutes: 1500 } };
}

describe('what if', () => {
  it('plays a change on a copy: the data passed in is not touched', () => {
    const data = week();
    const before = JSON.stringify(data);
    simulate(data, { kind: 'limit', minutes: 60 }, TODAY);
    expect(JSON.stringify(data)).toBe(before);
  });

  it('a lower daily limit moves tasks only where they fit, and says what could find no room', () => {
    const data = week();
    const result = simulate(data, { kind: 'limit', minutes: 90 }, TODAY);
    expect(result.limit).toBe(90);
    expect(result.request).toBeNull();
    expect(result.moved + result.dropped).toBeGreaterThan(0);
    // After the change no day carries more than the new limit allows, except where a fixed time keeps a task in place.
    const after = { ...data, settings: { ...data.settings, dailyLimitMinutes: 90 } };
    for (const change of result.proposal.changes) if (change.kind === 'move') expect(change.to >= TODAY).toBe(true);
    expect(result.proposal.changes.some((c) => c.taskId === 'fixed')).toBe(false);
    expect(result.overloaded.every((d) => d === '2027-01-12' || capacityOn(after, d) < 90)).toBe(true);
    expect(result.goals.map((g) => g.title).sort()).toEqual(['Английский', 'Физика']);
    expect(result.goals.reduce((s, g) => s + g.moved + g.dropped, 0)).toBe(result.moved + result.dropped);
  });

  it('recovery days lighten those days and keep sleep and the rest reserve', () => {
    const data = week();
    const result = simulate(data, { kind: 'mode', mode: 'recovery', from: TODAY, to: '2027-01-13' }, TODAY);
    expect(result.request).toEqual({ kind: 'mode', mode: 'recovery', from: TODAY, to: '2027-01-13' });
    const lighter = { ...data, dayModes: { '2027-01-11': 'recovery' as const, '2027-01-12': 'recovery' as const, '2027-01-13': 'recovery' as const } };
    const moved = new Set(result.proposal.changes.map((c) => c.taskId));
    for (const date of ['2027-01-11', '2027-01-13']) {
      const left = data.tasks.filter((t) => t.date === date && !moved.has(t.id)).reduce((s, t) => s + loadOf(t), 0);
      expect(left).toBeLessThanOrEqual(capacityOn(lighter, date));
    }
  });

  it('a short event that fits changes nothing', () => {
    const at = '2027-01-01T00:00:00.000Z';
    const result = simulate(week(), { kind: 'event', event: { id: 'ev', title: 'Врач', category: 'personal', start: '08:00', end: '08:30', date: '2027-01-14', repeat: null, remindMinutes: null, createdAt: at, updatedAt: at } }, TODAY);
    expect(result.request?.kind).toBe('event');
    expect([result.moved, result.dropped]).toEqual([0, 0]);
  });

  it('days already past are never planned again', () => {
    const result = simulate(week(), { kind: 'mode', mode: 'low', from: '2027-01-05', to: '2027-01-12' }, TODAY);
    expect(result.proposal.changes.every((c) => (c.kind === 'move' ? c.from >= TODAY && c.to >= TODAY : c.date >= TODAY))).toBe(true);
  });
});
