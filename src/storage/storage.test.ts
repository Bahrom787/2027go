import { beforeEach, describe, expect, it } from 'vitest';
import { planYear } from '../domain/schedule';
import { dataWith, event, goal } from '../domain/testkit';
import { files, LEGACY_BACKUP_KEY, readStored, writeStored } from './db';
import { exportData, importData, sanitize, STORAGE_KEY } from './storage';

function sample() {
  const base = { ...dataWith([goal()], { locale: 'en', accent: 'plum', dailyLimitMinutes: 120 }), events: [event()] };
  return { ...base, ...planYear(base, '2026-12-23') };
}

/** The same content as `sample()`, in the shape version 2 stored it. */
function version2() {
  const { events, holidays, dayModes, monthPlans, ...rest } = sample();
  const e = events[0]!;
  return {
    ...rest,
    version: 2,
    tasks: rest.tasks.map(({ time, ...t }) => t),
    profile: { wakeTime: '06:00', sleepTargetHours: 8, commitments: [{ id: e.id, title: e.title, weekdays: e.repeat!.weekdays, start: e.start, end: e.end }] },
    settings: { locale: 'en', accent: 'plum', dailyLimitMinutes: 120 },
  };
}

describe('storage', () => {
  beforeEach(() => localStorage.clear());

  it('starts empty, in Russian', async () => {
    const { data, recovered } = await readStored();
    expect(recovered).toBe(false);
    expect(data.goals).toEqual([]);
    expect(data.settings.locale).toBe('ru');
  });

  it('keeps everything across a restart', async () => {
    const data = sample();
    data.tasks[0] = { ...data.tasks[0]!, status: 'done', doneMinutes: 45 };
    data.monthPlans = { '3': [{ id: 'm1', text: 'Пробный тест', done: true }] };
    data.dayModes = { '2027-02-02': 'recovery' };
    data.holidays = [{ id: 'h1', title: 'Каникулы', from: '2027-03-22', to: '2027-03-28' }];
    expect(await writeStored(data)).toBe(true);
    expect((await readStored()).data).toEqual(data);
  });

  it('moves data from localStorage to IndexedDB without losing anything', async () => {
    const old = JSON.stringify(version2());
    localStorage.setItem(STORAGE_KEY, old);
    const first = (await readStored()).data;
    expect(first.goals).toHaveLength(1);
    expect(first.tasks).toHaveLength(157);
    expect(first.events.map((e) => e.title)).toEqual(['Учёба']);
    // The old record is kept aside as a safety copy and no longer read.
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(LEGACY_BACKUP_KEY)).toBe(old);
    expect((await readStored()).data).toEqual(first);
  });

  it('migrates version 1 and version 2 data step by step', () => {
    const v2 = sanitize(JSON.parse(JSON.stringify(version2())));
    expect(v2.version).toBe(5);
    expect(v2.profile).toEqual({ wakeTime: '06:00', sleepTargetHours: 8, windDownMinutes: 0, updatedAt: new Date(0).toISOString() });
    expect(v2.events[0]).toMatchObject({ title: 'Учёба', start: '08:00', end: '15:00', date: null, repeat: { weekdays: [0, 1, 2, 3, 4], everyWeeks: 1, period: 'always' } });
    expect(v2.tasks).toHaveLength(157);
    expect(v2.tasks[0]!.time).toBeNull();
    expect(v2.settings).toMatchObject({ locale: 'en', dailyLimitMinutes: 120, weeklyLimitMinutes: 900, timeZone: 'Asia/Tashkent' });

    const { profile, onboarded, ...rest } = version2();
    const v1 = sanitize({ ...rest, version: 1, goals: rest.goals.map(({ category, ...g }) => g) });
    expect(profile.commitments).toHaveLength(1);
    expect(onboarded).toBe(true);
    expect(v1).toMatchObject({ version: 5, onboarded: true, profile: null, events: [], templates: [] });
    expect(v1.goals[0]).toMatchObject({ title: 'Английский', category: 'personal' });
    expect(v1.tasks).toHaveLength(157);
  });

  it('upgrades version 3 data to version 4 keeping every task, event and setting', () => {
    const now = sample();
    const v3 = {
      ...now,
      version: 3,
      templates: undefined,
      tasks: now.tasks.map(({ note, priority, tags, subtasks, deadline, remindMinutes, inbox, archived, deletedAt, attachments, ...t }) => t),
      events: now.events.map(({ remindMinutes, ...e }) => e),
      settings: (({ widgets, notify, ...rest }) => rest)(now.settings),
    };
    expect(sanitize(JSON.parse(JSON.stringify(v3)))).toEqual(now);
  });

  it('keeps a saved widget layout and adds widgets it does not know yet', () => {
    const data = sanitize({ ...sample(), settings: { widgets: [{ id: 'map', visible: false, size: 2 }, { id: 'today', size: 4 }, { id: 'ghost' }, { id: 'map' }] } });
    expect(data.settings.widgets.slice(0, 2)).toEqual([{ id: 'map', visible: false, size: 2 }, { id: 'today', visible: true, size: 4 }]);
    expect(data.settings.widgets.map((w) => w.id).sort()).toEqual(['deadlines', 'map', 'month', 'next', 'notices', 'study', 'today', 'week', 'year']);
  });

  it('opens a database made by the previous version: the data stays, the file store is added', async () => {
    const { templates, ...v3 } = { ...sample(), version: 3 };
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('2027go', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('kv');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const tx = request.result.transaction('kv', 'readwrite');
        tx.objectStore('kv').put(JSON.stringify(v3), 'data');
        tx.oncomplete = () => {
          request.result.close();
          resolve();
        };
      };
    });
    expect(templates).toEqual([]);
    expect((await readStored()).data).toEqual(sample());
    expect(await files.put('f1', new Blob(['заметки']))).toBe(true);
    expect(await files.get('f1')).toBeDefined();
    expect(await files.remove('f1')).toBe(true);
    expect(await files.get('f1')).toBeUndefined();
    expect((await readStored()).data.tasks).toHaveLength(157);
  });

  it('upgrades version 4 data to version 5 and keeps study records through save and load', async () => {
    const now = sample();
    const v4 = { ...now, version: 4, study: undefined, goals: now.goals.map(({ section, ...g }) => g), tasks: now.tasks.map(({ seriesId, ...t }) => t) };
    expect(sanitize(JSON.parse(JSON.stringify(v4)))).toEqual(now);

    now.study = {
      subjects: [{ id: 's1', title: 'Физика' }],
      topics: [{ id: 't1', section: 'sat-math', title: 'Algebra', status: 'learning', note: '' }],
      mistakes: [{ id: 'm1', section: 'sat-math', topicId: 't1', what: 'Знак в неравенстве', why: 'Спешка', fix: 'Проверять знак', createdAt: '2027-01-04', resolved: false, box: 1, due: '2027-01-06' }],
      cards: [{ id: 'c1', section: 'ielts-vocabulary', front: 'reluctant', back: 'неохотный', box: 5, due: '2028-01-03' }],
      results: [{ id: 'r1', exam: 'ielts', date: '2027-03-01', scores: { listening: 6.5, reading: 6.5, writing: 5, speaking: 7 }, max: null, note: '' }],
      essays: [{ id: 'e1', date: '2027-03-02', prompt: 'Тема', text: 'Текст', review: '', scores: { task: 6, coherence: 6.5, lexical: null, grammar: 6 } }],
      materials: [{ id: 'a1', section: 's1', title: 'Задачник', url: 'https://example.org/book', note: '' }],
    };
    await writeStored(now);
    expect((await readStored()).data).toEqual(now);
    // Broken study records are dropped, a link that is not a web address is cleared.
    const cleaned = sanitize({ ...now, study: { ...now.study, topics: [{ id: 'x' }], materials: [{ id: 'a2', section: 's1', title: 'Сайт', url: 'javascript:alert(1)' }] } });
    expect(cleaned.study.topics).toEqual([]);
    expect(cleaned.study.materials[0]!.url).toBe('');
  });

  it('sets unreadable data aside instead of deleting it', async () => {
    localStorage.setItem(STORAGE_KEY, '{broken');
    const { data, recovered } = await readStored();
    expect(recovered).toBe(true);
    expect(data.goals).toEqual([]);
    expect(localStorage.getItem(`${STORAGE_KEY}:unreadable`)).toBe('{broken');
    expect(localStorage.getItem(STORAGE_KEY)).toBe('{broken');
  });

  it('drops entries it cannot trust', () => {
    const data = sanitize({
      version: 3,
      goals: [goal(), { id: 'bad' }, goal({ id: 'late', startDate: '2028-01-01' })],
      tasks: [
        { id: 't1', goalId: 'g1', title: '', date: '2027-02-01', minutes: 30, slot: 'day', status: 'in_progress', origin: 'auto', time: '25:00' },
        { id: 't2', goalId: 'ghost', title: 'x', date: '2027-02-01', minutes: 30 },
        { id: 't3', goalId: null, title: 'x', date: '2026-02-01', minutes: 30 },
        'nonsense',
      ],
      events: [
        event(),
        event({ id: 'backwards', start: '14:00', end: '08:00' }),
        { id: 'nowhere', title: 'Без даты', start: '08:00', end: '09:00' },
        event({ id: 'e1' }),
      ],
      holidays: [{ id: 'h', title: '', from: '2027-03-10', to: '2027-03-01' }],
      dayModes: { '2027-02-02': 'recovery', '2027-02-03': 'heroic', nope: 'low' },
      monthPlans: { '1': [{ id: 'a', text: ' Начать ', done: 1 }, { id: '', text: 'x' }], '13': [{ id: 'b', text: 'x' }] },
      settings: { locale: 'de', dailyLimitMinutes: 99999, restWeekdays: [6, 6, 9] },
    });
    expect(data.goals.map((g) => g.id)).toEqual(['g1']);
    expect(data.tasks).toMatchObject([{ id: 't1', status: 'in_progress', time: null }]);
    expect(data.events.map((e) => e.id)).toEqual(['e1']);
    expect(data.holidays).toEqual([]);
    expect(data.dayModes).toEqual({ '2027-02-02': 'recovery' });
    expect(data.monthPlans).toEqual({ '1': [{ id: 'a', text: 'Начать', done: false }] });
    expect(data.settings).toMatchObject({ locale: 'ru', dailyLimitMinutes: 720, restWeekdays: [6] });
  });

  it('exports a copy and restores it, and reads older backup files', () => {
    const data = sample();
    expect(importData(exportData(data))).toEqual(data);
    const old = importData(JSON.stringify({ app: '2027go', formatVersion: 2, data: version2() }));
    expect(old.events).toHaveLength(1);
    expect(old.tasks).toHaveLength(157);
  });

  it('refuses files that are not a backup of this app', () => {
    expect(() => importData('{"hello":"world"}')).toThrow();
    expect(() => importData('not json')).toThrow();
    expect(() => importData(JSON.stringify({ app: '2027go', data: { version: 7 } }))).toThrow();
  });
});
