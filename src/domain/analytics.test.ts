import { describe, expect, it } from 'vitest';
import { AREAS, buckets, calendarProgress, comparePeriods, goalLines, lifeBalance, toCsv, yearReplay } from './analytics';
import { periodOf, reviewFacts, reviewId, shiftPeriod, snapshotDrift, snapshotOf } from './review';
import { dataWith, event, goal, task } from './testkit';
import type { AppData } from './types';

const TODAY = '2027-01-13';

function sample(): AppData {
  const data = dataWith([goal({ id: 'g1', title: 'IELTS', category: 'education' }), goal({ id: 'g2', title: 'Сайт', category: 'programming' }), goal({ id: 'g3', title: 'Каратэ', category: 'sport', state: 'done' })]);
  return {
    ...data,
    events: [event({ id: 'e1', title: 'Школа', category: 'study', start: '08:00', end: '14:00' }), event({ id: 'e2', title: 'Дорога', category: 'commute', start: '14:00', end: '15:00' }), event({ id: 'e3', title: 'Ужин с семьёй', category: 'family', start: '19:00', end: '20:00', repeat: { ...event().repeat!, weekdays: [5] } })],
    tasks: [
      task({ id: 't1', goalId: 'g1', date: '2027-01-04', minutes: 60, status: 'done', doneMinutes: 50 }),
      task({ id: 't2', goalId: 'g1', date: '2027-01-05', minutes: 60 }),
      task({ id: 't3', goalId: 'g2', date: '2027-01-11', minutes: 90, status: 'done', doneMinutes: 90 }),
      task({ id: 't4', date: '2027-01-12', minutes: 30, status: 'done', doneMinutes: null }),
      task({ id: 't5', goalId: 'g1', date: '2027-01-12', minutes: 45, status: 'skipped' }),
      task({ id: 't6', date: '2027-01-12', minutes: 500, status: 'done', inbox: true }),
    ],
    karate: { ...data.karate, log: [{ id: 'k1', date: '2027-01-06', style: 'kyokushin', minutes: 90, focus: '', feeling: null, note: '' }] as AppData['karate']['log'], awards: [{ id: 'a1', date: '2027-01-09', title: 'Диплом', event: 'Турнир', note: '' }] },
    life: { ...data.life, sleep: [{ date: '2027-01-05', bed: '22:30', wake: '06:30', quality: null, napMinutes: 0, note: '' }, { date: '2027-01-06', bed: '23:30', wake: '06:30', quality: null, napMinutes: 0, note: '' }] },
    kb: { ...data.kb, reviewed: { '2027-01-05': 4, '2027-01-12': 6 } },
    reviews: [{ id: 'w-2027-01-04', kind: 'week', start: '2027-01-04', good: 'Втянулся', hard: '', next: 'Меньше задач', savedAt: '2027-01-10', snapshot: null }],
  };
}

describe('periods of a review', () => {
  it('finds the day, week, month, quarter and year a date belongs to', () => {
    expect(periodOf('day', '2027-05-17')).toEqual({ kind: 'day', start: '2027-05-17', end: '2027-05-17' });
    expect(periodOf('quarter', '2027-05-17')).toEqual({ kind: 'quarter', start: '2027-04-01', end: '2027-06-30' });
    expect(periodOf('quarter', '2027-12-31')).toEqual({ kind: 'quarter', start: '2027-10-01', end: '2027-12-31' });
    expect(periodOf('year', '2027-05-17')).toEqual({ kind: 'year', start: '2027-01-01', end: '2027-12-31' });
    expect(['day', 'week', 'month', 'quarter', 'year'].map((kind) => reviewId(periodOf(kind as 'day', '2027-05-17')))).toEqual(['d-2027-05-17', 'w-2027-05-17', 'm-2027-05', 'q-2027-2', 'y-2027']);
  });

  it('steps to the neighbouring period and stops at the edges of the year', () => {
    expect(shiftPeriod(periodOf('day', '2027-01-01'), -1)).toBeNull();
    expect(shiftPeriod(periodOf('day', '2027-01-31'), 1)).toMatchObject({ start: '2027-02-01' });
    expect(shiftPeriod(periodOf('quarter', '2027-02-01'), -1)).toBeNull();
    expect(shiftPeriod(periodOf('quarter', '2027-02-01'), 1)).toMatchObject({ start: '2027-04-01', end: '2027-06-30' });
    expect(shiftPeriod(periodOf('quarter', '2027-11-01'), 1)).toBeNull();
    expect(shiftPeriod(periodOf('year', '2027-02-01'), 1)).toBeNull();
  });

  it('a day shows how much free time was left within the person\'s own limit', () => {
    const data = sample();
    const facts = reviewFacts(data, periodOf('day', '2027-01-05'), TODAY);
    expect(facts.plan).toMatchObject({ sessions: 1, sessionsDone: 0, plannedMinutes: 60 });
    expect(facts.freeMinutes).toBe(120);
    expect(reviewFacts(data, periodOf('week', '2027-01-05'), TODAY).freeMinutes).toBeNull();
  });

  it('keeps the numbers of a review as they stood, and tells when the records changed later', () => {
    const data = sample();
    const week = periodOf('week', '2027-01-04');
    const facts = reviewFacts(data, week, TODAY);
    const snapshot = snapshotOf(facts, '2027-01-10');
    expect(snapshot).toMatchObject({ takenAt: '2027-01-10', sessions: 2, sessionsDone: 1, doneMinutes: 50, trainings: 1, trainingMinutes: 90, sleepNights: 2, sleepAverage: 450, cards: 4 });
    expect(snapshotDrift(snapshot, facts, TODAY)).toEqual([]);
    // The second session is marked done after the review was saved.
    const later = { ...data, tasks: data.tasks.map((t) => (t.id === 't2' ? { ...t, status: 'done' as const, doneMinutes: 60 } : t)) };
    expect(snapshotDrift(snapshot, reviewFacts(later, week, TODAY), TODAY)).toEqual(['sessionsDone', 'doneMinutes']);
    expect(snapshot.sessionsDone).toBe(1);
  });
});

describe('analytics from the records', () => {
  it('spreads time over the areas of life: what was done and what the schedule held, travel left out', () => {
    const balance = Object.fromEntries(lifeBalance(sample(), '2027-01-04', '2027-01-10').map((a) => [a.area, a]));
    expect(Object.keys(balance)).toEqual([...AREAS]);
    expect(balance.study).toMatchObject({ done: 50, scheduled: 5 * 360 });
    expect(balance.training).toMatchObject({ done: 90, scheduled: 0 });
    expect(balance.family).toMatchObject({ done: 0, scheduled: 60 });
    expect(balance.rest).toMatchObject({ done: 0, scheduled: 0 });
    const second = Object.fromEntries(lifeBalance(sample(), '2027-01-11', '2027-01-17').map((a) => [a.area, a.done]));
    // A done task of no goal counts as personal time by its planned length; a task still in the inbox is not part of the plan.
    expect(second).toMatchObject({ coding: 90, personal: 30, study: 0 });
  });

  it('says nothing was recorded instead of showing zeros', () => {
    const empty = dataWith([]);
    expect(lifeBalance(empty, '2027-01-04', '2027-01-10').every((a) => a.done === 0 && a.scheduled === 0)).toBe(true);
    const series = buckets(empty, 'week', TODAY, 4);
    expect(series.every((b) => b.sleepAverage === null && b.sessions === 0)).toBe(true);
    expect(comparePeriods(reviewFacts(empty, periodOf('week', TODAY), TODAY), reviewFacts(empty, periodOf('week', '2027-01-04'), TODAY)).map((r) => r.key)).toEqual(['restDays', 'freeDays']);
    expect(goalLines(empty, TODAY)).toEqual([]);
  });

  it('counts weeks and months up to the present one and never before the year', () => {
    const data = sample();
    const weeks = buckets(data, 'week', TODAY, 8);
    expect(weeks.map((b) => b.start)).toEqual(['2026-12-28', '2027-01-04', '2027-01-11']);
    expect(weeks[1]).toMatchObject({ plannedMinutes: 120, doneMinutes: 50, sessions: 2, sessionsDone: 1, studyMinutes: 50, trainings: 1, trainingMinutes: 90, sleepAverage: 450, sleepNights: 2, cards: 4 });
    expect(weeks[2]).toMatchObject({ doneMinutes: 120, sessionsDone: 2, studyMinutes: 0, sleepAverage: null, cards: 6 });
    const months = buckets(data, 'month', '2027-03-20', 12);
    expect(months.map((b) => b.start)).toEqual(['2027-01-01', '2027-02-01', '2027-03-01']);
    expect(months[0]).toMatchObject({ doneMinutes: 170, trainings: 1 });
    expect(buckets(data, 'month', '2026-12-26', 6).map((b) => b.start)).toEqual(['2027-01-01']);
  });

  it('puts two periods side by side without a verdict, and leaves a gap where one side has no record', () => {
    const data = sample();
    const rows = Object.fromEntries(comparePeriods(reviewFacts(data, periodOf('week', '2027-01-11'), TODAY), reviewFacts(data, periodOf('week', '2027-01-04'), TODAY)).map((r) => [r.key, r]));
    expect(rows.sessionsDone).toEqual({ key: 'sessionsDone', now: 2, before: 1 });
    expect(rows.doneMinutes).toMatchObject({ now: 120, before: 50 });
    expect(rows.trainings).toMatchObject({ now: null, before: 1 });
    expect(rows.sleepAverage).toMatchObject({ now: null, before: 450 });
    expect(Object.keys(rows.sessionsDone!)).toEqual(['key', 'now', 'before']);
  });

  it('shows how much of the year, month and week has passed', () => {
    expect(calendarProgress('2026-12-26')).toEqual({ year: 0, month: 0, week: 0, elapsedDays: 0, remainingDays: 365 });
    const mid = calendarProgress('2027-01-13');
    expect(mid).toMatchObject({ elapsedDays: 13, remainingDays: 352 });
    expect(Math.round(mid.month)).toBe(42);
    expect(Math.round(mid.week)).toBe(43);
    expect(calendarProgress('2027-12-31')).toMatchObject({ year: 100, month: 100, elapsedDays: 365, remainingDays: 0 });
    expect(calendarProgress('2028-01-05')).toMatchObject({ year: 100, remainingDays: 0 });
  });

  it('lists goals in work with their own stages, indicators and sessions', () => {
    const data = sample();
    const withStages: AppData = { ...data, goals: data.goals.map((g) => (g.id === 'g1' ? { ...g, milestones: [{ id: 'm1', title: 'Пробный', due: null, weight: 1, done: true, doneAt: '2027-01-08', steps: [] }, { id: 'm2', title: 'Экзамен', due: null, weight: 3, done: false, doneAt: null, steps: [] }], metrics: [{ id: 'x', name: 'Балл', unit: '', start: 5, target: 7, log: [{ date: '2027-01-08', value: 6 }] }] } : g)) };
    const lines = goalLines(withStages, TODAY);
    expect(lines.map((l) => l.goal.id)).toEqual(['g1', 'g2']);
    expect(lines[0]).toMatchObject({ stages: 25, metrics: [{ name: 'Балл', percent: 50 }], sessions: 2, sessionsDone: 1 });
    expect(lines[1]).toMatchObject({ stages: null, metrics: [] });
  });

  it('tells the year from the records: what was reached, finished, read and written down', () => {
    const data = sample();
    const year = yearReplay({ ...data, kb: { ...data.kb, materials: [{ id: 'm', kind: 'paper', title: 'Краткая история времени', author: '', category: '', tags: [], source: '', note: '', state: 'done', parts: 0, position: 0, size: 0, fileName: '', chars: 0, goalId: null, addedAt: '2027-01-01', openedAt: null, finishedAt: '2027-01-09' }] } }, TODAY);
    expect(year.goalsDone.map((g) => g.title)).toEqual(['Каратэ']);
    expect(year.books).toEqual(['Краткая история времени']);
    expect(year.events).toEqual([{ date: '2027-01-09', title: 'Диплом — Турнир' }]);
    expect(year.words.map((w) => w.text)).toEqual(['Втянулся', 'Меньше задач']);
    expect(year.facts.plan.sessionsDone).toBe(3);
    expect(year.habits).toEqual([]);
    // Habits: when each began and on how many days it was marked; nothing about runs or gaps.
    const habit = { id: 'h1', title: 'Растяжка', note: '', rhythm: { kind: 'daily' }, time: null, remind: false, minutes: null, from: '2027-01-03', pausedFrom: null, pausedUntil: null, archived: true, stages: [] } as unknown as AppData['life']['habits'][number];
    const withHabit = yearReplay({ ...data, life: { ...data.life, habits: [habit], marks: { h1: ['2027-01-03', '2027-01-05', '2026-12-30'] } } }, TODAY);
    expect(withHabit.habits).toEqual([{ title: 'Растяжка', from: '2027-01-03', archived: true, days: 2 }]);
    const empty = yearReplay(dataWith([]), TODAY);
    expect([empty.goalsDone, empty.milestones, empty.projectsDone, empty.skills, empty.books, empty.exams, empty.events, empty.words]).toEqual([[], [], [], [], [], [], [], []]);
    expect(empty.facts.hasData).toBe(false);
  });

  it('writes a table that a spreadsheet opens safely', () => {
    const csv = toCsv([['title', 'value'], ['Цель, "IELTS"', 7], ['=SUM(A1)', null], ['строка\nвторая', -3]]);
    expect(csv.startsWith('\ufeff')).toBe(true);
    expect(csv.slice(1).split('\r\n')).toEqual(['title,value', '"Цель, ""IELTS""",7', "'=SUM(A1),", '"строка\nвторая",-3', '']);
  });
});
