import { describe, expect, it } from 'vitest';
import { applyProposal, applyRequest, carryOver, missedTasks, rebalance } from './adaptive';
import { capacityOn } from './day';
import { dataWith, event, goal, task } from './testkit';
import type { AppData } from './types';

const MON = '2027-01-04';
const TUE = '2027-01-05';
const high = goal({ id: 'high', priority: 3 });
const low = goal({ id: 'low', priority: 1 });
const base = (): AppData => ({
  ...dataWith([high, low]),
  tasks: [
    task({ id: 'h', goalId: 'high', date: MON, minutes: 90, origin: 'auto', patternDate: MON }),
    task({ id: 'l', goalId: 'low', date: MON, minutes: 60, origin: 'auto', patternDate: MON }),
  ],
});

describe('adaptive planning', () => {
  it('changes nothing when the day still fits', () => {
    expect(rebalance(base(), MON, MON, MON).changes).toEqual([]);
  });

  it('moves the least important task to the nearest day with room when a new event takes the time', () => {
    const errand = event({ id: 'errand', title: 'Поручение', category: 'family', date: MON, repeat: null, start: '09:00', end: '20:00' });
    const draft = applyRequest(base(), { kind: 'event', event: errand });
    expect(capacityOn(draft, MON)).toBe(120);
    const proposal = rebalance(draft, MON, MON, MON);
    expect(proposal.changes).toEqual([{ kind: 'move', taskId: 'l', from: MON, to: TUE }]);
    const next = applyProposal(draft, proposal);
    expect(next.tasks.find((t) => t.id === 'l')).toMatchObject({ date: TUE, locked: true, status: 'moved' });
    expect(next.tasks.find((t) => t.id === 'h')!.date).toBe(MON);
  });

  it('never offers a rest day or a day outside the goal to a session of a goal', () => {
    const errand = event({ id: 'errand', title: 'Поручение', category: 'family', date: MON, repeat: null, start: '09:00', end: '20:00' });
    // Tuesday is a rest day: the session goes to Wednesday, as the year generator would do.
    const rested: AppData = { ...base(), settings: { ...base().settings, restWeekdays: [1] } };
    const moved = applyRequest(rested, { kind: 'event', event: errand });
    expect(rebalance(moved, MON, MON, MON).changes).toEqual([{ kind: 'move', taskId: 'l', from: MON, to: '2027-01-06' }]);
    // The goal ends on Monday: there is no later day for its session, so it is offered for removal, not moved past the end.
    const ended = { ...base(), goals: [high, { ...low, endDate: MON }] };
    expect(rebalance(applyRequest(ended, { kind: 'event', event: errand }), MON, MON, MON).changes).toEqual([{ kind: 'drop', taskId: 'l', date: MON }]);
    // A task of its own may go to a rest day: the rule is about the sessions the app plans.
    const own = { ...rested, tasks: [task({ id: 'own', date: MON, minutes: 60 })] };
    const cleared = applyRequest(own, { kind: 'mode', from: MON, to: MON, mode: 'recovery' });
    expect(rebalance(cleared, MON, MON, MON).changes).toEqual([{ kind: 'move', taskId: 'own', from: MON, to: TUE }]);
    // Last week's unfinished session is not offered for today when today is a rest day.
    const missed = { ...rested, tasks: [task({ id: 'm', goalId: 'low', date: MON, minutes: 60, origin: 'auto', patternDate: MON })] };
    expect(carryOver(missed, TUE).changes).toEqual([{ kind: 'move', taskId: 'm', from: MON, to: '2027-01-06' }]);
  });

  it('clears a recovery day and halves a low-energy day', () => {
    const recovery = applyRequest(base(), { kind: 'mode', from: MON, to: MON, mode: 'recovery' });
    expect(rebalance(recovery, MON, MON, MON).changes.map((c) => c.taskId).sort()).toEqual(['h', 'l']);
    const lowDay = applyRequest(base(), { kind: 'mode', from: MON, to: MON, mode: 'low' });
    expect(rebalance(lowDay, MON, MON, MON).changes).toEqual([{ kind: 'move', taskId: 'l', from: MON, to: TUE }]);
    expect(applyRequest(lowDay, { kind: 'mode', from: MON, to: MON, mode: 'normal' }).dayModes).toEqual({});
  });

  it('never moves a task the person fixed in time, one in progress or one already done', () => {
    const data = base();
    data.tasks = [task({ id: 'fixed', date: MON, minutes: 120, time: '10:00' }), task({ id: 'going', date: MON, minutes: 120, status: 'in_progress' })];
    const recovery = applyRequest(data, { kind: 'mode', from: MON, to: MON, mode: 'recovery' });
    expect(rebalance(recovery, MON, MON, MON).changes).toEqual([]);
  });

  it('takes a task off the plan instead of piling it up when two weeks have no room', () => {
    const data = { ...base(), settings: { ...base().settings, weeklyLimitMinutes: 60 } };
    data.tasks = [task({ id: 'big', date: MON, minutes: 120 })];
    const proposal = rebalance(applyRequest(data, { kind: 'mode', from: MON, to: MON, mode: 'recovery' }), MON, MON, MON);
    expect(proposal.changes).toEqual([{ kind: 'drop', taskId: 'big', date: MON }]);
    expect(applyProposal(data, proposal).tasks[0]).toMatchObject({ status: 'skipped', date: MON });
  });

  it('cancels one occurrence of a repeating event and removes a one-off event', () => {
    const weekly = event({ id: 'train' });
    const once = event({ id: 'once', date: MON, repeat: null });
    const data = { ...base(), events: [weekly, once] };
    expect(applyRequest(data, { kind: 'cancel', eventId: 'train', date: MON }).events[0]!.repeat!.skip).toEqual([MON]);
    expect(applyRequest(data, { kind: 'cancel', eventId: 'once', date: MON }).events.map((e) => e.id)).toEqual(['train']);
  });

  it('offers new dates only for last week’s unfinished tasks, from today on, most important first', () => {
    const data = base();
    data.tasks = [
      task({ id: 'old', date: '2027-01-02', minutes: 60 }),
      task({ id: 'recent-low', goalId: 'low', date: '2027-01-08', minutes: 120 }),
      task({ id: 'recent-high', goalId: 'high', date: '2027-01-09', minutes: 120 }),
      task({ id: 'done', date: '2027-01-08', status: 'done' }),
    ];
    const today = '2027-01-11';
    expect(missedTasks(data, today).map((t) => t.id)).toEqual(['recent-low', 'recent-high']);
    expect(carryOver(data, today).changes).toEqual([
      { kind: 'move', taskId: 'recent-high', from: '2027-01-09', to: '2027-01-11' },
      { kind: 'move', taskId: 'recent-low', from: '2027-01-08', to: '2027-01-12' },
    ]);
  });

  it('uses the priority of a task of its own when it belongs to no goal', () => {
    const data = base();
    data.tasks = [task({ id: 'important', date: MON, minutes: 60, priority: 3 }), task({ id: 'minor', date: MON, minutes: 60, priority: 1 })];
    const lowDay = applyRequest(data, { kind: 'mode', from: MON, to: MON, mode: 'low' });
    expect(rebalance(lowDay, MON, MON, MON).changes).toEqual([{ kind: 'move', taskId: 'minor', from: MON, to: TUE }]);
  });
});
