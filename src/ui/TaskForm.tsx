import { useState, type FormEvent } from 'react';
import { isInYear, isValidISO, YEAR_END, YEAR_START } from '../domain/dates';
import { newId, SESSION_MAX, SESSION_MIN, TASK_EXTRAS } from '../domain/defaults';
import { dayLoad } from '../domain/schedule';
import { normalizeTags, seriesDates } from '../domain/tasks';
import { isTime } from '../domain/time';
import type { Attachment, ISODate, Priority, Slot, Subtask, Task, TaskStatus, Weekday } from '../domain/types';
import { useStore } from '../state/store';
import { files } from '../storage/db';
import { Field, Segmented, WeekdayPicker } from './controls';
import { Icon } from './Icon';
import { Modal } from './Modal';

export const STATUSES: readonly TaskStatus[] = ['planned', 'in_progress', 'done', 'moved', 'paused', 'skipped'];
const REMIND_OPTIONS = [0, 5, 10, 15, 30, 60] as const;
const MAX_FILE_BYTES = 5 * 1024 * 1024;

interface Props {
  /** The task to edit, or null to create a new one on `date`. */
  task: Task | null;
  date: ISODate;
  /** A new task starts in the inbox, without a day. */
  inbox?: boolean;
  /** A new task starts as a task of this project. */
  projectId?: string | null;
  onClose: () => void;
}

export function TaskForm({ task, date, inbox = false, projectId: startProject = null, onClose }: Props) {
  const { data, dispatch, i18n, limitFor } = useStore();
  const { t } = i18n;
  // The form edits a copy; attachments are saved at once and read from the live task.
  const live = task ? (data.tasks.find((x) => x.id === task.id) ?? task) : null;
  const [title, setTitle] = useState(task?.title ?? '');
  const [goalId, setGoalId] = useState(task?.goalId ?? '');
  const [projectId, setProjectId] = useState(task ? (task.projectId ?? '') : (startProject ?? ''));
  const [noDay, setNoDay] = useState(task?.inbox ?? inbox);
  const [day, setDay] = useState(task?.date ?? date);
  const [minutes, setMinutes] = useState(String(task?.minutes ?? 30));
  const [actual, setActual] = useState(String(task?.doneMinutes ?? task?.minutes ?? 30));
  const [slot, setSlot] = useState<Slot>(task?.slot ?? 'day');
  const [time, setTime] = useState(task?.time ?? '');
  const [remind, setRemind] = useState(task?.remindMinutes === null || task === null ? '' : String(task.remindMinutes));
  const [deadline, setDeadline] = useState(task?.deadline ?? '');
  const [status, setStatus] = useState<TaskStatus>(task?.status ?? 'planned');
  const [tags, setTags] = useState(task?.tags.join(', ') ?? '');
  const [note, setNote] = useState(task?.note ?? '');
  const [priority, setPriority] = useState<Priority>(task?.priority ?? 2);
  const [subtasks, setSubtasks] = useState<Subtask[]>(task?.subtasks ?? []);
  const [repeats, setRepeats] = useState<'none' | 'weekly'>('none');
  const [repeatDays, setRepeatDays] = useState<Weekday[]>([]);
  const [repeatEvery, setRepeatEvery] = useState(1);
  const [repeatUntil, setRepeatUntil] = useState(YEAR_END);
  const [step, setStep] = useState('');
  const [error, setError] = useState('');

  const planned = Number(minutes);
  const minutesOk = Number.isInteger(planned) && planned >= SESSION_MIN && planned <= SESSION_MAX;
  const dateOk = isValidISO(day) && isInYear(day);
  const deadlineOk = deadline === '' || (isValidISO(deadline) && isInYear(deadline));
  const isAuto = task?.origin === 'auto';
  const limit = dateOk ? limitFor(day) : data.settings.dailyLimitMinutes;
  const counts = !noDay && status !== 'skipped' && status !== 'paused';
  const total = dateOk && minutesOk && counts ? dayLoad(data.tasks, day, task?.id) + planned : 0;

  // A repeating task is created as separate tasks, one per date, so each can be done, moved or cancelled on its own.
  const series = !task && !noDay && repeats === 'weekly' && dateOk && isValidISO(repeatUntil) ? seriesDates(day, repeatDays, repeatEvery, repeatUntil) : [];
  const crowded = minutesOk ? series.filter((d) => dayLoad(data.tasks, d) + planned > limitFor(d)).length : 0;

  const addStep = () => {
    if (!step.trim()) return;
    setSubtasks((list) => [...list, { id: newId(), text: step.trim(), done: false }]);
    setStep('');
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const cleanTitle = title.trim();
    if (!goalId && !cleanTitle) return setError(t('task.errTitle'));
    if ((!noDay && !dateOk) || !deadlineOk) return setError(t('task.errDate'));
    if (!minutesOk) return setError(t('task.errMinutes', { min: SESSION_MIN, max: SESSION_MAX }));
    const spent = Math.max(0, Math.min(1440, Math.round(Number(actual)) || 0));
    const fields = {
      title: cleanTitle,
      minutes: planned,
      slot,
      time: isTime(time) ? time : null,
      note: note.trim(),
      priority,
      tags: normalizeTags(tags),
      subtasks: subtasks.filter((s) => s.text.trim()),
      deadline: deadline || null,
      remindMinutes: remind === '' ? null : Number(remind),
      inbox: noDay,
      projectId: projectId || null,
    };
    if (task) {
      if (status !== task.status) dispatch({ type: 'task/status', id: task.id, status });
      dispatch({
        type: 'task/update',
        id: task.id,
        patch: { ...fields, goalId: isAuto ? task.goalId : goalId || null, date: noDay ? task.date : day, doneMinutes: status === 'done' ? spent : null },
      });
    } else if (repeats === 'weekly' && !noDay) {
      if (series.length === 0) return setError(t('task.errRepeat'));
      const seriesId = newId();
      const base = { ...TASK_EXTRAS, ...fields, goalId: goalId || null, status: 'planned' as const, doneMinutes: null, origin: 'manual' as const, locked: false, patternDate: null, seriesId };
      dispatch({ type: 'tasks/add', tasks: series.map((d) => ({ ...base, id: newId(), date: d, subtasks: base.subtasks.map((s) => ({ ...s, id: newId() })) })) });
    } else {
      dispatch({
        type: 'task/add',
        task: { ...TASK_EXTRAS, ...fields, id: newId(), goalId: goalId || null, date: dateOk ? day : date, status: 'planned', doneMinutes: null, origin: 'manual', locked: false, patternDate: null },
      });
    }
    onClose();
  };

  const remove = () => {
    if (!task) return;
    if (isAuto) dispatch({ type: 'task/status', id: task.id, status: 'skipped' });
    else dispatch({ type: 'task/delete', id: task.id, at: new Date().toISOString() });
    onClose();
  };

  const attach = async (file: File | undefined) => {
    if (!file || !live) return;
    if (file.size > MAX_FILE_BYTES) return setError(t('task.fileTooBig'));
    const attachment: Attachment = { id: newId(), name: file.name, size: file.size, type: file.type };
    if (!(await files.put(attachment.id, file))) return setError(t('notice.saveFailed'));
    dispatch({ type: 'task/update', id: live.id, patch: { attachments: [...live.attachments, attachment] } });
  };
  const open = async (attachment: Attachment) => {
    const blob = await files.get(attachment.id);
    if (!blob) return setError(t('task.fileMissing'));
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = attachment.name;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };
  const detach = (attachment: Attachment) => {
    if (!live) return;
    void files.remove(attachment.id);
    dispatch({ type: 'task/update', id: live.id, patch: { attachments: live.attachments.filter((a) => a.id !== attachment.id) } });
  };

  return (
    <Modal title={task ? t('task.edit') : t('task.new')} onClose={onClose}>
      <form className="modal-body" onSubmit={submit} noValidate>
        <Field label={t('task.title')} hint={goalId ? t('task.titleGoalHint') : undefined}>
          {(id) => <input id={id} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />}
        </Field>
        {!isAuto && (
          <Field label={t('task.goal')}>
            {(id) => (
              <select id={id} value={goalId} onChange={(e) => setGoalId(e.target.value)}>
                <option value="">{t('task.noGoal')}</option>
                {data.goals.filter((goal) => goal.state === 'active' || goal.id === goalId).map((goal) => (
                  <option key={goal.id} value={goal.id}>
                    {goal.title}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        {data.dev.projects.length > 0 && (
          <Field label={t('task.project')}>
            {(id) => (
              <select id={id} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                <option value="">{t('task.noProject')}</option>
                {data.dev.projects.filter((p) => p.state === 'active' || p.state === 'idea' || p.id === projectId).map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            )}
          </Field>
        )}
        {!isAuto && (
          <label className="toggle">
            <input type="checkbox" checked={noDay} onChange={(e) => setNoDay(e.target.checked)} />
            <span>{t('task.inbox')}</span>
          </label>
        )}
        <div className="row">
          {!noDay && (
            <Field label={t('task.date')}>
              {(id) => <input id={id} type="date" value={day} min={YEAR_START} max={YEAR_END} onChange={(e) => setDay(e.target.value)} />}
            </Field>
          )}
          <Field label={t('task.planned')}>
            {(id) => <input id={id} type="number" inputMode="numeric" value={minutes} min={SESSION_MIN} max={SESSION_MAX} step={5} onChange={(e) => setMinutes(e.target.value)} />}
          </Field>
        </div>
        {!noDay && (
          <div className="row">
            <Field label={t('task.time')} hint={t('task.timeHint')}>
              {(id) => <input id={id} type="time" value={time} onChange={(e) => setTime(e.target.value)} />}
            </Field>
            <Field label={t('task.remind')}>
              {(id) => (
                <select id={id} value={remind} onChange={(e) => setRemind(e.target.value)}>
                  <option value="">{t('remind.none')}</option>
                  {REMIND_OPTIONS.map((n) => (
                    <option key={n} value={n}>
                      {n === 0 ? t('remind.atStart') : t('remind.before', { time: i18n.duration(n) })}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
        )}
        <div className="row">
          <Field label={t('task.deadline')}>
            {(id) => <input id={id} type="date" value={deadline} min={YEAR_START} max={YEAR_END} onChange={(e) => setDeadline(e.target.value)} />}
          </Field>
          {task && (
            <Field label={t('status.label')}>
              {(id) => (
                <select id={id} value={status} onChange={(e) => setStatus(e.target.value as TaskStatus)}>
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {t(`status.${s}`)}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          )}
        </div>
        {task && status === 'done' && (
          <Field label={t('task.actual')}>
            {(id) => <input id={id} type="number" inputMode="numeric" value={actual} min={0} max={1440} step={5} onChange={(e) => setActual(e.target.value)} />}
          </Field>
        )}
        {!task && !noDay && (
          <Segmented
            label={t('task.repeat')}
            value={repeats}
            onChange={setRepeats}
            options={[
              { value: 'none', label: t('task.repeat.none') },
              { value: 'weekly', label: t('event.repeats') },
            ]}
          />
        )}
        {!task && !noDay && repeats === 'weekly' && (
          <>
            <WeekdayPicker label={t('event.days')} value={repeatDays} onChange={setRepeatDays} />
            <div className="row">
              <Field label={t('event.every')}>
                {(id) => (
                  <select id={id} value={repeatEvery} onChange={(e) => setRepeatEvery(Number(e.target.value))}>
                    {[1, 2, 3, 4].map((n) => (
                      <option key={n} value={n}>
                        {t('event.everyN', { n })}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label={t('task.repeatUntil')}>
                {(id) => <input id={id} type="date" value={repeatUntil} min={YEAR_START} max={YEAR_END} onChange={(e) => setRepeatUntil(e.target.value)} />}
              </Field>
            </div>
            {series.length > 0 && (
              <p className={crowded > 0 ? 'notice warn' : 'hint'} role="status">
                {t('task.repeatCount', { n: series.length })}
                {crowded > 0 && ` ${t('task.repeatOver', { n: crowded })}`}
              </p>
            )}
          </>
        )}
        {!noDay && (
          <Segmented
            label={t('task.slot')}
            value={slot}
            onChange={setSlot}
            options={(['morning', 'day', 'evening'] as const).map((value) => ({ value, label: t(`slot.${value}`) }))}
          />
        )}

        <fieldset className="field">
          <legend>{t('task.subtasks')}</legend>
          {subtasks.length > 0 && (
            <ul className="checklist">
              {subtasks.map((s) => (
                <li key={s.id}>
                  <label className={s.done ? 'done' : undefined}>
                    <input type="checkbox" className="check small" checked={s.done} aria-label={t('month.done', { text: s.text })} onChange={() => setSubtasks((list) => list.map((x) => (x.id === s.id ? { ...x, done: !x.done } : x)))} />
                    <input className="inline-input" value={s.text} maxLength={160} aria-label={s.text} onChange={(e) => setSubtasks((list) => list.map((x) => (x.id === s.id ? { ...x, text: e.target.value } : x)))} />
                  </label>
                  <button type="button" className="icon-button" aria-label={t('month.remove', { text: s.text })} onClick={() => setSubtasks((list) => list.filter((x) => x.id !== s.id))}>
                    <Icon name="close" size={16} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="quick">
            <input
              value={step}
              maxLength={160}
              placeholder={t('task.subtaskNew')}
              aria-label={t('task.subtaskNew')}
              onChange={(e) => setStep(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addStep();
                }
              }}
            />
            <button type="button" className="button" onClick={addStep}>
              {t('home.add')}
            </button>
          </div>
        </fieldset>
        {!goalId && (
          <Field label={t('goal.priority')}>
            {(id) => (
              <select id={id} value={priority} onChange={(e) => setPriority(Number(e.target.value) as Priority)}>
                {([3, 2, 1] as const).map((p) => (
                  <option key={p} value={p}>
                    {t(`goal.priority.${p}`)}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        <Field label={t('task.tags')} hint={t('task.tagsHint')}>
          {(id) => <input id={id} value={tags} maxLength={200} onChange={(e) => setTags(e.target.value)} />}
        </Field>
        <Field label={t('goal.note')}>{(id) => <textarea id={id} value={note} rows={2} maxLength={2000} onChange={(e) => setNote(e.target.value)} />}</Field>

        {live && (
          <fieldset className="field">
            <legend>{t('task.files')}</legend>
            {live.attachments.length > 0 && (
              <ul className="checklist">
                {live.attachments.map((a) => (
                  <li key={a.id}>
                    <button type="button" className="link" onClick={() => void open(a)}>
                      {a.name}
                    </button>
                    <span className="muted">{Math.max(1, Math.round(a.size / 1024))} KB</span>
                    <span className="spacer" />
                    <button type="button" className="icon-button" aria-label={t('month.remove', { text: a.name })} onClick={() => detach(a)}>
                      <Icon name="close" size={16} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <input type="file" aria-label={t('task.fileAdd')} onChange={(e) => { void attach(e.target.files?.[0]); e.target.value = ''; }} />
            <p className="hint">{t('task.filesHint')}</p>
          </fieldset>
        )}

        {total > limit && (
          <p className="notice warn" role="status">
            {t('task.warnOver', { total: i18n.duration(total), limit: i18n.duration(limit) })}
          </p>
        )}
        {error && (
          <p className="notice error" role="alert">
            {error}
          </p>
        )}
        <footer className="modal-actions">
          {task?.seriesId && (
            <button
              type="button"
              className="button danger"
              onClick={() => {
                dispatch({ type: 'series/delete', seriesId: task.seriesId!, from: task.date, at: new Date().toISOString() });
                onClose();
              }}
            >
              {t('task.seriesDelete')}
            </button>
          )}
          {task && task.status !== 'skipped' && (
            <button type="button" className="button danger" onClick={remove}>
              {isAuto ? t('task.skip') : t('task.toTrash')}
            </button>
          )}
          <span className="spacer" />
          <button type="button" className="button" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="button primary">
            {t('common.save')}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
