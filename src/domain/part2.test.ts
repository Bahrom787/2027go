import { describe, expect, it } from 'vitest';
import { dayLoad, planYear } from './schedule';
import { fromICS, toICS } from './ics';
import { summarize } from './progress';
import { dueReminders, inQuietHours, remindersOn } from './reminders';
import { countsInPlan, normalizeTags, subtaskProgress, upcomingDeadlines } from './tasks';
import { dataWith, event, goal, task } from './testkit';
import { DEFAULT_SETTINGS } from './defaults';
import { occursOn } from './events';
import type { AppData } from './types';

const MON = '2027-01-04';
const notify = DEFAULT_SETTINGS.notify;

describe('tasks', () => {
  it('cancelled, paused, inbox and trashed tasks take no time and do not worsen the statistics', () => {
    const tasks = [
      task({ id: 'a', minutes: 60 }),
      task({ id: 'b', minutes: 60, status: 'paused' }),
      task({ id: 'c', minutes: 60, status: 'skipped' }),
      task({ id: 'd', minutes: 60, inbox: true }),
      task({ id: 'e', minutes: 60, deletedAt: '2027-01-01T00:00:00.000Z' }),
      task({ id: 'f', minutes: 60, status: 'moved' }),
    ];
    expect(tasks.filter(countsInPlan).map((t) => t.id)).toEqual(['a', 'f']);
    expect(dayLoad(tasks, MON)).toBe(120);
    expect(summarize(tasks, '2027-01-05')).toMatchObject({ sessions: 2, plannedMinutes: 120, missed: 2 });
  });

  it('lists open deadlines nearest first, overdue included, and ignores finished ones', () => {
    const tasks = [
      task({ id: 'late', deadline: '2027-01-02' }),
      task({ id: 'soon', deadline: '2027-01-10' }),
      task({ id: 'far', deadline: '2027-03-01' }),
      task({ id: 'done', deadline: '2027-01-05', status: 'done' }),
      task({ id: 'none' }),
    ];
    expect(upcomingDeadlines(tasks, '2027-01-18').map((t) => t.id)).toEqual(['late', 'soon']);
  });

  it('normalises tags and counts subtasks', () => {
    expect(normalizeTags(' Школа, IELTS ,школа,, ')).toEqual(['школа', 'ielts']);
    expect(subtaskProgress(task({ subtasks: [{ id: '1', text: 'a', done: true }, { id: '2', text: 'b', done: false }] }))).toEqual({ done: 1, total: 2 });
  });
});

describe('reminders', () => {
  const data: AppData = {
    ...dataWith([]),
    profile: { wakeTime: '06:00', sleepTargetHours: 8, windDownMinutes: 30, updatedAt: '' },
    events: [event({ id: 'school', start: '08:00', end: '15:00', remindMinutes: 15 }), event({ id: 'quiet', title: 'Тихое', start: '16:00', end: '17:00' })],
  };
  const tasks = [task({ id: 't', title: 'IELTS', time: '18:00', minutes: 45, remindMinutes: 10 }), task({ id: 'u', title: 'Без напоминания', time: '19:00' })];
  const list = remindersOn(data, MON, tasks, (t) => t.title, notify);

  it('come before events and tasks that ask for them, and before winding down for sleep', () => {
    expect(list.map((r) => [r.kind, r.title, r.at])).toEqual([
      ['event', 'Учёба', 7 * 60 + 45],
      ['task', 'IELTS', 17 * 60 + 50],
      ['windDown', '', 21 * 60 + 30],
    ]);
    expect(remindersOn(data, MON, tasks, (t) => t.title, { ...notify, events: false, windDown: false }).map((r) => r.kind)).toEqual(['task']);
  });

  it('are shown once, at their moment, and stay silent in the quiet hours', () => {
    expect(dueReminders(list, 7 * 60 + 44, new Set(), notify)).toEqual([]);
    expect(dueReminders(list, 7 * 60 + 45, new Set(), notify).map((r) => r.title)).toEqual(['Учёба']);
    expect(dueReminders(list, 7 * 60 + 45, new Set(['2027-01-04|e|school']), notify)).toEqual([]);
    expect(dueReminders(list, 8 * 60 + 30, new Set(), notify)).toEqual([]);
    const quiet = { ...notify, quietFrom: '17:00', quietTo: '19:00' };
    expect(dueReminders(list, 17 * 60 + 50, new Set(), quiet)).toEqual([]);
    // The reminder to wind down is the one thing quiet hours never hide: it protects sleep.
    expect(dueReminders(list, 21 * 60 + 30, new Set(), { ...notify, quietFrom: '21:00', quietTo: '07:00' }).map((r) => r.kind)).toEqual(['windDown']);
  });

  it('understand quiet hours that cross midnight', () => {
    expect([23 * 60, 3 * 60, 12 * 60].map((m) => inQuietHours(m, '22:00', '07:00'))).toEqual([true, true, false]);
    expect(inQuietHours(600, '09:00', '09:00')).toBe(false);
  });
});

describe('calendar files', () => {
  const data = {
    holidays: [{ id: 'h', title: 'Каникулы', from: '2027-03-22', to: '2027-03-28' }],
    events: [
      event({ id: 'school', title: 'Школа; 9, класс', repeat: { weekdays: [0, 2], everyWeeks: 1, from: '2027-01-01', until: '2027-12-31', period: 'school', skip: ['2027-02-01'] } }),
      event({ id: 'barber', title: 'Парикмахер', start: '11:00', end: '12:00', repeat: { weekdays: [5], everyWeeks: 2, from: '2027-01-09', until: '2027-06-30', period: 'always', skip: [] } }),
      event({ id: 'doctor', title: 'Врач', start: '14:00', end: '15:30', date: '2027-05-12', repeat: null }),
    ],
  };

  it('survive export and import with their rules, cancelled days and holidays', () => {
    const text = toICS(data, 'Asia/Tashkent', new Date('2026-12-25T00:00:00Z'));
    expect(text).toContain('DTSTART;TZID=Asia/Tashkent:20270104T080000');
    expect(text).toContain('RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=SA;UNTIL=20270630T235959');
    expect(text).toContain('EXDATE;TZID=Asia/Tashkent:20270201T080000,20270322T080000,20270324T080000');
    let n = 0;
    const back = fromICS(text, 'Asia/Tashkent', () => `i${++n}`);
    expect(back.skipped).toBe(0);
    expect(back.events.map((e) => [e.title, e.start, e.end, e.date, e.repeat?.weekdays, e.repeat?.everyWeeks])).toEqual([
      ['Школа; 9, класс', '08:00', '15:00', null, [0, 2], 1],
      ['Парикмахер', '11:00', '12:00', null, [5], 2],
      ['Врач', '14:00', '15:30', '2027-05-12', undefined, undefined],
    ]);
    const barber = back.events[1]!;
    expect(['2027-01-09', '2027-01-16', '2027-01-23'].map((d) => occursOn(barber, d, false))).toEqual([true, false, true]);
  });

  it('read files of other calendars: UTC times, folded lines, daily rules; all-day entries are left out', () => {
    const text = [
      'BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'SUMMARY:Созвон с очень длинным назва', ' нием', 'DTSTART:20270310T040000Z', 'DTEND:20270310T050000Z', 'END:VEVENT',
      'BEGIN:VEVENT', 'SUMMARY:Зарядка', 'DTSTART;TZID=Asia/Tashkent:20270301T063000', 'DTEND;TZID=Asia/Tashkent:20270301T064500', 'RRULE:FREQ=DAILY;UNTIL=20270331T000000Z', 'END:VEVENT',
      'BEGIN:VEVENT', 'SUMMARY:День рождения', 'DTSTART;VALUE=DATE:20270505', 'DTEND;VALUE=DATE:20270506', 'END:VEVENT',
      'BEGIN:VEVENT', 'SUMMARY:Прошлый год', 'DTSTART:20260505T100000', 'DTEND:20260505T110000', 'END:VEVENT', 'END:VCALENDAR',
    ].join('\r\n');
    let n = 0;
    const { events, skipped } = fromICS(text, 'Asia/Tashkent', () => `i${++n}`);
    expect(skipped).toBe(2);
    expect(events[0]).toMatchObject({ title: 'Созвон с очень длинным названием', date: '2027-03-10', start: '09:00', end: '10:00' });
    expect(events[1]).toMatchObject({ title: 'Зарядка', start: '06:30', repeat: { weekdays: [0, 1, 2, 3, 4, 5, 6], from: '2027-03-01', until: '2027-03-31' } });
  });
});

describe('manual changes are never recalculated', () => {
  it('keeps moved, cancelled, timed and hand-made tasks through every replanning', () => {
    const base = dataWith([goal({ weekdays: [0, 1, 2, 3, 4], minutesPerSession: 60 })]);
    const planned = planYear(base, '2026-12-25').tasks;
    const moved = { ...planned[1]!, date: '2027-01-09', status: 'moved' as const, locked: true };
    const cancelled = { ...planned[2]!, status: 'skipped' as const, locked: true };
    const timed = { ...planned[3]!, time: '19:30', locked: true };
    const own = task({ id: 'own', title: 'Своё дело', date: '2027-01-12', minutes: 90 });
    const tasks = [planned[0]!, moved, cancelled, timed, own, ...planned.slice(4)];
    // Everything that can trigger a replan at once: a new all-week event, a holiday, tighter limits.
    const changed: AppData = {
      ...base,
      tasks,
      events: [event({ start: '08:00', end: '20:30' })],
      holidays: [{ id: 'h', title: 'Каникулы', from: '2027-01-11', to: '2027-01-17' }],
      settings: { ...base.settings, dailyLimitMinutes: 60, weeklyLimitMinutes: 120 },
    };
    const next = new Map(planYear(changed, '2027-01-01').tasks.map((t) => [t.id, t]));
    for (const kept of [moved, cancelled, timed, own]) expect(next.get(kept.id)).toEqual(kept);
  });
});
