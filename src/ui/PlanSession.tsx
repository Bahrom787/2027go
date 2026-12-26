import { useState } from 'react';
import { clampToYear, isValidISO } from '../domain/dates';
import { newId, TASK_EXTRAS } from '../domain/defaults';
import { dayLoad } from '../domain/schedule';
import { useStore } from '../state/store';
import { Field } from './controls';

/**
 * Puts one study or work session into the schedule. The day is never pushed over its limit:
 * when the session does not fit, the person is told and nothing is added.
 */
export function PlanSession({ title, label, projectId = null, goalId = null }: { title: string; label: string; projectId?: string | null; goalId?: string | null }) {
  const { data, dispatch, today, i18n, limitFor } = useStore();
  const { t } = i18n;
  const day = clampToYear(today);
  const [plan, setPlan] = useState<{ date: string; minutes: string; error: string } | null>(null);
  const [added, setAdded] = useState('');
  if (!plan) {
    return (
      <div className="actions">
        <button type="button" className="button small" aria-label={label} onClick={() => { setAdded(''); setPlan({ date: day, minutes: '30', error: '' }); }}>{t('plan.open')}</button>
        {added && <span className="muted" role="status">{t('plan.added', { date: i18n.date(added, { day: 'numeric', month: 'long' }) })}</span>}
      </div>
    );
  }
  const add = () => {
    const minutes = Math.round(Number(plan.minutes));
    if (!isValidISO(plan.date) || clampToYear(plan.date) !== plan.date || plan.date < day) return setPlan({ ...plan, error: t('spi.errDate') });
    if (!(minutes >= 10 && minutes <= 180)) return setPlan({ ...plan, error: t('spi.errMinutes') });
    if (dayLoad(data.tasks, plan.date) + minutes > limitFor(plan.date)) return setPlan({ ...plan, error: t('spi.errFull') });
    dispatch({ type: 'task/add', task: { ...TASK_EXTRAS, id: newId(), goalId, projectId, title, date: plan.date, minutes, slot: 'day', time: null, status: 'planned', doneMinutes: null, origin: 'manual', locked: false, patternDate: null } });
    setAdded(plan.date);
    setPlan(null);
  };
  return (
    <div className="plan-form">
      <Field label={t('spi.planDate')}>{(id) => <input id={id} type="date" value={plan.date} onChange={(e) => setPlan({ ...plan, date: e.target.value, error: '' })} />}</Field>
      <Field label={t('spi.planMinutes')}>{(id) => <input id={id} type="number" min={10} max={180} step={5} value={plan.minutes} onChange={(e) => setPlan({ ...plan, minutes: e.target.value, error: '' })} />}</Field>
      {plan.error && <span className="error" role="alert">{plan.error}</span>}
      <div className="actions">
        <button type="button" className="button primary small" onClick={add}>{t('spi.planAdd')}</button>
        <button type="button" className="button small" onClick={() => setPlan(null)}>{t('common.cancel')}</button>
      </div>
    </div>
  );
}
