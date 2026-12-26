import { applyUpdate } from './pwa/pwa';
import { usePwa } from './ui/AppPanel';
import { lazy, Suspense, useDeferredValue, useState } from 'react';
import { summarize, yearPosition } from './domain/progress';
import { StoreProvider, useStore, type View } from './state/store';
import { CalendarView } from './ui/CalendarView';
import { Icon } from './ui/Icon';
import { ProfileForm } from './ui/ProfileForm';
import { Reminders } from './ui/Reminders';
import { HomeView } from './ui/HomeView';
import { TasksView } from './ui/TasksView';

// Screens that are not the first thing seen load when they are opened, so the start stays light.
const KnowledgeView = lazy(() => import('./ui/KnowledgeView').then((m) => ({ default: m.KnowledgeView })));
const DevView = lazy(() => import('./ui/DevView').then((m) => ({ default: m.DevView })));
const GoalsView = lazy(() => import('./ui/GoalsView').then((m) => ({ default: m.GoalsView })));
const LifeView = lazy(() => import('./ui/LifeView').then((m) => ({ default: m.LifeView })));
const SettingsView = lazy(() => import('./ui/SettingsView').then((m) => ({ default: m.SettingsView })));
const StudyView = lazy(() => import('./ui/StudyView').then((m) => ({ default: m.StudyView })));

/** How many sections fit in the bottom bar of a phone next to "More". */
const PRIMARY = 4;
const VIEWS: readonly View[] = ['home', 'calendar', 'tasks', 'goals', 'study', 'life', 'dev', 'kb', 'settings'];

function Shell() {
  const { data, today, i18n, route, go, storageNotice } = useStore();
  const pwa = usePwa();
  const [more, setMore] = useState(false);
  const { t } = i18n;
  const percent = summarize(data.tasks, today).percent;
  const position = yearPosition(today);

  const views = VIEWS.filter((view) => !data.settings.hiddenSections.includes(view));
  const shown = views.includes(route.view) ? route.view : 'home';
  // The menu follows the choice at once; the screen follows as soon as its code is there, and until then the open one stays.
  const screen = useDeferredValue(shown);

  // First run: set the app up for the person before showing an empty planner.
  if (!data.onboarded) return <ProfileForm mode="onboarding" />;

  return (
    <div className="app">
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
          {views.map((view, index) => (
            <li key={view} className={index >= PRIMARY ? 'extra' : undefined}>
              <button type="button" data-view={view} aria-current={shown === view ? 'page' : undefined} onClick={() => { setMore(false); go(view); }}>
                <Icon name={view} size={22} />
                <span>{t(`nav.${view}`)}</span>
              </button>
            </li>
          ))}
          {views.length > PRIMARY && (
            <li className="more">
              <button type="button" aria-expanded={more} aria-current={!more && views.indexOf(shown) >= PRIMARY ? 'page' : undefined} onClick={() => setMore(!more)}>
                <Icon name={more ? 'close' : 'more'} size={22} />
                <span>{t(more ? 'common.close' : 'nav.more')}</span>
              </button>
            </li>
          )}
        </ul>
      </nav>
      <main className="main" data-screen={screen}>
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
            <button type="button" className="button small" onClick={() => (pwa.state === 'update' ? applyUpdate() : window.location.reload())}>
              {t(pwa.state === 'update' ? 'notice.updateNow' : 'notice.reload')}
            </button>
          </div>
        )}
        <Reminders />
        {/* One boundary for every screen: the screen is a deferred value, so the open one stays until the next is ready. */}
        <Suspense fallback={<p className="muted">{t('app.loading')}</p>}>
          {screen === 'home' && <HomeView />}
          {screen === 'calendar' && <CalendarView />}
          {screen === 'tasks' && <TasksView />}
          {screen === 'study' && <StudyView />}
          {screen === 'goals' && <GoalsView />}
          {screen === 'life' && <LifeView />}
          {screen === 'dev' && <DevView />}
          {screen === 'kb' && <KnowledgeView />}
          {screen === 'settings' && <SettingsView />}
        </Suspense>
      </main>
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
