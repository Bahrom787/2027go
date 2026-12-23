import { diffDays, weekdayOf, weekStart } from './dates';
import { toMinutes } from './time';
import type { AppData, Holiday, ISODate, ScheduleEvent } from './types';

export function isHoliday(holidays: Holiday[], date: ISODate): boolean {
  return holidays.some((h) => date >= h.from && date <= h.to);
}

/** Whether an event takes place on a date, given whether that date is a confirmed holiday. */
export function occursOn(event: ScheduleEvent, date: ISODate, holiday: boolean): boolean {
  const r = event.repeat;
  if (!r) return event.date === date;
  if (date < r.from || date > r.until || r.skip.includes(date)) return false;
  if (!r.weekdays.includes(weekdayOf(date))) return false;
  if (r.period === 'school' && holiday) return false;
  if (r.period === 'holiday' && !holiday) return false;
  const weeks = diffDays(weekStart(r.from), weekStart(date)) / 7;
  return weeks % Math.max(1, r.everyWeeks) === 0;
}

type EventData = Pick<AppData, 'events' | 'holidays'>;

/** Events of a day, earliest first. */
export function eventsOn(data: EventData, date: ISODate): ScheduleEvent[] {
  const holiday = isHoliday(data.holidays, date);
  return data.events
    .filter((e) => occursOn(e, date, holiday))
    .sort((a, b) => toMinutes(a.start) - toMinutes(b.start) || a.title.localeCompare(b.title));
}

/** Pairs of events of a day whose times overlap. */
export function overlapsOn(data: EventData, date: ISODate): [ScheduleEvent, ScheduleEvent][] {
  const list = eventsOn(data, date);
  const pairs: [ScheduleEvent, ScheduleEvent][] = [];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i]!;
      const b = list[j]!;
      if (toMinutes(b.start) < toMinutes(a.end)) pairs.push([a, b]);
    }
  }
  return pairs;
}
