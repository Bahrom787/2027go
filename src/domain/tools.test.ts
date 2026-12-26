import { describe, expect, it } from 'vitest';
import { searchAll } from './search';
import { achievements, capsuleState, decisionsToRevisit, fatigueSignal, inboxTask, timeline } from './tools';
import { dataWith, goal, task } from './testkit';
import type { AppData, Capsule, Decision } from './types';

const decision = (extra: Partial<Decision>): Decision => ({ id: 'd', date: '2027-01-10', title: 'Курс', context: '', options: [], chosen: '', reasons: '', expected: '', reviewOn: null, outcome: '', lesson: '', ...extra });

function records(): AppData {
  const data = dataWith([goal({ id: 'g1', title: 'IELTS', category: 'education', state: 'done' }), goal({ id: 'g2', title: 'Сайт', category: 'programming' })]);
  return {
    ...data,
    goals: data.goals.map((g) => (g.id === 'g1' ? { ...g, history: [{ at: '2027-02-01', kind: 'done', text: '' }], milestones: [{ id: 'm1', title: 'Пробный', due: null, weight: 1, done: true, doneAt: '2027-01-20', steps: [] }] } : g)),
    karate: { ...data.karate, gradings: [{ id: 'k1', date: '2027-03-01', style: 'kyokushin', rank: '8 кю', organization: 'Федерация', result: 'passed', note: '' }, { id: 'k2', date: '2027-06-01', style: 'kyokushin', rank: '7 кю', organization: '', result: 'planned', note: '' }] },
    tools: {
      ...data.tools,
      timeline: [{ id: 'e1', date: '2027-01-15', title: 'Переезд', note: 'В новую квартиру', area: 'family' }],
      achievements: [{ id: 'a1', date: '2027-02-10', title: 'Первые 5 км', note: '', area: 'sport' }],
      decisions: [decision({ id: 'd1', title: 'Выбор курса', reasons: 'Удобное время', reviewOn: '2027-01-12' }), decision({ id: 'd2', reviewOn: '2027-01-12', outcome: 'Получилось' }), decision({ id: 'd3', reviewOn: '2027-02-01' })],
      dump: [{ id: 'n1', text: 'Купить тетради для физики', createdAt: '2027-01-05' }],
      diary: [{ id: 'j1', date: '2027-01-05', title: 'Секрет', text: 'Тетради — личное', updatedAt: '2027-01-05' }],
      capsules: [{ id: 'c1', writtenAt: '2027-01-01', openOn: '2027-12-31', title: 'Себе в декабре', text: 'Тетради', openedAt: null }],
    },
    tasks: [task({ id: 't1', title: 'Повторить тетрадь по физике', date: '2027-01-06' })],
  };
}

describe('achievements and the timeline', () => {
  it('lists what the records say was reached, and what the person added, newest first; nothing planned counts', () => {
    const list = achievements(records());
    expect(list.map((a) => [a.source, a.title, a.date])).toEqual([
      ['grading', '8 кю', '2027-03-01'],
      ['manual', 'Первые 5 км', '2027-02-10'],
      ['goal', 'IELTS', '2027-02-01'],
      ['milestone', 'Пробный', '2027-01-20'],
    ]);
    expect(list.every((a) => !('points' in a))).toBe(true);
  });

  it('a finished project without dated stages has no date and goes last', () => {
    const data = records();
    const done = { ...data, dev: { ...data.dev, projects: [{ id: 'p1', name: 'Бот', summary: '', state: 'done' as const, repo: null, goalId: null, stages: [], notes: [], portfolio: { show: false, pitch: '', checks: {} }, createdAt: '2027-01-01' }] } };
    expect(achievements(done).at(-1)).toMatchObject({ source: 'project', title: 'Бот', date: null });
    expect(timeline(done).some((i) => i.title === 'Бот')).toBe(false);
  });

  it('tells the year in order of time: events written down and dated achievements', () => {
    expect(timeline(records()).map((i) => [i.date, i.title, i.source])).toEqual([
      ['2027-01-15', 'Переезд', 'event'],
      ['2027-01-20', 'Пробный', 'milestone'],
      ['2027-02-01', 'IELTS', 'goal'],
      ['2027-02-10', 'Первые 5 км', 'manual'],
      ['2027-03-01', '8 кю', 'grading'],
    ]);
  });
});

describe('letters, decisions and recovery', () => {
  const letter = (extra: Partial<Capsule> = {}): Capsule => ({ id: 'c', writtenAt: '2027-01-01', openOn: '2027-06-01', title: '', text: 'Привет', openedAt: null, ...extra });

  it('a letter stays sealed until its day, then may be opened, and once opened stays open', () => {
    expect(capsuleState(letter(), '2027-05-31')).toBe('sealed');
    expect(capsuleState(letter(), '2027-06-01')).toBe('ready');
    expect(capsuleState(letter({ openedAt: '2027-03-01' }), '2027-03-01')).toBe('opened');
  });

  it('a decision is offered again on its day only while no outcome is written', () => {
    expect(decisionsToRevisit(records().tools.decisions, '2027-01-12').map((d) => d.id)).toEqual(['d1']);
    expect(decisionsToRevisit(records().tools.decisions, '2027-01-11')).toEqual([]);
  });

  it('offers a lighter day after a low energy mark or a short night, never on a day that is already light', () => {
    const data = records();
    expect(fatigueSignal(data, '2027-01-10')).toBeNull();
    const tired = { ...data, life: { ...data.life, journal: [{ id: 'j', date: '2027-01-10', mood: null, energy: 2 as const, stress: '', good: '', gratitude: '', text: '' }] } };
    expect(fatigueSignal(tired, '2027-01-10')).toEqual({ reason: 'energy', value: 2 });
    expect(fatigueSignal({ ...tired, dayModes: { '2027-01-10': 'low' } }, '2027-01-10')).toBeNull();
    const short = { ...data, life: { ...data.life, sleep: [{ date: '2027-01-10', bed: '01:30', wake: '06:30', quality: null, napMinutes: 0, note: '' }] } };
    expect(fatigueSignal(short, '2027-01-10')).toEqual({ reason: 'sleep', value: 300 });
    const enough = { ...data, life: { ...data.life, sleep: [{ date: '2027-01-10', bed: '22:30', wake: '06:30', quality: null, napMinutes: 0, note: '' }] } };
    expect(fatigueSignal(enough, '2027-01-10')).toBeNull();
  });

  it('a thought becomes an inbox task; a long one keeps its full text as the note', () => {
    expect(inboxTask('x', '  Позвонить тренеру ', '2027-01-05')).toMatchObject({ id: 'x', title: 'Позвонить тренеру', inbox: true, goalId: null, date: '2027-01-05', note: '' });
    const long = 'а'.repeat(250);
    expect(inboxTask('y', long, '2027-01-05')).toMatchObject({ title: 'а'.repeat(200), note: long });
  });
});

describe('search across the app', () => {
  it('finds every word in any record, titles first; ё and case do not matter', () => {
    const hits = searchAll(records(), 'ТЕТРАД', { diary: false, today: '2027-01-10' });
    expect(hits.map((h) => h.kind)).toEqual(['task', 'dump']);
    expect(hits[0]!.target).toEqual({ view: 'calendar', date: '2027-01-06' });
    expect(searchAll(records(), 'выбор удобное', { diary: false, today: '2027-01-10' }).map((h) => h.id)).toEqual(['d1']);
    expect(searchAll(records(), 'переезд квартиру', { diary: false, today: '2027-01-10' })[0]).toMatchObject({ kind: 'timeline', target: { view: 'tools', tab: 'timeline' } });
    expect(searchAll(records(), '   ', { diary: false, today: '2027-01-10' })).toEqual([]);
  });

  it('the diary is searched only when allowed, and a sealed letter only by its title', () => {
    const allowed = searchAll(records(), 'тетради', { diary: true, today: '2027-01-10' }).map((h) => h.kind);
    expect(allowed).toContain('diary');
    expect(allowed).not.toContain('capsule');
    expect(searchAll(records(), 'себе в декабре', { diary: false, today: '2027-01-10' }).map((h) => h.kind)).toEqual(['capsule']);
    expect(searchAll(records(), 'тетради', { diary: false, today: '2027-12-31' }).map((h) => h.kind)).toContain('capsule');
  });
});

describe('saving the tools', () => {
  it('adds, replaces and deletes records; a thought turned into a task leaves the list', async () => {
    const { reduce } = await import('../state/reducer');
    let data = records();
    data = reduce(data, { type: 'tools/save', list: 'shopping', item: { id: 's1', title: 'Базар', items: [] } }, '2027-01-10');
    data = reduce(data, { type: 'tools/save', list: 'shopping', item: { id: 's1', title: 'Базар', items: [{ id: 'i1', text: 'Яблоки', amount: '', done: false }] } }, '2027-01-10');
    expect(data.tools.shopping).toEqual([{ id: 's1', title: 'Базар', items: [{ id: 'i1', text: 'Яблоки', amount: '', done: false }] }]);
    data = reduce(data, { type: 'tools/delete', list: 'shopping', id: 's1' }, '2027-01-10');
    expect(data.tools.shopping).toEqual([]);
    const before = data.tasks.length;
    data = reduce(data, { type: 'dump/toTask', id: 'n1', task: inboxTask('t9', 'Купить тетради для физики', '2027-01-10') }, '2027-01-10');
    expect(data.tools.dump).toEqual([]);
    expect(data.tasks).toHaveLength(before + 1);
    expect(data.tasks.at(-1)).toMatchObject({ id: 't9', inbox: true });
  });
});
