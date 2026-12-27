import type { Look, NavView, Ai, AnalyticsWidget, Dev, Knowledge, Admission, AppData, Karate, Life, Spirit, Profile, Settings, Study, Task, Tools, WidgetConfig } from './types';

export const emptyStudy = (): Study => ({ subjects: [], topics: [], mistakes: [], cards: [], results: [], essays: [], materials: [], practice: [], exams: [], catalog: null });

export const emptyAdmission = (): Admission => ({ universities: [], programs: [], requirements: [], deadlines: [], scholarships: [], items: [], letters: [] });

export const emptyLife = (): Life => ({ habits: [], marks: {}, journal: [], sleep: [], notes: [], showStats: true });

export const emptyKarate = (): Karate => ({ favorites: [], notes: {}, log: [], advice: [], gradings: [], awards: [] });

export const emptyTools = (): Tools => ({ timeline: [], vision: [], decisions: [], dump: [], capsules: [], achievements: [], diary: [], shopping: [] });
export const emptyKnowledge = (): Knowledge => ({ materials: [], bookmarks: [], quotes: [], notes: [], cards: [], reviewed: {} });
/** The assistant starts switched off, with no provider and no agreement to send anything anywhere. */
export const emptyAi = (): Ai => ({ enabled: false, providers: [], activeId: null, mode: 'planner', parts: ['schedule', 'tasks', 'goals'], sensitiveConsent: false, hotkey: 'Alt+I', chats: [] });
export const emptyDev = (): Dev => ({ projects: [], skills: [], grants: [], github: { enabled: false, user: '' } });

/** What every goal starts with besides its schedule. */
export const GOAL_EXTRAS = { state: 'active' as const, milestones: [], metrics: [], history: [] };

export const emptySpirit = (): Spirit => ({
  place: null, method: 'mwl', custom: { fajr: 18, isha: 17 }, asr: 'standard', adjust: { fajr: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 }, hijriShift: 0,
  remind: { on: false, before: 10, prayers: { fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true } }, inCalendar: true, last: null, bookmarks: [], notes: [], goals: [], materials: [], texts: [],
});

/** Routine assumed until the person fills the profile in. */
export const DEFAULT_ROUTINE: Profile = { wakeTime: '07:00', sleepTargetHours: 8, windDownMinutes: 0, updatedAt: '' };

export const DAILY_LIMIT_MIN = 30;
export const DAILY_LIMIT_MAX = 720;
export const SESSION_MIN = 5;
export const SESSION_MAX = 480;

export const DEFAULT_WIDGETS: readonly WidgetConfig[] = [
  { id: 'today', visible: true, size: 2 },
  { id: 'year', visible: true, size: 1 },
  { id: 'next', visible: true, size: 1 },
  { id: 'notices', visible: true, size: 2 },
  { id: 'deadlines', visible: true, size: 2 },
  { id: 'week', visible: true, size: 2 },
  { id: 'month', visible: true, size: 2 },
  { id: 'study', visible: true, size: 2 },
  { id: 'admission', visible: true, size: 2 },
  { id: 'habits', visible: true, size: 2 },
  { id: 'prayers', visible: true, size: 2 },
  { id: 'review', visible: true, size: 2 },
  { id: 'projects', visible: true, size: 2 },
  { id: 'knowledge', visible: true, size: 2 },
  { id: 'map', visible: true, size: 4 },
  { id: 'thoughts', visible: false, size: 2 },
  { id: 'mood', visible: true, size: 2 },
  { id: 'achievements', visible: true, size: 2 },
];

export const NAV_VIEWS: readonly NavView[] = ['home', 'calendar', 'tasks', 'goals', 'study', 'life', 'dev', 'kb', 'tools', 'settings'];
export const DEFAULT_LOOK: Look = {
  scheme: 'neutral', tintHue: 250, accentHue: 268, background: 'soft', glass: 25, blur: 18, radius: 100,
  font: 'onest', heading: 'unbounded', light: false, sidebar: 'full',
  navOrder: [...NAV_VIEWS], primary: ['home', 'calendar', 'tasks', 'goals'], layouts: [],
};

/** Every block of the analytics page, shown, in the order a new device starts with. */
export const DEFAULT_ANALYTICS: readonly AnalyticsWidget[] = (['calendar', 'compare', 'plan', 'balance', 'goals', 'study', 'projects', 'training', 'sleep', 'rest'] as const).map((id) => ({ id, visible: true }));

export const DEFAULT_SETTINGS: Settings = {
  locale: 'ru',
  theme: 'system',
  accent: 'ultramarine',
  density: 'comfortable',
  textSize: 'medium',
  dailyLimitMinutes: 180,
  weeklyLimitMinutes: 900,
  restWeekdays: [],
  hiddenSections: [],
  reserveMinutes: 180,
  timeZone: 'Asia/Tashkent',
  reduceMotion: false,
  look: { ...DEFAULT_LOOK, navOrder: [...DEFAULT_LOOK.navOrder], primary: [...DEFAULT_LOOK.primary], layouts: [] },
  widgets: DEFAULT_WIDGETS.map((w) => ({ ...w })),
  analytics: DEFAULT_ANALYTICS.map((w) => ({ ...w })),
  weekStart: 'monday',
  timeFormat: '24',
  notify: { tasks: true, events: true, windDown: true, reviews: false, deadlines: false, system: false, quietFrom: '22:00', quietTo: '07:00' },
};

/** Fields every task has beyond its schedule; used when a task is created or upgraded. */
export const TASK_EXTRAS: Pick<Task, 'note' | 'priority' | 'tags' | 'subtasks' | 'deadline' | 'remindMinutes' | 'inbox' | 'archived' | 'deletedAt' | 'attachments' | 'seriesId' | 'projectId'> = {
  note: '', priority: 2, tags: [], subtasks: [], deadline: null, remindMinutes: null, inbox: false, archived: false, deletedAt: null, attachments: [], seriesId: null, projectId: null,
};

export function emptyData(): AppData {
  return {
    version: 19, ai: emptyAi(), kb: emptyKnowledge(), dev: emptyDev(), reviews: [], tools: emptyTools(), vault: null, study: emptyStudy(), admission: emptyAdmission(), life: emptyLife(), karate: emptyKarate(), spirit: emptySpirit(), profile: null, onboarded: false, goals: [], events: [], holidays: [], dayModes: {}, monthPlans: {}, templates: [], tasks: [], unplaced: [], settings: { ...DEFAULT_SETTINGS, widgets: DEFAULT_WIDGETS.map((w) => ({ ...w })), analytics: DEFAULT_ANALYTICS.map((w) => ({ ...w })), notify: { ...DEFAULT_SETTINGS.notify } },
  };
}

export function newId(): string {
  return globalThis.crypto.randomUUID();
}
