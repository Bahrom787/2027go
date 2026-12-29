import { addDays, clampToYear, isInYear, isValidISO, toISO, weekdayOf, YEAR_END, YEAR_START } from './dates';
import { isHoliday, occursOn } from './events';
import { isTime, toMinutes } from './time';
import type { AppData, EventCategory, ISODate, ScheduleEvent, Weekday } from './types';

const DAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'] as const;
const stamp = (date: ISODate, time: string) => `${date.replaceAll('-', '')}T${time.replace(':', '')}00`;
const esc = (text: string) => text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
const unesc = (text: string) => text.replace(/\\n/gi, '\n').replace(/\\([;,\\])/g, '$1');

/** The first date on or after `from` that the event takes place on, ignoring holidays and cancellations. */
function firstDate(event: ScheduleEvent): ISODate | null {
  const r = event.repeat;
  if (!r) return event.date;
  const bare = { ...event, repeat: { ...r, period: 'always' as const, skip: [] } };
  for (let d = r.from; d <= r.until; d = addDays(d, 1)) if (occursOn(bare, d, false)) return d;
  return null;
}

/**
 * Events as an iCalendar file. Study-week and holiday rules, and cancelled days, are written as exceptions.
 * Exam dates, when given, come along: a whole day, or a start time when known, with a reminder the day before.
 */
export function toICS(data: Pick<AppData, 'events' | 'holidays'> & { study?: Pick<AppData['study'], 'exams'> }, timeZone: string, now: Date = new Date()): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//2027go//2027//RU', 'CALSCALE:GREGORIAN'];
  const made = `${now.toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`;
  for (const event of data.events) {
    const first = firstDate(event);
    if (!first) continue;
    lines.push('BEGIN:VEVENT', `UID:${event.id}@2027go`, `DTSTAMP:${made}`, `SUMMARY:${esc(event.title)}`, `CATEGORIES:${event.category}`);
    lines.push(`DTSTART;TZID=${timeZone}:${stamp(first, event.start)}`, `DTEND;TZID=${timeZone}:${stamp(first, event.end)}`);
    const r = event.repeat;
    if (r) {
      lines.push(`RRULE:FREQ=WEEKLY;INTERVAL=${r.everyWeeks};BYDAY=${r.weekdays.map((d) => DAYS[d]).join(',')};UNTIL=${r.until.replaceAll('-', '')}T235959`);
      const bare = { ...event, repeat: { ...r, period: 'always' as const, skip: [] } };
      const off: ISODate[] = [];
      for (let d = first; d <= r.until; d = addDays(d, 1)) {
        if (occursOn(bare, d, false) && !occursOn(event, d, isHoliday(data.holidays, d))) off.push(d);
      }
      if (off.length > 0) lines.push(`EXDATE;TZID=${timeZone}:${off.map((d) => stamp(d, event.start)).join(',')}`);
    }
    // The reminder travels as an alarm, so the device's own calendar reminds even when this app is closed.
    if (event.remindMinutes !== null) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(event.title)}`, `TRIGGER:-PT${event.remindMinutes}M`, 'END:VALARM');
    lines.push('END:VEVENT');
  }
  for (const exam of data.study?.exams ?? []) {
    const day = exam.date.replaceAll('-', '');
    lines.push('BEGIN:VEVENT', `UID:exam-${exam.id}@2027go`, `DTSTAMP:${made}`, `SUMMARY:${esc(exam.title)}`);
    if (exam.time) lines.push(`DTSTART;TZID=${timeZone}:${stamp(exam.date, exam.time)}`);
    else lines.push(`DTSTART;VALUE=DATE:${day}`, `DTEND;VALUE=DATE:${addDays(exam.date, 1).replaceAll('-', '')}`);
    if (exam.place) lines.push(`LOCATION:${esc(exam.place)}`);
    lines.push('CATEGORIES:EXAM', 'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(exam.title)}`, 'TRIGGER:-P1D', 'END:VALARM', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}

/** Reads a DTSTART/DTEND value into a local date and time. UTC values are shifted into `timeZone`. */
function readStamp(value: string, timeZone: string): { date: ISODate; time: string } | null {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/.exec(value.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi, , utc] = m;
  if (!utc) return { date: `${y}-${mo}-${d}`, time: `${h}:${mi}` };
  const at = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi)));
  const parts = new Intl.DateTimeFormat('en', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return { date: toISO(Number(get('year')), Number(get('month')), Number(get('day'))), time: `${get('hour')}:${get('minute')}` };
}

const CATEGORIES: readonly EventCategory[] = ['study', 'commute', 'sport', 'family', 'home', 'meal', 'rest', 'spiritual', 'admission', 'personal'];

/** A display alarm before the start, `-PT15M` or `-PT1H`, as minutes; anything else is not kept. */
function alarmMinutes(trigger: string | undefined): number | null {
  const m = /^-PT(?:(\d+)H)?(?:(\d+)M)?$/.exec((trigger ?? '').trim());
  if (!m || (m[1] === undefined && m[2] === undefined)) return null;
  const minutes = Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0);
  return minutes <= 1440 ? minutes : null;
}

export interface IcsImport {
  events: ScheduleEvent[];
  /** Entries left out: all-day, outside 2027, crossing midnight or with a rule this app cannot keep. */
  skipped: number;
}

/**
 * Reads events from an iCalendar file. Weekly and daily repetition is kept; an entry with another
 * kind of rule is taken as a single event on its first date and counted in `skipped` if it cannot be placed.
 */
export function fromICS(text: string, timeZone: string, newId: () => string, now: Date = new Date()): IcsImport {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const events: ScheduleEvent[] = [];
  let skipped = 0;
  let current: Record<string, string> | null = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') current = {};
    else if (line === 'END:VEVENT' && current) {
      const start = current.DTSTART ? readStamp(current.DTSTART, timeZone) : null;
      const end = current.DTEND ? readStamp(current.DTEND, timeZone) : null;
      const title = unesc(current.SUMMARY ?? '').trim();
      const ok = start && end && title && start.date === end.date && isTime(start.time) && isTime(end.time) && toMinutes(end.time) > toMinutes(start.time) && isValidISO(start.date);
      if (!ok) skipped++;
      else {
        const rule = Object.fromEntries((current.RRULE ?? '').split(';').filter(Boolean).map((part) => part.split('=') as [string, string]));
        const untilRaw = /^(\d{4})(\d{2})(\d{2})/.exec(rule.UNTIL ?? '');
        const until = untilRaw ? `${untilRaw[1]}-${untilRaw[2]}-${untilRaw[3]}` : YEAR_END;
        const repeating = rule.FREQ === 'WEEKLY' || rule.FREQ === 'DAILY';
        const base = {
          id: newId(), title, category: CATEGORIES.includes(current.CATEGORIES as EventCategory) ? (current.CATEGORIES as EventCategory) : ('personal' as const),
          start: start.time, end: end.time, remindMinutes: alarmMinutes(current.TRIGGER), createdAt: now.toISOString(), updatedAt: now.toISOString(),
        };
        if (repeating && until >= YEAR_START && start.date <= YEAR_END) {
          const weekdays: Weekday[] =
            rule.FREQ === 'DAILY'
              ? [0, 1, 2, 3, 4, 5, 6]
              : rule.BYDAY
                ? (rule.BYDAY.split(',').map((d) => DAYS.indexOf(d.slice(-2) as (typeof DAYS)[number])).filter((d) => d >= 0) as Weekday[])
                : [weekdayOf(start.date)];
          events.push({
            ...base, date: null,
            repeat: { weekdays: [...new Set(weekdays)].sort(), everyWeeks: Math.min(8, Math.max(1, Number(rule.INTERVAL) || 1)), from: clampToYear(start.date), until: clampToYear(until), period: 'always', skip: [] },
          });
        } else if (isInYear(start.date)) events.push({ ...base, date: start.date, repeat: null });
        else skipped++;
      }
      current = null;
    } else if (current) {
      const colon = line.indexOf(':');
      if (colon > 0) {
        const name = line.slice(0, colon).split(';')[0]!.toUpperCase();
        // An all-day entry (VALUE=DATE) has no clock time and is left out by readStamp.
        current[name] = line.slice(colon + 1);
      }
    }
  }
  return { events, skipped };
}
