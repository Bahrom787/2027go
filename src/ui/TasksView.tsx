import { useState, type FormEvent } from 'react';
import { monthOf, weekOf } from '../domain/dates';
import { newId } from '../domain/defaults';
import type { Task, TaskStatus } from '../domain/types';
import { useStore } from '../state/store';
import { Segmented } from './controls';
import { taskTitle } from './DayView';
import { TaskForm } from './TaskForm';

export const STATUSES: readonly TaskStatus[] = ['planned', 'in_progress', 'done', 'skipped'];
type Scope = 'week' | 'month' | 'year';

/** All tasks of a period as a list or as a board. On the board a card is dragged between columns. */
export function TasksView() {
  const { data, dispatch, i18n, route } = useStore();
  const { t } = i18n;
  const [view, setView] = useState<'list' | 'kanban'>('list');
  const [scope, setScope] = useState<Scope>('week');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<TaskStatus | 'all'>('all');
  const [editing, setEditing] = useState<Task | null>(null);
  const [quick, setQuick] = useState('');
  const [over, setOver] = useState<TaskStatus | null>(null);
  const goals = new Map(data.goals.map((g) => [g.id, g]));

  const week = weekOf(route.date);
  const inScope = (task: Task) =>
    scope === 'year' ? true : scope === 'month' ? monthOf(task.date) === monthOf(route.date) : week.includes(task.date);
  const needle = query.trim().toLocaleLowerCase(i18n.locale);
  const tasks = data.tasks
    .filter((task) => inScope(task) && (!needle || taskTitle(task, goals).toLocaleLowerCase(i18n.locale).includes(needle)))
    .sort((a, b) => a.date.localeCompare(b.date) || taskTitle(a, goals).localeCompare(taskTitle(b, goals), i18n.locale));
  const short = (date: string) => i18n.date(date, { weekday: 'short', day: 'numeric', month: 'short' });
  const setTaskStatus = (id: string, next: TaskStatus) => dispatch({ type: 'task/status', id, status: next });

  const add = (event: FormEvent) => {
    event.preventDefault();
    if (!quick.trim()) return;
    dispatch({
      type: 'task/add',
      task: { id: newId(), goalId: null, title: quick.trim(), date: route.date, minutes: 30, slot: 'day', time: null, status: 'planned', doneMinutes: null, origin: 'manual', locked: false, patternDate: null },
    });
    setQuick('');
  };

  const card = (task: Task, draggable: boolean) => {
    const goal = task.goalId ? goals.get(task.goalId) : undefined;
    const title = taskTitle(task, goals);
    return (
      <li
        key={task.id}
        className={`task-card ${task.status}`}
        style={goal ? { ['--gh' as string]: goal.hue } : undefined}
        draggable={draggable}
        onDragStart={(e) => e.dataTransfer.setData('text/plain', task.id)}
      >
        <button type="button" className="task-card-main" onClick={() => setEditing(task)}>
          <strong>{title}</strong>
          <span className="muted">
            {short(task.date)}, {i18n.duration(task.minutes)}
          </span>
        </button>
        <select value={task.status} aria-label={t('tasks.statusOf', { title })} onChange={(e) => setTaskStatus(task.id, e.target.value as TaskStatus)}>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {t(`status.${s}`)}
            </option>
          ))}
        </select>
      </li>
    );
  };

  return (
    <section className="view wide tasks-view">
      <header className="view-head">
        <h1>{t('tasks.title')}</h1>
      </header>
      <form className="quick" onSubmit={add}>
        <input value={quick} onChange={(e) => setQuick(e.target.value)} placeholder={t('home.quickPlaceholder')} aria-label={t('home.quick')} maxLength={120} />
        <button type="submit" className="button primary">
          {t('home.add')}
        </button>
      </form>
      <div className="cal-bar">
        <Segmented
          label={t('tasks.view')}
          value={view}
          onChange={setView}
          options={[
            { value: 'list', label: t('tasks.list') },
            { value: 'kanban', label: t('tasks.kanban') },
          ]}
        />
        <Segmented label={t('tasks.scope')} value={scope} onChange={setScope} options={(['week', 'month', 'year'] as const).map((s) => ({ value: s, label: t(`cal.mode.${s}`) }))} />
        <input className="search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('tasks.search')} aria-label={t('tasks.search')} />
        {view === 'list' && (
          <select className="narrow-select" value={status} aria-label={t('status.label')} onChange={(e) => setStatus(e.target.value as TaskStatus | 'all')}>
            <option value="all">{t('tasks.all')}</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`status.${s}`)}
              </option>
            ))}
          </select>
        )}
      </div>

      {tasks.length === 0 ? (
        <p className="empty">{t('tasks.empty')}</p>
      ) : view === 'list' ? (
        <ul className="task-list">{tasks.filter((task) => status === 'all' || task.status === status).map((task) => card(task, false))}</ul>
      ) : (
        <div className="kanban">
          {STATUSES.map((s) => {
            const column = tasks.filter((task) => task.status === s);
            return (
              <section
                key={s}
                className={over === s ? 'kanban-col drop' : 'kanban-col'}
                aria-label={t(`status.${s}`)}
                onDragOver={(e) => {
                  e.preventDefault();
                  setOver(s);
                }}
                onDragLeave={() => setOver((current) => (current === s ? null : current))}
                onDrop={(e) => {
                  e.preventDefault();
                  setOver(null);
                  const id = e.dataTransfer.getData('text/plain');
                  if (id) setTaskStatus(id, s);
                }}
              >
                <h2>
                  {t(`status.${s}`)} <span className="muted">{column.length}</span>
                </h2>
                <ul>{column.map((task) => card(task, true))}</ul>
              </section>
            );
          })}
        </div>
      )}
      {editing && <TaskForm task={editing} date={editing.date} onClose={() => setEditing(null)} />}
    </section>
  );
}
