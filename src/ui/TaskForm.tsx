import { useState, type FormEvent } from 'react';
import { isInYear, isValidISO, YEAR_END, YEAR_START } from '../domain/dates';
import { isTime } from '../domain/time';
import { newId, SESSION_MAX, SESSION_MIN } from '../domain/defaults';
import { dayLoad } from '../domain/schedule';
import type { ISODate, Slot, Task } from '../domain/types';
import { useStore } from '../state/store';
import { Field, Segmented } from './controls';
import { Modal } from './Modal';

interface Props {
  /** The task to edit, or null to create a new one on `date`. */
  task: Task | null;
  date: ISODate;
  onClose: () => void;
}

export function TaskForm({ task, date, onClose }: Props) {
  const { data, dispatch, i18n, limitFor } = useStore();
  const { t } = i18n;
  const [title, setTitle] = useState(task?.title ?? '');
  const [goalId, setGoalId] = useState(task?.goalId ?? '');
  const [day, setDay] = useState(task?.date ?? date);
  const [minutes, setMinutes] = useState(String(task?.minutes ?? 30));
  const [actual, setActual] = useState(String(task?.doneMinutes ?? task?.minutes ?? 30));
  const [slot, setSlot] = useState<Slot>(task?.slot ?? 'day');
  const [time, setTime] = useState(task?.time ?? '');
  const [error, setError] = useState('');

  const planned = Number(minutes);
  const minutesOk = Number.isInteger(planned) && planned >= SESSION_MIN && planned <= SESSION_MAX;
  const dateOk = isValidISO(day) && isInYear(day);
  const limit = dateOk ? limitFor(day) : data.settings.dailyLimitMinutes;
  const total = dateOk && minutesOk && task?.status !== 'skipped' ? dayLoad(data.tasks, day, task?.id) + planned : 0;
  const isAuto = task?.origin === 'auto';

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const cleanTitle = title.trim();
    if (!goalId && !cleanTitle) return setError(t('task.errTitle'));
    if (!dateOk) return setError(t('task.errDate'));
    if (!minutesOk) return setError(t('task.errMinutes', { min: SESSION_MIN, max: SESSION_MAX }));
    const spent = Math.max(0, Math.min(1440, Math.round(Number(actual)) || 0));
    if (task) {
      dispatch({
        type: 'task/update',
        id: task.id,
        patch: {
          title: cleanTitle,
          goalId: isAuto ? task.goalId : goalId || null,
          date: day,
          minutes: planned,
          slot,
          time: isTime(time) ? time : null,
          doneMinutes: task.status === 'done' ? spent : null,
        },
      });
    } else {
      dispatch({
        type: 'task/add',
        task: {
          id: newId(),
          goalId: goalId || null,
          title: cleanTitle,
          date: day,
          minutes: planned,
          slot,
          time: isTime(time) ? time : null,
          status: 'planned',
          doneMinutes: null,
          origin: 'manual',
          locked: false,
          patternDate: null,
        },
      });
    }
    onClose();
  };

  const remove = () => {
    if (!task) return;
    if (isAuto) dispatch({ type: 'task/status', id: task.id, status: 'skipped' });
    else dispatch({ type: 'task/delete', id: task.id });
    onClose();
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
                {data.goals.map((goal) => (
                  <option key={goal.id} value={goal.id}>
                    {goal.title}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        <div className="row">
          <Field label={t('task.date')}>
            {(id) => (
              <input id={id} type="date" value={day} min={YEAR_START} max={YEAR_END} onChange={(e) => setDay(e.target.value)} />
            )}
          </Field>
          <Field label={t('task.planned')}>
            {(id) => (
              <input
                id={id}
                type="number"
                inputMode="numeric"
                value={minutes}
                min={SESSION_MIN}
                max={SESSION_MAX}
                step={5}
                onChange={(e) => setMinutes(e.target.value)}
              />
            )}
          </Field>
        </div>
        {task?.status === 'done' && (
          <Field label={t('task.actual')}>
            {(id) => (
              <input
                id={id}
                type="number"
                inputMode="numeric"
                value={actual}
                min={0}
                max={1440}
                step={5}
                onChange={(e) => setActual(e.target.value)}
              />
            )}
          </Field>
        )}
        <Field label={t('task.time')} hint={t('task.timeHint')}>
          {(id) => <input id={id} type="time" value={time} onChange={(e) => setTime(e.target.value)} />}
        </Field>
        <Segmented
          label={t('task.slot')}
          value={slot}
          onChange={setSlot}
          options={(['morning', 'day', 'evening'] as const).map((value) => ({ value, label: t(`slot.${value}`) }))}
        />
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
          {task && task.status !== 'skipped' && (
            <button type="button" className="button danger" onClick={remove}>
              {isAuto ? t('task.skip') : t('common.delete')}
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
