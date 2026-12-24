import { useState } from 'react';
import { addDays, clampToYear, daysInMonth, isInYear, isValidISO, monthDays, monthOf, toISO, weekdayOf, weekOf, YEAR, YEAR_END, YEAR_START } from '../domain/dates';
import { layoutDay, modeOn, routineOf, sleepConflictOn } from '../domain/day';
import { newId } from '../domain/defaults';
import { eventsOn, isHoliday, overlapsOn } from '../domain/events';
import { dayStats, summarize } from '../domain/progress';
import { fromMinutes } from '../domain/time';
import type { ISODate, ScheduleEvent, Task } from '../domain/types';
import { useStore, type CalendarMode } from '../state/store';
import { ProgressBar, Segmented } from './controls';
import { DayCell } from './DayCell';
import { DayView, taskTitle } from './DayView';
import { EventForm } from './EventForm';
import { Icon } from './Icon';
import { PlansChanged } from './PlansChanged';
import { TaskForm } from './TaskForm';
import { YearView } from './YearView';

const MODES: readonly CalendarMode[] = ['day', 'week', 'month', 'year'];
const PX_PER_MINUTE = 0.85;

type OpenEvent = (event: ScheduleEvent, date: ISODate) => void;

/** Hour-by-hour picture of a day: events keep their times, tasks take the free gaps. */
function DayTimeline({ date, onEvent }: { date: ISODate; onEvent: OpenEvent }) {
  const { data, dispatch, today, i18n, tasksByDate } = useStore();
  const { t } = i18n;
  const [editing, setEditing] = useState<Task | null>(null);
  const goals = new Map(data.goals.map((g) => [g.id, g]));
  const { blocks, placed, unplaced } = layoutDay(data, date, tasksByDate.get(date) ?? []);
  const routine = routineOf(data);
  const spans = [...blocks, ...placed];
  const from = Math.floor(Math.min(routine.wake, ...spans.map((s) => s.start)) / 60) * 60;
  const to = Math.ceil(Math.max(routine.bed, ...spans.map((s) => s.end)) / 60) * 60;
  const top = (minutes: number) => (minutes - from) * PX_PER_MINUTE;
  const hours = Array.from({ length: (to - from) / 60 + 1 }, (_, i) => from + i * 60);
  const sleep = sleepConflictOn(data, date);
  const overlaps = overlapsOn(data, date);

  return (
    <section className="timeline-wrap" aria-label={t('cal.timeline')}>
      <div className="timeline" style={{ height: top(to) }}>
        {hours.map((h) => (
          <div key={h} className="hour" style={{ top: top(h) }}>
            <span>{fromMinutes(h)}</span>
          </div>
        ))}
        <div className="night" style={{ top: top(routine.close), height: top(to) - top(routine.close) }}>
          <span>{routine.close < routine.bed ? t('cal.windDown') : t('cal.sleep')}</span>
        </div>
        {blocks.map((b) => (
          <button
            key={b.event.id}
            type="button"
            className={`block event cat-${b.event.category}`}
            style={{ top: top(b.start), height: Math.max(22, (b.end - b.start) * PX_PER_MINUTE) }}
            aria-label={t('event.open', { title: b.event.title, start: b.event.start, end: b.event.end })}
            onClick={() => onEvent(b.event, date)}
          >
            <strong>{b.event.title}</strong>
            <span>
              {b.event.start}–{b.event.end}
            </span>
          </button>
        ))}
        {placed.map((p) => {
          const goal = p.task.goalId ? goals.get(p.task.goalId) : undefined;
          const title = taskTitle(p.task, goals);
          return (
            <div
              key={p.task.id}
              className={`block task ${p.task.status}${p.clash ? ' clash' : ''}`}
              style={{ top: top(p.start), height: Math.max(26, (p.end - p.start) * PX_PER_MINUTE), ...(goal ? { ['--gh' as string]: goal.hue } : {}) }}
            >
              <input
                type="checkbox"
                className="check small"
                checked={p.task.status === 'done'}
                aria-label={t(p.task.status === 'done' ? 'day.markUndone' : 'day.markDone', { title })}
                onChange={() => dispatch({ type: 'task/status', id: p.task.id, status: p.task.status === 'done' ? 'planned' : 'done' })}
              />
              <button type="button" className="block-title" onClick={() => setEditing(p.task)}>
                <strong>{title}</strong>
                <span>
                  {fromMinutes(p.start)}–{fromMinutes(p.end)}
                </span>
              </button>
            </div>
          );
        })}
      </div>
      {sleep && (
        <p className="notice warn" role="status">
          <Icon name="warn" size={18} />
          <span>
            {t('cal.sleepConflict', { end: sleep.lastEnd, available: i18n.duration(sleep.availableMinutes), target: i18n.duration(sleep.targetMinutes) })}{' '}
            {t('onb.conflictAdvice')}
          </span>
        </p>
      )}
      {overlaps.map(([a, b]) => (
        <p key={a.id + b.id} className="notice warn" role="status">
          {t('cal.overlap', { a: a.title, b: b.title })}
        </p>
      ))}
      {unplaced.length > 0 && (
        <div className="notice warn" role="status">
          <div>
            <p>
              <strong>{t('cal.noTime')}:</strong> {unplaced.map((task) => taskTitle(task, goals)).join(', ')}
            </p>
            <p>{t('cal.noTimeHint')}</p>
          </div>
        </div>
      )}
      {editing && <TaskForm task={editing} date={date} onClose={() => setEditing(null)} />}
      <p className="sr-only">{date === today ? t('day.today') : ''}</p>
    </section>
  );
}

/** Seven days side by side. A task can be dragged to another day; the edit form does the same from the keyboard. */
function WeekGrid({ date, onEvent }: { date: ISODate; onEvent: OpenEvent }) {
  const { data, dispatch, today, i18n, go, tasksByDate, limitFor } = useStore();
  const { t } = i18n;
  const [editing, setEditing] = useState<Task | null>(null);
  const [over, setOver] = useState<ISODate | null>(null);
  const goals = new Map(data.goals.map((g) => [g.id, g]));

  return (
    <>
      <p className="hint">{t('cal.dropHint')}</p>
      <div className="week-grid">
        {weekOf(date)
          .filter(isInYear)
          .map((d) => {
            const tasks = tasksByDate.get(d) ?? [];
            const stats = dayStats(tasks, d, today, limitFor(d));
            const mode = modeOn(data, d);
            return (
              <section
                key={d}
                aria-label={i18n.date(d, { weekday: 'long', day: 'numeric', month: 'long' })}
                className={`week-col${d === today ? ' today' : ''}${over === d ? ' drop' : ''}${stats.overloaded ? ' over' : ''}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setOver(d);
                }}
                onDragLeave={() => setOver((current) => (current === d ? null : current))}
                onDrop={(e) => {
                  e.preventDefault();
                  setOver(null);
                  const id = e.dataTransfer.getData('text/plain');
                  if (id && tasksByDate.get(d)?.every((task) => task.id !== id) !== false) dispatch({ type: 'task/update', id, patch: { date: d } });
                }}
              >
                <header>
                  <button type="button" className="link" onClick={() => go('calendar', d, 'day')}>
                    {i18n.date(d, { weekday: 'short', day: 'numeric' })}
                  </button>
                  <span className="muted">{t('cal.weekLoad', { planned: i18n.duration(stats.plannedMinutes), limit: i18n.duration(limitFor(d)) })}</span>
                  {mode !== 'normal' && <span className="tag mode">{t(`mode.${mode}`)}</span>}
                  {isHoliday(data.holidays, d) && <span className="tag">{t('cal.holiday')}</span>}
                </header>
                <ul>
                  {eventsOn(data, d).map((event) => (
                    <li key={event.id}>
                      <button type="button" className={`chip-event cat-${event.category}`} onClick={() => onEvent(event, d)}>
                        <span>{event.start}</span> {event.title}
                      </button>
                    </li>
                  ))}
                  {tasks
                    .filter((task) => task.status !== 'skipped')
                    .map((task) => {
                      const goal = task.goalId ? goals.get(task.goalId) : undefined;
                      return (
                        <li key={task.id}>
                          <button
                            type="button"
                            draggable
                            className={`chip-task ${task.status}`}
                            style={goal ? { ['--gh' as string]: goal.hue } : undefined}
                            onDragStart={(e) => e.dataTransfer.setData('text/plain', task.id)}
                            onClick={() => setEditing(task)}
                          >
                            {taskTitle(task, goals)} <span>{i18n.duration(task.minutes)}</span>
                          </button>
                        </li>
                      );
                    })}
                </ul>
              </section>
            );
          })}
      </div>
      {editing && <TaskForm task={editing} date={editing.date} onClose={() => setEditing(null)} />}
    </>
  );
}

/** A month: its calendar, its own goals and what actually got done. */
function MonthPage({ month }: { month: number }) {
  const { data, dispatch, today, i18n, tasksByDate } = useStore();
  const { t } = i18n;
  const [text, setText] = useState('');
  const days = monthDays(month);
  const items = data.monthPlans[String(month)] ?? [];
  const stats = summarize(days.flatMap((d) => tasksByDate.get(d) ?? []), today);
  const set = (next: typeof items) => dispatch({ type: 'month/set', month, items: next });

  return (
    <div className="month-page">
      <section className="month" aria-label={i18n.months[month - 1]}>
        <div className="month-grid large">
          {i18n.weekdaysShort.map((w) => (
            <span key={w} className="month-wd" aria-hidden="true">
              {w}
            </span>
          ))}
          {Array.from({ length: weekdayOf(days[0]!) }, (_, i) => (
            <span key={`pad${i}`} />
          ))}
          {days.map((d) => (
            <DayCell key={d} date={d} />
          ))}
        </div>
      </section>
      <div className="month-side">
        <section className="panel">
          <h2>{t('month.goals')}</h2>
          {items.length > 0 && (
            <ul className="checklist">
              {items.map((item) => (
                <li key={item.id}>
                  <label className={item.done ? 'done' : undefined}>
                    <input
                      type="checkbox"
                      className="check small"
                      checked={item.done}
                      aria-label={t('month.done', { text: item.text })}
                      onChange={() => set(items.map((x) => (x.id === item.id ? { ...x, done: !x.done } : x)))}
                    />
                    <input
                      className="inline-input"
                      value={item.text}
                      maxLength={160}
                      aria-label={item.text}
                      onChange={(e) => set(items.map((x) => (x.id === item.id ? { ...x, text: e.target.value } : x)))}
                    />
                  </label>
                  <button type="button" className="icon-button" aria-label={t('month.remove', { text: item.text })} onClick={() => set(items.filter((x) => x.id !== item.id))}>
                    <Icon name="close" size={16} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form
            className="quick"
            onSubmit={(e) => {
              e.preventDefault();
              if (!text.trim()) return;
              set([...items, { id: newId(), text: text.trim(), done: false }]);
              setText('');
            }}
          >
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder={t('month.placeholder')} aria-label={t('month.placeholder')} maxLength={160} />
            <button type="submit" className="button">
              {t('home.add')}
            </button>
          </form>
        </section>
        <section className="panel">
          <h2>{t('month.stats')}</h2>
          {stats.sessions === 0 ? (
            <p className="muted">{t('month.noData')}</p>
          ) : (
            <>
              <p>
                {t('goals.done', { done: i18n.duration(stats.doneMinutes), planned: i18n.duration(stats.plannedMinutes) })}
                <span className="muted">, {t('month.goalsDone', { done: stats.sessionsDone, n: stats.sessions })}</span>
              </p>
              <ProgressBar percent={stats.percent} label={t('month.stats')} />
            </>
          )}
          {items.length > 0 && <p className="muted">{t('month.goals')}: {t('month.goalsDone', { done: items.filter((x) => x.done).length, n: items.length })}</p>}
        </section>
      </div>
    </div>
  );
}

export function CalendarView() {
  const { today, i18n, route, go } = useStore();
  const { t } = i18n;
  const { date, mode } = route;
  const [eventForm, setEventForm] = useState<{ event: ScheduleEvent | null; date: ISODate } | null>(null);
  const [plans, setPlans] = useState(false);
  const month = monthOf(date);
  const openEvent: OpenEvent = (event, on) => setEventForm({ event, date: on });

  const shift = (direction: 1 | -1): ISODate => {
    if (mode === 'day') return clampToYear(addDays(date, direction));
    if (mode === 'week') return clampToYear(addDays(date, 7 * direction));
    const target = Math.min(12, Math.max(1, month + direction));
    return toISO(YEAR, target, Math.min(Number(date.slice(8)), daysInMonth(target)));
  };
  const week = weekOf(date).filter(isInYear);
  const short = (d: ISODate) => i18n.date(d, { day: 'numeric', month: 'short' });
  const title =
    mode === 'day'
      ? i18n.date(date, { day: 'numeric', month: 'long' })
      : mode === 'week'
        ? `${short(week[0]!)} – ${short(week.at(-1)!)}`
        : mode === 'month'
          ? i18n.months[month - 1]!
          : '2027';
  const atStart = mode === 'month' ? month === 1 : date <= YEAR_START;
  const atEnd = mode === 'month' ? month === 12 : date >= YEAR_END;

  return (
    <section className={mode === 'year' || mode === 'week' || mode === 'month' ? 'view wide' : 'view'}>
      <header className="view-head">
        <div>
          <h1>{title}</h1>
          {mode === 'day' && <p className="subhead">{i18n.date(date, { weekday: 'long' })}</p>}
        </div>
        <div className="actions">
          <button type="button" className="button" onClick={() => setEventForm({ event: null, date })}>
            <Icon name="plus" size={18} /> {t('cal.addEvent')}
          </button>
          <button type="button" className="button primary" onClick={() => setPlans(true)}>
            <Icon name="shuffle" size={18} /> {t('plans.button')}
          </button>
        </div>
      </header>

      <div className="cal-bar">
        <Segmented label={t('cal.mode')} value={mode} onChange={(next) => go('calendar', date, next)} options={MODES.map((m) => ({ value: m, label: t(`cal.mode.${m}`) }))} />
        {mode !== 'year' && (
          <div className="day-nav">
            <button type="button" className="icon-button" aria-label={t('cal.prev')} disabled={atStart} onClick={() => go('calendar', shift(-1))}>
              <Icon name="left" />
            </button>
            <input
              type="date"
              className="date-input"
              aria-label={t('day.pick')}
              value={date}
              min={YEAR_START}
              max={YEAR_END}
              onChange={(e) => isValidISO(e.target.value) && isInYear(e.target.value) && go('calendar', e.target.value)}
            />
            <button type="button" className="icon-button" aria-label={t('cal.next')} disabled={atEnd} onClick={() => go('calendar', shift(1))}>
              <Icon name="right" />
            </button>
            {isInYear(today) && date !== today && (
              <button type="button" className="button small" onClick={() => go('calendar', today)}>
                {t('day.today')}
              </button>
            )}
          </div>
        )}
      </div>

      {mode === 'day' && (
        <div className="day-layout">
          <DayTimeline date={date} onEvent={openEvent} />
          <DayView />
        </div>
      )}
      {mode === 'week' && <WeekGrid date={date} onEvent={openEvent} />}
      {mode === 'month' && <MonthPage month={month} />}
      {mode === 'year' && <YearView />}

      {eventForm && <EventForm event={eventForm.event} date={eventForm.date} onClose={() => setEventForm(null)} />}
      {plans && <PlansChanged date={date} onClose={() => setPlans(false)} />}
    </section>
  );
}
