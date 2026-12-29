import { addDays, YEAR_START } from './dates';
import { DEFAULT_SETTINGS, emptyTools } from './defaults';
import { dataWith, event, goal, task } from './testkit';
import type { AppData, Task } from './types';

/**
 * Synthetic data for testing by hand on real devices and for measuring large volumes. Every name and text is
 * invented and generic: no person, school, schedule or address of anyone real. `scale` multiplies the long lists.
 */
export function makeTestData(scale = 1): AppData {
  const goals = [
    goal({ id: 'g-english', title: 'Английский: IELTS 7.0', category: 'education', hue: 268, weekdays: [0, 2, 4], minutesPerSession: 45 }),
    goal({ id: 'g-math', title: 'Математика: подготовка к SAT', category: 'education', hue: 200, weekdays: [1, 3], minutesPerSession: 60 }),
    goal({ id: 'g-code', title: 'Проект на Python', category: 'programming', hue: 150, weekdays: [5], minutesPerSession: 90, slot: 'evening' }),
    goal({ id: 'g-sport', title: 'Тренировки', category: 'sport', hue: 20, weekdays: [1, 3, 5], minutesPerSession: 60, slot: 'evening' }),
  ];
  const base = dataWith(goals, { ...DEFAULT_SETTINGS });
  const tasks: Task[] = [];
  const titles = ['Прочитать главу', 'Решить 20 задач', 'Повторить слова', 'Написать эссе', 'Разобрать ошибки', 'Сделать конспект', 'Пробный тест', 'Убрать на столе'];
  const count = 120 * scale;
  for (let i = 0; i < count; i++) {
    const date = addDays(YEAR_START, i % 120);
    tasks.push(task({
      id: `t-${i}`,
      title: `${titles[i % titles.length]} ${Math.floor(i / titles.length) + 1}`,
      goalId: i % 3 === 0 ? goals[i % goals.length]!.id : null,
      date,
      minutes: [20, 30, 45, 60][i % 4]!,
      status: i % 7 === 0 ? 'done' : i % 11 === 0 ? 'skipped' : 'planned',
      tags: i % 5 === 0 ? ['учёба'] : i % 5 === 1 ? ['дом'] : [],
    }));
  }
  const events = [
    event({ id: 'ev-school', title: 'Школа', category: 'study', start: '08:30', end: '14:30' }),
    event({ id: 'ev-training', title: 'Тренировка', category: 'sport', start: '18:00', end: '19:30', repeat: { weekdays: [1, 3, 5], everyWeeks: 1, from: YEAR_START, until: '2027-12-31', period: 'always', skip: [] } }),
    event({ id: 'ev-olymp', title: 'Олимпиада по математике', category: 'study', start: '10:00', end: '13:00', date: '2027-02-20', repeat: null }),
  ];
  const day = (i: number) => addDays(YEAR_START, i);
  const tools = emptyTools();
  const words = ['спокойный день', 'много учёбы', 'хорошая тренировка', 'устал, но доволен', 'гулял с друзьями', 'читал вечером'];
  return {
    ...base,
    onboarded: true,
    tasks,
    events,
    life: {
      ...base.life,
      habits: [
        { id: 'h-read', title: 'Читать 20 минут', note: '', rhythm: { kind: 'daily' }, time: null, remind: false, minutes: 20, from: YEAR_START, pausedFrom: null, pausedUntil: null, archived: false } as unknown as AppData['life']['habits'][number],
        { id: 'h-walk', title: 'Прогулка', note: '', rhythm: { kind: 'perWeek', times: 3 }, time: null, remind: false, minutes: null, from: YEAR_START, pausedFrom: null, pausedUntil: null, archived: false } as unknown as AppData['life']['habits'][number],
      ],
      marks: { 'h-read': [day(0), day(1), day(3)], 'h-walk': [day(2)] },
      journal: Array.from({ length: 20 * scale }, (_, i) => ({ id: `j-${i}`, date: day(i), mood: (i % 5) + 1, energy: ((i + 2) % 5) + 1, stress: '', good: words[i % words.length]!, gratitude: '', text: '' })) as AppData['life']['journal'],
      notes: Array.from({ length: 10 * scale }, (_, i) => ({ id: `n-${i}`, title: `Заметка ${i + 1}`, text: `Тестовый текст заметки ${i + 1}.`, updatedAt: day(i) })),
      sleep: Array.from({ length: 14 }, (_, i) => ({ date: day(i), bed: '22:30', wake: '06:30', quality: 4, napMinutes: 0, note: '' })) as AppData['life']['sleep'],
    },
    tools: {
      ...tools,
      dump: Array.from({ length: 5 * scale }, (_, i) => ({ id: `dump-${i}`, text: `Мысль на потом ${i + 1}`, createdAt: day(i) })) as AppData['tools']['dump'],
      diary: Array.from({ length: 30 * scale }, (_, i) => ({ id: `d-${i}`, date: day(i), title: i % 3 === 0 ? `Запись ${i + 1}` : '', text: `Тестовая запись дневника номер ${i + 1}: ${words[i % words.length]}.`, updatedAt: day(i) })),
      capsules: [{ id: 'c-1', writtenAt: day(0), openOn: '2027-12-31', title: 'Себе в конце года', text: 'Тестовое письмо в будущее.', openedAt: null }],
      achievements: [{ id: 'a-1', date: day(10), title: 'Первый пробный тест', note: '', area: 'education' }],
    },
    study: {
      ...base.study,
      exams: [
        { id: 'x-sat', title: 'SAT (пробная дата)', kind: 'sat', date: '2027-03-13', time: '08:00', place: 'Тестовый центр', confirmed: false, note: '' },
        { id: 'x-ielts', title: 'IELTS Academic', kind: 'ielts', date: '2027-01-23', time: '09:00', place: 'Тестовый центр', confirmed: true, note: 'Взять паспорт' },
      ],
    },
    kb: {
      ...base.kb,
      materials: Array.from({ length: 25 * scale }, (_, i) => ({
        id: `m-${i}`, kind: (['article', 'paper'] as const)[i % 2]!, title: `Материал ${i + 1}: ${['алгебра', 'грамматика', 'физика', 'история'][i % 4]}`, author: 'Тестовый автор', category: ['Учёба', 'Чтение'][i % 2]!, tags: i % 2 ? ['тест'] : [],
        source: '', note: '', state: (['planned', 'reading', 'paused', 'done'] as const)[i % 4]!, parts: 10, position: i % 10, size: 0, fileName: '', chars: 0, goalId: null, addedAt: day(i % 60), openedAt: i % 4 === 1 ? day(i % 60) : null, finishedAt: i % 4 === 3 ? day(i % 60) : null,
      })),
    },
  };
}
