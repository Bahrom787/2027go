import { createContext, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { clampToYear, isInYear, isValidISO, todayISO } from '../domain/dates';
import { groupByDate, groupByGoal } from '../domain/progress';
import type { AppData, ISODate, Task } from '../domain/types';
import { createI18n, type I18n } from '../i18n';
import { loadData, saveData } from '../storage/storage';
import { reduce, type Action } from './reducer';

export type View = 'day' | 'year' | 'goals' | 'settings';
export interface Route {
  view: View;
  date: ISODate;
}

interface Store {
  data: AppData;
  dispatch: (action: Action) => void;
  today: ISODate;
  i18n: I18n;
  route: Route;
  go: (view: View, date?: ISODate) => void;
  tasksByDate: Map<ISODate, Task[]>;
  tasksByGoal: Map<string, Task[]>;
  /** Problems with loading or saving that the person must know about. */
  storageNotice: 'recovered' | 'saveFailed' | null;
}

const StoreContext = createContext<Store | null>(null);

export function useStore(): Store {
  const store = useContext(StoreContext);
  if (!store) throw new Error('useStore must be used inside StoreProvider');
  return store;
}

const VIEWS: readonly View[] = ['day', 'year', 'goals', 'settings'];

function parseHash(hash: string, fallbackDate: ISODate): Route {
  const [, view, date] = hash.split('/');
  return {
    view: VIEWS.includes(view as View) ? (view as View) : 'day',
    date: isValidISO(date) && isInYear(date) ? date : fallbackDate,
  };
}

function useToday(): ISODate {
  const [today, setToday] = useState(() => todayISO());
  useEffect(() => {
    const refresh = () => setToday(todayISO());
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  return today;
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const today = useToday();
  const todayRef = useRef(today);
  todayRef.current = today;

  const [initial] = useState(() => loadData());
  const [data, dispatch] = useReducer(
    (state: AppData, action: Action) => reduce(state, action, todayRef.current),
    initial.data,
  );
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => {
    setSaveFailed(!saveData(data));
  }, [data]);

  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash, clampToYear(todayISO())));
  useEffect(() => {
    const onHash = () => setRoute((r) => parseHash(window.location.hash, r.date));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const go = (view: View, date?: ISODate) => {
    const next = { view, date: date ?? route.date };
    setRoute(next);
    const hash = `#/${next.view}/${next.date}`;
    if (window.location.hash !== hash) window.history.pushState(null, '', hash);
    window.scrollTo(0, 0);
  };

  const { settings } = data;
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
  const tasksByDate = useMemo(() => groupByDate(data.tasks), [data.tasks]);
  const tasksByGoal = useMemo(() => groupByGoal(data.tasks), [data.tasks]);

  const storageNotice = saveFailed ? 'saveFailed' : initial.recovered ? 'recovered' : null;
  const store: Store = { data, dispatch, today, i18n, route, go, tasksByDate, tasksByGoal, storageNotice };
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}
