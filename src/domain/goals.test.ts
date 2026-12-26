import { describe, expect, it } from 'vitest';
import { reduce } from '../state/reducer';
import { GOAL_EXTRAS } from './defaults';
import { metricProgress, metricValue, milestoneProgress, milestonesDue, milestonesOn, previewState } from './goals';
import { summarize } from './progress';
import { periodOf, reviewFacts, reviewId, shiftPeriod } from './review';
import { planYear } from './schedule';
import { dataWith, goal } from './testkit';
import type { AppData, Milestone } from './types';

const TODAY = '2027-01-04';
const planned = (data: AppData) => ({ ...data, ...planYear(data, TODAY) });
const start = () => planned({ ...dataWith([]), goals: [goal({ id: 'g1' }), goal({ id: 'g2', title: 'Чтение', weekdays: [1, 3], minutesPerSession: 30 })] });
const stage = (over: Partial<Milestone> = {}): Milestone => ({ id: 'm1', title: 'Пробный экзамен', due: null, weight: 1, done: false, doneAt: null, steps: [], ...over });
const future = (data: AppData, goalId: string) => data.tasks.filter((t) => t.goalId === goalId && t.date >= TODAY && (t.status === 'planned' || t.status === 'moved'));

describe('stages and indicators of a goal', () => {
  it('counts reached stages by weight and says nothing when there are no stages', () => {
    expect(milestoneProgress(goal())).toEqual({ done: 0, total: 0, percent: null });
    const g = goal({ milestones: [stage({ id: 'a', weight: 3, done: true }), stage({ id: 'b', weight: 1 })] });
    expect(milestoneProgress(g)).toEqual({ done: 1, total: 2, percent: 75 });
  });

  it('reads an indicator from its latest entry, in either direction, and never past its ends', () => {
    const up = { id: 'k', name: 'Балл', unit: '', start: 1100, target: 1400, log: [] as { date: string; value: number }[] };
    expect(metricValue(up)).toBe(1100);
    expect(metricProgress(up)).toBe(0);
    expect(metricProgress({ ...up, log: [{ date: '2027-01-10', value: 1250 }] })).toBe(50);
    expect(metricProgress({ ...up, log: [{ date: '2027-01-10', value: 1500 }] })).toBe(100);
    expect(metricProgress({ ...up, log: [{ date: '2027-01-10', value: 900 }] })).toBe(0);
    // A value that should go down, such as minutes per kilometre.
    expect(metricProgress({ ...up, start: 8, target: 6, log: [{ date: '2027-01-10', value: 7.5 }] })).toBe(25);
    expect(metricProgress({ ...up, target: 1100 })).toBeNull();
  });

  it('records a stage as reached once, with its day, a history entry and no change to the schedule', () => {
    let data = start();
    const tasks = data.tasks;
    data = reduce(data, { type: 'goal/milestone', goalId: 'g1', milestone: stage({ due: '2027-01-20' }) }, TODAY);
    expect(milestonesDue(data.goals, '2027-01-31').map((x) => x.milestone.id)).toEqual(['m1']);
    expect(milestonesOn(data.goals, '2027-01-20')).toHaveLength(1);
    data = reduce(data, { type: 'goal/milestone', goalId: 'g1', milestone: { ...stage({ due: '2027-01-20' }), done: true } }, '2027-01-18');
    data = reduce(data, { type: 'goal/milestone', goalId: 'g1', milestone: { ...data.goals[0]!.milestones[0]!, title: 'Пробный SAT' } }, '2027-01-25');
    expect(data.goals[0]!.milestones[0]).toMatchObject({ title: 'Пробный SAT', done: true, doneAt: '2027-01-18' });
    expect(data.goals[0]!.history).toEqual([{ at: '2027-01-18', kind: 'milestone', text: 'Пробный экзамен' }]);
    expect(milestonesDue(data.goals, '2027-01-31')).toEqual([]);
    // Unmarking takes the day away; nothing is held against the person.
    data = reduce(data, { type: 'goal/milestone', goalId: 'g1', milestone: { ...data.goals[0]!.milestones[0]!, done: false } }, '2027-01-26');
    expect(data.goals[0]!.milestones[0]).toMatchObject({ done: false, doneAt: null });
    data = reduce(data, { type: 'goal/milestoneDelete', goalId: 'g1', id: 'm1' }, TODAY);
    expect(data.goals[0]!.milestones).toEqual([]);
    expect(data.tasks).toBe(tasks);
  });

  it('keeps one value of an indicator per day and writes it to the history', () => {
    let data = start();
    data = reduce(data, { type: 'goal/metric', goalId: 'g1', metric: { id: 'k', name: 'Балл', unit: 'баллов', start: 1100, target: 1400, log: [] } }, TODAY);
    data = reduce(data, { type: 'goal/measure', goalId: 'g1', metricId: 'k', value: 1150 }, '2027-01-10');
    data = reduce(data, { type: 'goal/measure', goalId: 'g1', metricId: 'k', value: 1170 }, '2027-01-10');
    data = reduce(data, { type: 'goal/measure', goalId: 'g1', metricId: 'k', value: 1230 }, '2027-02-10');
    data = reduce(data, { type: 'goal/measure', goalId: 'g1', metricId: 'k', value: Number.NaN }, '2027-02-11');
    expect(data.goals[0]!.metrics[0]!.log).toEqual([{ date: '2027-01-10', value: 1170 }, { date: '2027-02-10', value: 1230 }]);
    expect(data.goals[0]!.history.at(-1)).toEqual({ at: '2027-02-10', kind: 'metric', text: 'Балл: 1230 баллов' });
    data = reduce(data, { type: 'goal/metricDelete', goalId: 'g1', id: 'k' }, TODAY);
    expect(data.goals[0]!.metrics).toEqual([]);
  });
});

describe('pausing, completing and archiving a goal', () => {
  it('shows what will change before anything changes', () => {
    const data = start();
    const before = future(data, 'g1').length;
    expect(before).toBeGreaterThan(100);
    const preview = previewState(data, 'g1', 'paused', TODAY);
    expect(preview).toMatchObject({ removed: before, removedMinutes: before * 60, kept: 0, added: 0 });
    expect(future(data, 'g1')).toHaveLength(before);
  });

  it('a paused goal leaves the schedule from today on; done work, hand-made changes and the other goal stay', () => {
    let data = start();
    const first = future(data, 'g1')[0]!;
    data = reduce(data, { type: 'task/status', id: first.id, status: 'done' }, TODAY);
    const moved = future(data, 'g1')[1]!;
    data = reduce(data, { type: 'task/update', id: moved.id, patch: { date: '2027-01-09' } }, TODAY);
    const other = future(data, 'g2');
    expect(previewState(data, 'g1', 'paused', TODAY).kept).toBe(1);

    data = reduce(data, { type: 'goal/state', id: 'g1', state: 'paused' }, TODAY);
    expect(data.goals[0]).toMatchObject({ state: 'paused', history: [{ at: TODAY, kind: 'paused', text: '' }] });
    expect(future(data, 'g1').map((t) => t.id)).toEqual([moved.id]);
    expect(data.tasks.find((t) => t.id === first.id)?.status).toBe('done');
    expect(future(data, 'g2')).toEqual(other);
    expect(data.unplaced.filter((u) => u.goalId === 'g1' && u.date >= TODAY)).toEqual([]);
    // Pausing does not turn the unfinished part into a debt: the plan of the goal is only what remains in the calendar.
    const p = summarize(data.tasks.filter((t) => t.goalId === 'g1'), '2027-06-01');
    expect(p.sessions).toBe(2);

    // Coming back fills the calendar again from the day of return, never the days in between.
    const preview = previewState(data, 'g1', 'active', '2027-03-01');
    data = reduce(data, { type: 'goal/state', id: 'g1', state: 'active' }, '2027-03-01');
    const back = data.tasks.filter((t) => t.goalId === 'g1' && t.origin === 'auto' && t.status === 'planned');
    expect(back.length).toBe(preview.added);
    expect(back.every((t) => t.date >= '2027-03-01')).toBe(true);
    expect(data.goals[0]!.history.at(-1)).toEqual({ at: '2027-03-01', kind: 'resumed', text: '' });
    expect(reduce(data, { type: 'goal/state', id: 'g1', state: 'active' }, '2027-03-02')).toBe(data);
  });

  it('reached and archived goals keep everything done and can be brought back', () => {
    let data = start();
    data = reduce(data, { type: 'task/status', id: future(data, 'g2')[0]!.id, status: 'done' }, TODAY);
    data = reduce(data, { type: 'goal/state', id: 'g2', state: 'done' }, '2027-01-06');
    expect(future(data, 'g2')).toEqual([]);
    expect(data.tasks.filter((t) => t.goalId === 'g2' && t.status === 'done')).toHaveLength(1);
    data = reduce(data, { type: 'goal/state', id: 'g2', state: 'archived' }, '2027-01-07');
    data = reduce(data, { type: 'goal/state', id: 'g2', state: 'active' }, '2027-01-08');
    expect(data.goals[1]!.history.map((h) => h.kind)).toEqual(['done', 'archived', 'restored']);
    expect(future(data, 'g2').length).toBeGreaterThan(50);
  });

  it('a goal that comes back never pushes a week over its limit: what does not fit is reported, not squeezed in', () => {
    let data = start();
    data = { ...data, settings: { ...data.settings, weeklyLimitMinutes: 120 } };
    data = planned(data);
    data = reduce(data, { type: 'goal/state', id: 'g1', state: 'paused' }, TODAY);
    const preview = previewState(data, 'g1', 'active', TODAY);
    data = reduce(data, { type: 'goal/state', id: 'g1', state: 'active' }, TODAY);
    expect(preview.unplaced).toBeGreaterThan(0);
    expect(data.unplaced.filter((u) => u.goalId === 'g1').length).toBe(preview.unplaced);
    const week = data.tasks.filter((t) => t.date >= '2027-01-04' && t.date <= '2027-01-10' && t.status === 'planned').reduce((sum, t) => sum + t.minutes, 0);
    expect(week).toBeLessThanOrEqual(120);
  });

  it('editing a goal keeps its stages, indicators, state and history', () => {
    let data = start();
    data = reduce(data, { type: 'goal/milestone', goalId: 'g1', milestone: stage() }, TODAY);
    data = reduce(data, { type: 'goal/save', goal: { ...data.goals[0]!, title: 'Английский B2' } }, '2027-01-05');
    expect(data.goals[0]).toMatchObject({ title: 'Английский B2', state: 'active', milestones: [{ id: 'm1' }] });
    expect(data.goals[0]!.history.at(-1)).toEqual({ at: '2027-01-05', kind: 'edited', text: '' });
    data = reduce(data, { type: 'goal/save', goal: goal({ id: 'g3', title: 'Новая', ...GOAL_EXTRAS }) }, '2027-01-05');
    expect(data.goals[2]!.history).toEqual([{ at: '2027-01-05', kind: 'created', text: '' }]);
  });
});

describe('weekly and monthly reviews', () => {
  it('knows its periods: Monday to Sunday, whole months, and nothing outside the year', () => {
    expect(periodOf('week', '2027-01-06')).toEqual({ kind: 'week', start: '2027-01-04', end: '2027-01-10' });
    expect(periodOf('month', '2027-02-14')).toEqual({ kind: 'month', start: '2027-02-01', end: '2027-02-28' });
    expect(reviewId(periodOf('week', '2027-01-06'))).toBe('w-2027-01-04');
    expect(reviewId(periodOf('month', '2027-02-14'))).toBe('m-2027-02');
    expect(shiftPeriod(periodOf('month', '2027-01-10'), -1)).toBeNull();
    expect(shiftPeriod(periodOf('month', '2027-12-10'), 1)).toBeNull();
    expect(shiftPeriod(periodOf('week', '2027-01-01'), -1)).toBeNull();
    expect(shiftPeriod(periodOf('week', '2027-01-06'), 1)?.start).toBe('2027-01-11');
  });

  it('says there is no data instead of showing zeros', () => {
    const facts = reviewFacts(dataWith([]), periodOf('week', TODAY), TODAY);
    expect(facts).toMatchObject({ hasData: false, sleep: null, trainings: null, goals: [], milestones: [], metrics: [], mocks: [] });
    expect(facts.plan.sessions).toBe(0);
  });

  it('reads a week from the records: done and open work, moves, releases, stages, indicators, sleep, training and rest', () => {
    let data = start();
    const week = data.tasks.filter((t) => t.date >= '2027-01-04' && t.date <= '2027-01-10');
    expect(week).toHaveLength(5);
    data = reduce(data, { type: 'task/status', id: week[0]!.id, status: 'done' }, TODAY);
    data = reduce(data, { type: 'task/status', id: week[1]!.id, status: 'skipped' }, TODAY);
    data = reduce(data, { type: 'task/update', id: week[2]!.id, patch: { date: '2027-01-09' } }, TODAY);
    data = reduce(data, { type: 'goal/milestone', goalId: 'g1', milestone: stage({ done: true }) }, '2027-01-07');
    data = reduce(data, { type: 'goal/metric', goalId: 'g1', metric: { id: 'k', name: 'Балл', unit: '', start: 1100, target: 1400, log: [] } }, TODAY);
    data = reduce(data, { type: 'goal/measure', goalId: 'g1', metricId: 'k', value: 1180 }, '2027-01-08');
    data = { ...data, life: { ...data.life, sleep: [{ date: '2027-01-05', bed: '22:00', wake: '06:00', quality: null, napMinutes: 0, note: '' }, { date: '2027-01-06', bed: '23:00', wake: '06:00', quality: null, napMinutes: 0, note: '' }] }, karate: { ...data.karate, log: [{ id: 't', date: '2027-01-06', style: 'shotokan', minutes: 90, focus: '', feeling: null, note: '' }] } };

    const facts = reviewFacts(data, periodOf('week', TODAY), '2027-01-11');
    expect(facts.hasData).toBe(true);
    // The cancelled session left the plan: four remain, one is done, three are simply not marked.
    expect(facts.plan).toMatchObject({ sessions: 4, sessionsDone: 1, missed: 3 });
    expect(facts).toMatchObject({ moved: 1, released: 1, sleep: { nights: 2, averageMinutes: 450 }, trainings: { count: 1, minutes: 90 } });
    expect(facts.milestones.map((x) => x.milestone.title)).toEqual(['Пробный экзамен']);
    expect(facts.metrics).toMatchObject([{ from: 1100, to: 1180 }]);
    expect(facts.goals.map((x) => [x.goal.id, x.plan.sessions])).toEqual([['g1', 3], ['g2', 1]]);
    expect(facts.restDays + facts.freeDays).toBeGreaterThan(0);
    // The week ahead is measured against what the person allows themselves, never against more.
    expect(facts.ahead!.plannedMinutes).toBeLessThanOrEqual(facts.ahead!.roomMinutes);
    expect(facts.ahead!.roomMinutes).toBeLessThanOrEqual(data.settings.weeklyLimitMinutes);

    const month = reviewFacts(data, periodOf('month', TODAY), '2027-02-01');
    expect(month.plan.sessionsDone).toBe(1);
    expect(month.milestones).toHaveLength(1);
    expect(reviewFacts(data, periodOf('week', '2027-01-11'), '2027-01-11').milestones).toEqual([]);
  });

  it('keeps the person\'s words for a period, one record per period, and removes them on request', () => {
    let data = start();
    const review = { id: 'w-2027-01-04', kind: 'week' as const, start: '2027-01-04', good: 'Выспался', hard: '', next: '', savedAt: '2027-01-10', snapshot: null };
    data = reduce(data, { type: 'review/save', review }, '2027-01-10');
    data = reduce(data, { type: 'review/save', review: { ...review, hard: 'Среда' } }, '2027-01-11');
    expect(data.reviews).toEqual([{ ...review, hard: 'Среда' }]);
    expect(reduce(data, { type: 'review/delete', id: review.id }, TODAY).reviews).toEqual([]);
  });
});
