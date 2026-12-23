import { describe, expect, it } from 'vitest';
import { dataWith, goal } from '../domain/testkit';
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
});
