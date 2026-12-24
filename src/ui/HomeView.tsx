import { useState, type FormEvent } from 'react';
import { missedTasks } from '../domain/adaptive';
import { clampToYear, isInYear, monthOf, weekOf, yearDays } from '../domain/dates';
import { blocksOn, freeOn, layoutDay, modeOn, sleepConflictOn } from '../domain/day';
import { newId } from '../domain/defaults';
import { overlapsOn } from '../domain/events';
import { dayStats, summarize, yearPosition } from '../domain/progress';
import { fromMinutes, toMinutes } from '../domain/time';
import { useStore } from '../state/store';
import { ProgressBar } from './controls';
import { DayCell } from './DayCell';
import { taskTitle } from './DayView';
import { Icon } from './Icon';
import { CarryOverDialog, PlansChanged } from './PlansChanged';

/** The dashboard: today, the week, the month and the year at a glance. Every number comes from real data. */
export function HomeView() {
  const { data, dispatch, today, now, i18n, go, tasksByDate, tasksByGoal, limitFor } = useStore();
  const { t } = i18n;
  const [dialog, setDialog] = useState<'plans' | 'carry' | null>(null);
  const [quick, setQuick] = useState('');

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
  const week = weekOf(day).filter(isInYear);
  const month = monthOf(day);
  const monthItems = data.monthPlans[String(month)] ?? [];
  const missed = missedTasks(data, today);
  const sleep = sleepConflictOn(data, day);
  const overlaps = overlapsOn(data, day);
  const mode = modeOn(data, day);

  const addQuick = (event: FormEvent) => {
    event.preventDefault();
    const title = quick.trim();
    if (!title) return;
    dispatch({
      type: 'task/add',
      task: { id: newId(), goalId: null, title, date: day, minutes: 30, slot: 'day', time: null, status: 'planned', doneMinutes: null, origin: 'manual', locked: false, patternDate: null },
    });
    setQuick('');
  };

  return (
    <section className="view home-view">
      <header className="view-head">
        <div>
          <h1>{i18n.date(day, { weekday: 'long', day: 'numeric', month: 'long' })}</h1>
          <p className="subhead">
            {today === day ? clock : position.daysUntilStart > 0 ? t('year.before', { n: position.daysUntilStart }) : t('year.after')}
            {mode !== 'normal' && <span className="tag mode">{t(`mode.${mode}`)}</span>}
          </p>
        </div>
        <button type="button" className="button primary" onClick={() => setDialog('plans')}>
          <Icon name="shuffle" size={18} /> {t('plans.button')}
        </button>
      </header>

      <div className="bento">
        <article className="tile span-2" aria-labelledby="tile-today">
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
                    <span className="agenda-time">{fromMinutes(item.start)}</span>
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
        </article>

        <article className="tile" aria-labelledby="tile-year">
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
        </article>

        <article className="tile" aria-labelledby="tile-next">
          <h2 id="tile-next">{t('home.next')}</h2>
          {next ? (
            <>
              <p className="figure small">{next.event.title}</p>
              <p className="muted">
                {next.event.start}–{next.event.end}
              </p>
            </>
          ) : (
            <p className="muted">{t('home.noNext')}</p>
          )}
          <h2>{t('home.free')}</h2>
          <p className="muted">{t('home.freeText', { free: i18n.duration(freeOn(data, day)), cap: i18n.duration(limitFor(day)) })}</p>
          <p className="muted">{t('day.load', { planned: i18n.duration(stats.plannedMinutes), limit: i18n.duration(limitFor(day)) })}</p>
        </article>

        {(sleep || overlaps.length > 0 || layout.unplaced.length > 0 || missed.length > 0) && (
          <article className="tile span-2 attention" aria-labelledby="tile-notices">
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
            {layout.unplaced.length > 0 && <p>{t('cal.noTimeHint')}</p>}
            {missed.length > 0 && (
              <div className="actions">
                <p>{t('carry.text', { n: missed.length })}</p>
                <button type="button" className="button small" onClick={() => setDialog('carry')}>
                  {t('carry.button')}
                </button>
              </div>
            )}
          </article>
        )}

        <article className="tile span-2" aria-labelledby="tile-week">
          <h2 id="tile-week">{t('home.week')}</h2>
          <div className="week">
            {weekOf(day).map((d, index) => {
              const s = dayStats(tasksByDate.get(d), d, today, limitFor(d));
              return (
                <button key={d} type="button" className={`week-day ${s.state}${d === today ? ' today' : ''}`} disabled={!isInYear(d)} onClick={() => go('calendar', d, 'day')}>
                  <span className="week-name">{i18n.weekdaysShort[index]}</span>
                  <span className="week-num">{Number(d.slice(8))}</span>
                  <span className="week-dot" aria-hidden="true" />
                </button>
              );
            })}
          </div>
          <h2>{t('home.weekGoals')}</h2>
          {data.goals.length === 0 ? (
            <p className="muted">{t('home.noGoals')}</p>
          ) : (
            <ul className="mini-goals">
              {data.goals.map((goal) => {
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
        </article>

        <article className="tile span-2" aria-labelledby="tile-month">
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
        </article>

        <article className="tile span-4" aria-labelledby="tile-map">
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
        </article>
      </div>

      {dialog === 'plans' && <PlansChanged date={day} onClose={() => setDialog(null)} />}
      {dialog === 'carry' && <CarryOverDialog onClose={() => setDialog(null)} />}
    </section>
  );
}
