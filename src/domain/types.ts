/** Calendar date in the form YYYY-MM-DD. Dates are never stored with a time zone. */
export type ISODate = string;

/** Day of week, Monday first: 0 = Monday … 6 = Sunday. */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type Slot = 'morning' | 'day' | 'evening';
export type Priority = 1 | 2 | 3;
export type TaskStatus = 'planned' | 'in_progress' | 'done' | 'skipped';
export type Locale = 'ru' | 'en';
export type ThemeMode = 'system' | 'light' | 'dark';
export type Accent = 'ultramarine' | 'emerald' | 'plum' | 'amber' | 'rose' | 'graphite';
export type Density = 'comfortable' | 'compact';
export type TextSize = 'small' | 'medium' | 'large';

export type GoalCategory = 'education' | 'university' | 'programming' | 'sport' | 'spiritual' | 'health' | 'personal';

export type EventCategory = 'study' | 'commute' | 'sport' | 'family' | 'home' | 'meal' | 'rest' | 'spiritual' | 'admission' | 'personal';

/** Which part of the year a repeating event belongs to: study weeks, holidays or both. */
export type Period = 'always' | 'school' | 'holiday';

/** Weekly repetition of an event. */
export interface Repeat {
  weekdays: Weekday[];
  /** 1 = every week, 2 = every second week, counted from the week of `from`. */
  everyWeeks: number;
  from: ISODate;
  until: ISODate;
  period: Period;
  /** Dates on which this one occurrence is cancelled. */
  skip: ISODate[];
}

/** A fixed block of time with clock times: school, the commute, training, a family errand, a meal. */
export interface ScheduleEvent {
  id: string;
  title: string;
  category: EventCategory;
  /** HH:MM, 24-hour clock. */
  start: string;
  end: string;
  /** The day of a one-off event; null for a repeating one. */
  date: ISODate | null;
  repeat: Repeat | null;
  createdAt: string;
  updatedAt: string;
}

/** Days off confirmed by the person: school holidays, public holidays, a trip. */
export interface Holiday {
  id: string;
  title: string;
  from: ISODate;
  to: ISODate;
}

/** How much the person takes on in a day. Chosen by the person, never inferred. */
export type DayMode = 'normal' | 'low' | 'recovery';

/** One goal of a month in the year plan. */
export interface MonthItem {
  id: string;
  text: string;
  done: boolean;
}

/**
 * Personal routine, filled in on the device during onboarding.
 * It never ships with the app: the repository holds no personal values.
 */
export interface Profile {
  wakeTime: string;
  sleepTargetHours: number;
  /** Minutes before sleep kept free of everything: getting ready for bed. */
  windDownMinutes: number;
  updatedAt: string;
}

/** A year-long goal. The schedule for it is produced by the generator. */
export interface Goal {
  id: string;
  title: string;
  note: string;
  category: GoalCategory;
  /** Hue (0–359) used to mark the goal across the interface. */
  hue: number;
  /** Length of one session in minutes. */
  minutesPerSession: number;
  /** Days of the week the goal is practised on. */
  weekdays: Weekday[];
  startDate: ISODate;
  endDate: ISODate;
  /** 3 = placed first when a day is short of room. */
  priority: Priority;
  slot: Slot;
  createdAt: string;
}

/** One entry in the schedule: a generated session of a goal or a one-off task. */
export interface Task {
  id: string;
  /** null for a one-off task that belongs to no goal. */
  goalId: string | null;
  title: string;
  date: ISODate;
  minutes: number;
  slot: Slot;
  /** Start time set by the person; null lets the day layout find a free gap. */
  time: string | null;
  status: TaskStatus;
  /** Minutes actually spent; set when the task is marked done. */
  doneMinutes: number | null;
  /** 'auto' — created by the generator, 'manual' — created by the person. */
  origin: 'auto' | 'manual';
  /** A generated task the person has edited. The generator never touches it again. */
  locked: boolean;
  /** For a generated task: the date its weekly pattern asked for. */
  patternDate: ISODate | null;
}

/** A session the generator could not place without overloading a day. */
export interface Unplaced {
  goalId: string;
  date: ISODate;
  minutes: number;
  reason: 'overload' | 'rest';
}

export interface Settings {
  locale: Locale;
  theme: ThemeMode;
  accent: Accent;
  density: Density;
  textSize: TextSize;
  /** Upper bound of planned minutes per day. The generator never exceeds it. */
  dailyLimitMinutes: number;
  /** Upper bound of planned minutes per week, Monday to Sunday. */
  weeklyLimitMinutes: number;
  /** Days of the week kept free from generated sessions. */
  restWeekdays: Weekday[];
  /** Minutes of each day kept free of goal sessions: meals, family, rest. */
  reserveMinutes: number;
  /** IANA time zone that decides which day is "today". */
  timeZone: string;
  reduceMotion: boolean;
}

export interface AppData {
  version: 3;
  /** null until the person fills the profile in; skipping onboarding leaves it null. */
  profile: Profile | null;
  onboarded: boolean;
  goals: Goal[];
  events: ScheduleEvent[];
  holidays: Holiday[];
  /** Days the person marked as low-energy or recovery. Normal days are not stored. */
  dayModes: Record<ISODate, DayMode>;
  /** Goals of each month, keyed by month number 1–12. */
  monthPlans: Record<string, MonthItem[]>;
  tasks: Task[];
  unplaced: Unplaced[];
  settings: Settings;
}
