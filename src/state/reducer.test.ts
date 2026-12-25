import { describe, expect, it } from 'vitest';
import { seedUniversity } from '../domain/admissionData';
import { emptyAdmission, emptyStudy } from '../domain/defaults';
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

  it('creates a repeating task as separate tasks and trashes only its future open repeats', () => {
    const dates = ['2027-01-04', '2027-01-11', '2027-01-18'];
    let data = reduce(dataWith([]), { type: 'tasks/add', tasks: dates.map((date, i) => task({ id: `r${i}`, title: 'Полить цветы', date, seriesId: 's1' })) }, '2027-01-01');
    data = reduce(data, { type: 'task/status', id: 'r1', status: 'done' }, '2027-01-11');
    data = reduce(data, { type: 'series/delete', seriesId: 's1', from: '2027-01-11', at: AT }, '2027-01-11');
    expect(data.tasks.map((t) => [t.id, t.deletedAt !== null])).toEqual([['r0', false], ['r1', false], ['r2', true]]);
  });

  it('keeps study records, reviews them on the interval ladder and removes a subject with everything under it', () => {
    let data = reduce(dataWith([goal({ section: 'subj' })]), { type: 'study/save', list: 'subjects', item: { id: 'subj', title: 'Физика' } }, '2027-01-04');
    data = reduce(data, { type: 'study/save', list: 'topics', item: { id: 't', section: 'subj', title: 'Оптика', status: 'new', note: '', parent: null } }, '2027-01-04');
    data = reduce(data, { type: 'study/save', list: 'topics', item: { id: 't', section: 'subj', title: 'Оптика', status: 'mastered', note: '', parent: null } }, '2027-01-04');
    data = reduce(data, { type: 'study/save', list: 'cards', item: { id: 'c', section: 'subj', front: 'Линза', back: 'Преломляет свет', box: 0, due: '2027-01-04' } }, '2027-01-04');
    expect(data.study.topics).toEqual([{ id: 't', section: 'subj', title: 'Оптика', status: 'mastered', note: '', parent: null }]);
    data = reduce(data, { type: 'study/review', list: 'cards', id: 'c', remembered: true }, '2027-01-04');
    expect(data.study.cards[0]).toMatchObject({ box: 1, due: '2027-01-05' });
    data = reduce(data, { type: 'study/review', list: 'cards', id: 'c', remembered: true }, '2027-01-05');
    expect(data.study.cards[0]).toMatchObject({ box: 2, due: '2027-01-07' });
    data = reduce(data, { type: 'study/review', list: 'cards', id: 'c', remembered: false }, '2027-01-20');
    expect(data.study.cards[0]).toMatchObject({ box: 0, due: '2027-01-21' });
    data = reduce(data, { type: 'study/delete', list: 'subjects', id: 'subj' }, '2027-01-21');
    expect(data.study).toMatchObject({ subjects: [], topics: [], cards: [] });
    expect(data.goals[0]!.section).toBeNull();
  });

  it('removes a topic with its subtopics, swaps the subject catalogue and replaces study records without losing plans', () => {
    const topic = (id: string, parent: string | null) => ({ id, section: 'subj', title: id, status: 'new' as const, note: '', parent });
    let data = reduce(dataWith([goal({ id: 'g', section: 'subj' })]), { type: 'study/save', list: 'subjects', item: { id: 'subj', title: 'Физика' } }, '2027-01-04');
    for (const item of [topic('a', null), topic('a1', 'a'), topic('b', null)]) data = reduce(data, { type: 'study/save', list: 'topics', item }, '2027-01-04');
    data = reduce(data, { type: 'study/save', list: 'practice', item: { id: 'p', section: 'subj', topicId: 'a1', title: 'Задачи', date: '2027-01-04', correct: null, total: null, note: '' } }, '2027-01-04');
    data = reduce(data, { type: 'study/delete', list: 'topics', id: 'a' }, '2027-01-04');
    expect(data.study.topics.map((t) => t.id)).toEqual(['b']);
    expect(data.study.practice[0]!.topicId).toBeNull();

    data = reduce(data, { type: 'study/catalog', catalog: [{ id: 'k', title: 'Химия', topics: [] }] }, '2027-01-04');
    expect(data.study.catalog).toHaveLength(1);
    data = reduce(data, { type: 'study/catalog', catalog: null }, '2027-01-04');
    expect(data.study.catalog).toBeNull();

    // The imported records have no such subject: the plan stays a goal and loses the link.
    const sat = goal({ id: 'sat', section: 'sat-math' });
    data = reduce({ ...data, goals: [...data.goals, sat] }, { type: 'study/replace', study: emptyStudy() }, '2027-01-04');
    expect(data.goals.map((g) => [g.id, g.section])).toEqual([['g', null], ['sat', 'sat-math']]);
    expect(data.study.subjects).toEqual([]);
  });

  it('puts accepted review sessions in the calendar and takes them out again', () => {
    const session = task({ id: 'review:2027-01-05', date: '2027-01-05', goalId: null });
    let data = reduce({ ...dataWith([]), tasks: [task({ id: 'own', date: '2027-01-05' })] }, { type: 'study/plan-reviews', tasks: [session] }, '2027-01-04');
    expect(data.tasks.map((t) => t.id)).toEqual(['own', 'review:2027-01-05']);
    data = reduce(data, { type: 'study/plan-reviews', tasks: [] }, '2027-01-04');
    expect(data.tasks.map((t) => t.id)).toEqual(['own']);
  });

  it('adds a university from the catalogue, edits its records and removes it with everything', () => {
    let n = 0;
    const records = seedUniversity('tsinghua', 'ru', () => `t${++n}`);
    let data = reduce(dataWith([]), { type: 'adm/add', records }, '2027-01-04');
    expect(data.admission.universities.map((u) => u.name)).toEqual(['Tsinghua University']);
    const item = data.admission.items[0]!;
    data = reduce(data, { type: 'adm/save', list: 'items', item: { ...item, state: 'ready' } }, '2027-01-04');
    expect(data.admission.items[0]!.state).toBe('ready');
    expect(data.admission.items).toHaveLength(records.items.length);
    data = reduce(data, { type: 'adm/save', list: 'letters', item: { id: 'l', universityId: item.universityId, title: 'Черновик', text: '', targetWords: null, updatedAt: '2027-01-04' } }, '2027-01-04');
    data = reduce(data, { type: 'adm/delete', list: 'deadlines', id: data.admission.deadlines[0]!.id }, '2027-01-04');
    expect(data.admission.deadlines).toEqual([]);
    data = reduce(data, { type: 'adm/delete', list: 'universities', id: item.universityId }, '2027-01-04');
    expect(data.admission).toEqual(emptyAdmission());
  });

  it('keeps habits with their marks, one sleep entry per night, and the choice to hide summaries', () => {
    const habit = { id: 'h', title: 'Чтение', note: '', rhythm: { kind: 'daily' as const }, time: null, remind: false, minutes: null, from: '2027-01-04', pausedFrom: null, pausedUntil: null, archived: false, stages: [] };
    let data = reduce(dataWith([]), { type: 'life/save', list: 'habits', item: habit }, '2027-01-04');
    data = reduce(data, { type: 'habit/toggle', id: 'h', date: '2027-01-04' }, '2027-01-04');
    data = reduce(data, { type: 'habit/toggle', id: 'h', date: '2027-01-05' }, '2027-01-05');
    data = reduce(data, { type: 'habit/toggle', id: 'h', date: '2027-01-04' }, '2027-01-05');
    data = reduce(data, { type: 'habit/toggle', id: 'ghost', date: '2027-01-04' }, '2027-01-05');
    expect(data.life.marks).toEqual({ h: ['2027-01-05'] });
    // Pausing is an ordinary save: the marks made before stay.
    data = reduce(data, { type: 'life/save', list: 'habits', item: { ...habit, pausedFrom: '2027-01-06' } }, '2027-01-06');
    expect(data.life.marks.h).toEqual(['2027-01-05']);

    const night = { date: '2027-01-05', bed: '22:30', wake: '06:30', quality: null, napMinutes: 0, note: '' };
    data = reduce(data, { type: 'sleep/save', entry: night }, '2027-01-05');
    data = reduce(data, { type: 'sleep/save', entry: { ...night, bed: '23:00' } }, '2027-01-05');
    data = reduce(data, { type: 'sleep/save', entry: { ...night, date: '2027-01-04' } }, '2027-01-05');
    expect(data.life.sleep.map((e) => [e.date, e.bed])).toEqual([['2027-01-04', '22:30'], ['2027-01-05', '23:00']]);
    data = reduce(data, { type: 'sleep/delete', date: '2027-01-04' }, '2027-01-05');
    expect(data.life.sleep).toHaveLength(1);

    data = reduce(data, { type: 'life/stats', show: false }, '2027-01-05');
    expect(data.life.showStats).toBe(false);
    data = reduce(data, { type: 'life/delete', list: 'habits', id: 'h' }, '2027-01-06');
    expect(data.life.habits).toEqual([]);
    expect(data.life.marks).toEqual({});
  });

  it('keeps spiritual settings, the reading place, bookmarks, notes and one Arabic text at a time', () => {
    let data = reduce(dataWith([]), { type: 'spirit/set', patch: { place: { name: 'Ташкент', lat: 41.3, lon: 69.24 }, asr: 'hanafi' } }, '2027-01-04');
    data = reduce(data, { type: 'spirit/set', patch: { last: { sura: 1, aya: 5, at: '2027-01-04' } } }, '2027-01-04');
    expect(data.spirit).toMatchObject({ place: { name: 'Ташкент' }, asr: 'hanafi', method: 'mwl', last: { sura: 1, aya: 5 } });
    const mark = { id: 'b', sura: 36, aya: 1, note: '', createdAt: '2027-01-04' };
    data = reduce(data, { type: 'spirit/save', list: 'bookmarks', item: mark }, '2027-01-04');
    data = reduce(data, { type: 'spirit/save', list: 'bookmarks', item: { ...mark, note: 'Вечером' } }, '2027-01-04');
    expect(data.spirit.bookmarks).toEqual([{ ...mark, note: 'Вечером' }]);
    data = reduce(data, { type: 'spirit/save', list: 'texts', item: { id: 'a1', kind: 'arabic', name: 'first', addedAt: '2027-01-04' } }, '2027-01-04');
    data = reduce(data, { type: 'spirit/save', list: 'texts', item: { id: 't1', kind: 'translation', name: 'ru', addedAt: '2027-01-04' } }, '2027-01-04');
    data = reduce(data, { type: 'spirit/save', list: 'texts', item: { id: 'a2', kind: 'arabic', name: 'second', addedAt: '2027-01-04' } }, '2027-01-04');
    expect(data.spirit.texts.map((x) => x.id)).toEqual(['t1', 'a2']);
    data = reduce(data, { type: 'spirit/delete', list: 'bookmarks', id: 'b' }, '2027-01-04');
    expect(data.spirit.bookmarks).toEqual([]);
    const aim = { id: 'g', text: 'Читать вдумчиво', note: '', reached: false };
    data = reduce(data, { type: 'spirit/save', list: 'goals', item: aim }, '2027-01-04');
    data = reduce(data, { type: 'spirit/save', list: 'goals', item: { ...aim, reached: true } }, '2027-01-04');
    data = reduce(data, { type: 'spirit/save', list: 'materials', item: { id: 'm', title: 'Книга', kind: 'book', where: '', note: '', state: 'planned' } }, '2027-01-04');
    expect(data.spirit.goals).toEqual([{ ...aim, reached: true }]);
    expect(data.spirit.materials).toHaveLength(1);
    data = reduce(data, { type: 'spirit/delete', list: 'materials', id: 'm' }, '2027-01-04');
    expect(data.spirit.materials).toEqual([]);
    // Nothing else in the plan is touched by these records.
    expect(data.tasks).toEqual([]);
  });

  it('keeps the karate diary, favourites and notes on articles', () => {
    let data = reduce(dataWith([]), { type: 'karate/favorite', key: 'kata/heian-shodan' }, '2027-01-04');
    data = reduce(data, { type: 'karate/favorite', key: 'term:yoi' }, '2027-01-04');
    data = reduce(data, { type: 'karate/favorite', key: 'kata/heian-shodan' }, '2027-01-04');
    expect(data.karate.favorites).toEqual(['term:yoi']);
    data = reduce(data, { type: 'karate/note', key: 'kata/heian-shodan', text: ' 21 движение ' }, '2027-01-04');
    expect(data.karate.notes).toEqual({ 'kata/heian-shodan': '21 движение' });
    data = reduce(data, { type: 'karate/note', key: 'kata/heian-shodan', text: '  ' }, '2027-01-04');
    expect(data.karate.notes).toEqual({});
    const advice = { id: 'a', date: '2027-01-04', text: 'Ниже стойка', done: false };
    data = reduce(data, { type: 'karate/save', list: 'advice', item: advice }, '2027-01-04');
    data = reduce(data, { type: 'karate/save', list: 'advice', item: { ...advice, done: true } }, '2027-01-04');
    expect(data.karate.advice).toEqual([{ ...advice, done: true }]);
    data = reduce(data, { type: 'karate/delete', list: 'advice', id: 'a' }, '2027-01-04');
    expect(data.karate.advice).toEqual([]);
  });
});
