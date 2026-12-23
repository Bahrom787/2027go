import { beforeEach, describe, expect, it } from 'vitest';
import { planYear } from '../domain/schedule';
import { dataWith, goal } from '../domain/testkit';
import { exportData, importData, loadData, sanitize, saveData, STORAGE_KEY } from './storage';

function sample() {
  const base = dataWith([goal()], { locale: 'en', accent: 'plum', dailyLimitMinutes: 120 });
  return { ...base, ...planYear(base, '2026-12-23') };
}

describe('storage', () => {
  beforeEach(() => localStorage.clear());

  it('starts empty, in Russian', () => {
    const { data, recovered } = loadData();
    expect(recovered).toBe(false);
    expect(data.goals).toEqual([]);
    expect(data.settings.locale).toBe('ru');
  });

  it('keeps everything across a restart', () => {
    const data = sample();
    data.tasks[0] = { ...data.tasks[0]!, status: 'done', doneMinutes: 45 };
    expect(saveData(data)).toBe(true);
    expect(loadData().data).toEqual(data);
  });

  it('sets unreadable data aside instead of deleting it', () => {
    localStorage.setItem(STORAGE_KEY, '{broken');
    const { data, recovered } = loadData();
    expect(recovered).toBe(true);
    expect(data.goals).toEqual([]);
    expect(localStorage.getItem(`${STORAGE_KEY}:unreadable`)).toBe('{broken');
  });

  it('drops entries it cannot trust', () => {
    const data = sanitize({
      version: 1,
      goals: [goal(), { id: 'bad' }, goal({ id: 'late', startDate: '2028-01-01' })],
      tasks: [
        { id: 't1', goalId: 'g1', title: '', date: '2027-02-01', minutes: 30, slot: 'day', status: 'planned', origin: 'auto' },
        { id: 't2', goalId: 'ghost', title: 'x', date: '2027-02-01', minutes: 30 },
        { id: 't3', goalId: null, title: 'x', date: '2026-02-01', minutes: 30 },
        'nonsense',
      ],
      settings: { locale: 'de', dailyLimitMinutes: 99999, restWeekdays: [6, 6, 9] },
    });
    expect(data.goals.map((g) => g.id)).toEqual(['g1']);
    expect(data.tasks.map((t) => t.id)).toEqual(['t1']);
    expect(data.settings).toMatchObject({ locale: 'ru', dailyLimitMinutes: 720, restWeekdays: [6] });
  });

  it('exports a copy and restores it', () => {
    const data = sample();
    expect(importData(exportData(data))).toEqual(data);
  });

  it('refuses files that are not a backup of this app', () => {
    expect(() => importData('{"hello":"world"}')).toThrow();
    expect(() => importData('not json')).toThrow();
    expect(() => importData(JSON.stringify({ app: '2027go', data: { version: 7 } }))).toThrow();
  });

  it('reports a failed save', () => {
    const full = { setItem: () => { throw new Error('quota'); } } as unknown as Storage;
    expect(saveData(sample(), full)).toBe(false);
  });
});
