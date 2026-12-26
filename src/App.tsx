import { applyUpdate } from './pwa/pwa';
import { usePwa, useAutoBackup } from './ui/hooks';
import { lazy, Suspense, useDeferredValue, useEffect, useRef, useState, type ComponentType } from 'react';
import { hotkeyOf } from './domain/aiBase';
import { local } from './storage/db';
import { lockIfIdle, markActive } from './storage/vault';
import { summarize, yearPosition } from './domain/progress';
import { StoreProvider, useStore, type View } from './state/store';
import { Icon } from './ui/Icon';
import { Skeleton } from './ui/Skeleton';
import { VaultKeeper } from './ui/vault';
import { Shortcuts } from './ui/Shortcuts';
import { Reminders } from './ui/Reminders';
import { HomeView } from './ui/HomeView';

// Screens that are not the first thing seen load when they are opened, so the start stays light.
const KnowledgeView = lazy(() => import('./ui/KnowledgeView').then((m) => ({ default: m.KnowledgeView })));
const DevView = lazy(() => import('./ui/DevView').then((m) => ({ default: m.DevView })));
const GoalsView = lazy(() => import('./ui/GoalsView').then((m) => ({ default: m.GoalsView })));
const LifeView = lazy(() => import('./ui/LifeView').then((m) => ({ default: m.LifeView })));
const SettingsView = lazy(() => import('./ui/SettingsView').then((m) => ({ default: m.SettingsView })));
const StudyView = lazy(() => import('./ui/StudyView').then((m) => ({ default: m.StudyView })));
const CalendarView = lazy(() => import('./ui/CalendarView').then((m) => ({ default: m.CalendarView })));
const TasksView = lazy(() => import('./ui/TasksView').then((m) => ({ default: m.TasksView })));
const ProfileForm = lazy(() => import('./ui/ProfileForm').then((m) => ({ default: m.ProfileForm })));
const ToolsView = lazy(() => import('./ui/ToolsView').then((m) => ({ default: m.ToolsView })));
const Breadcrumbs = lazy(() => import('./ui/Breadcrumbs'));
const CommandPalette = lazy(() => import('./ui/CommandPalette').then((m) => ({ default: m.CommandPalette })));

/** How many sections fit in the bottom bar of a phone next to "More". */
const VIEWS: readonly View[] = ['home', 'calendar', 'tasks', 'goals', 'study', 'life', 'dev', 'kb', 'tools', 'settings'];

function Shell() {
  const { data, today, i18n, route, go, storageNotice, aiOpen, setAiOpen } = useStore();
  const pwa = usePwa();
  useAutoBackup();
  // The code of synchronisation is loaded only on a device where the person has switched it on.
  const [SyncRunner, setSyncRunner] = useState<ComponentType | null>(null);
  useEffect(() => {
    let live = true;
    const load = () => void import('./ui/useSync').then((module) => live && setSyncRunner(() => module.default));
    void local.get('sync').then((setup) => setup && load());
    window.addEventListener('2027:sync-on', load);
    return () => {
      live = false;
      window.removeEventListener('2027:sync-on', load);
    };
  }, []);
  const { enabled: aiOn, hotkey } = data.ai;
  // The assistant's code is loaded only when the person has switched the assistant on: in a quiet moment after that,
  // or at once if the panel is asked for earlier. It is kept in state rather than behind Suspense, so that opening
  // the panel shows it in the same frame.
  const [AiPanel, setAiPanel] = useState<ComponentType | null>(null);
  useEffect(() => {
    if (!aiOn || AiPanel) return;
    let live = true;
    const load = () => void import('./ui/AiPanel').then((module) => live && setAiPanel(() => module.default));
    const timer = window.setTimeout(load, aiOpen ? 0 : 1500);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [aiOn, aiOpen, AiPanel]);
  useEffect(() => {
    if (!aiOn) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || hotkeyOf(event) !== hotkey) return;
      event.preventDefault();
      setAiOpen(!aiOpen);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [aiOn, hotkey, aiOpen, setAiOpen]);
  const [more, setMore] = useState(false);
  const [palette, setPalette] = useState(false);
  // Without a network the app works as usual; a quiet line says so, so nobody waits for a sync that cannot happen.
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false);
  useEffect(() => {
    const update = () => setOffline(navigator.onLine === false);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  // Finishing or skipping the first setup opens the home screen from its top, not where the setup was scrolled to.
  const onboarded = useRef(data.onboarded);
  useEffect(() => {
    if (data.onboarded && !onboarded.current) window.scrollTo(0, 0);
    onboarded.current = data.onboarded;
  }, [data.onboarded]);
  // Password protection: any touch or key keeps it unlocked; left alone longer than chosen, it locks again.
  const vault = data.vault;
  useEffect(() => {
    if (!vault) return;
    const active = () => markActive();
    const check = () => lockIfIdle(vault);
    window.addEventListener('pointerdown', active, { passive: true });
    window.addEventListener('keydown', active);
    document.addEventListener('visibilitychange', check);
    const timer = window.setInterval(check, 20_000);
    return () => {
      window.removeEventListener('pointerdown', active);
      window.removeEventListener('keydown', active);
      document.removeEventListener('visibilitychange', check);
      window.clearInterval(timer);
    };
  }, [vault]);
  // Ctrl+K (⌘K on a Mac) opens search and commands from anywhere, by the physical key, in any keyboard layout.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.code === 'KeyK') {
        event.preventDefault();
        setPalette((open) => !open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const { t } = i18n;
  const percent = summarize(data.tasks, today).percent;
  const position = yearPosition(today);

  const look = data.settings.look;
  // The menu follows the person's order; a phone shows the chosen sections in its bar and the rest under "More".
  const views = look.navOrder.filter((view) => VIEWS.includes(view) && !data.settings.hiddenSections.includes(view));
  const onBar = (view: View) => look.primary.includes(view);
  const extras = views.filter((view) => !onBar(view));
  const shown = views.includes(route.view) ? route.view : 'home';
  // The menu follows the choice at once; the screen follows as soon as its code is there, and until then the open one stays.
  const screen = useDeferredValue(shown);

  // First run: set the app up for the person before showing an empty planner.
  if (!data.onboarded) {
    return (
      <Suspense fallback={<Skeleton />}>
        <ProfileForm mode="onboarding" />
      </Suspense>
    );
  }

  return (
    <div className="app">
      <button type="button" className="skip-link" onClick={() => document.getElementById('main')?.focus()}>{t('a11y.skip')}</button>
      <nav className="nav" aria-label={t('nav.label')}>
        <div className="brand">
          {/* The wordmark fills with colour as the year's plan gets done. */}
          <span className="wordmark" style={{ ['--fill' as string]: `${percent}%` }} aria-hidden="true">
            2027
          </span>
          <span className="brand-note">
            {t('year.planBar')} {Math.round(percent)}%
            <br />
            {position.elapsedDays > 0 ? t('year.dayOf', { n: position.elapsedDays }) : t('year.notStarted')}
          </span>
        </div>
        {/* A phone shows the first four sections in the bar and keeps the rest under "More". */}
        <ul className={more ? 'open' : undefined}>
          {views.map((view) => (
            <li key={view} className={onBar(view) ? undefined : 'extra'}>
              <button type="button" data-view={view} aria-current={shown === view ? 'page' : undefined} onClick={() => { setMore(false); go(view); }}>
                <Icon name={view} size={22} />
                <span>{t(`nav.${view}`)}</span>
              </button>
            </li>
          ))}
          <li className="extra">
            <button type="button" className="nav-search" aria-keyshortcuts="Control+K Meta+K" onClick={() => { setMore(false); setPalette(true); }}>
              <Icon name="search" size={22} />
              <span>{t('cp.open')}</span>
            </button>
          </li>
          {extras.length > 0 && (
            <li className="more">
              <button type="button" aria-expanded={more} aria-current={!more && !onBar(shown) ? 'page' : undefined} onClick={() => setMore(!more)}>
                <Icon name={more ? 'close' : 'more'} size={22} />
                <span>{t(more ? 'common.close' : 'nav.more')}</span>
              </button>
            </li>
          )}
        </ul>
      </nav>
      <main className="main" id="main" tabIndex={-1} data-screen={screen}>
        {screen !== 'home' && (
          <Suspense fallback={null}>
            <Breadcrumbs />
          </Suspense>
        )}
        {offline && <p className="notice offline-note" role="status">{t('shell.offline')}</p>}
        {storageNotice && (
          <div className="notice error storage-notice" role="alert">
            <span>{t(`notice.${storageNotice}`)}</span>
            {storageNotice === 'otherTab' && (
              <button type="button" className="button small" onClick={() => window.location.reload()}>
                {t('notice.reload')}
              </button>
            )}
          </div>
        )}
        {(pwa.state === 'update' || pwa.state === 'stale') && (
          <div className="notice storage-notice" role="status">
            <span>{t(pwa.state === 'update' ? 'notice.update' : 'app.updateStale')}</span>
            <button type="button" className="button small" onClick={() => (pwa.state === 'update' ? void applyUpdate() : window.location.reload())}>
              {t(pwa.state === 'update' ? 'notice.updateNow' : 'notice.reload')}
            </button>
          </div>
        )}
        {SyncRunner && <SyncRunner />}
        {data.vault && <VaultKeeper />}
        <Shortcuts />
        <Reminders />
        {/* One boundary for every screen: the screen is a deferred value, so the open one stays until the next is ready. */}
        <Suspense fallback={<Skeleton />}>
          {screen === 'home' && <HomeView />}
          {screen === 'calendar' && <CalendarView />}
          {screen === 'tasks' && <TasksView />}
          {screen === 'study' && <StudyView />}
          {screen === 'goals' && <GoalsView />}
          {screen === 'life' && <LifeView />}
          {screen === 'dev' && <DevView />}
          {screen === 'kb' && <KnowledgeView />}
          {screen === 'tools' && <ToolsView />}
          {screen === 'settings' && <SettingsView />}
        </Suspense>
      </main>
      {aiOn && !aiOpen && (
        <button type="button" className="ai-launch" aria-keyshortcuts={hotkey.replace('Ctrl', 'Control')} title={`${t('ai.open')} (${hotkey})`} onClick={() => setAiOpen(true)}>
          <Icon name="ai" size={22} />
          <span>{t('ai.open')}</span>
        </button>
      )}
      {aiOn && aiOpen && AiPanel && <AiPanel />}
      {palette && (
        <Suspense fallback={null}>
          <CommandPalette onClose={() => setPalette(false)} />
        </Suspense>
      )}
    </div>
  );
}

export function App() {
  return (
    <StoreProvider>
      <Shell />
    </StoreProvider>
  );
}
