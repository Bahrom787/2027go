import { describe, expect, it } from 'vitest';
import { emptyStudy } from './defaults';
import { planYear } from './schedule';
import { CATALOGS, dueToday, ieltsOverall, LADDER, mergeStudy, OFFICIAL, reviewed, satTotal, schoolCatalog, sectionStats, studyCount, topicTree, weakTopics, withoutTopic } from './study';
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
    for (const entry of [OFFICIAL.satScores, OFFICIAL.ieltsBand]) {
      expect(entry.source).toMatch(/^https:\/\/(satsuite\.collegeboard\.org|ielts\.org)\//);
      expect(entry.checked).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('ships topic lists only for sections that have an official description, each tied to its source', () => {
    expect(Object.keys(CATALOGS).sort()).toEqual(['ielts-listening', 'ielts-reading', 'ielts-speaking', 'ielts-writing', 'sat-math', 'sat-rw']);
    expect(CATALOGS['sat-math']!.groups.map((g) => [g.title, g.items.length])).toEqual([['Algebra', 5], ['Advanced Math', 3], ['Problem-Solving and Data Analysis', 7], ['Geometry and Trigonometry', 4]]);
    expect(CATALOGS['sat-rw']!.groups.map((g) => [g.title, g.items.length])).toEqual([['Information and Ideas', 3], ['Craft and Structure', 3], ['Expression of Ideas', 2], ['Standard English Conventions', 2]]);
    expect(CATALOGS['ielts-reading']!.groups[0]!.items).toHaveLength(11);
    expect(CATALOGS['ielts-listening']!.groups[0]!.items).toHaveLength(6);
    for (const catalog of Object.values(CATALOGS)) {
      expect(catalog!.checked).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      for (const source of catalog!.sources) expect(source).toMatch(/^https:\/\/(satsuite\.collegeboard\.org|ielts\.org)\//);
      for (const group of catalog!.groups) expect(new Set(group.items).size).toBe(group.items.length);
    }
  });
});

describe('weak topics and section numbers', () => {
  const mistake = (id: string, topicId: string | null, resolved = false) => ({ id, section: 'sat-math', topicId, what: id, why: '', fix: '', createdAt: '2027-01-01', resolved, box: 0, due: '2027-01-02' });
  const study: Study = {
    ...emptyStudy(),
    topics: [
      { id: 'alg', section: 'sat-math', title: 'Algebra', status: 'learning', note: '', parent: null },
      { id: 'geo', section: 'sat-math', title: 'Geometry and Trigonometry', status: 'new', note: '', parent: null },
      { id: 'adv', section: 'sat-math', title: 'Advanced Math', status: 'mastered', note: '', parent: null },
    ],
    mistakes: [mistake('1', 'geo'), mistake('2', 'geo'), mistake('3', 'alg'), mistake('4', 'adv', true), mistake('5', null)],
    cards: [card({ section: 'sat-math' })],
  };

  it('ranks topics by mistakes that are not worked through; with none there is nothing to show', () => {
    expect(weakTopics(study, undefined, '2027-01-04').map((w) => [w.topic.id, w.open])).toEqual([['geo', 2], ['alg', 1]]);
    expect(weakTopics(study, 'sat-rw', '2027-01-04')).toEqual([]);
    expect(weakTopics(emptyStudy(), undefined, '2027-01-04')).toEqual([]);
  });

  it('counts practice results: a topic is weak only with enough recent answers and too few of them right', () => {
    const practice = (id: string, topicId: string, date: string, correct: number | null, total: number | null) => ({ id, section: 'sat-math', topicId, title: id, date, correct, total, note: '' });
    const of = (items: Study['practice']) => weakTopics({ ...study, mistakes: [], practice: items }, 'sat-math', '2027-03-01').map((w) => [w.topic.id, w.percent]);
    // 6 of 10 right is below 70%.
    expect(of([practice('a', 'adv', '2027-02-20', 2, 4), practice('b', 'adv', '2027-02-25', 4, 6)])).toEqual([['adv', 60]]);
    // Nine answers are too few to judge by, however poor the result.
    expect(of([practice('a', 'adv', '2027-02-20', 0, 9)])).toEqual([]);
    // 7 of 10 is not below the line; an assignment without a result says nothing.
    expect(of([practice('a', 'adv', '2027-02-20', 7, 10), practice('b', 'geo', '2027-02-20', null, null)])).toEqual([]);
    // Results older than 30 days no longer count, so a topic that improved stops being weak.
    expect(of([practice('a', 'adv', '2027-01-10', 0, 20), practice('b', 'adv', '2027-02-25', 9, 10)])).toEqual([]);
    // Mistakes and practice add up in one line, mistakes first.
    const both = weakTopics({ ...study, practice: [practice('a', 'adv', '2027-02-25', 1, 10)] }, 'sat-math', '2027-03-01');
    expect(both.map((w) => [w.topic.id, w.open, w.percent])).toEqual([['geo', 2, null], ['alg', 1, null], ['adv', 0, 10]]);
  });

  it('keeps subtopics under their topic and removes them with it, leaving mistakes and assignments unlinked', () => {
    const withSub: Study = {
      ...study,
      topics: [...study.topics, { id: 'lin', section: 'sat-math', title: 'Linear functions', status: 'new', note: '', parent: 'alg' }],
      mistakes: [mistake('1', 'lin'), mistake('2', 'alg'), mistake('3', 'geo')],
      practice: [{ id: 'p', section: 'sat-math', topicId: 'lin', title: 'Set 1', date: '2027-01-04', correct: 3, total: 5, note: '' }],
    };
    expect(topicTree(withSub, 'sat-math').map((t) => t.id)).toEqual(['alg', 'lin', 'geo', 'adv']);
    const after = withoutTopic(withSub, 'alg');
    expect(after.topics.map((t) => t.id)).toEqual(['geo', 'adv']);
    expect(after.mistakes.map((m) => m.topicId)).toEqual([null, null, 'geo']);
    expect(after.practice).toHaveLength(1);
    expect(after.practice[0]!.topicId).toBeNull();
  });

  it('merges an imported study file without touching what is already here', () => {
    const mine: Study = { ...emptyStudy(), topics: [{ id: 't', section: 'sat-math', title: 'Mine', status: 'mastered', note: 'my note', parent: null }] };
    const theirs: Study = { ...emptyStudy(), topics: [{ id: 't', section: 'sat-math', title: 'Theirs', status: 'new', note: '', parent: null }, { id: 'u', section: 'sat-math', title: 'New', status: 'new', note: '', parent: null }], cards: [card()] };
    const merged = mergeStudy(mine, theirs);
    expect(merged.topics.map((t) => t.title)).toEqual(['Mine', 'New']);
    expect(studyCount(merged) - studyCount(mine)).toBe(2);
  });

  it('offers the built-in subject list until the person makes it their own', () => {
    const name = (id: string) => id.toUpperCase();
    expect(schoolCatalog(emptyStudy(), 'ru', name).map((s) => [s.title, s.topics.length])).toEqual([['SCHOOL', 0], ['MATH', 9], ['PHYSICS', 4], ['CHINESE', 0], ['CS', 0], ['CSCA', 0]]);
    const own = [{ id: 'x', title: 'Химия', topics: ['Строение атома'] }];
    expect(schoolCatalog({ ...emptyStudy(), catalog: own }, 'ru', name)).toEqual(own);
    expect(schoolCatalog({ ...emptyStudy(), catalog: [] }, 'ru', name)).toEqual([]);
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
