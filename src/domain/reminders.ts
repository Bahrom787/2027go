import { addDays, daysInMonth, monthOf, weekdayOf } from './dates';
import { blocksOn, layoutDay, routineOf, type DayData } from './day';
import { habitsOn } from './habits';
import { isOpen } from './tasks';
import { toMinutes } from './time';
import { PRAYERS } from './prayer';
import { prayerTimesOn } from './spirit';
import type { ISODate, Life, NotifySettings, Spirit, Task, Study } from './types';

export interface Reminder {
  /** Unique per day, so a reminder is shown once. */
  key: string;
  kind: 'task' | 'event' | 'windDown' | 'habit' | 'prayer' | 'deadline' | 'review' | 'exam' | 'examTomorrow';
  title: string;
  /** Minute of the day the reminder is due. */
  at: number;
  /** Minute of the day the thing itself starts. */
  start: number;
}

/** Whether a minute of the day falls into the quiet hours; the span may cross midnight. */
export function inQuietHours(minute: number, from: string, to: string): boolean {
  const a = toMinutes(from);
  const b = toMinutes(to);
  if (a === b) return false;
  return a < b ? minute >= a && minute < b : minute >= a || minute < b;
}

/** Every reminder of a day, earliest first. Titles of tasks come from `titleOf`. */
export function remindersOn(data: DayData & { life?: Life; spirit?: Spirit; study?: Pick<Study, 'exams'> }, date: ISODate, tasks: Task[], titleOf: (task: Task) => string, notify: NotifySettings): Reminder[] {
  const list: Reminder[] = [];
  // Prayer reminders are the person's own choice: off until switched on, and each prayer can be left out.
  if (data.spirit?.remind.on && data.spirit.place && !data.settings.hiddenSections.includes('life.spirit')) {
    const times = prayerTimesOn(data.spirit, date, data.settings.timeZone);
    for (const prayer of PRAYERS) {
      const at = times[prayer];
      if (at !== null && data.spirit.remind.prayers[prayer]) list.push({ key: `${date}|p|${prayer}`, kind: 'prayer', title: prayer, at: at - data.spirit.remind.before, start: at });
    }
  }
  // A habit reminds at its own time, once, and only while it is still open for the day.
  if (notify.tasks && data.life) {
    for (const { habit, done } of habitsOn(data.life, date)) {
      if (habit.remind && habit.time && !done) list.push({ key: `${date}|h|${habit.id}`, kind: 'habit', title: habit.title, at: toMinutes(habit.time), start: toMinutes(habit.time) });
    }
  }
  if (notify.events) {
    for (const block of blocksOn(data, date)) {
      const before = block.event.remindMinutes;
      if (before !== null) list.push({ key: `${date}|e|${block.event.id}`, kind: 'event', title: block.event.title, at: block.start - before, start: block.start });
    }
  }
  if (notify.tasks) {
    for (const placed of layoutDay(data, date, tasks).placed) {
      const before = placed.task.remindMinutes;
      if (before !== null && isOpen(placed.task)) list.push({ key: `${date}|t|${placed.task.id}`, kind: 'task', title: titleOf(placed.task), at: placed.start - before, start: placed.start });
    }
  }
  if (notify.windDown && data.profile && data.profile.windDownMinutes > 0) {
    const { close } = routineOf(data);
    list.push({ key: `${date}|w`, kind: 'windDown', title: '', at: close, start: close });
  }
  // Deadlines (exam days and admission deadlines become tasks with a deadline): one quiet note on the morning of
  // the day, an hour after waking (or at nine without a profile).
  if (notify.deadlines) {
    const morning = data.profile ? (routineOf(data).wake + 60) % 1440 : 9 * 60;
    for (const task of tasks) {
      if (task.deadline === date && isOpen(task)) list.push({ key: `${date}|d|${task.id}`, kind: 'deadline', title: titleOf(task), at: morning, start: morning });
    }
    // Exams: on the morning of the day, and on the morning of the day before.
    for (const exam of data.study?.exams ?? []) {
      if (exam.date === date) list.push({ key: `${date}|x|${exam.id}`, kind: 'exam', title: exam.time ? `${exam.title}, ${exam.time}` : exam.title, at: morning, start: morning });
      if (exam.date === addDays(date, 1)) list.push({ key: `${date}|xt|${exam.id}`, kind: 'examTomorrow', title: exam.title, at: morning, start: morning });
    }
  }
  // A review can be written on the last evening of the week (Monday weeks) and of the month: a note, never a demand.
  if (notify.reviews) {
    const evening = data.profile ? Math.max(0, routineOf(data).close - 60) : 20 * 60;
    if (weekdayOf(date) === 6) list.push({ key: `${date}|rw`, kind: 'review', title: 'week', at: evening, start: evening });
    if (Number(date.slice(8)) === daysInMonth(monthOf(date))) list.push({ key: `${date}|rm`, kind: 'review', title: 'month', at: evening, start: evening });
  }
  return list.sort((a, b) => a.at - b.at);
}

/** A reminder is shown for this many minutes after its moment, so a briefly closed app does not miss it. */
export const GRACE_MINUTES = 10;

/** Reminders to show now: due, not shown yet, and outside the quiet hours. The wind-down one ignores quiet hours. */
export function dueReminders(list: Reminder[], nowMinute: number, shown: ReadonlySet<string>, notify: NotifySettings): Reminder[] {
  return list.filter(
    (r) =>
      r.at <= nowMinute &&
      nowMinute - r.at < GRACE_MINUTES &&
      !shown.has(r.key) &&
      (r.kind === 'windDown' || !inQuietHours(nowMinute, notify.quietFrom, notify.quietTo)),
  );
}
