/** Calendar date in the form YYYY-MM-DD. Dates are never stored with a time zone. */
export type ISODate = string;

/** Day of week, Monday first: 0 = Monday … 6 = Sunday. */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type Slot = 'morning' | 'day' | 'evening';
export type Priority = 1 | 2 | 3;
export type TaskStatus = 'planned' | 'done' | 'skipped';
export type Locale = 'ru' | 'en';
export type ThemeMode = 'system' | 'light' | 'dark';
export type Accent = 'ultramarine' | 'emerald' | 'plum' | 'amber' | 'rose' | 'graphite';
export type Density = 'comfortable' | 'compact';
export type TextSize = 'small' | 'medium' | 'large';

export type GoalCategory = 'education' | 'university' | 'programming' | 'sport' | 'spiritual' | 'health' | 'personal';

/** A fixed weekly commitment with clock times, such as school, work, commuting or training. */
export interface Commitment {
  id: string;
  title: string;
  weekdays: Weekday[];
  /** HH:MM, 24-hour clock. */
  start: string;
  end: string;
}

/**
 * Personal profile, filled in on the device during onboarding.
 * It never ships with the app: the repository holds no personal values.
 */
export interface Profile {
  wakeTime: string;
  sleepTargetHours: number;
  commitments: Commitment[];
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
  /** Days of the week kept free from generated sessions. */
  restWeekdays: Weekday[];
  /** Minutes of each day kept free of goal sessions: meals, family, rest. */
  reserveMinutes: number;
  /** IANA time zone that decides which day is "today". */
  timeZone: string;
  reduceMotion: boolean;
}

export interface AppData {
  version: 2;
  /** null until the person fills the profile in; skipping onboarding leaves it null. */
  profile: Profile | null;
  onboarded: boolean;
  goals: Goal[];
  tasks: Task[];
  unplaced: Unplaced[];
  settings: Settings;
}
