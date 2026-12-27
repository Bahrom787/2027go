// This section loads on demand and brings the Russian texts of such sections with it.
import '../i18n/ru.more';
import { useState, type FormEvent } from 'react';
import { addDays, clampToYear, isInYear, isValidISO, monthOf, YEAR_END, YEAR_START, weekDays } from '../domain/dates';
import { newId, TASK_EXTRAS } from '../domain/defaults';
import { isLive, isOpen, subtaskProgress } from '../domain/tasks';
import type { Task, TaskStatus } from '../domain/types';
import { useStore } from '../state/store';
import { files } from '../storage/db';
import { Segmented } from './controls';
import { useMore } from './More';
import { ContextMenu, type MenuItem, useContextMenu } from './ContextMenu';
import { taskTitle } from './taskTitle';
import { Icon } from './Icon';
import { STATUSES, TaskForm } from './TaskForm';
import { useDropDrag } from './useDropDrag';

type View = 'list' | 'kanban' | 'today' | 'upcoming' | 'inbox' | 'archive' | 'trash';
type Scope = 'week' | 'month' | 'year';
type Sort = 'date' | 'deadline' | 'priority' | 'title';
const VIEWS: readonly View[] = ['list', 'kanban', 'today', 'upcoming', 'inbox', 'archive', 'trash'];

/** Every way to look at tasks: by period, as a board, today, what is coming, the inbox, the archive and the trash. */
export function TasksView() {
  const { data, dispatch, today, i18n, route } = useStore();
  const { t } = i18n;
  const [view, setView] = useState<View>('list');
  const [scope, setScope] = useState<Scope>('week');
  const [sort, setSort] = useState<Sort>('date');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<TaskStatus | 'all'>('all');
  const [tag, setTag] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [moveTo, setMoveTo] = useState(route.date);
  const [form, setForm] = useState<{ task: Task | null } | null>(null);
  const [quick, setQuick] = useState('');
  const drag = useDropDrag((id, target) => {
    if ((STATUSES as readonly string[]).includes(target)) dispatch({ type: 'task/status', id, status: target as TaskStatus });
  });
  const goals = new Map(data.goals.map((g) => [g.id, g]));
  const day = clampToYear(today);

  const week = weekDays(route.date, data.settings.weekStart);
  const horizon = addDays(day, 14);
  const inView = (task: Task): boolean => {
    if (view === 'trash') return !isLive(task);
    if (!isLive(task)) return false;
    if (view === 'archive') return task.archived;
    if (task.archived) return false;
    if (view === 'inbox') return task.inbox;
    if (task.inbox) return false;
    if (view === 'today') return task.date === day;
    if (view === 'upcoming') return isOpen(task) && ((task.date >= day && task.date <= horizon) || (task.deadline !== null && task.deadline <= horizon));
    return scope === 'year' ? true : scope === 'month' ? monthOf(task.date) === monthOf(route.date) : week.includes(task.date);
  };
  const needle = query.trim().toLocaleLowerCase(i18n.locale);
  const title = (task: Task) => taskTitle(task, goals);
  const weight = (task: Task) => (task.goalId ? (goals.get(task.goalId)?.priority ?? 2) : task.priority);
  const order = (a: Task, b: Task) =>
    sort === 'priority'
      ? weight(b) - weight(a) || a.date.localeCompare(b.date)
      : sort === 'title'
      ? title(a).localeCompare(title(b), i18n.locale)
      : sort === 'deadline'
        ? (a.deadline ?? '9999').localeCompare(b.deadline ?? '9999') || a.date.localeCompare(b.date)
        : a.date.localeCompare(b.date) || title(a).localeCompare(title(b), i18n.locale);
  const tasks = data.tasks
    .filter((task) => inView(task) && (!needle || `${title(task)} ${task.note}`.toLocaleLowerCase(i18n.locale).includes(needle)) && (!tag || task.tags.includes(tag)))
    .filter((task) => view === 'kanban' || status === 'all' || task.status === status)
    .sort(order);
  const portion = useMore(tasks, 80);
  const allTags = [...new Set(data.tasks.filter(isLive).flatMap((task) => task.tags))].sort((a, b) => a.localeCompare(b, i18n.locale));
  const chosen = selected.filter((id) => tasks.some((task) => task.id === id));
  const short = (date: string) => i18n.date(date, { weekday: 'short', day: 'numeric', month: 'short' });
  const selectable = view !== 'kanban' && view !== 'trash' && view !== 'archive';

  const add = (event: FormEvent) => {
    event.preventDefault();
    if (!quick.trim()) return;
    dispatch({
      type: 'task/add',
      task: { ...TASK_EXTRAS, id: newId(), goalId: null, title: quick.trim(), date: view === 'today' ? day : route.date, minutes: 30, slot: 'day', time: null, status: 'planned', doneMinutes: null, origin: 'manual', locked: false, patternDate: null, inbox: view === 'inbox' },
    });
    setQuick('');
  };
  const trash = (ids: string[]) => {
    const at = new Date().toISOString();
    for (const id of ids) {
      const task = data.tasks.find((x) => x.id === id);
      // A generated session is cancelled, not deleted: its place in the pattern stays known.
      if (task?.origin === 'auto') dispatch({ type: 'task/status', id, status: 'skipped' });
      else dispatch({ type: 'task/delete', id, at });
    }
    setSelected([]);
  };
  const context = useContextMenu<Task>();
  const menuFor = (task: Task): MenuItem[] => {
    const next = addDays(task.inbox ? day : task.date, 1);
    return [
      { label: t('ctx.open'), run: () => setForm({ task }) },
      task.status === 'done' ? { label: t('ctx.reopen'), run: () => dispatch({ type: 'task/status', id: task.id, status: 'planned' }) } : { label: t('ctx.done'), run: () => dispatch({ type: 'task/status', id: task.id, status: 'done' }) },
      ...(isInYear(next) && !task.archived ? [{ label: t('ctx.tomorrow'), run: () => dispatch({ type: 'tasks/move', ids: [task.id], date: next }) }] : []),
      // Only a finished or cancelled task goes to the archive, as with the buttons of the list.
      ...(task.archived ? [{ label: t('tasks.unarchive'), run: () => dispatch({ type: 'tasks/archive', ids: [task.id], archived: false }) }] : task.status === 'done' || task.status === 'skipped' ? [{ label: t('ctx.archive'), run: () => dispatch({ type: 'tasks/archive', ids: [task.id], archived: true }) }] : []),
      { label: t('ctx.trash'), run: () => trash([task.id]), danger: true },
    ];
  };
  const purge = (ids: string[]) => {
    for (const task of data.tasks) if (ids.includes(task.id)) for (const a of task.attachments) void files.remove(a.id);
    dispatch({ type: 'tasks/purge', ids });
  };

  const card = (task: Task, draggable: boolean) => {
    const goal = task.goalId ? goals.get(task.goalId) : undefined;
    const name = title(task);
    const steps = subtaskProgress(task);
    const late = task.deadline !== null && task.deadline < day && isOpen(task);
    return (
      <li
        key={task.id}
        className={`task-card ${task.status}`}
        style={{ ...(goal ? { ['--gh' as string]: goal.hue } : {}), ...drag.style(task.id) }}
      >
        {draggable && (
          <button {...drag.handle(task.id, t('drag.column', { title: name }))}>
            <Icon name="grip" size={16} />
          </button>
        )}
        {selectable && (
          <input
            type="checkbox"
            className="check small"
            checked={selected.includes(task.id)}
            aria-label={t('tasks.select', { title: name })}
            onChange={(e) => setSelected((list) => (e.target.checked ? [...list, task.id] : list.filter((id) => id !== task.id)))}
          />
        )}
        <button type="button" className="task-card-main" aria-keyshortcuts="Shift+F10" onClick={() => setForm({ task })} {...(view === 'trash' ? {} : context.opener(task))}>
          <strong>{name}</strong>
          <span className="task-meta">
            <span>{task.inbox ? t('tasks.noDay') : short(task.date)}</span>
            <span>{i18n.duration(task.minutes)}</span>
            {task.deadline && <span className={late ? 'tag due late' : 'tag due'}>{t('tasks.due', { date: i18n.date(task.deadline, { day: 'numeric', month: 'short' }) })}</span>}
            {steps.total > 0 && <span>{t('month.goalsDone', { done: steps.done, n: steps.total })}</span>}
            {task.tags.map((x) => (
              <span key={x} className="tag label">
                {x}
              </span>
            ))}
          </span>
        </button>
        {view === 'trash' ? (
          <div className="actions">
            <button type="button" className="button small" onClick={() => dispatch({ type: 'tasks/restore', ids: [task.id] })}>
              {t('tasks.restore')}
            </button>
            <button type="button" className="button small danger" onClick={() => purge([task.id])}>
              {t('tasks.purge')}
            </button>
          </div>
        ) : view === 'archive' ? (
          <button type="button" className="button small" onClick={() => dispatch({ type: 'tasks/archive', ids: [task.id], archived: false })}>
            {t('tasks.unarchive')}
          </button>
        ) : (
          <select value={task.status} aria-label={t('tasks.statusOf', { title: name })} onChange={(e) => dispatch({ type: 'task/status', id: task.id, status: e.target.value as TaskStatus })}>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`status.${s}`)}
              </option>
            ))}
          </select>
        )}
      </li>
    );
  };

  return (
    <section className="view wide tasks-view">
      <header className="view-head">
        <h1>{t('tasks.title')}</h1>
        <button type="button" className="button primary" onClick={() => setForm({ task: null })}>
          {t('day.addTask')}
        </button>
      </header>
      <form className="quick" onSubmit={add}>
        <input value={quick} onChange={(e) => setQuick(e.target.value)} placeholder={t('home.quickPlaceholder')} aria-label={t('home.quick')} maxLength={120} />
        <button type="submit" className="button">
          {t('home.add')}
        </button>
      </form>
      <div className="cal-bar">
        <Segmented label={t('tasks.view')} value={view} onChange={(next) => { setView(next); setSelected([]); }} options={VIEWS.map((v) => ({ value: v, label: t(`tasks.v.${v}`) }))} />
        {(view === 'list' || view === 'kanban') && (
          <Segmented label={t('tasks.scope')} value={scope} onChange={setScope} options={(['week', 'month', 'year'] as const).map((s) => ({ value: s, label: t(`cal.mode.${s}`) }))} />
        )}
      </div>
      <div className="cal-bar">
        <input className="search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('tasks.search')} aria-label={t('tasks.search')} />
        {view !== 'kanban' && view !== 'trash' && (
          <select className="narrow-select" value={status} aria-label={t('status.label')} onChange={(e) => setStatus(e.target.value as TaskStatus | 'all')}>
            <option value="all">{t('tasks.all')}</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`status.${s}`)}
              </option>
            ))}
          </select>
        )}
        {allTags.length > 0 && (
          <select className="narrow-select" value={tag} aria-label={t('task.tags')} onChange={(e) => setTag(e.target.value)}>
            <option value="">{t('tasks.allTags')}</option>
            {allTags.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
        )}
        <select className="narrow-select" value={sort} aria-label={t('tasks.sort')} onChange={(e) => setSort(e.target.value as Sort)}>
          {(['date', 'deadline', 'priority', 'title'] as const).map((x) => (
            <option key={x} value={x}>
              {t(`tasks.sort.${x}`)}
            </option>
          ))}
        </select>
      </div>

      {chosen.length > 0 && (
        <section className="bulk" aria-label={t('tasks.bulk', { n: chosen.length })}>
          <strong>{t('tasks.bulk', { n: chosen.length })}</strong>
          <select className="narrow-select" value="" aria-label={t('tasks.bulkStatus')} onChange={(e) => e.target.value && dispatch({ type: 'tasks/status', ids: chosen, status: e.target.value as TaskStatus })}>
            <option value="">{t('tasks.bulkStatus')}</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`status.${s}`)}
              </option>
            ))}
          </select>
          <input type="date" className="date-input" value={moveTo} min={YEAR_START} max={YEAR_END} aria-label={t('tasks.bulkDate')} onChange={(e) => setMoveTo(e.target.value)} />
          <button type="button" className="button small" disabled={!(isValidISO(moveTo) && isInYear(moveTo))} onClick={() => { dispatch({ type: 'tasks/move', ids: chosen, date: moveTo }); setSelected([]); }}>
            {t('tasks.bulkMove')}
          </button>
          <button type="button" className="button small" onClick={() => { dispatch({ type: 'tasks/archive', ids: chosen, archived: true }); setSelected([]); }}>
            {t('tasks.bulkArchive')}
          </button>
          <button type="button" className="button small danger" onClick={() => trash(chosen)}>
            {t('task.toTrash')}
          </button>
          <button type="button" className="button small" onClick={() => setSelected([])}>
            {t('tasks.bulkClear')}
          </button>
        </section>
      )}
      {selectable && tasks.length > 0 && chosen.length === 0 && (
        <button type="button" className="link" onClick={() => setSelected(tasks.map((task) => task.id))}>
          {t('tasks.selectAll')}
        </button>
      )}
      {view === 'trash' && tasks.length > 0 && (
        <button type="button" className="button small danger" onClick={() => purge(tasks.map((task) => task.id))}>
          {t('tasks.emptyTrash')}
        </button>
      )}
      {view === 'archive' && <p className="hint">{t('tasks.archiveHint')}</p>}

      {tasks.length === 0 ? (
        <p className="empty">{t(view === 'inbox' ? 'tasks.emptyInbox' : view === 'trash' ? 'tasks.emptyTrashText' : 'tasks.empty')}</p>
      ) : view === 'kanban' ? (
        <div className="kanban">
          {STATUSES.map((s) => {
            const column = tasks.filter((task) => task.status === s);
            return (
              <section
                key={s}
                className={drag.over === s ? 'kanban-col drop' : 'kanban-col'}
                aria-label={t(`status.${s}`)}
                data-drop={s}
              >
                <h2>
                  {t(`status.${s}`)} <span className="muted">{column.length}</span>
                </h2>
                <ul>{column.map((task) => card(task, true))}</ul>
              </section>
            );
          })}
        </div>
      ) : (
        <>
          <ul className="task-list">{portion.shown.map((task) => card(task, false))}</ul>
          {portion.more}
        </>
      )}
      {context.menu && <ContextMenu label={t('ctx.label', { title: title(context.menu.of) })} items={menuFor(context.menu.of)} at={context.menu.at} onClose={context.close} />}
      {form && <TaskForm task={form.task} date={form.task?.date ?? (view === 'today' ? day : route.date)} inbox={view === 'inbox'} onClose={() => setForm(null)} />}
    </section>
  );
}
