import { refreshApp } from '../pwa/pwa';
import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { clampToYear, isInYear, isValidISO, todayISO } from '../domain/dates';
import { capacityOn } from '../domain/day';
import { groupByDate, groupByGoal } from '../domain/progress';
import { isScheduled } from '../domain/tasks';
import type { ToolTab } from '../domain/tools';
import type { AiMode, AppData, ISODate, ReviewKind, Task } from '../domain/types';
import { createI18n, loadLocale, type I18n } from '../i18n';
import { readStored, trackSave, writeStored } from '../storage/db';
import { setClockFormat } from '../domain/time';
import type { LoadResult } from '../storage/storage';
import { reduce, type Action } from './reducer';

export type View = 'home' | 'calendar' | 'tasks' | 'goals' | 'study' | 'life' | 'dev' | 'kb' | 'tools' | 'settings';
export type KbTab = 'library' | 'notes' | 'cards' | 'quotes';
/** What the knowledge centre should open: a material at a place, or a note. */
export type KbTarget = { type: 'material'; id: string; part?: number } | { type: 'note'; id: string };
export type DevTab = 'projects' | 'skills' | 'grants' | 'portfolio';
export type CalendarMode = 'day' | 'week' | 'timeline' | 'agenda' | 'month' | 'year';
export type GoalsTab = 'goals' | 'reviews' | 'analytics';
export type LifeTab = 'habits' | 'feeling' | 'sleep' | 'load' | 'notes' | 'karate' | 'spirit';
export type StudyTab = 'overview' | 'sat' | 'ielts' | 'subjects' | 'admission';
export interface Route {
  view: View;
  date: ISODate;
  mode: CalendarMode;
}

interface Store {
  data: AppData;
  dispatch: (action: Action) => void;
  /** Undoes the last change of records or settings made here; false when there is nothing to undo. */
  undo: () => boolean;
  redo: () => boolean;
  canUndo: boolean;
  canRedo: boolean;
  today: ISODate;
  /** The current moment, refreshed every minute. */
  now: Date;
  i18n: I18n;
  route: Route;
  go: (view: View, date?: ISODate, mode?: CalendarMode) => void;
  tasksByDate: Map<ISODate, Task[]>;
  tasksByGoal: Map<string, Task[]>;
  /** Minutes of tasks a given day can take without overload. */
  limitFor: (date: ISODate) => number;
  /** Problems with loading or saving that the person must know about. */
  storageNotice: 'recovered' | 'saveFailed' | 'otherTab' | null;
  /** The open tab of the study section; kept here so the home screen can open a tab directly. */
  studyTab: StudyTab;
  setStudyTab: (tab: StudyTab) => void;
  lifeTab: LifeTab;
  setLifeTab: (tab: LifeTab) => void;
  goalsTab: GoalsTab;
  setGoalsTab: (tab: GoalsTab) => void;
  devTab: DevTab;
  setDevTab: (tab: DevTab) => void;
  /** The project whose page is open in the developer centre; null for the list. */
  kbTab: KbTab;
  setKbTab: (tab: KbTab) => void;
  toolsTab: ToolTab;
  setToolsTab: (tab: ToolTab) => void;
  /** Opens a tool; with an id, that record is shown first. */
  openTools: (tab: ToolTab, id?: string) => void;
  toolsTarget: string | null;
  kbTarget: KbTarget | null;
  /** Opens a material or a note of the knowledge centre from anywhere in the app; null closes it. */
  openKb: (target: KbTarget | null) => void;
  devProject: string | null;
  openProject: (id: string | null) => void;
  /** Whether the assistant's panel is open over the current screen. */
  aiOpen: boolean;
  setAiOpen: (open: boolean) => void;
  /** A question prepared on another screen ("ask about this page"); the panel takes it and clears it. Nothing is sent by this. */
  aiDraft: AiDraft | null;
  /** Opens the assistant with a prepared question, or clears the prepared question with null. */
  askAi: (draft: AiDraft | null) => void;
  /** The week or month the reviews page shows. */
  reviewAt: { kind: ReviewKind; date: ISODate } | null;
  /** Opens the review of the week or month a date belongs to. */
  openReview: (kind: ReviewKind, date: ISODate) => void;
}

export interface AiDraft {
  mode?: AiMode;
  prompt?: string;
  /** A text of the person's own to talk about: a page of a book, a note, a review. */
  document?: { title: string; text: string };
}

const StoreContext = createContext<Store | null>(null);

export function useStore(): Store {
  const store = useContext(StoreContext);
  if (!store) throw new Error('useStore must be used inside StoreProvider');
  return store;
}

const VIEWS: readonly View[] = ['home', 'calendar', 'tasks', 'goals', 'study', 'life', 'dev', 'kb', 'tools', 'settings'];
const MODES: readonly CalendarMode[] = ['day', 'week', 'timeline', 'agenda', 'month', 'year'];

function parseHash(hash: string, fallbackDate: ISODate): Route {
  const [, view, date, mode] = hash.split('/');
  return {
    view: VIEWS.includes(view as View) ? (view as View) : 'home',
    date: isValidISO(date) && isInYear(date) ? date : fallbackDate,
    mode: MODES.includes(mode as CalendarMode) ? (mode as CalendarMode) : 'day',
  };
}

function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  return now;
}

/** Loads the stored data, then starts the app. Nothing is shown from guesses while loading. */
/** Steps of undo kept in memory; older ones are forgotten. */
const HISTORY_STEPS = 50;
const NOT_UNDONE = new Set<Action['type']>(['history/restore', 'kb/position', 'ai/message', 'ai/chat', 'ai/chatDelete', 'ai/chatsClear']);
const CLEARS_HISTORY = new Set<Action['type']>(['data/merge', 'data/replace', 'data/erase', 'vault/apply']);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [initial, setInitial] = useState<LoadResult | null>(null);
  useEffect(() => {
    let alive = true;
    // The texts of the saved language are loaded before the first screen, so it never flashes in another language.
    void readStored().then((result) => loadLocale(result.data.settings.locale).then(() => alive && setInitial(result)));
    return () => {
      alive = false;
    };
  }, []);
  if (!initial) return <div className="boot" aria-busy="true" />;
  // Data written by a newer version of the app is left exactly as it is: this version neither shows nor saves anything.
  if (initial.newer) {
    return (
      <div className="boot newer" role="alert">
        <h1>2027</h1>
        <p>Данные на этом устройстве сохранены более новой версией приложения. Чтобы ничего не повредить, эта версия их не открывает и не изменяет. Обновите приложение.</p>
        <p lang="en">The data on this device was saved by a newer version of the app. To damage nothing, this version neither opens nor changes it. Update the app.</p>
        <button type="button" className="button primary" onClick={() => void refreshApp()}>Обновить приложение · Update the app</button>
      </div>
    );
  }
  return <LoadedStore initial={initial}>{children}</LoadedStore>;
}

function LoadedStore({ initial, children }: { initial: LoadResult; children: ReactNode }) {
  const now = useNow();
  const todayRef = useRef(todayISO(new Date(now), initial.data.settings.timeZone));

  const [data, rawDispatch] = useReducer(
    (state: AppData, action: Action) => reduce(state, action, todayRef.current),
    initial.data,
    // On start the stored schedule is left exactly as it was saved. Only a goal that has no
    // sessions at all (data from a configuration file or an old version) gets its year planned.
    (stored) =>
      stored.goals.some((goal) => goal.state === 'active' && !stored.tasks.some((task) => task.goalId === goal.id))
        ? reduce(stored, { type: 'data/replace', data: stored }, todayRef.current)
        : stored,
  );
  const [saveFailed, setSaveFailed] = useState(false);

  // Undo and redo. Every change made here is a step; changes made in one go (one click) are one step. Merges from
  // other devices, restored copies and the password protection clear the history: undoing across them could bring
  // back what another device changed or what the protection encrypted.
  const latest = useRef(data);
  latest.current = data;
  const past = useRef<AppData[]>([]);
  const future = useRef<AppData[]>([]);
  const grouped = useRef(false);
  const [, setSteps] = useState(0);
  const dispatch = useCallback((action: Action) => {
    if (CLEARS_HISTORY.has(action.type)) {
      past.current = [];
      future.current = [];
      setSteps((n) => n + 1);
    } else if (!NOT_UNDONE.has(action.type) && !grouped.current) {
      grouped.current = true;
      queueMicrotask(() => {
        grouped.current = false;
      });
      past.current = [...past.current.slice(-(HISTORY_STEPS - 1)), latest.current];
      future.current = [];
      setSteps((n) => n + 1);
    }
    rawDispatch(action);
  }, []);
  const undo = useCallback(() => {
    const previous = past.current.at(-1);
    if (!previous) return false;
    past.current = past.current.slice(0, -1);
    future.current = [...future.current, latest.current];
    rawDispatch({ type: 'history/restore', data: previous });
    setSteps((n) => n + 1);
    return true;
  }, []);
  const redo = useCallback(() => {
    const next = future.current.at(-1);
    if (!next) return false;
    future.current = future.current.slice(0, -1);
    past.current = [...past.current, latest.current];
    rawDispatch({ type: 'history/restore', data: next });
    setSteps((n) => n + 1);
    return true;
  }, []);

  // Writes are queued so they land in order; <html data-saved> tells when the last one is on disk.
  const queue = useRef(Promise.resolve());
  // Two open tabs each hold their own copy of the data, and the one that saves last would silently undo
  // the other. So a tab tells the others when it saves; a tab that hears this stops saving and asks to be reloaded.
  const tab = useRef(`${Date.now()}-${Math.random()}`);
  const channel = useRef<BroadcastChannel | null>(null);
  const firstWrite = useRef(true);
  const outdated = useRef(false);
  const [otherTab, setOtherTab] = useState(false);
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const bus = new BroadcastChannel('2027go');
    channel.current = bus;
    bus.onmessage = (event: MessageEvent) => {
      if (event.data?.type !== 'saved' || event.data.tab === tab.current) return;
      outdated.current = true;
      setOtherTab(true);
    };
    return () => {
      channel.current = null;
      bus.close();
    };
  }, []);
  useEffect(() => {
    if (outdated.current) return;
    // Opening the app writes the data as it was read; only a change made here is news for other tabs.
    const changed = !firstWrite.current;
    firstWrite.current = false;
    document.documentElement.dataset.saved = 'false';
    queue.current = queue.current.then(async () => {
      if (outdated.current) return;
      const ok = await writeStored(data);
      setSaveFailed(!ok);
      if (ok && changed) {
        // The channel is closed when the app is torn down; a save that lands after that has nobody to tell.
        try {
          channel.current?.postMessage({ type: 'saved', tab: tab.current });
        } catch {
          channel.current = null;
        }
      }
      document.documentElement.dataset.saved = 'true';
    });
    trackSave(queue.current);
  }, [data]);

  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash, clampToYear(todayRef.current)));
  useEffect(() => {
    const onHash = () => setRoute((r) => parseHash(window.location.hash, r.date));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const [studyTab, setStudyTab] = useState<StudyTab>('overview');
  const [lifeTab, setLifeTab] = useState<LifeTab>('habits');
  const [goalsTab, setGoalsTab] = useState<GoalsTab>('goals');
  const [devTab, setDevTab] = useState<DevTab>('projects');
  const [devProject, openProject] = useState<string | null>(null);
  const [kbTab, setKbTab] = useState<KbTab>('library');
  const [toolsTab, setToolsTab] = useState<ToolTab>('dump');
  const [toolsTarget, setToolsTarget] = useState<string | null>(null);
  const [kbTarget, setKbTarget] = useState<KbTarget | null>(null);
  const [reviewAt, setReviewAt] = useState<{ kind: ReviewKind; date: ISODate } | null>(null);
  const go = (view: View, date?: ISODate, mode?: CalendarMode) => {
    const next = { view, date: date ?? route.date, mode: mode ?? route.mode };
    setRoute(next);
    const hash = `#/${next.view}/${next.date}/${next.mode}`;
    if (window.location.hash !== hash) window.history.pushState(null, '', hash);
    window.scrollTo(0, 0);
  };
  const openKb = (target: KbTarget | null) => {
    setKbTarget(target);
    if (target) {
      setKbTab(target.type === 'note' ? 'notes' : 'library');
      go('kb');
    }
  };
  const [aiOpen, setAiOpen] = useState(false);
  const [aiDraft, setAiDraft] = useState<AiDraft | null>(null);
  const askAi = useCallback((draft: AiDraft | null) => {
    setAiDraft(draft);
    if (draft) setAiOpen(true);
  }, []);
  const openReview = (kind: ReviewKind, date: ISODate) => {
    setReviewAt({ kind, date });
    setGoalsTab('reviews');
    go('goals');
  };

  const { settings } = data;
  const today = todayISO(new Date(now), settings.timeZone);
  todayRef.current = today;
  const { profile, events, holidays, dayModes } = data;
  const habits = data.life.habits;
  const limitFor = useMemo(() => {
    // The cache lives as long as the inputs of capacityOn stay the same.
    const dayData = { profile, events, holidays, dayModes, settings, life: { habits } };
    const cache = new Map<ISODate, number>();
    return (date: ISODate) => {
      const known = cache.get(date);
      if (known !== undefined) return known;
      const value = capacityOn(dayData, date);
      cache.set(date, value);
      return value;
    };
  }, [profile, events, holidays, dayModes, settings, habits]);
  useEffect(() => {
    const root = document.documentElement;
    root.lang = settings.locale;
    root.dataset.theme = settings.theme;
    root.dataset.accent = settings.accent;
    root.dataset.density = settings.density;
    root.dataset.text = settings.textSize;
    const look = settings.look;
    root.dataset.motion = settings.reduceMotion || look.light ? 'off' : 'on';
    root.dataset.scheme = look.scheme;
    root.dataset.bg = look.light ? 'plain' : look.background;
    root.dataset.light = look.light ? 'on' : 'off';
    root.dataset.sidebar = look.sidebar;
    root.dataset.font = look.font;
    root.dataset.heading = look.heading;
    root.style.setProperty('--tint-h', String(look.tintHue));
    root.style.setProperty('--custom-h', String(look.accentHue));
    root.style.setProperty('--glass', String(look.light ? 0 : look.glass));
    root.style.setProperty('--blur', `${look.light ? 0 : look.blur}px`);
    root.style.setProperty('--rs', String(look.radius / 100));
    // The address bar of a phone follows the background of the theme.
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', getComputedStyle(root).getPropertyValue('--bg').trim() || '#f1f3f9');
  }, [settings]);

  // A language is switched once its texts are loaded; until then the screen stays in the previous one.
  const [locale, setLocale] = useState(settings.locale);
  useEffect(() => {
    if (settings.locale === locale) return;
    let live = true;
    void loadLocale(settings.locale).then(() => live && setLocale(settings.locale));
    return () => {
      live = false;
    };
  }, [settings.locale, locale]);
  // The clock format is set before the screens draw, so a 12-hour choice never flashes as 24 hours.
  const timeFormat = data.settings.timeFormat;
  useMemo(() => setClockFormat(timeFormat, locale), [timeFormat, locale]);
  const i18n = useMemo(() => createI18n(locale), [locale]);
  const scheduled = useMemo(() => data.tasks.filter(isScheduled), [data.tasks]);
  const tasksByDate = useMemo(() => groupByDate(scheduled), [scheduled]);
  const tasksByGoal = useMemo(() => groupByGoal(scheduled), [scheduled]);

  const storageNotice = otherTab ? 'otherTab' : saveFailed ? 'saveFailed' : initial.recovered ? 'recovered' : null;
  const openTools = (tab: ToolTab, id?: string) => {
    setToolsTab(tab);
    setToolsTarget(id ?? null);
    go('tools');
  };
  const store: Store = { undo, redo, canUndo: past.current.length > 0, canRedo: future.current.length > 0, toolsTab, setToolsTab, openTools, toolsTarget, kbTab, setKbTab, kbTarget, openKb, data, dispatch, today, now: new Date(now), i18n, route, go, tasksByDate, tasksByGoal, limitFor, storageNotice, studyTab, setStudyTab, lifeTab, setLifeTab, goalsTab, setGoalsTab, reviewAt, openReview, devTab, setDevTab, devProject, openProject, aiOpen, setAiOpen, aiDraft, askAi };
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}
