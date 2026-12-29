import { currentReading, dueCards, readPercent } from '../domain/kb';
import { lazy, Suspense, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { fatigueSignal } from '../domain/tools';
import { local } from '../storage/db';
import { missedTasks } from '../domain/adaptive';
import { addDays, clampToYear, isInYear, monthOf, yearDays, weekDays, weekdayOf } from '../domain/dates';
import { blocksOn, earlyStartOn, freeOn, layoutDay, modeOn, sleepConflictOn } from '../domain/day';
import { PlanNotices } from './PlanNotices';
import { DEFAULT_WIDGETS, newId, TASK_EXTRAS } from '../domain/defaults';
import { overlapsOn } from '../domain/events';
import { dayStats, summarize, yearPosition } from '../domain/progress';
import { dueToday } from '../domain/study';
import { upcomingDeadlines } from '../domain/tasks';
import { clock as clockText, toMinutes } from '../domain/time';
import { AdmissionTile } from './AdmissionTile';
import { currentStage, devDates, stageProgress } from '../domain/dev';
import { isActive, milestonesDue } from '../domain/goals';
import { useBackupAge } from './backup';
import { periodOf, reviewFacts } from '../domain/review';
import { ExamList } from './ExamList';
import { achievements } from '../domain/tools';
import { upcomingExams } from '../domain/exams';
import { HabitList } from './HabitList';
import { PrayerList } from './PrayerList';
import type { WidgetConfig, WidgetId } from '../domain/types';
import { useStore } from '../state/store';
import { ProgressBar } from './controls';
import { DayCell } from './DayCell';
import { taskTitle } from './taskTitle';
import { Icon } from './Icon';
import { useDropDrag } from './useDropDrag';
import { useJournal } from './vault';
const PlansChanged = lazy(() => import('./PlansChanged').then((m) => ({ default: m.PlansChanged })));
const CarryOverDialog = lazy(() => import('./PlansChanged').then((m) => ({ default: m.CarryOverDialog })));

/** Quick capture on the home screen: a thought written here lands in "Thoughts" of the tools. */
function ThoughtsTile() {
  const { data, dispatch, today, i18n, openTools } = useStore();
  const { t } = i18n;
  const [text, setText] = useState('');
  const [done, setDone] = useState(false);
  return (
    <div className="tile-inner">
      <h2>{t('widget.thoughts')}</h2>
      <form
        className="quick"
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          dispatch({ type: 'tools/save', list: 'dump', item: { id: newId(), text: text.trim(), createdAt: clampToYear(today) } });
          setText('');
          setDone(true);
        }}
      >
        <input type="text" className="grow" aria-label={t('home.thought')} placeholder={t('home.thought')} maxLength={2000} value={text} onChange={(e) => { setText(e.target.value); setDone(false); }} />
        <button type="submit" className="button" disabled={!text.trim()}>{t('home.thoughtAdd')}</button>
      </form>
      {done && <p className="muted" role="status">{t('home.thoughtSaved')}</p>}
      <button type="button" className="link" onClick={() => openTools('dump')}>{t('home.thoughts', { n: data.tools.dump.length })}</button>
    </div>
  );
}

/** Layouts of the home screen saved under a name: apply one, keep several, delete what is not needed. */
function Layouts() {
  const { data, dispatch, i18n } = useStore();
  const { t } = i18n;
  const [name, setName] = useState('');
  const look = data.settings.look;
  const save = () => {
    if (!name.trim() || look.layouts.length >= 10) return;
    dispatch({ type: 'settings/update', patch: { look: { ...look, layouts: [...look.layouts, { id: newId(), name: name.trim().slice(0, 60), widgets: data.settings.widgets.map((w) => ({ ...w })) }] } } });
    setName('');
  };
  return (
    <details className="stack sub-form layouts">
      <summary>{t('home.layouts')}{look.layouts.length > 0 ? ` (${look.layouts.length})` : ''}</summary>
      <form className="quick" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <input type="text" className="grow" aria-label={t('home.layoutName')} placeholder={t('home.layoutName')} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="button" disabled={!name.trim() || look.layouts.length >= 10}>{t('home.layoutSave')}</button>
      </form>
      {look.layouts.length > 0 && (
        <ul className="rows">
          {look.layouts.map((l) => (
            <li key={l.id} className="tool-row">
              <span className="grow">{l.name}</span>
              <button type="button" className="button small" aria-label={`${t('home.layoutApply')}: ${l.name}`} onClick={() => dispatch({ type: 'settings/update', patch: { widgets: l.widgets.map((w) => ({ ...w })) } })}>{t('home.layoutApply')}</button>
              <button type="button" className="button small" aria-label={`${t('home.layoutDelete')}: ${l.name}`} onClick={() => dispatch({ type: 'settings/update', patch: { look: { ...look, layouts: look.layouts.filter((x) => x.id !== l.id) } } })}>{t('home.layoutDelete')}</button>
            </li>
          ))}
        </ul>
      )}
      <p className="hint">{t('home.layoutsHint')}</p>
    </details>
  );
}

/**
 * Smart Recovery: when today's own records point to tiredness — a low energy mark in the journal or a short night —
 * the home screen offers, once a day, to look at a lighter day. It only opens the preview; nothing changes until the
 * person agrees, and "Not now" hides it until tomorrow.
 */
function RecoveryHint({ onLighten }: { onLighten: () => void }) {
  const { data, today, i18n } = useStore();
  const { t } = i18n;
  const [hidden, setHidden] = useState<string | null>(null);
  // Encrypted energy marks count only while they are open on this device.
  const { journal } = useJournal();
  useEffect(() => {
    void local.get<string>('recovery-hint').then((day) => setHidden(day ?? ''));
  }, []);
  const signal = fatigueSignal({ ...data, life: { ...data.life, journal } }, today);
  if (!signal || hidden === null || hidden === today) return null;
  return (
    <section className="panel recovery-hint" aria-label={t('rec.title')}>
      <p>{signal.reason === 'energy' ? t('rec.energy') : t('rec.sleep', { time: i18n.duration(signal.value) })}</p>
      <div className="actions">
        <button type="button" className="button primary" onClick={onLighten}>{t('rec.look')}</button>
        <button type="button" className="button" onClick={() => { setHidden(today); void local.set('recovery-hint', today); }}>{t('rec.later')}</button>
      </div>
    </section>
  );
}

/**
 * Mood and energy of this week, as marked by the person — only the marks, never the texts. Hidden with the wellbeing
 * section; when the person switched its summaries off, it says so and shows nothing.
 */
function MoodTile() {
  const { data, today, i18n, go, setLifeTab } = useStore();
  const { t } = i18n;
  const { journal, locked } = useJournal();
  const byDate = new Map(journal.map((j) => [j.date, j]));
  const week = weekDays(clampToYear(today), data.settings.weekStart).filter(isInYear);
  const open = () => { setLifeTab('feeling'); go('life'); };
  return (
    <div className="tile-inner">
      <header>
        <h2 id="tile-mood">{t('widget.mood')}</h2>
        <button type="button" className="link" onClick={open}>{t('home.moodOpen')}</button>
      </header>
      {!data.life.showStats ? (
        <p className="muted">{t('home.moodOff')}</p>
      ) : locked ? (
        <p className="muted">{t('home.moodLocked')}</p>
      ) : week.every((d) => !byDate.get(d)?.mood && !byDate.get(d)?.energy) ? (
        <p className="muted">{t('home.moodNone')}</p>
      ) : (
        <ul className="mood-week">
          {week.map((d) => {
            const entry = byDate.get(d);
            const label = `${i18n.weekdaysShort[weekdayOf(d)]}: ${entry?.mood || entry?.energy ? t('home.moodDay', { mood: entry?.mood ?? '—', energy: entry?.energy ?? '—' }) : t('home.moodEmpty')}`;
            return (
              <li key={d} aria-label={label} className={d === today ? 'today' : undefined}>
                <span className="mood-bar" style={{ blockSize: `${(entry?.mood ?? 0) * 20}%` }} aria-hidden="true" />
                <span className="mood-bar energy" style={{ blockSize: `${(entry?.energy ?? 0) * 20}%` }} aria-hidden="true" />
                <span className="week-name" aria-hidden="true">{i18n.weekdaysShort[weekdayOf(d)]}</span>
              </li>
            );
          })}
        </ul>
      )}
      {data.life.showStats && <p className="hint">{t('home.moodLegend')}</p>}
    </div>
  );
}

/** The latest achievements — written down by the person or reached goals and stages — and how many. No scores. */
function AchievementsTile() {
  const { data, i18n, openTools } = useStore();
  const { t } = i18n;
  const list = achievements(data).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  return (
    <div className="tile-inner">
      <header>
        <h2 id="tile-achievements">{t('widget.achievements')}</h2>
        <button type="button" className="link" onClick={() => openTools('achievements')}>{t('home.achOpen')}</button>
      </header>
      {list.length === 0 ? (
        <p className="muted">{t('home.achNone')}</p>
      ) : (
        <>
          <p>{t('home.achCount', { n: list.length })}</p>
          <ul className="rows">
            {list.slice(0, 3).map((a) => (
              <li key={a.key}>
                <span className="grow">{a.title}</span>
                {a.date && <span className="muted">{i18n.date(a.date, { day: 'numeric', month: 'short' })}</span>}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** The dashboard: today, the week, the month and the year at a glance. Every number comes from real data. */
export function HomeView() {
  const { data, dispatch, today, now, i18n, go, tasksByDate, tasksByGoal, limitFor, setStudyTab, setLifeTab, openReview, setDevTab, openProject, openKb, setKbTab } = useStore();
  const hiddenKb = data.settings.hiddenSections.includes('kb');
  const reading = currentReading(data.kb.materials);
  const cardsDue = data.settings.hiddenSections.includes('kb.cards') ? 0 : dueCards(data.kb.cards, today).length;
  const hiddenDev = data.settings.hiddenSections.includes('dev');
  const { t } = i18n;
  const [dialog, setDialog] = useState<'plans' | 'carry' | 'light' | null>(null);
  const [quick, setQuick] = useState('');
  const [customizing, setCustomizing] = useState(false);

  const day = clampToYear(today);
  const goals = new Map(data.goals.map((g) => [g.id, g]));
  const position = yearPosition(today);
  const total = summarize(data.tasks, today);
  const tasks = tasksByDate.get(day) ?? [];
  const layout = layoutDay(data, day, tasks);
  const clock = new Intl.DateTimeFormat(i18n.locale, { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: data.settings.timeZone }).format(now);
  const nowMinutes = toMinutes(clock.slice(0, 5).replace('.', ':'));
  const next = day === today ? blocksOn(data, day).find((b) => b.start > nowMinutes) : blocksOn(data, day)[0];
  const stats = dayStats(tasks, day, today, limitFor(day));
  const week = weekDays(day, data.settings.weekStart).filter(isInYear);
  const month = monthOf(day);
  const monthItems = data.monthPlans[String(month)] ?? [];
  const missed = missedTasks(data, today);
  const sleep = sleepConflictOn(data, day, tasks);
  const overlaps = overlapsOn(data, day);
  const mode = modeOn(data, day);

  const addQuick = (event: FormEvent) => {
    event.preventDefault();
    const title = quick.trim();
    if (!title) return;
    dispatch({
      type: 'task/add',
      task: { ...TASK_EXTRAS, id: newId(), goalId: null, title, date: day, minutes: 30, slot: 'day', time: null, status: 'planned', doneMinutes: null, origin: 'manual', locked: false, patternDate: null },
    });
    setQuick('');
  };

  const widgets = data.settings.widgets;
  const setWidgets = (next: WidgetConfig[]) => dispatch({ type: 'settings/update', patch: { widgets: next } });
  const move = (index: number, by: -1 | 1) => {
    const next = [...widgets];
    const [item] = next.splice(index, 1);
    next.splice(index + by, 0, item!);
    setWidgets(next);
  };
  // Dropping a widget on another one puts it in that place. The arrows in the panel do the same from the keyboard.
  const drag = useDropDrag((id, target) => {
    const from = widgets.findIndex((w) => w.id === id);
    const to = widgets.findIndex((w) => w.id === target);
    if (from < 0 || to < 0 || from === to) return;
    const next = [...widgets];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item!);
    setWidgets(next);
  });
  const dueNow = dueToday(data.study, today);
  const reviewDue = dueNow.cards.length + dueNow.mistakes.length;
  const deadlines = upcomingDeadlines(data.tasks, addDays(day, 14));
  const stagesDue = milestonesDue(data.goals, addDays(day, 14));
  const devDue = hiddenDev ? [] : devDates(data.dev.projects, data.dev.grants, day, addDays(day, 14));
  const backup = useBackupAge(now);
  const backupDue = backup.due && (data.tasks.length > 0 || data.goals.length > 0);
  const weekFacts = reviewFacts(data, periodOf('week', day), today);
  const hasNotices =
    Boolean(sleep) || Boolean(earlyStartOn(data, day, tasks)) || layout.placed.some((p) => p.clash) || overlaps.length > 0 || layout.unplaced.length > 0 || missed.length > 0 || backupDue;

  const tiles: Record<WidgetId, ReactNode> = {
    thoughts: <ThoughtsTile />,
    mood: ['life', 'life.feeling'].some((id) => data.settings.hiddenSections.includes(id)) ? null : <MoodTile />,
    achievements: ['tools', 'tools.achievements'].some((id) => data.settings.hiddenSections.includes(id)) ? null : <AchievementsTile />,
    // The tile appears once there is something to continue or to review; an empty library gets no tile.
    knowledge: hiddenKb || (!reading && data.kb.cards.length === 0) ? null : (
        <div className="tile-inner">
          <header>
            <h2 id="tile-knowledge">{t('widget.knowledge')}</h2>
            <button type="button" className="link" onClick={() => { openKb(null); go('kb'); }}>{t('home.kb.open')}</button>
          </header>
          <ul className="mini-goals">
            {reading && (
              <li>
                <span className="muted">{t('home.kb.continue')}</span>
                {reading.kind === 'paper'
                  ? <span>{reading.title}</span>
                  : <button type="button" className="link" onClick={() => openKb({ type: 'material', id: reading.id })}>{reading.title}</button>}
                {readPercent(reading) !== null && <ProgressBar percent={readPercent(reading) ?? 0} label={t('kb.progressOf', { title: reading.title })} />}
              </li>
            )}
            {data.kb.cards.length > 0 && !data.settings.hiddenSections.includes('kb.cards') && (
              <li>
                <span>{cardsDue > 0 ? t('home.kb.cards', { n: cardsDue }) : t('home.kb.noCards')}</span>
                {cardsDue > 0 && <button type="button" className="link" onClick={() => { openKb(null); setKbTab('cards'); go('kb'); }}>{t('home.kb.review')}</button>}
              </li>
            )}
          </ul>
        </div>
    ),
    projects: hiddenDev || !['active', 'idea'].some((state) => data.dev.projects.some((p) => p.state === state)) ? null : (
        <div className="tile-inner">
          <header>
            <h2 id="tile-projects">{t('widget.projects')}</h2>
            <button type="button" className="link" onClick={() => { setDevTab('projects'); openProject(null); go('dev'); }}>
              {t('home.allProjects')}
            </button>
          </header>
          <ul className="mini-goals">
            {data.dev.projects.filter((p) => p.state === 'active').slice(0, 4).map((p) => {
              const progress = stageProgress(p);
              const stage = currentStage(p);
              return (
                <li key={p.id}>
                  <button type="button" className="link" onClick={() => { setDevTab('projects'); openProject(p.id); go('dev'); }}>{p.name}</button>
                  <span className="muted">{stage ? stage.title : t('stg.none')}</span>
                  {progress.percent !== null && <ProgressBar percent={progress.percent} label={t('stg.progressOf', { name: p.name })} />}
                </li>
              );
            })}
          </ul>
        </div>
    ),
    review: (
        <div className="tile-inner">
          <header>
            <h2 id="tile-review">{t('widget.review')}</h2>
            <button type="button" className="link" onClick={() => openReview('week', day)}>
              {t('rv.openWeek')}
            </button>
          </header>
          {weekFacts.plan.sessions === 0 ? (
            <p className="muted">{t('rv.noPlan')}</p>
          ) : (
            <>
              <p>{t('goals.done', { done: i18n.duration(weekFacts.plan.doneMinutes), planned: i18n.duration(weekFacts.plan.plannedMinutes) })}</p>
              <ProgressBar percent={weekFacts.plan.percent} label={t('widget.review')} />
            </>
          )}
          <p className="muted">{t('rv.restN', { rest: weekFacts.restDays, free: weekFacts.freeDays, easy: weekFacts.easyDays })}</p>
          <div className="actions">
            <button type="button" className="button small" onClick={() => openReview('month', day)}>
              {t('rv.openMonth')}
            </button>
          </div>
          <p className="hint">{t('rv.tileHint')}</p>
        </div>
    ),
    prayers: ['life', 'life.spirit'].some((id) => data.settings.hiddenSections.includes(id)) ? null : (
        <div className="tile-inner">
          <header>
            <h2 id="tile-prayers">{t('widget.prayers')}</h2>
            <button type="button" className="link" onClick={() => { setLifeTab('spirit'); go('life'); }}>
              {t('pray.open')}
            </button>
          </header>
          {data.spirit.place ? <PrayerList date={day} /> : <p className="muted">{t('pray.noPlace')}</p>}
        </div>
    ),
    habits: (
        <div className="tile-inner">
          <header>
            <h2 id="tile-habits">{t('widget.habits')}</h2>
            <button type="button" className="link" onClick={() => go('life')}>
              {t('hab.open')}
            </button>
          </header>
          <HabitList date={day} empty={t(data.life.habits.some((h) => !h.archived) ? 'hab.noneToday' : 'hab.none')} />
        </div>
    ),
    admission: <AdmissionTile onOpen={() => { setStudyTab('admission'); go('study'); }} />,
    today: (
        <div className="tile-inner">
          <header>
            <h2 id="tile-today">{t('home.today')}</h2>
            <button type="button" className="link" onClick={() => go('calendar', day, 'day')}>
              {t('home.openDay')}
            </button>
          </header>
          {layout.blocks.length + tasks.length === 0 ? (
            <p className="muted">{t('home.nothingToday')}</p>
          ) : (
            <ul className="agenda">
              {[
                ...layout.blocks.map((b) => ({ key: b.event.id, start: b.start, end: b.end, title: b.event.title, task: null })),
                ...layout.placed.map((p) => ({ key: p.task.id, start: p.start, end: p.end, title: taskTitle(p.task, goals), task: p.task })),
              ]
                .sort((a, b) => a.start - b.start)
                .map((item) => (
                  <li key={item.key} className={item.task ? `agenda-task ${item.task.status}` : 'agenda-event'}>
                    <span className="agenda-time">{clockText(item.start)}</span>
                    {item.task ? (
                      <label>
                        <input
                          type="checkbox"
                          className="check small"
                          checked={item.task.status === 'done'}
                          onChange={() => dispatch({ type: 'task/status', id: item.task!.id, status: item.task!.status === 'done' ? 'planned' : 'done' })}
                        />
                        <span>{item.title}</span>
                      </label>
                    ) : (
                      <span>{item.title}</span>
                    )}
                    <span className="muted">{i18n.duration(item.end - item.start)}</span>
                  </li>
                ))}
            </ul>
          )}
          <form className="quick" onSubmit={addQuick}>
            <input value={quick} onChange={(e) => setQuick(e.target.value)} placeholder={t('home.quickPlaceholder')} aria-label={t('home.quick')} maxLength={120} />
            <button type="submit" className="button">
              {t('home.add')}
            </button>
          </form>
        </div>
    ),
    year: (
        <div className="tile-inner">
          <h2 id="tile-year">2027</h2>
          <p className="figure">
            {position.elapsedDays}
            <span>{t('home.daysPassed')}</span>
          </p>
          <p className="figure small">
            {365 - position.elapsedDays}
            <span>{t('home.daysLeft')}</span>
          </p>
          <ProgressBar percent={position.percent} label={t('year.timeBar')} tone="time" />
          <p className="muted">
            {t('year.planBar')} {total.sessions > 0 ? `${Math.round(total.percent)}%` : t('month.noData')}
          </p>
          <ProgressBar percent={total.percent} label={t('year.planBar')} />
        </div>
    ),
    next: (
        <div className="tile-inner">
          <h2 id="tile-next">{t('home.next')}</h2>
          {next ? (
            <>
              <p className="figure small">{next.event.title}</p>
              <p className="muted">
                {clockText(next.event.start)}–{clockText(next.event.end)}
              </p>
            </>
          ) : (
            <p className="muted">{t('home.noNext')}</p>
          )}
          <h2>{t('home.free')}</h2>
          <p className="muted">{t('home.freeText', { free: i18n.duration(freeOn(data, day)), cap: i18n.duration(limitFor(day)) })}</p>
          <p className="muted">{t('day.load', { planned: i18n.duration(stats.plannedMinutes), limit: i18n.duration(limitFor(day)) })}</p>
        </div>
    ),
    notices: hasNotices ? (
          <div className="tile-inner attention">
            <h2 id="tile-notices">{t('home.notices')}</h2>
            {sleep && (
              <p>
                {t('cal.sleepConflict', { end: sleep.lastEnd, available: i18n.duration(sleep.availableMinutes), target: i18n.duration(sleep.targetMinutes) })}{' '}
                {t('onb.conflictAdvice')}
              </p>
            )}
            {overlaps.map(([a, b]) => (
              <p key={a.id + b.id}>{t('cal.overlap', { a: a.title, b: b.title })}</p>
            ))}
            <PlanNotices data={data} date={day} tasks={tasks} placed={layout.placed} title={(task) => taskTitle(task, goals)} className="" />
            {layout.unplaced.length > 0 && <p>{t('cal.noTimeHint')}</p>}
            {backupDue && (
              <div className="actions">
                <p>{backup.days === null ? t('bk.noticeNever') : t('bk.notice', { n: backup.days })}</p>
                <button type="button" className="button small" onClick={() => go('settings')}>
                  {t('bk.toSettings')}
                </button>
              </div>
            )}
            {missed.length > 0 && (
              <div className="actions">
                <p>{t('carry.text', { n: missed.length })}</p>
                <button type="button" className="button small" onClick={() => setDialog('carry')}>
                  {t('carry.button')}
                </button>
              </div>
            )}
          </div>
    ) : null,
    week: (
        <div className="tile-inner">
          <h2 id="tile-week">{t('home.week')}</h2>
          <div className="week">
            {weekDays(day, data.settings.weekStart).map((d) => {
              const s = dayStats(tasksByDate.get(d), d, today, limitFor(d));
              return (
                <button key={d} type="button" className={`week-day ${s.state}${d === today ? ' today' : ''}`} disabled={!isInYear(d)} onClick={() => go('calendar', d, 'day')}>
                  <span className="week-name">{i18n.weekdaysShort[weekdayOf(d)]}</span>
                  <span className="week-num">{Number(d.slice(8))}</span>
                  <span className="week-dot" aria-hidden="true" />
                </button>
              );
            })}
          </div>
          <h2>{t('home.weekGoals')}</h2>
          {data.goals.filter(isActive).length === 0 ? (
            <p className="muted">{t('home.noGoals')}</p>
          ) : (
            <ul className="mini-goals">
              {data.goals.filter(isActive).map((goal) => {
                const p = summarize((tasksByGoal.get(goal.id) ?? []).filter((task) => week.includes(task.date)), today);
                return (
                  <li key={goal.id} style={{ ['--gh' as string]: goal.hue }}>
                    <span>{goal.title}</span>
                    <span className="muted">{p.sessions > 0 ? t('month.goalsDone', { done: p.sessionsDone, n: p.sessions }) : t('month.noData')}</span>
                    <ProgressBar percent={p.percent} label={goal.title} />
                  </li>
                );
              })}
            </ul>
          )}
        </div>
    ),
    month: (
        <div className="tile-inner">
          <header>
            <h2 id="tile-month">{t('home.month', { month: i18n.months[month - 1]! })}</h2>
            <button type="button" className="link" onClick={() => go('calendar', day, 'month')}>
              {t('cal.mode.month')}
            </button>
          </header>
          {monthItems.length === 0 ? (
            <p className="muted">{t('home.noMonth')}</p>
          ) : (
            <ul className="checklist">
              {monthItems.map((item) => (
                <li key={item.id}>
                  <label className={item.done ? 'done' : undefined}>
                    <input
                      type="checkbox"
                      className="check small"
                      checked={item.done}
                      onChange={() => dispatch({ type: 'month/set', month, items: monthItems.map((x) => (x.id === item.id ? { ...x, done: !x.done } : x)) })}
                    />
                    <span>{item.text}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
    ),
    map: (
        <div className="tile-inner">
          <header>
            <h2 id="tile-map">{t('home.year')}</h2>
            <button type="button" className="link" onClick={() => go('calendar', day, 'year')}>
              {t('cal.mode.year')}
            </button>
          </header>
          <div className="year-strip">
            {yearDays().map((d) => (
              <DayCell key={d} date={d} />
            ))}
          </div>
        </div>
    ),
    study: (
        <div className="tile-inner">
          <header>
            <h2 id="tile-study">{t('widget.study')}</h2>
            <button type="button" className="link" onClick={() => { setStudyTab('overview'); go('study'); }}>
              {t('home.study')}
            </button>
          </header>
          <p className={reviewDue > 0 ? undefined : 'muted'}>{reviewDue > 0 ? t('st.due', { n: reviewDue }) : t('st.nothingDue')}</p>
        </div>
    ),
    deadlines: (
        <div className="tile-inner">
          <h2 id="tile-deadlines">{t('widget.deadlines')}</h2>
          {!data.settings.hiddenSections.includes('study') && <ExamList exams={upcomingExams(data.study.exams, day, 30)} withDate />}
          {deadlines.length + stagesDue.length + devDue.length + upcomingExams(data.study.exams, day, 30).length === 0 ? (
            <p className="muted">{t('home.noDeadlines')}</p>
          ) : (
            <ul className="agenda">
              {deadlines.slice(0, 6).map((task) => (
                <li key={task.id} className="agenda-event">
                  <span className={task.deadline! < day ? 'agenda-time late' : 'agenda-time'}>{i18n.date(task.deadline!, { day: 'numeric', month: 'short' })}</span>
                  <span>{taskTitle(task, goals)}</span>
                  <span className="muted">{t(`status.${task.status}`)}</span>
                </li>
              ))}
              {devDue.slice(0, 4).map((item) => (
                <li key={`${item.kind}${item.title}${item.date}`} className="agenda-event">
                  <span className="agenda-time">{i18n.date(item.date, { day: 'numeric', month: 'short' })}</span>
                  <span>{item.title}</span>
                  <span className="muted">{item.kind === 'stage' ? t('dev.stageOf', { name: item.of }) : t(item.confirmed ? 'gr.deadlineOf' : 'gr.deadlineOfUnconfirmed')}</span>
                </li>
              ))}
              {stagesDue.slice(0, 4).map(({ goal, milestone }) => (
                <li key={milestone.id} className="agenda-event">
                  <span className="agenda-time">{i18n.date(milestone.due!, { day: 'numeric', month: 'short' })}</span>
                  <span>{milestone.title}</span>
                  <span className="muted">{t('home.stageOf', { goal: goal.title })}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
    ),
  };

  return (
    <section className="view home-view">
      <header className="view-head">
        <div>
          <h1>{i18n.date(day, { weekday: 'long', day: 'numeric', month: 'long' })}</h1>
          <p className="subhead">
            {today === day ? clockText(nowMinutes) : position.daysUntilStart > 0 ? t('year.before', { n: position.daysUntilStart }) : t('year.after')}
            {mode !== 'normal' && <span className="tag mode">{t(`mode.${mode}`)}</span>}
          </p>
        </div>
        <div className="actions">
          <button type="button" className="button" aria-pressed={customizing} onClick={() => setCustomizing((on) => !on)}>
            <Icon name="settings" size={18} /> {t('home.customize')}
          </button>
          <button type="button" className="button primary" onClick={() => setDialog('plans')}>
            <Icon name="shuffle" size={18} /> {t('plans.button')}
          </button>
        </div>
      </header>

      {isInYear(today) && <RecoveryHint onLighten={() => setDialog('light')} />}

      {customizing && (
        <section className="panel" aria-label={t('home.customize')}>
          <ul className="widget-config">
            {widgets.map((w, index) => (
              <li key={w.id}>
                <label className="toggle">
                  <input type="checkbox" checked={w.visible} onChange={() => setWidgets(widgets.map((x) => (x.id === w.id ? { ...x, visible: !x.visible } : x)))} />
                  <span>{t(`widget.${w.id}`)}</span>
                </label>
                <select className="narrow-select" value={w.size} aria-label={t('home.size', { title: t(`widget.${w.id}`) })} onChange={(e) => setWidgets(widgets.map((x) => (x.id === w.id ? { ...x, size: Number(e.target.value) as WidgetConfig['size'] } : x)))}>
                  {([1, 2, 4] as const).map((n) => (
                    <option key={n} value={n}>
                      {t(`home.size.${n}`)}
                    </option>
                  ))}
                </select>
                <button type="button" className="icon-button" aria-label={t('home.up', { title: t(`widget.${w.id}`) })} disabled={index === 0} onClick={() => move(index, -1)}>
                  <Icon name="left" />
                </button>
                <button type="button" className="icon-button" aria-label={t('home.down', { title: t(`widget.${w.id}`) })} disabled={index === widgets.length - 1} onClick={() => move(index, 1)}>
                  <Icon name="right" />
                </button>
              </li>
            ))}
          </ul>
          <div className="actions">
            <button type="button" className="button" onClick={() => setWidgets(DEFAULT_WIDGETS.map((w) => ({ ...w })))}>
              {t('home.reset')}
            </button>
          </div>
          <Layouts />
        </section>
      )}

      <div className="bento">
        {widgets
          .filter((w) => w.visible && tiles[w.id])
          .map((w) => (
            <article
              key={w.id}
              aria-labelledby={`tile-${w.id}`}
              data-drop={w.id}
              className={`tile size-${w.size}${w.id === 'notices' ? ' attention' : ''}${drag.over === w.id && drag.dragging !== w.id ? ' drop' : ''}`}
              style={drag.style(w.id)}
            >
              {customizing && (
                <button {...drag.handle(w.id, t('drag.widget', { title: t(`widget.${w.id}`) }))} className="grip tile-grip">
                  <Icon name="grip" size={18} />
                </button>
              )}
              {tiles[w.id]}
            </article>
          ))}
      </div>

      <Suspense fallback={null}>
        {dialog === 'plans' && <PlansChanged date={day} onClose={() => setDialog(null)} />}
        {dialog === 'light' && <PlansChanged date={day} initial="low" onClose={() => setDialog(null)} />}
        {dialog === 'carry' && <CarryOverDialog onClose={() => setDialog(null)} />}
      </Suspense>
    </section>
  );
}
