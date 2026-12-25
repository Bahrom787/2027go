import { habitMinutesOn } from './habits';
import { weekdayOf } from './dates';
import { DEFAULT_ROUTINE } from './defaults';
import { eventsOn } from './events';
import { countsInPlan } from './tasks';
import { DAY_MINUTES, fromMinutes, toMinutes } from './time';
import type { AppData, DayMode, ISODate, ScheduleEvent, Slot, Task } from './types';

export type DayData = Pick<AppData, 'profile' | 'events' | 'holidays' | 'dayModes' | 'settings'> & { life?: Pick<AppData['life'], 'habits'> };

export interface Routine {
  /** Wake-up, minutes from midnight. */
  wake: number;
  /** Latest moment to fall asleep and still reach the sleep target before the next wake-up. */
  bed: number;
  /** Everything must be over by this moment: bedtime minus the time to get ready for bed. */
  close: number;
  targetMinutes: number;
}

export function routineOf(data: Pick<AppData, 'profile'>): Routine {
  const profile = data.profile ?? DEFAULT_ROUTINE;
  const wake = toMinutes(profile.wakeTime);
  const targetMinutes = Math.round(profile.sleepTargetHours * 60);
  const bed = wake + DAY_MINUTES - targetMinutes;
  return { wake, bed, close: bed - profile.windDownMinutes, targetMinutes };
}

export interface Block {
  event: ScheduleEvent;
  start: number;
  end: number;
}

/** Events of a day as minute spans, earliest first. */
export function blocksOn(data: DayData, date: ISODate): Block[] {
  return eventsOn(data, date).map((event) => ({ event, start: toMinutes(event.start), end: toMinutes(event.end) }));
}

/** Free spans of the waking day (wake-up to the close of the day) between events. */
export function gapsOn(data: DayData, date: ISODate): [number, number][] {
  const { wake, close } = routineOf(data);
  const gaps: [number, number][] = [];
  let cursor = wake;
  for (const block of blocksOn(data, date)) {
    if (block.start > cursor) gaps.push([cursor, Math.min(block.start, close)]);
    cursor = Math.max(cursor, block.end);
    if (cursor >= close) break;
  }
  if (cursor < close) gaps.push([cursor, close]);
  return gaps.filter(([start, end]) => end > start);
}

/** Waking minutes of a day not taken by events. Sleep and wind-down are never counted as free. */
export function freeOn(data: DayData, date: ISODate): number {
  return gapsOn(data, date).reduce((sum, [start, end]) => sum + end - start, 0);
}

export function modeOn(data: Pick<AppData, 'dayModes'>, date: ISODate): DayMode {
  return data.dayModes[date] ?? 'normal';
}

const MODE_SHARE: Record<DayMode, number> = { normal: 1, low: 0.5, recovery: 0 };

/**
 * Minutes of tasks a day can take: what is left of the waking day after events and the reserve
 * for meals, family and the unexpected, never above the daily limit, and reduced by the day's mode.
 */
export function capacityOn(data: DayData, date: ISODate): number {
  // Habits the person gave a length to take their time first, so tasks are never planned on top of them.
  const habits = data.life ? habitMinutesOn(data.life, date) : 0;
  const room = Math.min(data.settings.dailyLimitMinutes, freeOn(data, date) - data.settings.reserveMinutes) - habits;
  return Math.max(0, Math.floor((room * MODE_SHARE[modeOn(data, date)]) / 5) * 5);
}

export interface SleepConflict {
  date: ISODate;
  /** When the last event of the day ends. */
  lastEnd: string;
  /** Minutes from that moment until the next wake-up, before any time to wind down. */
  availableMinutes: number;
  targetMinutes: number;
}

/** Reports a day whose last event ends too late to reach the sleep target before the next wake-up. */
export function sleepConflictOn(data: DayData, date: ISODate): SleepConflict | null {
  const { wake, close, targetMinutes } = routineOf(data);
  const ends = blocksOn(data, date).map((b) => b.end).filter((end) => end > wake);
  if (ends.length === 0) return null;
  const last = Math.max(...ends);
  if (last <= close) return null;
  return { date, lastEnd: fromMinutes(last), availableMinutes: wake + DAY_MINUTES - last, targetMinutes };
}

export interface Placed {
  task: Task;
  start: number;
  end: number;
  /** True when a time set by the person collides with an event. */
  clash: boolean;
}

const SLOT_START: Record<Slot, number> = { morning: 0, day: 12 * 60, evening: 17 * 60 };
const SLOT_ORDER: Record<Slot, number> = { morning: 0, day: 1, evening: 2 };

/**
 * Hour-by-hour layout of a day: events keep their times, tasks take free gaps.
 * A task with its own time stays there; the others go to the first gap of their part of the day
 * that is long enough. Tasks that fit nowhere are returned separately, never squeezed into sleep.
 */
export function layoutDay(data: DayData, date: ISODate, tasks: Task[]): { blocks: Block[]; placed: Placed[]; unplaced: Task[] } {
  const blocks = blocksOn(data, date);
  let gaps = gapsOn(data, date);
  const take = (start: number, end: number) => {
    gaps = gaps.flatMap(([a, b]): [number, number][] => {
      if (end <= a || start >= b) return [[a, b]];
      const rest: [number, number][] = [];
      if (start > a) rest.push([a, start]);
      if (end < b) rest.push([end, b]);
      return rest;
    });
  };
  const active = tasks
    .filter(countsInPlan)
    .sort((a, b) => Number(b.time !== null) - Number(a.time !== null) || SLOT_ORDER[a.slot] - SLOT_ORDER[b.slot] || a.id.localeCompare(b.id));
  const placed: Placed[] = [];
  const unplaced: Task[] = [];
  for (const task of active) {
    if (task.time !== null) {
      const start = toMinutes(task.time);
      const end = start + task.minutes;
      placed.push({ task, start, end, clash: blocks.some((b) => start < b.end && end > b.start) });
      take(start, end);
      continue;
    }
    const startIn = (from: number) => {
      for (const [a, b] of gaps) {
        const start = Math.max(a, from);
        if (start + task.minutes <= b) return start;
      }
      return null;
    };
    const start = startIn(SLOT_START[task.slot]) ?? startIn(0);
    if (start === null) unplaced.push(task);
    else {
      placed.push({ task, start, end: start + task.minutes, clash: false });
      take(start, start + task.minutes);
    }
  }
  placed.sort((a, b) => a.start - b.start);
  return { blocks, placed, unplaced };
}

/** Rest days set in settings take no generated sessions. */
export function isRestDay(data: Pick<AppData, 'settings'>, date: ISODate): boolean {
  return data.settings.restWeekdays.includes(weekdayOf(date));
}
