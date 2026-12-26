import { describe, expect, it } from 'vitest';
import { emptyData } from '../domain/defaults';
import type { AppData, KbCard, KbMaterial, KbNote } from '../domain/types';
import { reduce } from './reducer';

const TODAY = '2027-01-04';
const material = (extra: Partial<KbMaterial> = {}): KbMaterial => ({ id: 'm', kind: 'txt', title: 'Книга', author: '', category: '', tags: [], source: '', note: '', state: 'planned', parts: 10, position: 0, size: 10, fileName: 'a.txt', chars: 100, goalId: null, addedAt: TODAY, openedAt: null, finishedAt: null, ...extra });
const note = (id: string, title: string, body = '', materialId: string | null = null): KbNote => ({ id, kind: 'note', title, body, category: '', tags: [], materialId, pinned: false, createdAt: TODAY, updatedAt: TODAY });
const card = (extra: Partial<KbCard> = {}): KbCard => ({ id: 'c', front: 'В', back: 'О', deck: '', noteId: 'n1', materialId: 'm', createdAt: TODAY, due: TODAY, interval: 0, reviews: 0, lastAt: null, paused: false, ...extra });

function start(): AppData {
  const data = emptyData();
  return {
    ...data,
    kb: {
      materials: [material()],
      bookmarks: [{ id: 'b', materialId: 'm', part: 2, label: 'Здесь', createdAt: TODAY }],
      quotes: [{ id: 'q', materialId: 'm', part: 2, text: 'Слова', note: '', tags: [], createdAt: TODAY }],
      notes: [note('n1', 'Сила', '', 'm'), note('n2', 'Работа', 'Связана с [[Сила]]')],
      cards: [card()],
      reviewed: {},
    },
  };
}

describe('knowledge actions', () => {
  it('opening a material starts the reading and keeps the place', () => {
    const next = reduce(start(), { type: 'kb/position', id: 'm', position: 4 }, TODAY);
    expect(next.kb.materials[0]).toMatchObject({ position: 4, state: 'reading', openedAt: TODAY });
    // The same place on the same day changes nothing, so nothing is saved again.
    expect(reduce(next, { type: 'kb/position', id: 'm', position: 4 }, TODAY)).toBe(next);
    expect(reduce(next, { type: 'kb/position', id: 'm', position: 500 }, TODAY).kb.materials[0]!.position).toBe(10);
  });

  it('a finished material stays finished when it is opened again', () => {
    const done = { ...start(), kb: { ...start().kb, materials: [material({ state: 'done', finishedAt: TODAY, position: 10 })] } };
    expect(reduce(done, { type: 'kb/position', id: 'm', position: 1 }, '2027-02-01').kb.materials[0]).toMatchObject({ state: 'done', finishedAt: TODAY, position: 1 });
  });

  it('deleting a material keeps the quotes, notes and cards made from it', () => {
    const next = reduce(start(), { type: 'kb/delete', list: 'materials', id: 'm' }, TODAY);
    expect(next.kb.materials).toEqual([]);
    expect(next.kb.bookmarks).toEqual([]);
    expect(next.kb.quotes).toMatchObject([{ id: 'q', text: 'Слова', materialId: null, part: null }]);
    expect(next.kb.notes.map((n) => n.materialId)).toEqual([null, null]);
    expect(next.kb.cards[0]).toMatchObject({ front: 'В', materialId: null, noteId: 'n1' });
  });

  it('deleting a note keeps its cards, and renaming a note keeps the links to it', () => {
    const removed = reduce(start(), { type: 'kb/delete', list: 'notes', id: 'n1' }, TODAY);
    expect(removed.kb.cards[0]!.noteId).toBeNull();
    const renamed = reduce(start(), { type: 'kb/save', list: 'notes', item: note('n1', 'Сила и масса', '', 'm') }, TODAY);
    expect(renamed.kb.notes.find((n) => n.id === 'n2')!.body).toBe('Связана с [[Сила и масса]]');
  });

  it('a review moves the card and is counted for the day, with no count of misses', () => {
    let data = reduce(start(), { type: 'kb/grade', id: 'c', grade: 'good' }, TODAY);
    expect(data.kb.cards[0]).toMatchObject({ interval: 2, due: '2027-01-06', reviews: 1, lastAt: TODAY });
    data = reduce(data, { type: 'kb/grade', id: 'c', grade: 'again' }, TODAY);
    expect(data.kb.cards[0]).toMatchObject({ interval: 1, due: '2027-01-05', reviews: 2 });
    expect(data.kb.reviewed).toEqual({ [TODAY]: 2 });
    expect(reduce(data, { type: 'kb/grade', id: 'missing', grade: 'good' }, TODAY)).toBe(data);
  });

  it('nothing in the knowledge centre touches the schedule', () => {
    const before = start();
    const after = reduce(reduce(before, { type: 'kb/grade', id: 'c', grade: 'easy' }, TODAY), { type: 'kb/position', id: 'm', position: 3 }, TODAY);
    expect(after.tasks).toBe(before.tasks);
    expect(after.goals).toBe(before.goals);
  });
});
