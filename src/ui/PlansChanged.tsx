// This section loads on demand and brings the Russian texts of such sections with it.
import '../i18n/ru.more';
import { useMemo, useState } from 'react';
import { applyRequest, carryOver, rebalance, type PlanRequest, type Proposal } from '../domain/adaptive';
import { addDays, clampToYear, isInYear, isValidISO, YEAR_END, YEAR_START } from '../domain/dates';
import { freeOn } from '../domain/day';
import { newId } from '../domain/defaults';
import { eventsOn } from '../domain/events';
import { clock, isTime, toMinutes } from '../domain/time';
import type { AppData } from '../domain/types';
import { useStore } from '../state/store';
import { Field } from './controls';
import { taskTitle } from './taskTitle';
import { Modal } from './Modal';

export type Reason = 'event' | 'cancel' | 'low' | 'rest' | 'normal';
const REASONS: readonly Reason[] = ['event', 'cancel', 'low', 'rest', 'normal'];

/** The list of changes a proposal would make, in plain words. */
function ChangeList({ data, proposal }: { data: AppData; proposal: Proposal }) {
  const { i18n } = useStore();
  const { t } = i18n;
  const goals = new Map(data.goals.map((g) => [g.id, g]));
  const tasks = new Map(data.tasks.map((task) => [task.id, task]));
  const short = (date: string) => i18n.date(date, { weekday: 'short', day: 'numeric', month: 'short' });
  if (proposal.changes.length === 0) return <p className="muted">{t('plans.nothing')}</p>;
  return (
    <ul className="changes">
      {proposal.changes.map((change) => {
        const title = taskTitle(tasks.get(change.taskId)!, goals);
        return (
          <li key={change.taskId} className={change.kind}>
            {change.kind === 'move'
              ? t('plans.move', { title, from: short(change.from), to: short(change.to) })
              : t('plans.drop', { title, date: short(change.date) })}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * "Plans changed": the person says what happened, the app shows what it would move,
 * and nothing changes until the person confirms.
 */
export function PlansChanged({ date, onClose, initial = 'event' }: { date: string; onClose: () => void; initial?: Reason }) {
  const { data, dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const [reason, setReason] = useState<Reason>(initial);
  const [day, setDay] = useState(date < clampToYear(today) ? clampToYear(today) : date);
  const [title, setTitle] = useState('');
  const [start, setStart] = useState('18:00');
  const [end, setEnd] = useState('19:00');
  const [days, setDays] = useState('1');
  const dayOk = isValidISO(day) && isInYear(day);
  const events = dayOk ? eventsOn(data, day) : [];
  const [eventId, setEventId] = useState('');
  const chosen = events.find((e) => e.id === eventId) ?? events[0];

  const plan = useMemo((): { request: PlanRequest; draft: AppData; proposal: Proposal } | null => {
    if (!dayOk) return null;
    let request: PlanRequest;
    let to = day;
    if (reason === 'event') {
      if (!title.trim() || !isTime(start) || !isTime(end) || toMinutes(end) <= toMinutes(start)) return null;
      const stamp = new Date().toISOString();
      request = { kind: 'event', event: { id: newId(), title: title.trim(), category: 'family', start, end, date: day, repeat: null, remindMinutes: null, createdAt: stamp, updatedAt: stamp } };
    } else if (reason === 'cancel') {
      if (!chosen) return null;
      request = { kind: 'cancel', eventId: chosen.id, date: day };
    } else {
      const count = Math.min(14, Math.max(1, Math.round(Number(days)) || 1));
      to = clampToYear(addDays(day, count - 1));
      request = { kind: 'mode', from: day, to, mode: reason === 'low' ? 'low' : reason === 'rest' ? 'recovery' : 'normal' };
    }
    const draft = applyRequest(data, request);
    return { request, draft, proposal: rebalance(draft, day, to, today) };
  }, [data, today, reason, day, dayOk, title, start, end, days, chosen]);

  const freed = plan && reason === 'cancel' ? freeOn(plan.draft, day) - freeOn(data, day) : 0;

  return (
    <Modal title={t('plans.title')} onClose={onClose}>
      <div className="modal-body">
        <fieldset className="field">
          <legend>{t('plans.what')}</legend>
          <div className="radio-list">
            {REASONS.map((r) => (
              <label key={r} className="toggle">
                <input type="radio" name="plans-reason" checked={reason === r} onChange={() => setReason(r)} />
                <span>{t(`plans.r.${r}`)}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="row">
          <Field label={t('plans.date')}>
            {(id) => <input id={id} type="date" value={day} min={YEAR_START} max={YEAR_END} onChange={(e) => setDay(e.target.value)} />}
          </Field>
          {(reason === 'low' || reason === 'rest' || reason === 'normal') && (
            <Field label={t('plans.days')}>
              {(id) => <input id={id} type="number" inputMode="numeric" min={1} max={14} value={days} onChange={(e) => setDays(e.target.value)} />}
            </Field>
          )}
        </div>
        {reason === 'event' && (
          <>
            <Field label={t('event.title')}>{(id) => <input id={id} value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />}</Field>
            <div className="row">
              <Field label={t('event.start')}>{(id) => <input id={id} type="time" value={start} onChange={(e) => setStart(e.target.value)} />}</Field>
              <Field label={t('event.end')}>{(id) => <input id={id} type="time" value={end} onChange={(e) => setEnd(e.target.value)} />}</Field>
            </div>
          </>
        )}
        {reason === 'cancel' &&
          (events.length === 0 ? (
            <p className="muted">{t('plans.noEvents')}</p>
          ) : (
            <Field label={t('plans.which')}>
              {(id) => (
                <select id={id} value={chosen?.id ?? ''} onChange={(e) => setEventId(e.target.value)}>
                  {events.map((e) => (
                    <option key={e.id} value={e.id}>
                      {clock(e.start)}–{clock(e.end)} {e.title}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          ))}
        {reason === 'low' && <p className="hint">{t('plans.lowHint')}</p>}
        {reason === 'rest' && <p className="hint">{t('plans.restHint')}</p>}

        {plan && (
          <section className="preview" aria-live="polite">
            <h3>{t('plans.preview')}</h3>
            {freed > 0 && <p>{t('plans.freed', { time: i18n.duration(freed) })}</p>}
            <ChangeList data={plan.draft} proposal={plan.proposal} />
            <p className="muted">{t('plans.sleepNote')}</p>
          </section>
        )}
        <footer className="modal-actions">
          <span className="spacer" />
          <button type="button" className="button" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="button primary"
            disabled={!plan}
            onClick={() => {
              if (!plan) return;
              dispatch({ type: 'plan/apply', request: plan.request, proposal: plan.proposal });
              onClose();
            }}
          >
            {t('plans.apply')}
          </button>
        </footer>
      </div>
    </Modal>
  );
}

/** Offers new dates for last week's unfinished tasks. Applied only when the person agrees. */
export function CarryOverDialog({ onClose }: { onClose: () => void }) {
  const { data, dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const proposal = useMemo(() => carryOver(data, today), [data, today]);
  return (
    <Modal title={t('carry.title')} onClose={onClose}>
      <div className="modal-body">
        <p className="muted">{t('carry.hint')}</p>
        <section className="preview">
          <h3>{t('plans.preview')}</h3>
          <ChangeList data={data} proposal={proposal} />
        </section>
        <footer className="modal-actions">
          <span className="spacer" />
          <button type="button" className="button" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="button primary"
            disabled={proposal.changes.length === 0}
            onClick={() => {
              dispatch({ type: 'plan/apply', request: null, proposal });
              onClose();
            }}
          >
            {t('plans.apply')}
          </button>
        </footer>
      </div>
    </Modal>
  );
}
