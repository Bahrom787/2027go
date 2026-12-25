import { describe, expect, it } from 'vitest';
import { emptyLife } from './defaults';
import { habitsOn, historyOf, isDueOn, isPaused, marksBetween, marksInWeek, stageOn, toggleMark, withoutHabit } from './habits';
import type { Habit, Life } from './types';

const habit = (overrides: Partial<Habit> = {}): Habit => ({ id: 'h', title: 'Чтение', note: '', rhythm: { kind: 'daily' }, time: null, remind: false, minutes: null, from: '2027-01-04', pausedFrom: null, pausedUntil: null, archived: false, stages: [], ...overrides });
const life = (habits: Habit[], marks: Life['marks'] = {}): Life => ({ ...emptyLife(), habits, marks });
// 4 January 2027 is a Monday.

describe('when a habit asks for attention', () => {
  it('follows its rhythm: every day, chosen weekdays, every N days', () => {
    const none = life([]);
    expect(isDueOn(habit(), '2027-01-03', none)).toBe(false);
    expect(isDueOn(habit(), '2027-01-04', none)).toBe(true);
    const weekdays = habit({ rhythm: { kind: 'weekdays', weekdays: [0, 3] } });
    expect(['2027-01-04', '2027-01-05', '2027-01-07', '2027-01-10'].map((d) => isDueOn(weekdays, d, none))).toEqual([true, false, true, false]);
    const everyThird = habit({ rhythm: { kind: 'interval', every: 3 } });
    expect(['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-10'].map((d) => isDueOn(everyThird, d, none))).toEqual([true, false, false, true, true]);
  });

  it('offers a "few times a week" habit on any day until the week has its number, and starts over next week', () => {
    const twice = habit({ rhythm: { kind: 'perWeek', times: 2 } });
    const state = life([twice], { h: ['2027-01-04', '2027-01-06'] });
    expect(marksInWeek(state, 'h', '2027-01-08')).toBe(2);
    expect(isDueOn(twice, '2027-01-05', life([twice], { h: ['2027-01-04'] }))).toBe(true);
    // The week is complete: other days stop asking, the marked days stay in the list as done.
    expect(isDueOn(twice, '2027-01-08', state)).toBe(false);
    expect(isDueOn(twice, '2027-01-06', state)).toBe(true);
    expect(isDueOn(twice, '2027-01-11', state)).toBe(true);
  });

  it('asks for nothing while paused or archived', () => {
    const paused = habit({ pausedFrom: '2027-01-10', pausedUntil: '2027-01-12' });
    expect(['2027-01-09', '2027-01-10', '2027-01-12', '2027-01-13'].map((d) => isPaused(paused, d))).toEqual([false, true, true, false]);
    expect(isDueOn(paused, '2027-01-11', life([paused]))).toBe(false);
    expect(isDueOn(paused, '2027-01-13', life([paused]))).toBe(true);
    const open = habit({ pausedFrom: '2027-01-10' });
    expect(isPaused(open, '2027-12-31')).toBe(true);
    expect(isDueOn(habit({ archived: true }), '2027-01-04', life([]))).toBe(false);
  });

  it('lists the habits of a day by time and keeps a done one in the list', () => {
    const a = habit({ id: 'a', title: 'Зарядка', time: '07:00' });
    const b = habit({ id: 'b', title: 'Чтение' });
    const c = habit({ id: 'c', title: 'Китайский', time: '06:30', rhythm: { kind: 'weekdays', weekdays: [1] } });
    const state = life([a, b, c], { b: ['2027-01-04'] });
    expect(habitsOn(state, '2027-01-04').map((x) => [x.habit.id, x.done])).toEqual([['a', false], ['b', true]]);
    expect(habitsOn(state, '2027-01-05').map((x) => x.habit.id)).toEqual(['c', 'a', 'b']);
  });

  it('shows the step in force on a day', () => {
    const grown = habit({ stages: [{ id: '2', from: '2027-02-01', text: '15 минут' }, { id: '1', from: '2027-01-04', text: '5 минут' }] });
    expect(stageOn(grown, '2027-01-20')?.text).toBe('5 минут');
    expect(stageOn(grown, '2027-02-01')?.text).toBe('15 минут');
    expect(stageOn(habit(), '2027-01-20')).toBeNull();
  });
});

describe('marks and history', () => {
  it('sets and takes back a mark without touching other habits', () => {
    let marks = toggleMark({ other: ['2027-01-01'] }, 'h', '2027-01-06');
    marks = toggleMark(marks, 'h', '2027-01-04');
    expect(marks).toEqual({ other: ['2027-01-01'], h: ['2027-01-04', '2027-01-06'] });
    expect(toggleMark(marks, 'h', '2027-01-04').h).toEqual(['2027-01-06']);
  });

  it('tells the last weeks day by day and never calls an unmarked day a failure', () => {
    const h = habit({ rhythm: { kind: 'weekdays', weekdays: [0, 1, 2, 3, 4] }, pausedFrom: '2027-01-12', pausedUntil: '2027-01-13' });
    const weeks = historyOf(h, { marks: { h: ['2027-01-04', '2027-01-09'] } }, '2027-01-14', 2);
    expect(weeks.map((w) => w.map((d) => d.state))).toEqual([
      ['done', 'open', 'open', 'open', 'open', 'done', 'off'],
      ['open', 'paused', 'paused', 'open', 'ahead', 'ahead', 'ahead'],
    ]);
    const states = new Set(weeks.flat().map((d) => d.state));
    expect([...states].every((s) => ['done', 'open', 'off', 'paused', 'ahead'].includes(s))).toBe(true);
  });

  it('counts marks plainly and removes a habit with its marks', () => {
    const state = life([habit(), habit({ id: 'x' })], { h: ['2027-01-04', '2027-01-20', '2027-02-01'], x: ['2027-01-05'] });
    expect(marksBetween(state, 'h', '2027-01-04', '2027-01-31')).toBe(2);
    const left = withoutHabit(state, 'h');
    expect(left.habits.map((x) => x.id)).toEqual(['x']);
    expect(left.marks).toEqual({ x: ['2027-01-05'] });
  });
});

describe('habit reminders', () => {
  it('reminds once at the habit\'s own time while it is still open, and never when switched off', async () => {
    const { remindersOn } = await import('./reminders');
    const { dataWith } = await import('./testkit');
    const base = dataWith([]);
    const notify = base.settings.notify;
    const at = habit({ id: 'a', title: 'Зарядка', time: '07:30', remind: true });
    const quiet = habit({ id: 'b', title: 'Чтение', time: '20:00', remind: false });
    const data = { ...base, life: life([at, quiet]) };
    expect(remindersOn(data, '2027-01-04', [], () => '', notify).filter((r) => r.kind === 'habit')).toEqual([{ key: '2027-01-04|h|a', kind: 'habit', title: 'Зарядка', at: 450, start: 450 }]);
    const done = { ...data, life: life([at, quiet], { a: ['2027-01-04'] }) };
    expect(remindersOn(done, '2027-01-04', [], () => '', notify).filter((r) => r.kind === 'habit')).toEqual([]);
    expect(remindersOn(data, '2027-01-04', [], () => '', { ...notify, tasks: false }).filter((r) => r.kind === 'habit')).toEqual([]);
  });
});
