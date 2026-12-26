import { describe, expect, it } from 'vitest';
import { countChanges, mergeData, resolveConflicts, stable } from './merge';

interface Doc {
  version: number;
  settings: { theme: string; limit: number; hidden: string[] };
  tasks: { id: string; title: string; date: string; done?: boolean }[];
  kb: { notes: { id: string; title: string; body: string }[] };
  reviewed: Record<string, number>;
}
const base = (): Doc => ({
  version: 14,
  settings: { theme: 'light', limit: 180, hidden: [] },
  tasks: [{ id: 'a', title: 'Алгебра', date: '2027-01-04' }, { id: 'b', title: 'Чтение', date: '2027-01-05' }],
  kb: { notes: [{ id: 'n1', title: 'Сила', body: 'Определение' }] },
  reviewed: { '2027-01-04': 2 },
});

describe('three-way merge', () => {
  it('compares values whatever the order of their fields', () => {
    expect(stable({ a: 1, b: [1, { x: 1, y: 2 }] })).toBe(stable({ b: [1, { y: 2, x: 1 }], a: 1 }));
    expect(stable({ a: 1 })).not.toBe(stable({ a: 2 }));
  });

  it('changes nothing when both devices hold the same data', () => {
    const result = mergeData(base(), base(), base());
    expect(result).toEqual({ data: base(), conflicts: [], taken: 0, kept: 0 });
  });

  it('takes changes made on either device when they touch different records', () => {
    const mine = base();
    mine.tasks[0]!.done = true;
    mine.tasks.push({ id: 'c', title: 'Каратэ', date: '2027-01-06' });
    const theirs = base();
    theirs.tasks[1]!.date = '2027-01-07';
    theirs.kb.notes.push({ id: 'n2', title: 'Импульс', body: 'См. [[Сила]]' });
    theirs.settings.theme = 'dark';
    const result = mergeData(base(), mine, theirs);
    expect(result.conflicts).toEqual([]);
    expect(result.data.tasks).toEqual([
      { id: 'a', title: 'Алгебра', date: '2027-01-04', done: true },
      { id: 'b', title: 'Чтение', date: '2027-01-07' },
      { id: 'c', title: 'Каратэ', date: '2027-01-06' },
    ]);
    expect(result.data.kb.notes.map((n) => n.id)).toEqual(['n1', 'n2']);
    expect(result.data.settings).toEqual({ theme: 'dark', limit: 180, hidden: [] });
  });

  it('merges different fields of one record changed on two devices', () => {
    const mine = base();
    mine.tasks[0]!.title = 'Алгебра, глава 2';
    const theirs = base();
    theirs.tasks[0]!.date = '2027-01-09';
    const result = mergeData(base(), mine, theirs);
    expect(result.conflicts).toEqual([]);
    expect(result.data.tasks[0]).toEqual({ id: 'a', title: 'Алгебра, глава 2', date: '2027-01-09' });
  });

  it('reports a conflict and keeps this device\'s version when both changed the same field', () => {
    const mine = base();
    mine.kb.notes[0]!.body = 'Мой текст';
    const theirs = base();
    theirs.kb.notes[0]!.body = 'Их текст';
    const result = mergeData(base(), mine, theirs);
    expect(result.data.kb.notes[0]!.body).toBe('Мой текст');
    expect(result.conflicts).toEqual([{ path: 'kb.notes', id: 'n1', key: 'id', kind: 'changed-both', fields: ['body'], mine: { id: 'n1', title: 'Сила', body: 'Мой текст' }, theirs: { id: 'n1', title: 'Сила', body: 'Их текст' } }]);
  });

  it('takes a deletion when the record was not touched on the other side, and asks when it was', () => {
    const mine = base();
    mine.tasks = mine.tasks.filter((t) => t.id !== 'a');
    const theirs = base();
    theirs.tasks = theirs.tasks.filter((t) => t.id !== 'b');
    const clean = mergeData(base(), mine, theirs);
    expect(clean.data.tasks).toEqual([]);
    expect(clean.conflicts).toEqual([]);

    const changed = base();
    changed.tasks[0]!.done = true;
    const asked = mergeData(base(), mine, changed);
    expect(asked.conflicts).toEqual([{ path: 'tasks', id: 'a', key: 'id', kind: 'deleted-here-changed-there', fields: [], mine: null, theirs: { id: 'a', title: 'Алгебра', date: '2027-01-04', done: true } }]);
    expect(asked.data.tasks.map((t) => t.id)).toEqual(['b']);
    const other = mergeData(base(), changed, mine);
    expect(other.conflicts[0]).toMatchObject({ kind: 'changed-here-deleted-there', id: 'a' });
    expect(other.data.tasks.map((t) => t.id)).toEqual(['a', 'b']);
  });

  it('merges records of plain values key by key', () => {
    const mine = base();
    mine.reviewed['2027-01-05'] = 3;
    const theirs = base();
    theirs.reviewed['2027-01-06'] = 1;
    expect(mergeData(base(), mine, theirs).data.reviewed).toEqual({ '2027-01-04': 2, '2027-01-05': 3, '2027-01-06': 1 });
  });

  it('at the first synchronisation keeps everything from both devices and asks about what differs', () => {
    const mine = base();
    mine.tasks = [{ id: 'a', title: 'Алгебра', date: '2027-01-04' }, { id: 'x', title: 'Только здесь', date: '2027-01-08' }];
    const theirs = base();
    theirs.tasks = [{ id: 'a', title: 'Алгебра', date: '2027-01-10' }, { id: 'y', title: 'Только там', date: '2027-01-09' }];
    const result = mergeData(null, mine, theirs);
    expect(result.data.tasks.map((t) => t.id)).toEqual(['a', 'x', 'y']);
    expect(result.conflicts).toEqual([{ path: 'tasks', id: 'a', key: 'id', kind: 'changed-both', fields: ['date'], mine: { id: 'a', title: 'Алгебра', date: '2027-01-04' }, theirs: { id: 'a', title: 'Алгебра', date: '2027-01-10' } }]);
  });

  it('merges lists of records inside a record, and keeps the other fields of a conflicting record merged', () => {
    type Goal = { id: string; title: string; note: string; stages: { id: string; title: string; done: boolean }[] };
    const start = { goals: [{ id: 'g', title: 'IELTS', note: '', stages: [{ id: 's1', title: 'Listening', done: false }] }] as Goal[] };
    const mine = structuredClone(start);
    mine.goals[0]!.stages.push({ id: 's2', title: 'Writing', done: false });
    mine.goals[0]!.title = 'IELTS 7.5';
    const theirs = structuredClone(start);
    theirs.goals[0]!.stages[0]!.done = true;
    theirs.goals[0]!.title = 'IELTS 8';
    theirs.goals[0]!.note = 'к июню';
    const result = mergeData(start, mine, theirs);
    expect(result.conflicts).toHaveLength(1);
    expect(result.conflicts[0]).toMatchObject({ path: 'goals', id: 'g', fields: ['title'] });
    // The stages and the note are merged in both versions; only the title waits for the person.
    const merged = { note: 'к июню', stages: [{ id: 's1', title: 'Listening', done: true }, { id: 's2', title: 'Writing', done: false }] };
    expect(result.conflicts[0]!.mine).toMatchObject({ title: 'IELTS 7.5', ...merged });
    expect(result.conflicts[0]!.theirs).toMatchObject({ title: 'IELTS 8', ...merged });
    expect(result.data.goals[0]).toMatchObject({ title: 'IELTS 7.5', ...merged });
  });

  it('applies the person\'s choices and leaves the rest as it was', () => {
    const mine = base();
    mine.kb.notes[0]!.body = 'Мой текст';
    mine.settings.limit = 120;
    mine.tasks = mine.tasks.filter((t) => t.id !== 'a');
    const theirs = base();
    theirs.kb.notes[0]!.body = 'Их текст';
    theirs.settings.limit = 240;
    theirs.tasks[0]!.done = true;
    const merged = mergeData(base(), mine, theirs);
    expect(merged.conflicts.map((c) => `${c.path}/${c.id}`)).toEqual(['settings.limit/', 'tasks/a', 'kb.notes/n1']);
    const resolved = resolveConflicts(merged.data, merged.conflicts, ['mine', 'theirs', 'theirs']);
    expect(resolved.settings.limit).toBe(120);
    expect(resolved.tasks.find((t) => t.id === 'a')).toEqual({ id: 'a', title: 'Алгебра', date: '2027-01-04', done: true });
    expect(resolved.kb.notes[0]!.body).toBe('Их текст');
    // The merged data itself is not changed by resolving.
    expect(merged.data.kb.notes[0]!.body).toBe('Мой текст');
  });

  it('a device that changed nothing takes the other device\'s state as it is, and the other way round', () => {
    const changed = base();
    changed.tasks = [{ id: 'b', title: 'Чтение, глава 3', date: '2027-01-05' }, { id: 'z', title: 'Новая', date: '2027-01-08' }];
    changed.settings.hidden = ['dev'];
    changed.kb.notes = [];
    expect(mergeData(base(), base(), changed)).toMatchObject({ data: changed, conflicts: [] });
    expect(mergeData(base(), changed, base())).toMatchObject({ data: changed, conflicts: [] });
    // Merging again after both sides agree changes nothing.
    expect(mergeData(changed, changed, changed)).toEqual({ data: changed, conflicts: [], taken: 0, kept: 0 });
  });

  it('the same change made on both devices is not a conflict', () => {
    const mine = base();
    mine.tasks[0]!.title = 'Алгебра, глава 2';
    mine.tasks = mine.tasks.filter((t) => t.id !== 'b');
    const theirs = structuredClone(mine);
    const result = mergeData(base(), mine, theirs);
    expect(result.conflicts).toEqual([]);
    expect(result.data).toEqual(mine);
  });

  it('is symmetric where there is no conflict', () => {
    const mine = base();
    mine.tasks.push({ id: 'c', title: 'Каратэ', date: '2027-01-06' });
    const theirs = base();
    theirs.settings.theme = 'dark';
    const one = mergeData(base(), mine, theirs).data;
    const two = mergeData(base(), theirs, mine).data;
    expect(stable(one)).toBe(stable(two));
  });

  it('sums what two devices added to the same count and takes the larger of a marker, when told to', () => {
    const start = { kb: { reviewed: { '2027-01-04': 3 } as Record<string, number>, materials: [{ id: 'm', title: 'Книга', position: 10 }] } };
    const mine = { kb: { reviewed: { '2027-01-04': 8 }, materials: [{ id: 'm', title: 'Книга', position: 40 }] } };
    const theirs = { kb: { reviewed: { '2027-01-04': 5, '2027-01-05': 2 }, materials: [{ id: 'm', title: 'Книга', position: 25 }] } };
    const plain = mergeData(start, mine, theirs);
    expect(plain.conflicts.map((c) => c.path)).toEqual(['kb.reviewed.2027-01-04', 'kb.materials']);
    const ruled = mergeData(start, mine, theirs, { sum: [/^kb\.reviewed\./], maxFields: { 'kb.materials': ['position'] } });
    expect(ruled.conflicts).toEqual([]);
    expect(ruled.data).toEqual({ kb: { reviewed: { '2027-01-04': 10, '2027-01-05': 2 }, materials: [{ id: 'm', title: 'Книга', position: 40 }] } });
  });

  it('merges a list kept one record a day by the day, also inside a record', () => {
    const start = { sleep: [{ date: '2027-01-03', bed: '23:00' }], goals: [{ id: 'g', log: [{ date: '2027-01-03', value: 5 }] }] };
    const mine = { sleep: [...start.sleep, { date: '2027-01-04', bed: '22:30' }], goals: [{ id: 'g', log: [...start.goals[0]!.log, { date: '2027-01-04', value: 6 }] }] };
    const theirs = { sleep: [{ date: '2027-01-03', bed: '22:45' }, { date: '2027-01-05', bed: '22:00' }], goals: [{ id: 'g', log: [...start.goals[0]!.log, { date: '2027-01-05', value: 7 }] }] };
    const result = mergeData(start, mine, theirs);
    expect(result.conflicts).toEqual([]);
    expect(result.data.sleep).toEqual([{ date: '2027-01-03', bed: '22:45' }, { date: '2027-01-04', bed: '22:30' }, { date: '2027-01-05', bed: '22:00' }]);
    expect(result.data.goals[0]!.log.map((e) => e.value)).toEqual([5, 6, 7]);
    // The same day changed differently on both sides is a conflict that names the day.
    const clash = mergeData(start, { ...start, sleep: [{ date: '2027-01-03', bed: '21:00' }] }, theirs);
    expect(clash.conflicts).toMatchObject([{ path: 'sleep', id: '2027-01-03', key: 'date', fields: ['bed'] }]);
    expect(resolveConflicts(clash.data, clash.conflicts, ['theirs']).sleep[0]).toEqual({ date: '2027-01-03', bed: '22:45' });
  });

  it('counts the records that differ between two states', () => {
    const before = base();
    const after = base();
    expect(countChanges(before, after)).toBe(0);
    after.tasks[0]!.title = 'Алгебра, глава 2';
    after.tasks.push({ id: 'c', title: 'Каратэ', date: '2027-01-06' });
    after.kb.notes = [];
    after.settings.theme = 'dark';
    expect(countChanges(before, after)).toBe(4);
  });
  it('keeps an order changed on one device while the other changed something else in the same list', () => {
    const tile = (id: string, visible = true) => ({ id, visible });
    const base = { tiles: [tile('a'), tile('b'), tile('c')] };
    const moved = { tiles: [tile('c'), tile('a'), tile('b')] };
    const hidden = { tiles: [tile('a'), tile('b', false), tile('c')] };
    // Whichever device merges, both changes survive: the new order and the hidden tile.
    expect(mergeData(base, hidden, moved).data.tiles).toEqual([tile('c'), tile('a'), tile('b', false)]);
    expect(mergeData(base, moved, hidden).data.tiles).toEqual([tile('c'), tile('a'), tile('b', false)]);
    // A tile added here stays, after the other device's order.
    const added = { tiles: [...hidden.tiles, tile('d')] };
    expect(mergeData(base, added, moved).data.tiles.map((x) => x.id)).toEqual(['c', 'a', 'b', 'd']);
    // Both moved differently: this device's order is kept, nothing is lost and nothing is asked.
    const other = { tiles: [tile('b'), tile('c'), tile('a')] };
    const both = mergeData(base, moved, other);
    expect(both.data.tiles.map((x) => x.id)).toEqual(['c', 'a', 'b']);
    expect(both.conflicts).toEqual([]);
  });
});
