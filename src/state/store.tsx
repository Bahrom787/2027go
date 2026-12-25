import { createContext, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { clampToYear, isInYear, isValidISO, todayISO } from '../domain/dates';
import { capacityOn } from '../domain/day';
import { groupByDate, groupByGoal } from '../domain/progress';
import { isScheduled } from '../domain/tasks';
import type { AppData, ISODate, Task } from '../domain/types';
import { createI18n, type I18n } from '../i18n';
import { readStored, writeStored } from '../storage/db';
import type { LoadResult } from '../storage/storage';
import { reduce, type Action } from './reducer';

export type View = 'home' | 'calendar' | 'tasks' | 'goals' | 'study' | 'life' | 'dev' | 'settings';
export type DevTab = 'projects' | 'skills' | 'grants' | 'portfolio';
export type CalendarMode = 'day' | 'week' | 'timeline' | 'agenda' | 'month' | 'year';
export type GoalsTab = 'goals' | 'reviews';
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
  devProject: string | null;
  openProject: (id: string | null) => void;
  /** The week or month the reviews page shows. */
  reviewAt: { kind: 'week' | 'month'; date: ISODate } | null;
  /** Opens the review of the week or month a date belongs to. */
  openReview: (kind: 'week' | 'month', date: ISODate) => void;
}

const StoreContext = createContext<Store | null>(null);

export function useStore(): Store {
  const store = useContext(StoreContext);
  if (!store) throw new Error('useStore must be used inside StoreProvider');
  return store;
}

const VIEWS: readonly View[] = ['home', 'calendar', 'tasks', 'goals', 'study', 'life', 'dev', 'settings'];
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
export function StoreProvider({ children }: { children: ReactNode }) {
  const [initial, setInitial] = useState<LoadResult | null>(null);
  useEffect(() => {
    let alive = true;
    void readStored().then((result) => alive && setInitial(result));
    return () => {
      alive = false;
    };
  }, []);
  if (!initial) return <div className="boot" aria-busy="true" />;
  return <LoadedStore initial={initial}>{children}</LoadedStore>;
}

function LoadedStore({ initial, children }: { initial: LoadResult; children: ReactNode }) {
  const now = useNow();
  const todayRef = useRef(todayISO(new Date(now), initial.data.settings.timeZone));

  const [data, dispatch] = useReducer(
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
  const [reviewAt, setReviewAt] = useState<{ kind: 'week' | 'month'; date: ISODate } | null>(null);
  const go = (view: View, date?: ISODate, mode?: CalendarMode) => {
    const next = { view, date: date ?? route.date, mode: mode ?? route.mode };
    setRoute(next);
    const hash = `#/${next.view}/${next.date}/${next.mode}`;
    if (window.location.hash !== hash) window.history.pushState(null, '', hash);
    window.scrollTo(0, 0);
  };
  const openReview = (kind: 'week' | 'month', date: ISODate) => {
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
    root.dataset.motion = settings.reduceMotion ? 'off' : 'on';
  }, [settings]);

  const i18n = useMemo(() => createI18n(settings.locale), [settings.locale]);
  const scheduled = useMemo(() => data.tasks.filter(isScheduled), [data.tasks]);
  const tasksByDate = useMemo(() => groupByDate(scheduled), [scheduled]);
  const tasksByGoal = useMemo(() => groupByGoal(scheduled), [scheduled]);

  const storageNotice = otherTab ? 'otherTab' : saveFailed ? 'saveFailed' : initial.recovered ? 'recovered' : null;
  const store: Store = { data, dispatch, today, now: new Date(now), i18n, route, go, tasksByDate, tasksByGoal, limitFor, storageNotice, studyTab, setStudyTab, lifeTab, setLifeTab, goalsTab, setGoalsTab, reviewAt, openReview, devTab, setDevTab, devProject, openProject };
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}
