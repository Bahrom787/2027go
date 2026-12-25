import { describe, expect, it } from 'vitest';
import { emptyStudy } from './defaults';
import { planYear } from './schedule';
import { dueToday, ieltsOverall, LADDER, OFFICIAL, reviewed, satTotal, sectionStats, weakTopics } from './study';
import { seriesDates } from './tasks';
import { dataWith, event, goal } from './testkit';
import type { Study, StudyCard } from './types';

const card = (overrides: Partial<StudyCard> = {}): StudyCard => ({ id: 'c', section: 'ielts-vocabulary', front: 'a', back: 'b', box: 0, due: '2027-01-04', ...overrides });

describe('spaced repetition', () => {
  it('climbs the ladder of growing intervals and stops at the last step', () => {
    let c = card();
    const seen: [number, string][] = [];
    let today = '2027-01-04';
    for (let i = 0; i < 7; i++) {
      c = reviewed(c, true, today);
      seen.push([c.box, c.due]);
      today = c.due;
    }
    expect(LADDER).toEqual([1, 2, 4, 7, 14, 30]);
    expect(seen).toEqual([[1, '2027-01-05'], [2, '2027-01-07'], [3, '2027-01-11'], [4, '2027-01-18'], [5, '2027-02-01'], [5, '2027-03-03'], [5, '2027-04-02']]);
  });

  it('never punishes: forgetting or being late only brings the item back tomorrow', () => {
    expect(reviewed(card({ box: 4 }), false, '2027-03-01')).toMatchObject({ box: 0, due: '2027-03-02' });
    // Reviewed three weeks late: the interval counts from the day of the review, nothing is lost.
    expect(reviewed(card({ box: 2, due: '2027-01-10' }), true, '2027-02-01')).toMatchObject({ box: 3, due: '2027-02-05' });
  });

  it('lists what is due today: cards and unresolved mistakes', () => {
    const study: Study = {
      ...emptyStudy(),
      cards: [card({ id: 'due' }), card({ id: 'later', due: '2027-01-09' })],
      mistakes: [
        { id: 'open', section: 'sat-math', topicId: null, what: 'x', why: '', fix: '', createdAt: '2027-01-01', resolved: false, box: 0, due: '2027-01-02' },
        { id: 'closed', section: 'sat-math', topicId: null, what: 'y', why: '', fix: '', createdAt: '2027-01-01', resolved: true, box: 0, due: '2027-01-02' },
      ],
    };
    const due = dueToday(study, '2027-01-04');
    expect([due.cards.map((c) => c.id), due.mistakes.map((m) => m.id)]).toEqual([['due'], ['open']]);
  });
});

describe('scores', () => {
  it('computes the overall IELTS band by the published rounding rule', () => {
    // The three examples published by the test owners.
    expect(ieltsOverall({ listening: 6.5, reading: 6.5, writing: 5, speaking: 7 })).toBe(6.5);
    expect(ieltsOverall({ listening: 4, reading: 3.5, writing: 4, speaking: 4 })).toBe(4);
    expect(ieltsOverall({ listening: 6.5, reading: 6.5, writing: 5.5, speaking: 6 })).toBe(6);
    expect(ieltsOverall({ listening: 7, reading: 7, writing: 6.5, speaking: 6.5 })).toBe(7);
    expect(ieltsOverall({ listening: 7, reading: 7, writing: 6.5 })).toBeNull();
  });

  it('adds the two SAT sections and keeps the catalogue tied to its source', () => {
    expect(satTotal({ math: 700, rw: 650 })).toBe(1350);
    expect(satTotal({ math: 700 })).toBeNull();
    expect(OFFICIAL.satDomains['sat-math']).toHaveLength(4);
    expect(OFFICIAL.satDomains['sat-rw']).toHaveLength(4);
    for (const entry of [OFFICIAL.satDomains, OFFICIAL.satScores, OFFICIAL.ieltsBand]) {
      expect(entry.source).toMatch(/^https:\/\/(satsuite\.collegeboard\.org|ielts\.org)\//);
      expect(entry.checked).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });
});

describe('weak topics and section numbers', () => {
  const mistake = (id: string, topicId: string | null, resolved = false) => ({ id, section: 'sat-math', topicId, what: id, why: '', fix: '', createdAt: '2027-01-01', resolved, box: 0, due: '2027-01-02' });
  const study: Study = {
    ...emptyStudy(),
    topics: [
      { id: 'alg', section: 'sat-math', title: 'Algebra', status: 'learning', note: '' },
      { id: 'geo', section: 'sat-math', title: 'Geometry and Trigonometry', status: 'new', note: '' },
      { id: 'adv', section: 'sat-math', title: 'Advanced Math', status: 'mastered', note: '' },
    ],
    mistakes: [mistake('1', 'geo'), mistake('2', 'geo'), mistake('3', 'alg'), mistake('4', 'adv', true), mistake('5', null)],
    cards: [card({ section: 'sat-math' })],
  };

  it('ranks topics by mistakes that are not worked through; with none there is nothing to show', () => {
    expect(weakTopics(study).map((w) => [w.topic.id, w.open])).toEqual([['geo', 2], ['alg', 1]]);
    expect(weakTopics(study, 'sat-rw')).toEqual([]);
    expect(weakTopics(emptyStudy())).toEqual([]);
  });

  it('counts a section from its records', () => {
    expect(sectionStats(study, 'sat-math', '2027-01-04')).toEqual({ topics: 3, mastered: 1, openMistakes: 4, cards: 1, due: 5 });
  });
});

describe('study plans and repeating tasks stay inside the planner rules', () => {
  it('a preparation plan is an ordinary goal: sleep, the reserve and the limits apply to it', () => {
    const plan = goal({ id: 'sat', section: 'sat-math', weekdays: [0, 1, 2, 3, 4, 5, 6], minutesPerSession: 120 });
    // School and the way there take the weekday; a daily limit of 90 minutes forbids a 120-minute session anywhere.
    const data = { ...dataWith([plan], { dailyLimitMinutes: 90 }), events: [event({ start: '07:30', end: '20:00' })] };
    const { tasks, unplaced } = planYear(data, '2026-12-25');
    expect(tasks).toEqual([]);
    expect(unplaced).toHaveLength(365);
    // With a session that fits, weekdays stay empty (no free time left) and weekends carry the plan.
    const fit = planYear({ ...data, goals: [{ ...plan, minutesPerSession: 60 }] }, '2026-12-25').tasks;
    expect(fit.length).toBeGreaterThan(100);
    expect(fit.every((t) => ['2027-01-02', '2027-01-03'].includes(t.date) || new Date(`${t.date}T12:00:00Z`).getUTCDay() % 6 === 0)).toBe(true);
  });

  it('lists the dates of a repeating task: weekdays, every N weeks, until a date', () => {
    expect(seriesDates('2027-01-04', [0, 3], 1, '2027-01-17')).toEqual(['2027-01-04', '2027-01-07', '2027-01-11', '2027-01-14']);
    expect(seriesDates('2027-01-06', [0], 2, '2027-02-10')).toEqual(['2027-01-18', '2027-02-01']);
    expect(seriesDates('2027-12-27', [0, 1, 2, 3, 4, 5, 6], 1, '2027-12-31')).toHaveLength(5);
    expect(seriesDates('2027-01-04', [], 1, '2027-12-31')).toEqual([]);
  });
});
