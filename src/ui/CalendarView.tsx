// This section loads on demand and brings the Russian texts of such sections with it.
import '../i18n/ru.more';
import { useRef, useState } from 'react';
import { addDays, clampToYear, daysInMonth, isInYear, isValidISO, monthDays, monthOf, toISO, YEAR, YEAR_END, YEAR_START, yearDays, weekDays, weekdayOrder, daysBefore } from '../domain/dates';
import { layoutDay, modeOn, routineOf, sleepConflictOn } from '../domain/day';
import { PlanNotices } from './PlanNotices';
import { newId } from '../domain/defaults';
import { eventsOn, isHoliday, overlapsOn } from '../domain/events';
import { dayStats, summarize } from '../domain/progress';
import { clock, fromMinutes } from '../domain/time';
import type { ISODate, ScheduleEvent, Task } from '../domain/types';
import { useStore, type CalendarMode } from '../state/store';
import { ProgressBar, Segmented } from './controls';
import { useSwipe } from './useSwipe';
import { ExamList } from './ExamList';
import { examsBetween, examsOn } from '../domain/exams';
import { DayCell } from './DayCell';
import { DayView } from './DayView';
import { taskTitle } from './taskTitle';
import { EventForm } from './EventForm';
import { Icon } from './Icon';
import { PlansChanged } from './PlansChanged';
import { TaskForm } from './TaskForm';
import { useDropDrag } from './useDropDrag';
import { YearView } from './YearView';

const MODES: readonly CalendarMode[] = ['day', 'week', 'timeline', 'agenda', 'month', 'year'];
const PX_PER_MINUTE = 0.85;

type OpenEvent = (event: ScheduleEvent, date: ISODate) => void;

/** Hour-by-hour picture of a day. Tasks and events can be moved in time by their handle or with the arrow keys. */
function DayTimeline({ date, onEvent }: { date: ISODate; onEvent: OpenEvent }) {
  const { data, dispatch, today, i18n, tasksByDate } = useStore();
  const { t } = i18n;
  const [editing, setEditing] = useState<Task | null>(null);
  const [drag, setDrag] = useState<{ key: string; dy: number } | null>(null);
  const origin = useRef(0);
  const goals = new Map(data.goals.map((g) => [g.id, g]));
  const { blocks, placed, unplaced } = layoutDay(data, date, tasksByDate.get(date) ?? []);
  const routine = routineOf(data);
  const spans = [...blocks, ...placed];
  const from = Math.floor(Math.min(routine.wake, ...spans.map((s) => s.start)) / 60) * 60;
  const to = Math.ceil(Math.max(routine.bed, ...spans.map((s) => s.end)) / 60) * 60;
  const top = (minutes: number) => (minutes - from) * PX_PER_MINUTE;
  const hours = Array.from({ length: (to - from) / 60 + 1 }, (_, i) => from + i * 60);
  const sleep = sleepConflictOn(data, date, tasksByDate.get(date) ?? []);
  const overlaps = overlapsOn(data, date);

  /** Props of a move handle: drag it with a pointer (mouse, pen or finger) or press the arrow keys; steps of 15 minutes. */
  const handle = (key: string, title: string, start: number, length: number, commit: (start: number) => void) => {
    const clamp = (value: number) => Math.min(1440 - length, Math.max(0, value));
    return {
      type: 'button' as const,
      className: 'grip',
      'aria-label': t('cal.move', { title, time: clock(start) }),
      onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        origin.current = e.clientY;
        setDrag({ key, dy: 0 });
      },
      onPointerMove: (e: React.PointerEvent) => drag?.key === key && setDrag({ key, dy: e.clientY - origin.current }),
      onPointerUp: (e: React.PointerEvent) => {
        if (drag?.key !== key) return;
        const delta = Math.round((e.clientY - origin.current) / PX_PER_MINUTE / 15) * 15;
        setDrag(null);
        if (delta !== 0) commit(clamp(start + delta));
      },
      onPointerCancel: () => setDrag(null),
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        commit(clamp(start + (e.key === 'ArrowUp' ? -15 : 15)));
      },
    };
  };
  const shift = (key: string) => (drag?.key === key ? { transform: `translateY(${drag.dy}px)`, zIndex: 3 } : {});

  return (
    <section className="timeline-wrap" aria-label={t('cal.timeline')}>
      <div className="timeline" style={{ height: top(to) }}>
        {hours.map((h) => (
          <div key={h} className="hour" style={{ top: top(h) }}>
            <span>{clock(h)}</span>
          </div>
        ))}
        <div className="night" style={{ top: top(routine.close), height: top(to) - top(routine.close) }}>
          <span>{routine.close < routine.bed ? t('cal.windDown') : t('cal.sleep')}</span>
        </div>
        {blocks.map((b) => (
          <div
            key={b.event.id}
            className={`block event cat-${b.event.category}`}
            style={{ top: top(b.start), height: Math.max(22, (b.end - b.start) * PX_PER_MINUTE), ...shift(`e${b.event.id}`) }}
          >
            <button type="button" className="block-title" aria-label={t('event.open', { title: b.event.title, start: b.event.start, end: b.event.end })} onClick={() => onEvent(b.event, date)}>
              <strong>{b.event.title}</strong>
              <span>
                {clock(b.event.start)}–{clock(b.event.end)}
              </span>
            </button>
            <button
              {...handle(`e${b.event.id}`, b.event.title, b.start, b.end - b.start, (start) =>
                dispatch({ type: 'event/move', id: b.event.id, date, start: fromMinutes(start), newId: newId(), at: new Date().toISOString() }),
              )}
            >
              <Icon name="grip" size={16} />
            </button>
          </div>
        ))}
        {placed.map((p) => {
          const goal = p.task.goalId ? goals.get(p.task.goalId) : undefined;
          const title = taskTitle(p.task, goals);
          return (
            <div
              key={p.task.id}
              className={`block task ${p.task.status}${p.clash ? ' clash' : ''}`}
              title={p.clash ? p.clashes.map((c) => t(`cal.clash.${c}`)).join(', ') : undefined}
              style={{ top: top(p.start), height: Math.max(26, (p.end - p.start) * PX_PER_MINUTE), ...(goal ? { ['--gh' as string]: goal.hue } : {}), ...shift(`t${p.task.id}`) }}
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
                  {clock(p.start)}–{clock(p.end)}
                </span>
              </button>
              <button {...handle(`t${p.task.id}`, title, p.start, p.end - p.start, (start) => dispatch({ type: 'task/update', id: p.task.id, patch: { time: fromMinutes(start) } }))}>
                <Icon name="grip" size={16} />
              </button>
            </div>
          );
        })}
      </div>
      <p className="hint">{t('cal.moveHint')}</p>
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
      <PlanNotices data={data} date={date} tasks={tasksByDate.get(date) ?? []} placed={placed} title={(task) => taskTitle(task, goals)} />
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
      <DayTemplates date={date} />
      {editing && <TaskForm task={editing} date={date} onClose={() => setEditing(null)} />}
      <p className="sr-only">{date === today ? t('day.today') : ''}</p>
    </section>
  );
}

/** Saves the day's events as a named template and puts a saved template on the day. */
function DayTemplates({ date }: { date: ISODate }) {
  const { data, dispatch, i18n } = useStore();
  const { t } = i18n;
  const [name, setName] = useState('');
  const [chosen, setChosen] = useState('');
  const events = eventsOn(data, date);
  const template = data.templates.find((x) => x.id === chosen) ?? data.templates[0];
  return (
    <section className="panel templates">
      <h2>{t('tpl.title')}</h2>
      {data.templates.length > 0 && template && (
        <div className="quick">
          <select value={template.id} aria-label={t('tpl.choose')} onChange={(e) => setChosen(e.target.value)}>
            {data.templates.map((x) => (
              <option key={x.id} value={x.id}>
                {x.title}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="button"
            onClick={() => dispatch({ type: 'template/apply', id: template.id, date, ids: template.items.map(() => newId()), at: new Date().toISOString() })}
          >
            {t('tpl.apply')}
          </button>
        </div>
      )}
      <form
        className="quick"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim() || events.length === 0) return;
          dispatch({ type: 'template/save', template: { id: newId(), title: name.trim(), items: events.map(({ title, category, start, end }) => ({ title, category, start, end })) } });
          setName('');
        }}
      >
        <input value={name} maxLength={60} placeholder={t('tpl.name')} aria-label={t('tpl.name')} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="button" disabled={events.length === 0}>
          {t('tpl.save')}
        </button>
      </form>
      <p className="hint">{events.length === 0 ? t('tpl.empty') : t('tpl.hint')}</p>
    </section>
  );
}

/** A week on one hour scale: seven columns of blocks, to see where the time of the week goes. */
function TimelineWeek({ date, onEvent }: { date: ISODate; onEvent: OpenEvent }) {
  const { data, today, i18n, go, tasksByDate } = useStore();
  const goals = new Map(data.goals.map((g) => [g.id, g]));
  const days = weekDays(date, data.settings.weekStart).filter(isInYear).map((d) => ({ d, ...layoutDay(data, d, tasksByDate.get(d) ?? []) }));
  const routine = routineOf(data);
  const all = days.flatMap((x) => [...x.blocks, ...x.placed]);
  const from = Math.floor(Math.min(routine.wake, ...all.map((s) => s.start)) / 60) * 60;
  const to = Math.ceil(Math.max(routine.bed, ...all.map((s) => s.end)) / 60) * 60;
  const scale = 0.6;
  const top = (minutes: number) => (minutes - from) * scale;
  const hours = Array.from({ length: (to - from) / 60 + 1 }, (_, i) => from + i * 60);
  return (
    <div className="tl-scroll">
      <div className="tl-week" style={{ gridTemplateColumns: `3rem repeat(${days.length}, minmax(6.5rem, 1fr))` }}>
        <span />
        {days.map(({ d }) => (
          <button key={d} type="button" className={d === today ? 'link tl-head today' : 'link tl-head'} onClick={() => go('calendar', d, 'day')}>
            {i18n.date(d, { weekday: 'short', day: 'numeric' })}
          </button>
        ))}
        <div className="tl-hours" style={{ height: top(to) }}>
          {hours.map((h) => (
            <span key={h} style={{ top: top(h) }}>
              {clock(h)}
            </span>
          ))}
        </div>
        {days.map(({ d, blocks, placed }) => (
          <div key={d} className="tl-day" style={{ height: top(to), backgroundSize: `100% ${60 * scale}px` }}>
            <div className="night" style={{ top: top(routine.close), height: top(to) - top(routine.close) }} />
            {blocks.map((b) => (
              <button key={b.event.id} type="button" className={`block event cat-${b.event.category}`} style={{ top: top(b.start), height: Math.max(14, (b.end - b.start) * scale) }} title={`${b.event.start}–${b.event.end} ${b.event.title}`} onClick={() => onEvent(b.event, d)}>
                <strong>{b.event.title}</strong>
              </button>
            ))}
            {placed.map((p) => {
              const goal = p.task.goalId ? goals.get(p.task.goalId) : undefined;
              const title = taskTitle(p.task, goals);
              return (
                <button
                  key={p.task.id}
                  type="button"
                  className={`block task ${p.task.status}`}
                  style={{ top: top(p.start), height: Math.max(14, (p.end - p.start) * scale), ...(goal ? { ['--gh' as string]: goal.hue } : {}) }}
                  title={`${clock(p.start)}–${clock(p.end)} ${title}`}
                  onClick={() => go('calendar', d, 'day')}
                >
                  <strong>{title}</strong>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

const AGENDA_DAYS = 30;

/** Everything ahead as one list, and a search through the events and tasks of the whole year. */
function Agenda({ date, onEvent }: { date: ISODate; onEvent: OpenEvent }) {
  const { data, i18n, go, tasksByDate } = useStore();
  const { t } = i18n;
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<'all' | 'events' | 'tasks'>('all');
  const [editing, setEditing] = useState<Task | null>(null);
  const goals = new Map(data.goals.map((g) => [g.id, g]));
  const needle = query.trim().toLocaleLowerCase(i18n.locale);
  const matches = (text: string) => !needle || text.toLocaleLowerCase(i18n.locale).includes(needle);
  const range = needle ? yearDays() : Array.from({ length: AGENDA_DAYS }, (_, i) => addDays(date, i)).filter(isInYear);
  const days = range
    .map((d) => {
      const { blocks, placed, unplaced } = layoutDay(data, d, tasksByDate.get(d) ?? []);
      return {
        d,
        exams: kind === 'tasks' ? [] : examsOn(data.study.exams, d).filter((e) => matches(e.title)),
        events: kind === 'tasks' ? [] : blocks.filter((b) => matches(b.event.title)),
        tasks: kind === 'events' ? [] : [...placed.map((p) => ({ task: p.task, start: p.start as number | null })), ...unplaced.map((task) => ({ task, start: null }))].filter((x) => matches(`${taskTitle(x.task, goals)} ${x.task.note} ${x.task.tags.join(' ')}`)),
      };
    })
    .filter((x) => x.exams.length + x.events.length + x.tasks.length > 0)
    .slice(0, 120);
  return (
    <>
      <div className="cal-bar">
        <input className="search" type="search" value={query} placeholder={t('agenda.search')} aria-label={t('agenda.search')} onChange={(e) => setQuery(e.target.value)} />
        <select className="narrow-select" value={kind} aria-label={t('agenda.kind')} onChange={(e) => setKind(e.target.value as typeof kind)}>
          {(['all', 'events', 'tasks'] as const).map((k) => (
            <option key={k} value={k}>
              {t(`agenda.${k}`)}
            </option>
          ))}
        </select>
      </div>
      {days.length === 0 ? (
        <p className="empty">{needle ? t('agenda.nothingFound') : t('agenda.empty')}</p>
      ) : (
        <div className="agenda-list">
          {days.map(({ d, exams, events, tasks }) => (
            <section key={d} aria-label={i18n.date(d, { weekday: 'long', day: 'numeric', month: 'long' })}>
              <h2>
                <button type="button" className="link" onClick={() => go('calendar', d, 'day')}>
                  {i18n.date(d, { weekday: 'short', day: 'numeric', month: 'long' })}
                </button>
              </h2>
              <ExamList exams={exams} />
              <ul className="agenda">
                {events.map((b) => (
                  <li key={b.event.id} className="agenda-event">
                    <span className="agenda-time">{clock(b.event.start)}</span>
                    <button type="button" className="link plain" onClick={() => onEvent(b.event, d)}>
                      {b.event.title}
                    </button>
                    <span className="muted">{t(`ecat.${b.event.category}`)}</span>
                  </li>
                ))}
                {tasks.map(({ task, start }) => (
                  <li key={task.id} className={`agenda-task ${task.status}`}>
                    <span className="agenda-time">{start === null ? '—' : clock(start)}</span>
                    <button type="button" className="link plain" onClick={() => setEditing(task)}>
                      {taskTitle(task, goals)}
                    </button>
                    <span className="muted">{i18n.duration(task.minutes)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      {editing && <TaskForm task={editing} date={editing.date} onClose={() => setEditing(null)} />}
    </>
  );
}

/** Seven days side by side. A task can be dragged to another day; the edit form does the same from the keyboard. */
function WeekGrid({ date, onEvent }: { date: ISODate; onEvent: OpenEvent }) {
  const { data, dispatch, today, i18n, go, tasksByDate, limitFor } = useStore();
  const { t } = i18n;
  const [editing, setEditing] = useState<Task | null>(null);
  const goals = new Map(data.goals.map((g) => [g.id, g]));
  // Ids are prefixed so one drag handler serves both tasks ("t…") and events ("e<from-date>|…").
  const drag = useDropDrag((id, target) => {
    if (!isValidISO(target)) return;
    if (id.startsWith('t')) {
      const task = data.tasks.find((x) => x.id === id.slice(1));
      if (task && task.date !== target) dispatch({ type: 'task/update', id: task.id, patch: { date: target } });
      return;
    }
    const [from, eventId] = id.slice(1).split('|') as [string, string];
    const event = data.events.find((x) => x.id === eventId);
    if (event && from !== target) dispatch({ type: 'event/move', id: event.id, date: from, toDate: target, start: event.start, newId: newId(), at: new Date().toISOString() });
  });
  const over = drag.over;

  return (
    <>
      <p className="hint">{t('cal.dropHint')}</p>
      <div className="week-grid">
        {weekDays(date, data.settings.weekStart)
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
                data-drop={d}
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
                    <li key={event.id} className="chip-row" style={drag.style(`e${d}|${event.id}`)}>
                      <button type="button" className={`chip-event cat-${event.category}`} onClick={() => onEvent(event, d)}>
                        <span>{clock(event.start)}</span> {event.title}
                      </button>
                      <button {...drag.handle(`e${d}|${event.id}`, t('drag.day', { title: event.title }))}>
                        <Icon name="grip" size={14} />
                      </button>
                    </li>
                  ))}
                  {tasks
                    .filter((task) => task.status !== 'skipped' && task.status !== 'paused')
                    .map((task) => {
                      const goal = task.goalId ? goals.get(task.goalId) : undefined;
                      return (
                        <li key={task.id} className="chip-row" style={drag.style(`t${task.id}`)}>
                          <button type="button" className={`chip-task ${task.status}`} style={goal ? { ['--gh' as string]: goal.hue } : undefined} onClick={() => setEditing(task)}>
                            {taskTitle(task, goals)} <span>{i18n.duration(task.minutes)}</span>
                          </button>
                          <button {...drag.handle(`t${task.id}`, t('drag.day', { title: taskTitle(task, goals) }))}>
                            <Icon name="grip" size={14} />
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
  const inMonth = (date: string | null) => date !== null && date >= days[0]! && date <= days.at(-1)!;
  const reached = data.goals.flatMap((goal) => goal.milestones.filter((m) => m.done && inMonth(m.doneAt)).map((milestone) => ({ goal, milestone })));
  const upcoming = data.goals.filter((g) => g.state === 'active').flatMap((goal) => goal.milestones.filter((m) => !m.done && inMonth(m.due)).map((milestone) => ({ goal, milestone })));
  const set = (next: typeof items) => dispatch({ type: 'month/set', month, items: next });

  return (
    <div className="month-page">
      <section className="month" aria-label={i18n.months[month - 1]}>
        <div className="month-grid large">
          {weekdayOrder(data.settings.weekStart).map((w) => (
            <span key={w} className="month-wd" aria-hidden="true">
              {i18n.weekdaysShort[w]}
            </span>
          ))}
          {Array.from({ length: daysBefore(days[0]!, data.settings.weekStart) }, (_, i) => (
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
          {reached.length > 0 && (
            <>
              <h3>{t('rv.milestones')}</h3>
              <ul className="facts">
                {reached.map(({ goal, milestone }) => (
                  <li key={milestone.id}>
                    <span className="muted">{goal.title}</span>
                    <span>{milestone.title}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {upcoming.length > 0 && (
            <>
              <h3>{t('month.stagesAhead')}</h3>
              <ul className="facts">
                {upcoming.map(({ goal, milestone }) => (
                  <li key={milestone.id}>
                    <span className="muted">{i18n.date(milestone.due!, { day: 'numeric', month: 'short' })} · {goal.title}</span>
                    <span>{milestone.title}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

export function CalendarView() {
  const { today, i18n, route, go, openReview, data, setStudyTab } = useStore();
  const { t } = i18n;
  const { date, mode } = route;
  const [eventForm, setEventForm] = useState<{ event: ScheduleEvent | null; date: ISODate } | null>(null);
  const [plans, setPlans] = useState(false);
  const month = monthOf(date);
  const openEvent: OpenEvent = (event, on) => setEventForm({ event, date: on });

  const shift = (direction: 1 | -1): ISODate => {
    if (mode === 'day') return clampToYear(addDays(date, direction));
    if (mode === 'week' || mode === 'timeline' || mode === 'agenda') return clampToYear(addDays(date, 7 * direction));
    const target = Math.min(12, Math.max(1, month + direction));
    return toISO(YEAR, target, Math.min(Number(date.slice(8)), daysInMonth(target)));
  };
  const week = weekDays(date, data.settings.weekStart).filter(isInYear);
  const short = (d: ISODate) => i18n.date(d, { day: 'numeric', month: 'short' });
  const title =
    mode === 'day'
      ? i18n.date(date, { day: 'numeric', month: 'long' })
      : mode === 'week' || mode === 'timeline'
        ? `${short(week[0]!)} – ${short(week.at(-1)!)}`
        : mode === 'agenda'
          ? t('cal.mode.agenda')
        : mode === 'month'
          ? i18n.months[month - 1]!
          : '2027';
  const atStart = mode === 'month' ? month === 1 : date <= YEAR_START;
  const atEnd = mode === 'month' ? month === 12 : date >= YEAR_END;
  // A finger swipe turns the page like the arrows do; the year view has nothing to turn.
  const swipe = useSwipe(
    () => { if (!atEnd && mode !== 'year') go('calendar', shift(1)); },
    () => { if (!atStart && mode !== 'year') go('calendar', shift(-1)); },
  );

  return (
    <section className={mode === 'day' ? 'view' : 'view wide'}>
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
            {(mode === 'day' || mode === 'week' || mode === 'month') && (
              <button type="button" className="button small" onClick={() => openReview(mode, date)}>
                {t(`rv.open.${mode}`)}
              </button>
            )}
          </div>
        )}
      </div>

      {mode !== 'year' && mode !== 'agenda' && (
        <ExamList
          exams={mode === 'day' ? examsOn(data.study.exams, date) : mode === 'month' ? examsBetween(data.study.exams, `${date.slice(0, 7)}-01`, `${date.slice(0, 7)}-31`) : examsBetween(data.study.exams, weekDays(date, data.settings.weekStart)[0]!, weekDays(date, data.settings.weekStart)[6]!)}
          withDate={mode !== 'day'}
          onOpen={() => { setStudyTab('overview'); go('study'); }}
        />
      )}
      <div className="swipe-area" {...swipe}>
      {mode === 'day' && (
        <div className="day-layout">
          <DayTimeline date={date} onEvent={openEvent} />
          <DayView />
        </div>
      )}
      {mode === 'week' && <WeekGrid date={date} onEvent={openEvent} />}
      {mode === 'timeline' && <TimelineWeek date={date} onEvent={openEvent} />}
      {mode === 'agenda' && <Agenda date={date} onEvent={openEvent} />}
      {mode === 'month' && <MonthPage month={month} />}
      {mode === 'year' && (
        <div className="actions">
          <button type="button" className="button small" onClick={() => openReview('year', date)}>{t('rv.open.year')}</button>
        </div>
      )}
      {mode === 'year' && <YearView />}
      </div>

      {eventForm && <EventForm event={eventForm.event} date={eventForm.date} onClose={() => setEventForm(null)} />}
      {plans && <PlansChanged date={date} onClose={() => setPlans(false)} />}
    </section>
  );
}
