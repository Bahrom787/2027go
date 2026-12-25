import { useMemo, useState, type FormEvent } from 'react';
import { isInYear, isValidISO, YEAR_END, YEAR_START } from '../domain/dates';
import { GOAL_EXTRAS, newId, SESSION_MAX, SESSION_MIN } from '../domain/defaults';
import { planYear } from '../domain/schedule';
import { GOAL_CATEGORIES } from '../domain/templates';
import type { Goal, GoalCategory, Priority, Slot, Weekday } from '../domain/types';
import { useStore } from '../state/store';
import { Field, Segmented, WeekdayPicker } from './controls';
import { Modal } from './Modal';

const HUES = [268, 215, 170, 130, 80, 40, 10, 320] as const;

interface Props {
  goal: Goal | null;
  /** Starting values of a new goal that is the preparation plan of a study section. */
  preset?: { title: string; section: string };
  onClose: () => void;
}

export function GoalForm({ goal, preset, onClose }: Props) {
  const { data, dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const [title, setTitle] = useState(goal?.title ?? preset?.title ?? '');
  const [note, setNote] = useState(goal?.note ?? '');
  const [category, setCategory] = useState<GoalCategory>(goal?.category ?? 'education');
  const [hue, setHue] = useState<number>(goal?.hue ?? HUES[data.goals.length % HUES.length]!);
  const [minutes, setMinutes] = useState(String(goal?.minutesPerSession ?? 30));
  const [weekdays, setWeekdays] = useState<Weekday[]>(goal?.weekdays ?? [0, 2, 4]);
  const [slot, setSlot] = useState<Slot>(goal?.slot ?? 'day');
  const [priority, setPriority] = useState<Priority>(goal?.priority ?? 2);
  const [startDate, setStartDate] = useState(goal?.startDate ?? YEAR_START);
  const [endDate, setEndDate] = useState(goal?.endDate ?? YEAR_END);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const perSession = Number(minutes);
  const minutesOk = Number.isInteger(perSession) && perSession >= SESSION_MIN && perSession <= SESSION_MAX;
  const datesOk =
    isValidISO(startDate) && isValidISO(endDate) && isInYear(startDate) && isInYear(endDate) && startDate <= endDate;

  const draft: Goal | null = useMemo(() => {
    if (!minutesOk || !datesOk || weekdays.length === 0) return null;
    return {
      id: goal?.id ?? 'draft',
      title: title.trim(),
      note: note.trim(),
      category,
      hue,
      minutesPerSession: perSession,
      weekdays,
      startDate,
      endDate,
      priority,
      slot,
      section: goal?.section ?? preset?.section ?? null,
      createdAt: goal?.createdAt ?? new Date().toISOString(),
      ...(goal ? { state: goal.state, milestones: goal.milestones, metrics: goal.metrics, history: goal.history } : GOAL_EXTRAS),
    };
  }, [goal, preset, title, note, category, hue, perSession, minutesOk, datesOk, weekdays, startDate, endDate, priority, slot]);

  // The preview runs the real generator on a copy of the data, so the numbers are what saving will produce.
  const preview = useMemo(() => {
    if (!draft) return null;
    const goals = goal ? data.goals.map((g) => (g.id === goal.id ? draft : g)) : [...data.goals, draft];
    const plan = planYear({ ...data, goals }, today);
    const mine = plan.tasks.filter((task) => task.goalId === draft.id);
    return {
      sessions: mine.length,
      minutes: mine.reduce((sum, task) => sum + task.minutes, 0),
      unplaced: plan.unplaced.filter((u) => u.goalId === draft.id && u.date >= today).length,
    };
  }, [draft, goal, data, today]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) return setError(t('goal.errTitle'));
    if (!minutesOk) return setError(t('goal.errMinutes', { min: SESSION_MIN, max: SESSION_MAX }));
    if (weekdays.length === 0) return setError(t('goal.errWeekdays'));
    if (!datesOk || !draft) return setError(t('goal.errDates'));
    dispatch({ type: 'goal/save', goal: { ...draft, id: goal?.id ?? newId() } });
    onClose();
  };

  return (
    <Modal title={goal ? t('goal.edit') : t('goal.new')} onClose={onClose}>
      <form className="modal-body" onSubmit={submit} noValidate>
        <Field label={t('goal.title')}>
          {(id) => (
            <input id={id} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder={t('goal.titlePlaceholder')} />
          )}
        </Field>
        <Field label={t('goal.category')}>
          {(id) => (
            <select id={id} value={category} onChange={(e) => setCategory(e.target.value as GoalCategory)}>
              {GOAL_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t(`category.${c}`)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label={t('goal.note')}>
          {(id) => <textarea id={id} value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={400} />}
        </Field>
        <fieldset className="field">
          <legend>{t('goal.color')}</legend>
          <div className="swatches">
            {HUES.map((h, index) => (
              <label key={h} className={h === hue ? 'swatch on' : 'swatch'} style={{ ['--gh' as string]: h }}>
                <input type="radio" name="goal-hue" checked={h === hue} onChange={() => setHue(h)} aria-label={t('goal.colorN', { n: index + 1 })} />
              </label>
            ))}
          </div>
        </fieldset>
        <WeekdayPicker label={t('goal.weekdays')} value={weekdays} onChange={setWeekdays} />
        <div className="row">
          <Field label={t('goal.minutes')}>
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
        </div>
        <p className="hint">{t('goal.priorityHint')}</p>
        <Segmented
          label={t('goal.slot')}
          value={slot}
          onChange={setSlot}
          options={(['morning', 'day', 'evening'] as const).map((value) => ({ value, label: t(`slot.${value}`) }))}
        />
        <div className="row">
          <Field label={t('goal.start')}>
            {(id) => (
              <input id={id} type="date" value={startDate} min={YEAR_START} max={YEAR_END} onChange={(e) => setStartDate(e.target.value)} />
            )}
          </Field>
          <Field label={t('goal.end')}>
            {(id) => (
              <input id={id} type="date" value={endDate} min={YEAR_START} max={YEAR_END} onChange={(e) => setEndDate(e.target.value)} />
            )}
          </Field>
        </div>

        {preview && (
          <div className="preview" role="status">
            <p>{t('goal.preview', { n: preview.sessions, time: i18n.duration(preview.minutes) })}</p>
            {preview.unplaced > 0 && <p className="warn-text">{t('goal.previewUnplaced', { n: preview.unplaced })}</p>}
            {goal && <p className="muted">{t('goal.previewKeeps')}</p>}
          </div>
        )}
        {error && (
          <p className="notice error" role="alert">
            {error}
          </p>
        )}

        {confirmDelete && goal ? (
          <div className="confirm" role="alert">
            <p>{t('goal.deleteConfirm')}</p>
            <div className="modal-actions">
              <span className="spacer" />
              <button type="button" className="button" onClick={() => setConfirmDelete(false)}>
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="button danger"
                onClick={() => {
                  dispatch({ type: 'goal/delete', id: goal.id });
                  onClose();
                }}
              >
                {t('goal.deleteYes')}
              </button>
            </div>
          </div>
        ) : (
          <footer className="modal-actions">
            {goal && (
              <button type="button" className="button danger" onClick={() => setConfirmDelete(true)}>
                {t('goal.delete')}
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
        )}
      </form>
    </Modal>
  );
}
