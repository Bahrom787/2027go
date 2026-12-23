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

  it('migrates data saved by version 1 without losing anything', () => {
    const { profile, onboarded, ...rest } = sample();
    const v1 = { ...rest, version: 1, goals: rest.goals.map(({ category, ...g }) => g), settings: { locale: 'en', accent: 'plum', dailyLimitMinutes: 120 } };
    expect(profile).toBeNull();
    expect(onboarded).toBe(true);
    const data = sanitize(JSON.parse(JSON.stringify(v1)));
    expect(data.version).toBe(2);
    expect(data.onboarded).toBe(true);
    expect(data.tasks).toHaveLength(157);
    expect(data.goals[0]).toMatchObject({ title: 'Английский', category: 'personal' });
    expect(data.settings).toMatchObject({ locale: 'en', accent: 'plum', dailyLimitMinutes: 120, timeZone: 'Asia/Tashkent', reserveMinutes: 180 });
  });

  it('keeps a valid profile and drops broken commitments', () => {
    const data = sanitize({
      ...sample(),
      profile: {
        wakeTime: '06:00',
        sleepTargetHours: 8.4,
        commitments: [
          { id: 'c1', title: 'Учёба', weekdays: [0, 1], start: '08:00', end: '14:00' },
          { id: 'c2', title: 'Наоборот', weekdays: [0], start: '14:00', end: '08:00' },
          { id: 'c3', title: '', weekdays: [0], start: '08:00', end: '09:00' },
        ],
      },
    });
    expect(data.profile).toMatchObject({ wakeTime: '06:00', sleepTargetHours: 8.5 });
    expect(data.profile!.commitments.map((c) => c.id)).toEqual(['c1']);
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
