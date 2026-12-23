import { useState } from 'react';
import { addDays, clampToYear, isInYear, isValidISO, weekdayOf, weekOf, YEAR_END, YEAR_START } from '../domain/dates';
import { dayStats, yearPosition } from '../domain/progress';
import type { Goal, Slot, Task } from '../domain/types';
import { useStore } from '../state/store';
import { ProgressBar } from './controls';
import { Icon } from './Icon';
import { TaskForm } from './TaskForm';

const SLOTS: readonly Slot[] = ['morning', 'day', 'evening'];

export function taskTitle(task: Task, goals: Map<string, Goal>): string {
  return task.title || (task.goalId ? (goals.get(task.goalId)?.title ?? '') : '');
}

export function DayView() {
  const { data, dispatch, today, i18n, route, go, tasksByDate, limitFor } = useStore();
  const { t } = i18n;
  const date = route.date;
  const [form, setForm] = useState<{ task: Task | null } | null>(null);

  const goals = new Map(data.goals.map((g) => [g.id, g]));
  const limit = limitFor(date);
  const tasks = tasksByDate.get(date) ?? [];
  const stats = dayStats(tasks, date, today, limit);
  const position = yearPosition(today);
  const isRest = data.settings.restWeekdays.includes(weekdayOf(date));
  const over = stats.plannedMinutes - limit;

  const row = (task: Task) => {
    const goal = task.goalId ? goals.get(task.goalId) : undefined;
    const title = taskTitle(task, goals);
    const done = task.status === 'done';
    const skipped = task.status === 'skipped';
    const missed = task.status === 'planned' && task.date < today;
    const moved = task.patternDate && task.patternDate !== task.date && !task.locked;
    return (
      <li key={task.id} className={`task ${task.status}`} style={goal ? { ['--gh' as string]: goal.hue } : undefined}>
        <input
          type="checkbox"
          className="check"
          checked={done}
          disabled={skipped}
          aria-label={t(done ? 'day.markUndone' : 'day.markDone', { title })}
          onChange={() => dispatch({ type: 'task/status', id: task.id, status: done ? 'planned' : 'done' })}
        />
        <div className="task-text">
          <span className="task-title">{title}</span>
          <span className="task-meta">
            <span>{i18n.duration(done ? (task.doneMinutes ?? task.minutes) : task.minutes)}</span>
            {missed && <span className="tag miss">{t('day.missed')}</span>}
            {skipped && <span className="tag">{t('day.skipped')}</span>}
            {moved && (
              <span className="tag">
                {t('day.moved', { date: i18n.date(task.patternDate!, { day: 'numeric', month: 'short' }) })}
              </span>
            )}
          </span>
        </div>
        {skipped ? (
          <button type="button" className="button small" onClick={() => dispatch({ type: 'task/status', id: task.id, status: 'planned' })}>
            {t('day.restore')}
          </button>
        ) : (
          <button type="button" className="icon-button" aria-label={t('day.editTask', { title })} onClick={() => setForm({ task })}>
            <Icon name="edit" size={18} />
          </button>
        )}
      </li>
    );
  };

  return (
    <section className="view day-view">
      <header className="view-head">
        <div>
          <h1>{i18n.date(date, { day: 'numeric', month: 'long' })}</h1>
          <p className="subhead">{i18n.date(date, { weekday: 'long' })}</p>
        </div>
        <div className="day-nav">
          <button type="button" className="icon-button" aria-label={t('day.prev')} disabled={date <= YEAR_START} onClick={() => go('day', addDays(date, -1))}>
            <Icon name="left" />
          </button>
          <input
            type="date"
            className="date-input"
            aria-label={t('day.pick')}
            value={date}
            min={YEAR_START}
            max={YEAR_END}
            onChange={(e) => isValidISO(e.target.value) && isInYear(e.target.value) && go('day', e.target.value)}
          />
          <button type="button" className="icon-button" aria-label={t('day.next')} disabled={date >= YEAR_END} onClick={() => go('day', addDays(date, 1))}>
            <Icon name="right" />
          </button>
          {isInYear(today) && date !== today && (
            <button type="button" className="button small" onClick={() => go('day', clampToYear(today))}>
              {t('day.today')}
            </button>
          )}
        </div>
      </header>

      {position.daysUntilStart > 0 && <p className="notice">{t('year.before', { n: position.daysUntilStart })}</p>}
      {today > YEAR_END && <p className="notice">{t('year.after')}</p>}

      <nav className="week" aria-label={t('day.week')}>
        {weekOf(date).map((d, index) => {
          const inside = isInYear(d);
          const s = dayStats(tasksByDate.get(d), d, today, limitFor(d));
          return (
            <button
              key={d}
              type="button"
              className={`week-day ${s.state}${d === today ? ' today' : ''}`}
              aria-current={d === date ? 'date' : undefined}
              disabled={!inside}
              onClick={() => go('day', d)}
            >
              <span className="week-name">{i18n.weekdaysShort[index]}</span>
              <span className="week-num">{Number(d.slice(8))}</span>
              <span className="week-dot" aria-hidden="true" />
            </button>
          );
        })}
      </nav>

      <div className="load">
        <p>
          {t('day.load', { planned: i18n.duration(stats.plannedMinutes), limit: i18n.duration(limit) })}
          {stats.doneMinutes > 0 && <span className="muted">, {t('day.loadDone', { done: i18n.duration(stats.doneMinutes) })}</span>}
        </p>
        <ProgressBar percent={limit > 0 ? (stats.plannedMinutes / limit) * 100 : stats.plannedMinutes > 0 ? 100 : 0} label={t('day.load', { planned: i18n.duration(stats.plannedMinutes), limit: i18n.duration(limit) })} tone="time" />
        {over > 0 && (
          <p className="notice warn" role="status">
            <Icon name="warn" size={18} /> {t('day.over', { over: i18n.duration(over) })}
          </p>
        )}
        {isRest && <p className="hint">{t('day.rest')}</p>}
      </div>

      {tasks.length === 0 ? (
        <div className="empty">
          <p>{data.goals.length === 0 ? t('day.emptyNoGoals') : t('day.empty')}</p>
          {data.goals.length === 0 && (
            <button type="button" className="button primary" onClick={() => go('goals')}>
              {t('day.addGoal')}
            </button>
          )}
        </div>
      ) : (
        SLOTS.map((slot) => {
          const inSlot = tasks
            .filter((task) => task.slot === slot)
            .sort((a, b) => taskTitle(a, goals).localeCompare(taskTitle(b, goals), i18n.locale));
          if (inSlot.length === 0) return null;
          return (
            <section key={slot} className="slot">
              <h2>{t(`slot.${slot}`)}</h2>
              <ul className="tasks">{inSlot.map(row)}</ul>
            </section>
          );
        })
      )}

      <button type="button" className="button add" onClick={() => setForm({ task: null })}>
        <Icon name="plus" size={18} /> {t('day.addTask')}
      </button>

      {form && <TaskForm task={form.task} date={date} onClose={() => setForm(null)} />}
    </section>
  );
}
