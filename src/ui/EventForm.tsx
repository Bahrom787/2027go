import { useState, type FormEvent } from 'react';
import { isInYear, isValidISO, YEAR_END, YEAR_START } from '../domain/dates';
import { newId } from '../domain/defaults';
import { isTime, toMinutes } from '../domain/time';
import type { EventCategory, ISODate, Period, ScheduleEvent, Weekday } from '../domain/types';
import { useStore } from '../state/store';
import { EVENT_CATEGORIES } from '../storage/storage';
import { Field, Segmented, WeekdayPicker } from './controls';
import { Modal } from './Modal';

interface Props {
  /** The event to edit, or null to create one on `date`. */
  event: ScheduleEvent | null;
  date: ISODate;
  onClose: () => void;
}

export function EventForm({ event, date, onClose }: Props) {
  const { dispatch, i18n } = useStore();
  const { t } = i18n;
  const [title, setTitle] = useState(event?.title ?? '');
  const [category, setCategory] = useState<EventCategory>(event?.category ?? 'personal');
  const [start, setStart] = useState(event?.start ?? '18:00');
  const [end, setEnd] = useState(event?.end ?? '19:00');
  const [kind, setKind] = useState<'once' | 'repeats'>(event?.repeat ? 'repeats' : 'once');
  const [day, setDay] = useState(event?.date ?? date);
  const [weekdays, setWeekdays] = useState<Weekday[]>(event?.repeat?.weekdays ?? []);
  const [every, setEvery] = useState(event?.repeat?.everyWeeks ?? 1);
  const [from, setFrom] = useState(event?.repeat?.from ?? YEAR_START);
  const [until, setUntil] = useState(event?.repeat?.until ?? YEAR_END);
  const [period, setPeriod] = useState<Period>(event?.repeat?.period ?? 'always');
  const [remind, setRemind] = useState(event?.remindMinutes === null || !event ? '' : String(event.remindMinutes));
  const [error, setError] = useState('');
  const inYear = (value: string) => isValidISO(value) && isInYear(value);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const timesOk = isTime(start) && isTime(end) && toMinutes(end) > toMinutes(start);
    const whenOk = kind === 'once' ? inYear(day) : weekdays.length > 0 && inYear(from) && inYear(until) && from <= until;
    if (!title.trim() || !timesOk || !whenOk) return setError(t('event.err'));
    const stamp = new Date().toISOString();
    dispatch({
      type: 'event/save',
      event: {
        id: event?.id ?? newId(),
        title: title.trim(),
        category,
        start,
        end,
        date: kind === 'once' ? day : null,
        repeat: kind === 'repeats' ? { weekdays, everyWeeks: every, from, until, period, skip: event?.repeat?.skip ?? [] } : null,
        remindMinutes: remind === '' ? null : Number(remind),
        createdAt: event?.createdAt ?? stamp,
        updatedAt: stamp,
      },
    });
    onClose();
  };

  return (
    <Modal title={event ? t('event.edit') : t('event.new')} onClose={onClose}>
      <form className="modal-body" onSubmit={submit} noValidate>
        <Field label={t('event.title')}>{(id) => <input id={id} value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />}</Field>
        <Field label={t('event.category')}>
          {(id) => (
            <select id={id} value={category} onChange={(e) => setCategory(e.target.value as EventCategory)}>
              {EVENT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t(`ecat.${c}`)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <div className="row">
          <Field label={t('event.start')}>{(id) => <input id={id} type="time" value={start} onChange={(e) => setStart(e.target.value)} />}</Field>
          <Field label={t('event.end')}>{(id) => <input id={id} type="time" value={end} onChange={(e) => setEnd(e.target.value)} />}</Field>
        </div>
        <Field label={t('task.remind')}>
          {(id) => (
            <select id={id} value={remind} onChange={(e) => setRemind(e.target.value)}>
              <option value="">{t('remind.none')}</option>
              {[0, 5, 10, 15, 30, 60].map((n) => (
                <option key={n} value={n}>
                  {n === 0 ? t('remind.atStart') : t('remind.before', { time: i18n.duration(n) })}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Segmented
          label={t('event.kind')}
          value={kind}
          onChange={setKind}
          options={[
            { value: 'once', label: t('event.once') },
            { value: 'repeats', label: t('event.repeats') },
          ]}
        />
        {kind === 'once' ? (
          <Field label={t('event.date')}>
            {(id) => <input id={id} type="date" value={day} min={YEAR_START} max={YEAR_END} onChange={(e) => setDay(e.target.value)} />}
          </Field>
        ) : (
          <>
            <WeekdayPicker label={t('event.days')} value={weekdays} onChange={setWeekdays} />
            <div className="row">
              <Field label={t('event.every')}>
                {(id) => (
                  <select id={id} value={every} onChange={(e) => setEvery(Number(e.target.value))}>
                    {[1, 2, 3, 4].map((n) => (
                      <option key={n} value={n}>
                        {t('event.everyN', { n })}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label={t('event.period')}>
                {(id) => (
                  <select id={id} value={period} onChange={(e) => setPeriod(e.target.value as Period)}>
                    {(['always', 'school', 'holiday'] as const).map((p) => (
                      <option key={p} value={p}>
                        {t(`period.${p}`)}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
            </div>
            <div className="row">
              <Field label={t('event.from')}>
                {(id) => <input id={id} type="date" value={from} min={YEAR_START} max={YEAR_END} onChange={(e) => setFrom(e.target.value)} />}
              </Field>
              <Field label={t('event.until')}>
                {(id) => <input id={id} type="date" value={until} min={YEAR_START} max={YEAR_END} onChange={(e) => setUntil(e.target.value)} />}
              </Field>
            </div>
          </>
        )}
        {error && (
          <p className="notice error" role="alert">
            {error}
          </p>
        )}
        <footer className="modal-actions">
          {event && (
            <button
              type="button"
              className="button danger"
              onClick={() => {
                dispatch({ type: 'event/delete', id: event.id });
                onClose();
              }}
            >
              {t('event.delete')}
            </button>
          )}
          {event?.repeat && (
            <button
              type="button"
              className="button"
              onClick={() => {
                dispatch({ type: 'plan/apply', request: { kind: 'cancel', eventId: event.id, date }, proposal: { changes: [] } });
                onClose();
              }}
            >
              {t('event.cancelOnce', { date: i18n.date(date, { day: 'numeric', month: 'short' }) })}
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
