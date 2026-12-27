import { afterEach, describe, expect, it } from 'vitest';
import { daysBefore, weekDays, weekdayOrder } from './dates';
import { DEFAULT_SETTINGS } from './defaults';
import { fromICS, toICS } from './ics';
import { remindersOn, dueReminders } from './reminders';
import { dataWith, event, task } from './testkit';
import { clock, setClockFormat } from './time';
import { sanitize } from '../storage/storage';

afterEach(() => setClockFormat('24', 'ru'));

describe('the first day of the week', () => {
  it('starts weeks on Monday by default and on Sunday when chosen', () => {
    // 6 January 2027 is a Wednesday.
    expect(weekDays('2027-01-06')).toEqual(['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-09', '2027-01-10']);
    expect(weekDays('2027-01-06', 'sunday')).toEqual(['2027-01-03', '2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-09']);
    expect(weekDays('2027-01-03', 'sunday')[0]).toBe('2027-01-03');
    expect(weekdayOrder('monday')).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(weekdayOrder('sunday')).toEqual([6, 0, 1, 2, 3, 4, 5]);
    // 1 January 2027 is a Friday: four empty cells before it from Monday, five from Sunday.
    expect(daysBefore('2027-01-01', 'monday')).toBe(4);
    expect(daysBefore('2027-01-01', 'sunday')).toBe(5);
  });
});

describe('the clock format', () => {
  it('shows 24 hours by default and 12 hours when chosen; stored times stay HH:MM', () => {
    expect(clock('14:30')).toBe('14:30');
    expect(clock(9 * 60 + 5)).toBe('09:05');
    setClockFormat('12', 'en');
    expect(clock('14:30')).toBe('2:30 PM');
    expect(clock('00:15')).toBe('12:15 AM');
    expect(clock(9 * 60 + 5)).toBe('9:05 AM');
    expect(clock('not a time')).toBe('not a time');
  });

  it('keeps Monday and 24 hours for data written before version 18, and refuses unknown values', () => {
    const data = dataWith([]);
    const old = JSON.parse(JSON.stringify({ ...data, version: 17 })) as Record<string, unknown>;
    const settings = old.settings as Record<string, unknown>;
    delete settings.weekStart;
    delete settings.timeFormat;
    const upgraded = sanitize(old);
    expect(upgraded.version).toBe(18);
    expect(upgraded.settings).toMatchObject({ weekStart: 'monday', timeFormat: '24', timeZone: 'Asia/Tashkent' });
    expect(sanitize({ ...data, settings: { ...data.settings, weekStart: 'sunday', timeFormat: '12' } }).settings).toMatchObject({ weekStart: 'sunday', timeFormat: '12' });
    expect(sanitize({ ...data, settings: { ...data.settings, weekStart: 'friday', timeFormat: '36' } }).settings).toMatchObject({ weekStart: 'monday', timeFormat: '24' });
    expect(upgraded.settings.notify).toMatchObject({ reviews: false, deadlines: false });
  });
});

describe('reminders about deadlines and reviews', () => {
  const notify = { ...DEFAULT_SETTINGS.notify };
  it('are off by default', () => {
    const data = dataWith([]);
    const due = task({ id: 'x', title: 'Подать документы', date: '2027-01-10', deadline: '2027-01-10' });
    expect(remindersOn(data, '2027-01-10', [due], (t) => t.title, notify).filter((r) => r.kind === 'deadline' || r.kind === 'review')).toEqual([]);
  });

  it('note a deadline on the morning of its day and a review on the last evening of the week and the month', () => {
    const data = dataWith([]);
    const on = { ...notify, deadlines: true, reviews: true };
    const due = task({ id: 'x', title: 'Подать документы', date: '2027-01-31', deadline: '2027-01-31' });
    const done = task({ id: 'y', title: 'Готово', date: '2027-01-31', deadline: '2027-01-31', status: 'done' });
    // 31 January 2027 is a Sunday and the last day of the month.
    const list = remindersOn(data, '2027-01-31', [due, done], (t) => t.title, on);
    expect(list.filter((r) => r.kind === 'deadline').map((r) => [r.title, r.at])).toEqual([['Подать документы', 9 * 60]]);
    expect(list.filter((r) => r.kind === 'review').map((r) => r.title)).toEqual(['week', 'month']);
    expect(remindersOn(data, '2027-01-30', [], (t) => t.title, on).filter((r) => r.kind === 'review')).toEqual([]);
    // Quiet hours hold back these notes too.
    const quiet = { ...on, quietFrom: '19:00', quietTo: '23:00' };
    expect(dueReminders(remindersOn(data, '2027-01-31', [], (t) => t.title, quiet), 20 * 60, new Set(), quiet)).toEqual([]);
  });
});

describe('the calendar file carries reminders as alarms', () => {
  it('writes a display alarm for an event with a reminder and reads it back', () => {
    const data = { events: [event({ id: 'e1', title: 'Тренировка', start: '18:00', end: '19:30', remindMinutes: 30 }), event({ id: 'e2', title: 'Школа' })], holidays: [] };
    const text = toICS(data, 'Asia/Tashkent', new Date('2026-12-25T00:00:00Z'));
    expect(text).toContain('BEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:Тренировка\r\nTRIGGER:-PT30M\r\nEND:VALARM');
    expect(text.match(/BEGIN:VALARM/g)).toHaveLength(1);
    let n = 0;
    const back = fromICS(text, 'Asia/Tashkent', () => `n${n++}`);
    expect(back.events.map((e) => [e.title, e.remindMinutes])).toEqual([['Тренировка', 30], ['Школа', null]]);
    expect(fromICS(text.replace('-PT30M', '-PT1H'), 'Asia/Tashkent', () => 'z').events[0]!.remindMinutes).toBe(60);
  });
});
