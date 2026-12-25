import { describe, expect, it } from 'vitest';
import { emptyStudy } from './defaults';
import { isReviewTask, planReviews, reviewTasks, withReviewTasks } from './reviewplan';
import { dataWith, event, task } from './testkit';
import type { AppData, StudyCard } from './types';

const cards = (n: number, due: string, prefix = 'c'): StudyCard[] => Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}`, section: 'ielts-vocabulary', front: 'a', back: 'b', box: 0, due }));
const withCards = (data: AppData, list: StudyCard[]): AppData => ({ ...data, study: { ...emptyStudy(), cards: list } });
// 4 January 2027 is a Monday.
const TODAY = '2027-01-04';

describe('planning reviews into free time', () => {
  it('gives each due day one short session and counts what is overdue as due today', () => {
    const data = withCards(dataWith([]), [...cards(12, '2027-01-02'), ...cards(3, '2027-01-06', 'd')]);
    expect(planReviews(data, TODAY)).toEqual({
      sessions: [{ date: '2027-01-04', items: 12, minutes: 15 }, { date: '2027-01-06', items: 3, minutes: 5 }],
      waiting: [],
    });
  });

  it('counts a mistake as three minutes, leaves resolved ones out and never plans a session longer than half an hour', () => {
    const mistake = (id: string, resolved: boolean) => ({ id, section: 'sat-math', topicId: null, what: id, why: '', fix: '', createdAt: TODAY, resolved, box: 0, due: TODAY });
    const data = { ...dataWith([]), study: { ...emptyStudy(), mistakes: [mistake('a', false), mistake('b', false), mistake('c', true)], cards: cards(100, TODAY) } };
    expect(planReviews(data, TODAY).sessions).toEqual([{ date: TODAY, items: 102, minutes: 30 }]);
  });

  it('moves a session off a full day to the next free one and never onto a rest day', () => {
    // Monday is taken up to the daily limit, Tuesday is a rest day, so the session lands on Wednesday.
    const base = dataWith([], { dailyLimitMinutes: 60, restWeekdays: [1] });
    const data = withCards({ ...base, tasks: [task({ id: 'busy', date: TODAY, minutes: 60 })] }, cards(10, TODAY));
    expect(planReviews(data, TODAY).sessions).toEqual([{ date: '2027-01-06', items: 10, minutes: 10 }]);
  });

  it('respects sleep and events: a day with no free time left takes no review', () => {
    const base = dataWith([]);
    const allDay = event({ id: 'e', date: null, start: '07:00', end: '22:30', repeat: { weekdays: [0, 1, 2, 3, 4, 5, 6], everyWeeks: 1, from: '2027-01-01', until: '2027-12-31', period: 'always', skip: [] } });
    const plan = planReviews(withCards({ ...base, events: [allDay] }, cards(5, TODAY)), TODAY);
    expect(plan).toEqual({ sessions: [], waiting: [{ date: TODAY, items: 5 }] });
  });

  it('stays under the weekly limit and reports what waits instead of squeezing it in', () => {
    const base = dataWith([], { weeklyLimitMinutes: 60 });
    const data = withCards({ ...base, tasks: [task({ id: 'busy', date: '2027-01-05', minutes: 60 })] }, cards(5, TODAY));
    // The week of 4–10 January is full; three days of looking ahead do not reach the next week.
    expect(planReviews(data, TODAY)).toEqual({ sessions: [], waiting: [{ date: TODAY, items: 5 }] });
  });

  it('looks two weeks ahead and not further', () => {
    const data = withCards(dataWith([]), [...cards(1, '2027-01-17'), ...cards(1, '2027-01-18', 'late')]);
    expect(planReviews(data, TODAY).sessions.map((s) => s.date)).toEqual(['2027-01-17']);
  });

  it('replaces sessions that are still planned and keeps finished ones and everything else', () => {
    const data = withCards(dataWith([]), cards(10, TODAY));
    const first = reviewTasks(planReviews(data, TODAY), (n) => `Повторение: ${n}`);
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ id: 'review:2027-01-04', goalId: null, title: 'Повторение: 10', minutes: 10, origin: 'manual', time: null });
    expect(isReviewTask(first[0]!)).toBe(true);

    const other = task({ id: 'other', date: TODAY });
    const done = { ...first[0]!, id: 'review:2027-01-03', date: '2027-01-03', status: 'done' as const };
    const tasks = withReviewTasks([other, done, ...first], [{ ...first[0]!, id: 'review:2027-01-05', date: '2027-01-05' }], TODAY);
    expect(tasks.map((t) => t.id)).toEqual(['other', 'review:2027-01-03', 'review:2027-01-05']);
    // Planning again does not count its own earlier sessions as load.
    const again = planReviews({ ...data, tasks: first }, TODAY);
    expect(again.sessions).toEqual([{ date: TODAY, items: 10, minutes: 10 }]);
    // Removing the plan leaves nothing of it behind.
    expect(withReviewTasks([other, ...first], [], TODAY).map((t) => t.id)).toEqual(['other']);
  });
});
