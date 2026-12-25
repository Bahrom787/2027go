import { describe, expect, it } from 'vitest';
import { dataWith, event, goal, task } from '../domain/testkit';
import { reduce } from './reducer';

describe('reducer', () => {
  it('plans the year when loaded data has goals but no schedule yet', () => {
    const next = reduce(dataWith([]), { type: 'data/replace', data: dataWith([goal()]) }, '2026-12-23');
    expect(next.tasks).toHaveLength(157);
  });

  it('keeps a restored schedule exactly as it was saved', () => {
    const saved = reduce(dataWith([]), { type: 'goal/save', goal: goal() }, '2026-12-23');
    const edited = reduce(saved, { type: 'task/status', id: saved.tasks[0]!.id, status: 'done' }, '2027-01-02');
    expect(reduce(dataWith([]), { type: 'data/replace', data: edited }, '2027-01-02')).toEqual(edited);
  });

  const AT = '2027-01-04T10:00:00.000Z';
  const planned = () => reduce(dataWith([]), { type: 'goal/save', goal: goal() }, '2026-12-25');

  it('puts hand-made tasks in the trash, restores them, and deletes for good only from the trash', () => {
    let data = reduce(planned(), { type: 'task/add', task: task({ id: 'own' }) }, '2027-01-01');
    const auto = data.tasks.find((t) => t.origin === 'auto')!;
    data = reduce(data, { type: 'task/delete', id: 'own', at: AT }, '2027-01-01');
    data = reduce(data, { type: 'task/delete', id: auto.id, at: AT }, '2027-01-01');
    expect(data.tasks.find((t) => t.id === 'own')!.deletedAt).toBe(AT);
    expect(data.tasks.find((t) => t.id === auto.id)!.deletedAt).toBeNull();
    expect(reduce(data, { type: 'tasks/restore', ids: ['own'] }, '2027-01-01').tasks.find((t) => t.id === 'own')!.deletedAt).toBeNull();
    const purged = reduce(data, { type: 'tasks/purge', ids: ['own', auto.id] }, '2027-01-01');
    expect(purged.tasks.some((t) => t.id === 'own')).toBe(false);
    expect(purged.tasks.some((t) => t.id === auto.id)).toBe(true);
  });

  it('archives only finished tasks, and changes many tasks at once', () => {
    let data = reduce(planned(), { type: 'tasks/status', ids: ['auto:g1:2027-01-01'], status: 'done' }, '2027-01-02');
    data = reduce(data, { type: 'tasks/archive', ids: ['auto:g1:2027-01-01', 'auto:g1:2027-01-04'], archived: true }, '2027-01-02');
    expect(data.tasks.filter((t) => t.archived).map((t) => t.id)).toEqual(['auto:g1:2027-01-01']);
    data = reduce(data, { type: 'tasks/move', ids: ['auto:g1:2027-01-04', 'auto:g1:2027-01-06'], date: '2027-01-09' }, '2027-01-02');
    expect(data.tasks.filter((t) => t.date === '2027-01-09')).toMatchObject([{ status: 'moved', locked: true }, { status: 'moved', locked: true }]);
  });

  it('moves one day of a repeating event without touching its rule, and a one-off event in place', () => {
    let data = reduce(dataWith([]), { type: 'event/save', event: event({ id: 'school' }) }, '2027-01-01');
    data = reduce(data, { type: 'event/move', id: 'school', date: '2027-01-05', start: '09:30', newId: 'once', at: AT }, '2027-01-01');
    expect(data.events.find((e) => e.id === 'school')!.repeat!.skip).toEqual(['2027-01-05']);
    expect(data.events.find((e) => e.id === 'once')).toMatchObject({ date: '2027-01-05', start: '09:30', end: '16:30', repeat: null });
    data = reduce(data, { type: 'event/move', id: 'once', date: '2027-01-05', start: '10:00', newId: 'unused', at: AT }, '2027-01-01');
    expect(data.events).toHaveLength(2);
    expect(data.events.find((e) => e.id === 'once')).toMatchObject({ start: '10:00', end: '17:00' });
    // Dragged to another day: a one-off event changes its date, a repeating one skips that day and gets a one-off copy.
    data = reduce(data, { type: 'event/move', id: 'once', date: '2027-01-05', toDate: '2027-01-07', start: '10:00', newId: 'unused', at: AT }, '2027-01-01');
    expect(data.events.find((e) => e.id === 'once')!.date).toBe('2027-01-07');
    const shifted = reduce(data, { type: 'event/move', id: 'school', date: '2027-01-11', toDate: '2027-01-16', start: '08:00', newId: 'sat', at: AT }, '2027-01-01');
    expect(shifted.events.find((e) => e.id === 'school')!.repeat!.skip).toEqual(['2027-01-05', '2027-01-11']);
    expect(shifted.events.find((e) => e.id === 'sat')).toMatchObject({ date: '2027-01-16', repeat: null });
    // A move that would run past midnight is refused.
    expect(reduce(data, { type: 'event/move', id: 'once', date: '2027-01-05', start: '20:00', newId: 'x', at: AT }, '2027-01-01')).toBe(data);
  });

  it('applies a day template once: the same blocks are not added twice', () => {
    const template = { id: 'tpl', title: 'Суббота', items: [{ title: 'Уборка', category: 'home' as const, start: '10:00', end: '11:00' }, { title: 'Прогулка', category: 'rest' as const, start: '16:00', end: '17:00' }] };
    let data = reduce(dataWith([]), { type: 'template/save', template }, '2027-01-01');
    data = reduce(data, { type: 'template/apply', id: 'tpl', date: '2027-01-09', ids: ['a', 'b'], at: AT }, '2027-01-01');
    data = reduce(data, { type: 'template/apply', id: 'tpl', date: '2027-01-09', ids: ['c', 'd'], at: AT }, '2027-01-01');
    expect(data.events.map((e) => [e.id, e.title, e.date])).toEqual([['a', 'Уборка', '2027-01-09'], ['b', 'Прогулка', '2027-01-09']]);
    expect(reduce(data, { type: 'template/delete', id: 'tpl' }, '2027-01-01').templates).toEqual([]);
  });
});
