import { useState } from 'react';
import { summarize, yearPosition } from './domain/progress';
import { StoreProvider, useStore, type View } from './state/store';
import { CalendarView } from './ui/CalendarView';
import { GoalsView } from './ui/GoalsView';
import { Icon } from './ui/Icon';
import { LifeView } from './ui/LifeView';
import { ProfileForm } from './ui/ProfileForm';
import { Reminders } from './ui/Reminders';
import { SettingsView } from './ui/SettingsView';
import { HomeView } from './ui/HomeView';
import { StudyView } from './ui/StudyView';
import { TasksView } from './ui/TasksView';

/** How many sections fit in the bottom bar of a phone next to "More". */
const PRIMARY = 4;
const VIEWS: readonly View[] = ['home', 'calendar', 'tasks', 'goals', 'study', 'life', 'settings'];

function Shell() {
  const { data, today, i18n, route, go, storageNotice } = useStore();
  const [more, setMore] = useState(false);
  const { t } = i18n;
  const percent = summarize(data.tasks, today).percent;
  const position = yearPosition(today);

  const views = VIEWS.filter((view) => !data.settings.hiddenSections.includes(view));
  const shown = views.includes(route.view) ? route.view : 'home';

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
              <button type="button" aria-current={shown === view ? 'page' : undefined} onClick={() => { setMore(false); go(view); }}>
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
      <main className="main">
        {storageNotice && (
          <p className="notice error" role="alert">
            {t(`notice.${storageNotice}`)}
          </p>
        )}
        <Reminders />
        {shown === 'home' && <HomeView />}
        {shown === 'calendar' && <CalendarView />}
        {shown === 'tasks' && <TasksView />}
        {shown === 'study' && <StudyView />}
        {shown === 'goals' && <GoalsView />}
        {shown === 'life' && <LifeView />}
        {shown === 'settings' && <SettingsView />}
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
