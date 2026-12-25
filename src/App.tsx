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

const VIEWS: readonly View[] = ['home', 'calendar', 'tasks', 'goals', 'study', 'life', 'settings'];

function Shell() {
  const { data, today, i18n, route, go, storageNotice } = useStore();
  const { t } = i18n;
  const percent = summarize(data.tasks, today).percent;
  const position = yearPosition(today);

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
        <ul>
          {VIEWS.map((view) => (
            <li key={view}>
              <button type="button" aria-current={route.view === view ? 'page' : undefined} onClick={() => go(view)}>
                <Icon name={view} size={22} />
                <span>{t(`nav.${view}`)}</span>
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <main className="main">
        {storageNotice && (
          <p className="notice error" role="alert">
            {t(`notice.${storageNotice}`)}
          </p>
        )}
        <Reminders />
        {route.view === 'home' && <HomeView />}
        {route.view === 'calendar' && <CalendarView />}
        {route.view === 'tasks' && <TasksView />}
        {route.view === 'study' && <StudyView />}
        {route.view === 'goals' && <GoalsView />}
        {route.view === 'life' && <LifeView />}
        {route.view === 'settings' && <SettingsView />}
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
