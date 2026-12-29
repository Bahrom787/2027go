/** Calendar date in the form YYYY-MM-DD. Dates are never stored with a time zone. */
export type ISODate = string;

/** Day of week, Monday first: 0 = Monday … 6 = Sunday. */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export type WeekStartDay = 'monday' | 'sunday';
export type TimeFormat = '24' | '12';

export type Slot = 'morning' | 'day' | 'evening';
export type Priority = 1 | 2 | 3;
export type TaskStatus = 'planned' | 'in_progress' | 'done' | 'moved' | 'paused' | 'skipped';
export type Locale = 'ru' | 'en';
export type ThemeMode = 'system' | 'light' | 'dark' | 'oled';
export type Accent = 'ultramarine' | 'emerald' | 'plum' | 'amber' | 'rose' | 'graphite' | 'custom';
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
  /** Minutes before the start to remind; null = no reminder. */
  remindMinutes: number | null;
  createdAt: string;
  updatedAt: string;
}

/** A named set of timed blocks that can be put on any day. */
export interface DayTemplate {
  id: string;
  title: string;
  items: { title: string; category: EventCategory; start: string; end: string }[];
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
/** A stage on the way to a goal. Its weight says how large a part of the way it is. */
export interface Milestone {
  id: string;
  title: string;
  /** A day the person hopes to reach it by; null when there is none. */
  due: ISODate | null;
  /** 1–5: a heavier stage counts for more of the way. */
  weight: number;
  done: boolean;
  doneAt: ISODate | null;
  steps: Subtask[];
}

/** A number the person follows: a score, a count, a distance. The current value is the latest entry. */
export interface Metric {
  id: string;
  name: string;
  unit: string;
  start: number;
  target: number;
  log: { date: ISODate; value: number }[];
}

/** Active goals get sessions in the schedule; paused, reached and archived ones do not. */
export type GoalState = 'active' | 'paused' | 'done' | 'archived';

export interface GoalChange {
  at: ISODate;
  kind: 'created' | 'edited' | 'paused' | 'resumed' | 'done' | 'archived' | 'restored' | 'milestone' | 'metric';
  /** What it was about: a stage, an indicator with its value; empty for changes of the goal itself. */
  text: string;
}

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
  /** Study section this goal is the preparation plan for; null for an ordinary goal. */
  section: string | null;
  createdAt: string;
  state: GoalState;
  milestones: Milestone[];
  metrics: Metric[];
  /** What happened to the goal, oldest first. */
  history: GoalChange[];
}

export interface Subtask {
  id: string;
  text: string;
  done: boolean;
}

/** A file kept with a task. The bytes live in IndexedDB under `id`; only this description is in the data. */
export interface Attachment {
  id: string;
  name: string;
  size: number;
  type: string;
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
  note: string;
  /** Importance of a task of its own; a session of a goal follows the goal's priority. */
  priority: Priority;
  tags: string[];
  subtasks: Subtask[];
  deadline: ISODate | null;
  /** Minutes before the start to remind; null = no reminder. */
  remindMinutes: number | null;
  /** True for a task without a day yet. Its `date` is ignored until a day is chosen. */
  inbox: boolean;
  archived: boolean;
  /** When the task was put in the trash; null for a live task. */
  deletedAt: string | null;
  attachments: Attachment[];
  /** Tasks created together as one repeating task share this id; null for a single task. */
  seriesId: string | null;
  /** The project of the developer centre this task belongs to; null for a task of no project. */
  projectId: string | null;
}

/** A session the generator could not place without overloading a day. */
export interface Unplaced {
  goalId: string;
  date: ISODate;
  minutes: number;
  reason: 'overload' | 'rest';
}

export type WidgetId = 'today' | 'year' | 'next' | 'notices' | 'week' | 'month' | 'deadlines' | 'study' | 'admission' | 'habits' | 'prayers' | 'review' | 'projects' | 'knowledge' | 'map' | 'thoughts' | 'mood' | 'achievements';

export interface WidgetConfig {
  id: WidgetId;
  visible: boolean;
  /** Columns the tile takes on a wide screen: 1, 2 or the full row (4). */
  size: 1 | 2 | 4;
}

/** Silent reminders. They can only be shown while the app is open. */
export interface NotifySettings {
  tasks: boolean;
  events: boolean;
  windDown: boolean;
  /** A gentle note on the last evening of the week and of the month that a review can be written. Off by default. */
  reviews: boolean;
  /** On the morning of a day with a deadline or an exam, a note about it. Off by default. */
  deadlines: boolean;
  /** Also show a system notification (always silent) when the browser allows it. */
  system: boolean;
  /** No reminders between these times. */
  quietFrom: string;
  quietTo: string;
}

/** Sections of the menu, in the person's order. */
export type NavView = 'home' | 'calendar' | 'tasks' | 'goals' | 'study' | 'life' | 'dev' | 'kb' | 'tools' | 'settings';

/** A layout of the home screen the person saved under a name. */
export interface SavedLayout {
  id: string;
  name: string;
  widgets: WidgetConfig[];
}

/** Stage 10: how the app looks. Every value has a safe default; nothing here changes records. */
export interface Look {
  /** Tint of backgrounds and panels. `custom` takes `tintHue`. */
  scheme: 'neutral' | 'cool' | 'warm' | 'forest' | 'custom';
  tintHue: number;
  /** Hue of the custom accent (accent `custom`). Lightness and chroma stay fixed so text keeps its contrast. */
  accentHue: number;
  background: 'plain' | 'soft' | 'organic';
  /** 0–80: how much of the background shows through panels. 0 is solid. */
  glass: number;
  /** 0–24 px of blur behind see-through panels. */
  blur: number;
  /** 50–150 % of the standard rounding. */
  radius: number;
  font: 'onest' | 'system' | 'serif' | 'rounded';
  heading: 'unbounded' | 'onest' | 'system' | 'serif';
  /** No blur, no gradients, no animations: for a slow device or a calm screen. */
  light: boolean;
  /** On a wide screen the menu can show icons only. */
  sidebar: 'full' | 'compact';
  /** Order of the sections in the menu. */
  navOrder: NavView[];
  /** The four sections a phone shows in its bottom bar; the rest go under "More". */
  primary: NavView[];
  layouts: SavedLayout[];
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
  /** Sections and tabs the person chose not to see, by id: a view (`tasks`) or a tab (`life.sleep`). */
  hiddenSections: string[];
  /** Minutes of each day kept free of goal sessions: meals, family, rest. */
  reserveMinutes: number;
  /** IANA time zone that decides which day is "today". */
  timeZone: string;
  /** The first day of the week in calendars and week lists. Weekly limits and weekly reviews keep Monday weeks. */
  weekStart: WeekStartDay;
  /** How clock times are shown: 24-hour or 12-hour. Stored times are always HH:MM. */
  timeFormat: TimeFormat;
  reduceMotion: boolean;
  look: Look;
  widgets: WidgetConfig[];
  /** Blocks of the analytics page, in the person's order. */
  analytics: AnalyticsWidget[];
  notify: NotifySettings;
}

export type TopicStatus = 'new' | 'learning' | 'mastered';

/** A school subject added by the person. SAT and IELTS sections are built in. */
export interface StudySubject {
  id: string;
  title: string;
}

export interface Topic {
  id: string;
  /** A built-in section id or the id of a school subject. */
  section: string;
  title: string;
  status: TopicStatus;
  /** The person's own summary of the topic. */
  note: string;
  /** The topic this one is a part of; null for a topic of the top level. Subtopics have no subtopics. */
  parent: string | null;
}

/** A practice assignment on a topic. Without a result it is still to be done. */
export interface Practice {
  id: string;
  section: string;
  topicId: string | null;
  title: string;
  /** The day it was set or, once there is a result, the day it was done. */
  date: ISODate;
  /** Correct answers and the number of questions; both null until the assignment is done. */
  correct: number | null;
  total: number | null;
  note: string;
}

/** An entry of the editable list of school subjects to pick from. */
export interface CatalogSubject {
  id: string;
  title: string;
  topics: string[];
}

/** Fields of anything that comes back for review at growing intervals. */
export interface Repeating {
  /** Step on the interval ladder. */
  box: number;
  due: ISODate;
}

/** An entry of the personal mistake log. */
export interface Mistake extends Repeating {
  id: string;
  section: string;
  topicId: string | null;
  what: string;
  why: string;
  fix: string;
  createdAt: ISODate;
  resolved: boolean;
}

export interface StudyCard extends Repeating {
  id: string;
  section: string;
  front: string;
  back: string;
}

/** A practice test result. `exam` is 'sat', 'ielts' or a school subject id. */
export interface MockResult {
  id: string;
  exam: string;
  date: ISODate;
  /** Scores by part: math and rw for SAT; listening, reading, writing, speaking for IELTS; score for a subject. */
  scores: Record<string, number>;
  /** Highest possible score for a school test; null where the scale is fixed. */
  max: number | null;
  note: string;
}

export interface Essay {
  id: string;
  date: ISODate;
  prompt: string;
  text: string;
  /** The person's own marks by the four IELTS Writing criteria; null where not marked. */
  scores: { task: number | null; coherence: number | null; lexical: number | null; grammar: number | null };
  review: string;
}

export interface Material {
  id: string;
  section: string;
  title: string;
  url: string;
  note: string;
}

export interface Study {
  subjects: StudySubject[];
  topics: Topic[];
  mistakes: Mistake[];
  cards: StudyCard[];
  results: MockResult[];
  essays: Essay[];
  materials: Material[];
  practice: Practice[];
  /** Dates of exams: SAT, IELTS, school and admission exams. Shown in the calendar. */
  exams: Exam[];
  /** The person's own list of school subjects; null while the built-in list is in use. */
  catalog: CatalogSubject[] | null;
}

export type ExamKind = 'sat' | 'ielts' | 'school' | 'admission' | 'other';

/** The date of an exam, provisional until the person confirms it (a registration or an official schedule). */
export interface Exam {
  id: string;
  title: string;
  kind: ExamKind;
  date: ISODate;
  /** Start time HH:MM, or null when not known yet. */
  time: string | null;
  place: string;
  confirmed: boolean;
  note: string;
}

/** Whether a fact was found in an official source for the stated year of admission. */
export type Verified = 'confirmed' | 'unconfirmed';

/** What every requirement, deadline or scholarship carries: where it comes from and how far it can be relied on. */
export interface Sourced {
  /** Web address of the official source; empty when there is none yet. */
  source: string;
  /** The day the source was last read; null when it never was. */
  checked: ISODate | null;
  /** Year of admission the fact is about; null when the source does not say. */
  year: number | null;
  status: Verified;
}

export interface University {
  id: string;
  name: string;
  site: string;
  country: string;
  city: string;
  note: string;
}

export type ProgramField = 'cs' | 'ai' | 'se' | 'ce' | 'robotics' | 'eng' | 'other';
export type ProgramLanguage = 'zh' | 'en' | 'zh-en' | 'other';

/** A programme of study, with the facts programmes are compared by. A field left empty means "not stated". */
export interface Program extends Sourced {
  id: string;
  universityId: string;
  title: string;
  /** School, college or division that runs the programme. */
  unit: string;
  field: ProgramField;
  language: ProgramLanguage;
  years: number | null;
  tuition: string;
  hsk: string;
  english: string;
  csca: string;
  sat: string;
  deadline: string;
  note: string;
}

export type RequirementKind = 'eligibility' | 'exams' | 'english' | 'hsk' | 'csca' | 'sat' | 'tuition' | 'procedure' | 'other';

export interface Requirement extends Sourced {
  id: string;
  universityId: string;
  kind: RequirementKind;
  text: string;
}

export interface AdmissionDeadline extends Sourced {
  id: string;
  universityId: string;
  title: string;
  date: ISODate;
  note: string;
}

export interface Scholarship extends Sourced {
  id: string;
  universityId: string;
  kind: 'scholarship' | 'grant';
  title: string;
  text: string;
}

export type DocKind = 'passport' | 'diploma' | 'translation' | 'certificate' | 'letter' | 'recommendation' | 'portfolio' | 'application' | 'other';
export type ItemStatus = 'todo' | 'progress' | 'ready' | 'sent';

/** A line of the application tracker: a document to prepare or a step to take. */
export interface AdmissionItem extends Sourced {
  id: string;
  universityId: string;
  group: 'document' | 'step';
  kind: DocKind;
  title: string;
  state: ItemStatus;
  note: string;
}

/** A draft of a personal statement or another letter. */
export interface Letter {
  id: string;
  universityId: string;
  title: string;
  text: string;
  /** Length the university asks for, in words; null when it names none. */
  targetWords: number | null;
  updatedAt: ISODate;
}

export interface Admission {
  universities: University[];
  programs: Program[];
  requirements: Requirement[];
  deadlines: AdmissionDeadline[];
  scholarships: Scholarship[];
  items: AdmissionItem[];
  letters: Letter[];
}

/** How often a habit is meant to happen. */
export type HabitRhythm =
  | { kind: 'daily' }
  | { kind: 'weekdays'; weekdays: Weekday[] }
  /** A number of times a week, on any days. */
  | { kind: 'perWeek'; times: number }
  /** Every N days, counted from the habit's first day. */
  | { kind: 'interval'; every: number };

/** A step of growing into a habit: from this day on, this is what counts. */
export interface HabitStage {
  id: string;
  from: ISODate;
  text: string;
}

export interface Habit {
  id: string;
  title: string;
  note: string;
  rhythm: HabitRhythm;
  /** Time of day it is usually done at; null when any time will do. */
  time: string | null;
  /** Remind at that time. */
  remind: boolean;
  /** How long it takes, when the person says so; that time then counts in the day's load. */
  minutes: number | null;
  /** The first day of the habit. */
  from: ISODate;
  /** A pause: the habit asks for nothing from this day to `pausedUntil` (or until resumed). */
  pausedFrom: ISODate | null;
  pausedUntil: ISODate | null;
  archived: boolean;
  stages: HabitStage[];
}

export type Level = 1 | 2 | 3 | 4 | 5;

/** A private entry about how the day felt. Every field is optional and nothing is scored. */
export interface JournalEntry {
  id: string;
  date: ISODate;
  mood: Level | null;
  energy: Level | null;
  /**
   * Under the password protection the mood and energy marks are kept here, encrypted (`enc1:…`), and `mood` and
   * `energy` are null. Without the protection this is absent and the marks are the two fields above.
   */
  marks?: string;
  stress: string;
  good: string;
  gratitude: string;
  text: string;
}

/** One night, kept under the date of waking up. */
export interface SleepEntry {
  date: ISODate;
  bed: string;
  wake: string;
  quality: Level | null;
  /** Rest during the day, in minutes. */
  napMinutes: number;
  note: string;
}

export interface LifeNote {
  id: string;
  title: string;
  text: string;
  updatedAt: ISODate;
}

export interface Life {
  habits: Habit[];
  /** Days each habit was marked as done, by habit id. */
  marks: Record<string, ISODate[]>;
  journal: JournalEntry[];
  sleep: SleepEntry[];
  notes: LifeNote[];
  /** The person may switch every summary and chart of this section off. */
  showStats: boolean;
}

export type KarateStyle = 'shotokan' | 'kyokushin' | 'other';

export interface TrainingEntry {
  id: string;
  date: ISODate;
  style: KarateStyle;
  minutes: number;
  /** What the session was about. */
  focus: string;
  feeling: Level | null;
  note: string;
}

/** Something the coach advised; `done` marks it as worked through. */
export interface CoachNote {
  id: string;
  date: ISODate;
  text: string;
  done: boolean;
}

export interface Grading {
  id: string;
  date: ISODate;
  style: KarateStyle;
  /** The rank as the person's organisation names it, for example "7 кю". */
  rank: string;
  organization: string;
  result: 'planned' | 'passed' | 'later';
  note: string;
}

export interface Award {
  id: string;
  date: ISODate;
  title: string;
  event: string;
  note: string;
}

export interface Karate {
  /** Saved articles (`section/slug`) and terms (`term:id`). */
  favorites: string[];
  /** The person's own notes on articles, by article key. */
  notes: Record<string, string>;
  log: TrainingEntry[];
  advice: CoachNote[];
  gradings: Grading[];
  awards: Award[];
}

export type PrayerName = 'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';

/** A place kept for a later return: a surah and an ayah, with a note of the person's own. */
export interface QuranBookmark {
  id: string;
  sura: number;
  aya: number;
  note: string;
  createdAt: ISODate;
}

/** A text of the Quran the person brought in themselves: the Arabic text or a translation they may lawfully use. */
export interface ImportedText {
  id: string;
  kind: 'arabic' | 'translation';
  name: string;
  addedAt: ISODate;
}

/** An aim the person sets for themselves. It is theirs to call reached; nothing counts or grades it. */
export interface SpiritGoal {
  id: string;
  text: string;
  note: string;
  reached: boolean;
}

/** A book, lecture or course the person keeps to study: where it is and how far they are. */
export interface SpiritMaterial {
  id: string;
  title: string;
  kind: 'book' | 'lecture' | 'article' | 'course' | 'other';
  /** A link or a place: a shelf, a library, a teacher. */
  where: string;
  note: string;
  state: 'planned' | 'current' | 'done';
}

export interface Spirit {
  /** Where prayer times are worked out for; null until the person says. */
  place: { name: string; lat: number; lon: number } | null;
  method: 'mwl' | 'isna' | 'egypt' | 'makkah' | 'karachi' | 'custom';
  /** Angles for the method of one's own. */
  custom: { fajr: number; isha: number };
  asr: 'standard' | 'hanafi';
  /** Minutes added to each time by hand, to match the local mosque. */
  adjust: Record<PrayerName, number>;
  /** Days the calendar is shifted by, when the local board starts a month on another day. */
  hijriShift: number;
  remind: { on: boolean; before: number; prayers: Record<PrayerName, boolean> };
  /** Show prayer times in the calendar day. */
  inCalendar: boolean;
  /** Where the reading stopped. */
  last: { sura: number; aya: number; at: ISODate } | null;
  bookmarks: QuranBookmark[];
  notes: LifeNote[];
  goals: SpiritGoal[];
  materials: SpiritMaterial[];
  texts: ImportedText[];
}

/** A stage of a project: a step of its roadmap, often a version. */
export interface DevStage {
  id: string;
  title: string;
  /** The version this stage leads to, such as 0.3.0; empty when it has none. */
  version: string;
  due: ISODate | null;
  state: 'planned' | 'active' | 'done';
  doneAt: ISODate | null;
  note: string;
  steps: Subtask[];
}

/** A page of a project: documentation, an architecture note, or a dated journal entry with the time spent. */
export interface DevNote {
  id: string;
  kind: 'doc' | 'architecture' | 'journal';
  title: string;
  text: string;
  date: ISODate;
  /** Minutes of work a journal entry records; 0 for other pages. */
  minutes: number;
}

export interface DevProject {
  id: string;
  name: string;
  summary: string;
  state: 'idea' | 'active' | 'paused' | 'done' | 'archived';
  /** `owner/name` on GitHub; null for a project without a repository. */
  repo: string | null;
  goalId: string | null;
  stages: DevStage[];
  notes: DevNote[];
  /** What is ready for showing the project to others; keys are the items of the portfolio checklist. */
  portfolio: { show: boolean; pitch: string; checks: Record<string, boolean> };
  createdAt: ISODate;
}

export type SkillArea = 'frontend' | 'react' | 'backend' | 'python' | 'ai' | 'ml' | 'algorithms' | 'databases' | 'git' | 'architecture';

/** A topic on the learning map. The level is the person's own judgement; nothing grades it. */
export interface Skill {
  id: string;
  area: SkillArea;
  title: string;
  level: 'todo' | 'learning' | 'confident';
  note: string;
  /** Where to learn it: a link or a book. */
  source: string;
}

/** A grant or a programme the person looks into. Nothing here is supplied by the app: every fact is entered by the person. */
export interface Grant {
  id: string;
  name: string;
  organizer: string;
  /** The official page the facts were read on. */
  link: string;
  deadline: ISODate | null;
  /** True only when the person has checked the date on the official page. */
  deadlineConfirmed: boolean;
  checked: ISODate | null;
  state: 'research' | 'preparing' | 'submitted' | 'result' | 'dropped';
  note: string;
  documents: Subtask[];
}

export interface Dev {
  projects: DevProject[];
  skills: Skill[];
  grants: Grant[];
  /** The GitHub integration: off until the person switches it on. The access token is never kept here. */
  github: { enabled: boolean; user: string };
}

/** The person's own words about a week or a month. The numbers of a review are never stored: they are read from the data. */
export type ReviewKind = 'day' | 'week' | 'month' | 'quarter' | 'year';

/**
 * The numbers of a period as they stood on the day the review was saved. They are kept with the person's
 * words, so that a later edit of the records does not rewrite what the review said back then.
 */
export interface ReviewSnapshot {
  takenAt: ISODate;
  sessions: number;
  sessionsDone: number;
  plannedMinutes: number;
  doneMinutes: number;
  moved: number;
  released: number;
  milestones: number;
  projectMinutes: number;
  mocks: number;
  cards: number;
  notes: number;
  finished: number;
  trainings: number;
  trainingMinutes: number;
  sleepNights: number;
  /** Average minutes of sleep over the recorded nights; 0 when none was recorded. */
  sleepAverage: number;
  restDays: number;
  freeDays: number;
}

export interface Review {
  /** `d-2027-01-04` for a day, `w-2027-01-04` for the week that starts on that Monday, `m-2027-01`, `q-2027-1`, `y-2027`. */
  id: string;
  kind: ReviewKind;
  /** The first day of the period. */
  start: ISODate;
  good: string;
  hard: string;
  next: string;
  savedAt: ISODate;
  /** null for reviews saved before snapshots existed. */
  snapshot: ReviewSnapshot | null;
}

/** A block of the analytics page. The person chooses which are shown and in what order. */
export type AnalyticsWidgetId = 'calendar' | 'compare' | 'plan' | 'balance' | 'goals' | 'study' | 'projects' | 'training' | 'sleep' | 'rest';
export interface AnalyticsWidget {
  id: AnalyticsWidgetId;
  visible: boolean;
}

/** What a material of the library is: a file the person added, a saved article, or a book kept on paper. */
export type MaterialKind = 'pdf' | 'epub' | 'txt' | 'article' | 'paper';
export type MaterialState = 'planned' | 'reading' | 'paused' | 'done';

/** A book, a document or an article of the person's own library. The file itself lives beside the data, on the device. */
export interface KbMaterial {
  id: string;
  kind: MaterialKind;
  title: string;
  author: string;
  category: string;
  tags: string[];
  /** Where the material came from, in the person's own words or as an address: a shop, a library, the author's site. */
  source: string;
  note: string;
  state: MaterialState;
  /** Pages of a PDF or of a paper book, sections of a text. 0 while unknown. */
  parts: number;
  /** Where the person stopped: a page or a section, counted from 0. */
  position: number;
  /** Size of the file in bytes and its name; 0 and '' when there is no file. */
  size: number;
  fileName: string;
  /** Characters of text that could be read from the file. 0 for a scanned PDF and for a paper book. */
  chars: number;
  goalId: string | null;
  addedAt: ISODate;
  openedAt: ISODate | null;
  finishedAt: ISODate | null;
}

export interface KbBookmark {
  id: string;
  materialId: string;
  part: number;
  label: string;
  createdAt: ISODate;
}

/** Words copied from a material of the person's own, with the place they came from. */
export interface KbQuote {
  id: string;
  materialId: string | null;
  part: number | null;
  text: string;
  note: string;
  tags: string[];
  createdAt: ISODate;
}

/** A note, or a summary of a material. `[[Title]]` in the body links to the note of that title. */
export interface KbNote {
  id: string;
  kind: 'note' | 'summary';
  title: string;
  body: string;
  category: string;
  tags: string[];
  materialId: string | null;
  pinned: boolean;
  createdAt: ISODate;
  updatedAt: ISODate;
}

/** A card for spaced repetition. Only the next day and the current gap are kept: no score and no count of misses. */
export interface KbCard {
  id: string;
  front: string;
  back: string;
  deck: string;
  noteId: string | null;
  materialId: string | null;
  createdAt: ISODate;
  due: ISODate;
  /** Days between the last review and the next one; 0 for a card that was never reviewed. */
  interval: number;
  reviews: number;
  lastAt: ISODate | null;
  paused: boolean;
}

export type CardGrade = 'again' | 'hard' | 'good' | 'easy';

export interface Knowledge {
  materials: KbMaterial[];
  bookmarks: KbBookmark[];
  quotes: KbQuote[];
  notes: KbNote[];
  cards: KbCard[];
  /** How many cards were reviewed on a day; used by the weekly and monthly review. */
  reviewed: Record<ISODate, number>;
}

/** How a provider of language models is reached. All of them speak the same OpenAI-compatible protocol. */
export type AiProviderKind = 'lmstudio' | 'ollama' | 'magnitude' | 'openai' | 'openrouter' | 'custom';

/**
 * One place models are asked at. The access key is not here: it lives in this device's own records
 * and never travels in a backup file.
 */
export interface AiProvider {
  id: string;
  kind: AiProviderKind;
  name: string;
  baseUrl: string;
  /** The model's id as the provider names it; empty until one is chosen. */
  model: string;
  /** null leaves the choice to the provider. */
  temperature: number | null;
  maxTokens: number | null;
  timeoutSec: number;
  stream: boolean;
  /** For a provider outside this computer: the person agreed that what they choose to share is sent there. */
  consent: boolean;
}

export type AiMode = 'planner' | 'teacher' | 'analyst' | 'coder' | 'admission' | 'calm';

/** A part of the person's data the assistant may be shown. `wellbeing` and `notes` are private records. */
export type AiPart = 'schedule' | 'tasks' | 'goals' | 'study' | 'admission' | 'projects' | 'knowledge' | 'reviews' | 'wellbeing' | 'notes';

export interface AiStats {
  model: string;
  /** Milliseconds until the first piece of the answer, and for the whole answer. */
  ttftMs: number;
  ms: number;
  /** Tokens of the answer as the server counted them, or an estimate from its length when it did not. */
  tokens: number;
  estimated: boolean;
  /** Tokens of the answer per second of generation. */
  tps: number;
}

export type AiFailure = 'off' | 'address' | 'blocked' | 'consent' | 'network' | 'auth' | 'model' | 'limit' | 'timeout' | 'answer' | 'stopped';

export interface AiMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  /** Date and time, ISO. */
  at: string;
  /** For the person's message: which parts of the data went with it, and the title of an attached document. */
  shared?: AiPart[];
  document?: string;
  /** For an answer. */
  stats?: AiStats;
  /** Which records the short names in the answer's suggestions (T1, G2) stood for when it was written. */
  refs?: { tasks: Record<string, string>; goals: Record<string, string> };
  /** Indexes of the suggestions the person has applied. */
  applied?: number[];
  error?: AiFailure;
  detail?: string;
}

export interface AiChat {
  id: string;
  title: string;
  mode: AiMode;
  providerId: string | null;
  createdAt: ISODate;
  updatedAt: ISODate;
  messages: AiMessage[];
}

/** The assistant. Off until the person switches it on; nothing in the app depends on it. */
export interface Ai {
  enabled: boolean;
  providers: AiProvider[];
  activeId: string | null;
  mode: AiMode;
  /** What the assistant is shown unless the person changes it for a conversation. */
  parts: AiPart[];
  /** A separate agreement: private records (wellbeing, personal notes) may go to a provider outside this computer. */
  sensitiveConsent: boolean;
  hotkey: string;
  chats: AiChat[];
}

/** Areas a personal entry can belong to: the goal categories and family. */
export type ToolArea = GoalCategory | 'family';

/** A significant event of the person's life, written down by them. */
export interface TimelineEntry {
  id: string;
  date: ISODate;
  title: string;
  note: string;
  area: ToolArea;
}

/** A card of the vision board. With a goal it shows that goal; a picture, if any, is a file on this device. */
export interface VisionCard {
  id: string;
  goalId: string | null;
  title: string;
  /** Why it matters, in the person's words. */
  note: string;
  area: ToolArea;
  /** True when a picture for the card is kept in the device's file store. */
  image: boolean;
}

/** A decision, written down when it was made, and looked at again later if the person wants. */
export interface Decision {
  id: string;
  date: ISODate;
  title: string;
  context: string;
  options: string[];
  chosen: string;
  reasons: string;
  expected: string;
  /** A day to look at it again; null when not needed. */
  reviewOn: ISODate | null;
  outcome: string;
  lesson: string;
}

/** A thought caught quickly, to be sorted later or never. */
export interface DumpNote {
  id: string;
  text: string;
  createdAt: ISODate;
}

/** A letter to oneself. Its text is not shown before `openOn`, unless the person opens it early on purpose. */
export interface Capsule {
  id: string;
  writtenAt: ISODate;
  openOn: ISODate;
  title: string;
  text: string;
  openedAt: ISODate | null;
}

/** An achievement the person adds by hand; reached goals, closed stages and the like are added from the records. */
export interface Achievement {
  id: string;
  date: ISODate;
  title: string;
  note: string;
  area: ToolArea;
}

/** An entry of the private diary. */
export interface DiaryEntry {
  id: string;
  date: ISODate;
  title: string;
  text: string;
  updatedAt: ISODate;
}

export interface ShoppingItem {
  id: string;
  text: string;
  /** Free text: "2 кг", "1 пачка". */
  amount: string;
  done: boolean;
}

export interface ShoppingList {
  id: string;
  title: string;
  items: ShoppingItem[];
}

/** Stage 9: the person's own tools. Everything here is written by the person; nothing is scored. */
export interface Tools {
  timeline: TimelineEntry[];
  vision: VisionCard[];
  decisions: Decision[];
  dump: DumpNote[];
  capsules: Capsule[];
  achievements: Achievement[];
  diary: DiaryEntry[];
  shopping: ShoppingList[];
}

/**
 * Password protection of private texts (stage 10). The texts of the diary, the wellbeing journal, letters to the
 * future and personal notes are stored encrypted (AES-256-GCM, key from the password with PBKDF2-SHA-256). Dates,
 * marks of mood and energy, titles of notes and the fact that an entry exists are not encrypted. The password and
 * the key are never stored: `check` is a known text encrypted with the key, to tell a right password from a wrong one.
 */
export interface Vault {
  /** Base64 of 16 random bytes. */
  salt: string;
  iterations: number;
  check: string;
  /** Lock again after this many minutes without activity. */
  lockMinutes: number;
}

export interface AppData {
  version: 19;
  ai: Ai;
  kb: Knowledge;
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
  templates: DayTemplate[];
  study: Study;
  admission: Admission;
  life: Life;
  karate: Karate;
  spirit: Spirit;
  dev: Dev;
  reviews: Review[];
  tools: Tools;
  vault: Vault | null;
  tasks: Task[];
  unplaced: Unplaced[];
  settings: Settings;
}
