// This section loads on demand and brings the Russian texts of such sections with it.
import '../i18n/ru.more';
import { useMemo, useRef, useState, type FormEvent } from 'react';
import { isInYear, weekdayOf, weekOf, YEAR_END, YEAR_START } from '../domain/dates';
import { GOAL_EXTRAS, newId } from '../domain/defaults';
import { capacityOn, freeOn, sleepConflictOn, type DayData } from '../domain/day';
import { fromMinutes, isTime, toMinutes } from '../domain/time';
import { GOAL_TEMPLATES } from '../domain/templates';
import type { EventCategory, Goal, Period, Profile, ScheduleEvent, Weekday } from '../domain/types';
import { useStore } from '../state/store';
import { openBackup, restoreFiles } from '../storage/archive';
import { EVENT_CATEGORIES } from '../storage/storage';
import { restoreTexts } from '../storage/texts';
import { Field, Segmented, WeekdayPicker } from './controls';
import { Icon } from './Icon';

/** A weekly commitment as typed in during setup. It is saved as a repeating event. */
interface Commitment {
  id: string;
  title: string;
  category: EventCategory;
  period: Period;
  weekdays: Weekday[];
  start: string;
  end: string;
}

const validCommitment = (c: Commitment) =>
  c.title.trim() !== '' && c.weekdays.length > 0 && isTime(c.start) && isTime(c.end) && toMinutes(c.end) > toMinutes(c.start);

const toEvent = (c: Commitment): ScheduleEvent => ({
  id: c.id, title: c.title.trim(), category: c.category, start: c.start, end: c.end, date: null,
  repeat: { weekdays: c.weekdays, everyWeeks: 1, from: YEAR_START, until: YEAR_END, period: c.period, skip: [] },
  remindMinutes: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
});

/** Free time and sleep conflicts for the seven days starting at `from`, for any draft of the data. */
export function WeekSummary({ data, from }: { data: DayData; from: string }) {
  const { i18n } = useStore();
  const { t } = i18n;
  const days = weekOf(from).filter(isInYear);
  const conflicts = days.map((d) => sleepConflictOn(data, d)).filter((c) => c !== null);
  return (
    <div className="profile-summary">
      <ul className="week-rows">
        {days.map((d) => (
          <li key={d}>
            <strong>{i18n.weekdaysShort[weekdayOf(d)]}</strong>
            <span>{t('onb.weekRow', { free: i18n.duration(freeOn(data, d)), cap: i18n.duration(capacityOn(data, d)) })}</span>
          </li>
        ))}
      </ul>
      {conflicts.length > 0 && (
        <div className="notice warn" role="status">
          <Icon name="warn" size={18} />
          <div>
            {conflicts.map((c) => (
              <p key={c.date}>
                {t('onb.conflict', {
                  day: i18n.weekdaysShort[weekdayOf(c.date)]!,
                  end: c.lastEnd,
                  available: i18n.duration(c.availableMinutes),
                  target: i18n.duration(c.targetMinutes),
                })}
              </p>
            ))}
            <p>{t('onb.conflictAdvice')}</p>
          </div>
        </div>
      )}
    </div>
  );
}

interface Props {
  /** 'onboarding' is the first-run screen; 'edit' changes an existing profile from settings. */
  mode: 'onboarding' | 'edit';
  onDone?: () => void;
}

export function ProfileForm({ mode, onDone }: Props) {
  const { data, dispatch, i18n } = useStore();
  const { t } = i18n;
  const [wakeTime, setWakeTime] = useState(data.profile?.wakeTime ?? '07:00');
  const [target, setTarget] = useState(String(data.profile?.sleepTargetHours ?? 8));
  const [windDown, setWindDown] = useState(String(data.profile?.windDownMinutes ?? 30));
  const [commitments, setCommitments] = useState<Commitment[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  const hours = Number(target);
  const sleepOk = isTime(wakeTime) && Number.isFinite(hours) && hours >= 4 && hours <= 12;
  const draft: Profile | null = useMemo(
    () =>
      sleepOk
        ? { wakeTime, sleepTargetHours: Math.round(hours * 2) / 2, windDownMinutes: Math.min(180, Math.max(0, Math.round(Number(windDown)) || 0)), updatedAt: new Date().toISOString() }
        : null,
    [sleepOk, wakeTime, hours, windDown],
  );

  const patch = (id: string, change: Partial<Commitment>) =>
    setCommitments((list) => list.map((c) => (c.id === id ? { ...c, ...change } : c)));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!draft || !commitments.every(validCommitment)) return setError(t('onb.cError'));
    const goals: Goal[] = GOAL_TEMPLATES.filter((tpl) => picked.includes(tpl.id)).map((tpl) => ({
      id: newId(),
      title: t(`tpl.${tpl.id}`),
      note: '',
      category: tpl.category,
      hue: tpl.hue,
      minutesPerSession: tpl.minutes,
      weekdays: tpl.weekdays,
      startDate: YEAR_START,
      endDate: YEAR_END,
      priority: 2,
      slot: tpl.slot,
      section: null,
      createdAt: new Date().toISOString(),
      ...GOAL_EXTRAS,
    }));
    dispatch({ type: 'profile/save', profile: draft, goals, events: commitments.map(toEvent) });
    onDone?.();
  };

  const loadFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      // A backup with files brings them along; a sealed one is opened in the settings, where its password is asked.
      const { data: imported, texts, files: carried } = await openBackup(file);
      await restoreTexts(imported, texts, data.spirit.texts);
      await restoreFiles(imported, carried, data);
      dispatch({ type: 'data/replace', data: { ...imported, onboarded: true } });
    } catch (error) {
      const reason = error instanceof Error ? error.message : '';
      setError(t(reason === 'need-password' ? 'bk.lockedHere' : reason === 'unsupported-data' ? 'bk.newer' : 'settings.importBad'));
    }
    if (fileInput.current) fileInput.current.value = '';
  };

  const form = (
    <form className={mode === 'edit' ? 'modal-body' : 'onboarding-form'} onSubmit={submit} noValidate>
      {mode === 'onboarding' && (
        <>
          <section className="panel">
            <Segmented
              label={t('settings.language')}
              value={data.settings.locale}
              onChange={(locale) => dispatch({ type: 'settings/update', patch: { locale } })}
              options={[
                { value: 'ru', label: 'Русский' },
                { value: 'en', label: 'English' },
              ]}
            />
          </section>
          <section className="panel">
            <h2>{t('onb.import.title')}</h2>
            <p className="muted">{t('onb.import.text')}</p>
            <div className="actions">
              <button type="button" className="button" onClick={() => fileInput.current?.click()}>
                {t('onb.import.button')}
              </button>
              <input ref={fileInput} type="file" accept="application/json,.json,.zip,.2027go" hidden aria-label={t('onb.import.button')} onChange={(e) => void loadFile(e.target.files?.[0])} />
            </div>
          </section>
        </>
      )}

      <section className="panel">
        <h2>{t('onb.sleep')}</h2>
        <div className="row">
          <Field label={t('onb.wake')}>{(id) => <input id={id} type="time" value={wakeTime} onChange={(e) => setWakeTime(e.target.value)} />}</Field>
          <Field label={t('onb.sleepTarget')}>
            {(id) => <input id={id} type="number" inputMode="decimal" min={4} max={12} step={0.5} value={target} onChange={(e) => setTarget(e.target.value)} />}
          </Field>
        </div>
        <Field label={t('onb.windDown')}>
          {(id) => <input id={id} type="number" inputMode="numeric" className="narrow" min={0} max={180} step={5} value={windDown} onChange={(e) => setWindDown(e.target.value)} />}
        </Field>
        {sleepOk && <p className="hint">{t('onb.sleepHint', { time: fromMinutes(toMinutes(wakeTime) - hours * 60) })}</p>}
      </section>

      {mode === 'onboarding' && (
      <section className="panel">
        <h2>{t('onb.commitments')}</h2>
        <p className="muted">{t('onb.commitmentsHint')}</p>
        {commitments.map((c) => (
          <div key={c.id} className="commitment">
            <div className="commitment-head">
              <Field label={t('onb.cTitle')}>{(id) => <input id={id} value={c.title} maxLength={60} onChange={(e) => patch(c.id, { title: e.target.value })} />}</Field>
              <button type="button" className="icon-button" aria-label={t('onb.cRemove')} onClick={() => setCommitments((list) => list.filter((x) => x.id !== c.id))}>
                <Icon name="close" size={18} />
              </button>
            </div>
            <div className="row">
              <Field label={t('onb.cStart')}>{(id) => <input id={id} type="time" value={c.start} onChange={(e) => patch(c.id, { start: e.target.value })} />}</Field>
              <Field label={t('onb.cEnd')}>{(id) => <input id={id} type="time" value={c.end} onChange={(e) => patch(c.id, { end: e.target.value })} />}</Field>
            </div>
            <div className="row">
              <Field label={t('event.category')}>
                {(id) => (
                  <select id={id} value={c.category} onChange={(e) => patch(c.id, { category: e.target.value as EventCategory })}>
                    {EVENT_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {t(`ecat.${cat}`)}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label={t('event.period')}>
                {(id) => (
                  <select id={id} value={c.period} onChange={(e) => patch(c.id, { period: e.target.value as Period })}>
                    {(['always', 'school', 'holiday'] as const).map((p) => (
                      <option key={p} value={p}>
                        {t(`period.${p}`)}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
            </div>
            <WeekdayPicker label={t('onb.cDays')} value={c.weekdays} onChange={(weekdays) => patch(c.id, { weekdays })} />
          </div>
        ))}
        <button
          type="button"
          className="button add"
          onClick={() => setCommitments((list) => [...list, { id: newId(), title: '', category: 'study', period: 'always', weekdays: [0, 1, 2, 3, 4], start: '08:00', end: '15:00' }])}
        >
          <Icon name="plus" size={18} /> {t('onb.cAdd')}
        </button>
      </section>
      )}

      {draft && (
        <section className="panel">
          <h2>{t('onb.week')}</h2>
          <WeekSummary data={{ ...data, profile: draft, events: [...data.events, ...commitments.filter(validCommitment).map(toEvent)] }} from="2027-01-04" />
        </section>
      )}

      {mode === 'onboarding' && (
        <fieldset className="panel">
          <legend className="panel-legend">{t('onb.goals')}</legend>
          <p className="muted">{t('onb.goalsHint')}</p>
          {GOAL_TEMPLATES.map((tpl) => (
            <label key={tpl.id} className="toggle">
              <input
                type="checkbox"
                checked={picked.includes(tpl.id)}
                onChange={(e) => setPicked((list) => (e.target.checked ? [...list, tpl.id] : list.filter((id) => id !== tpl.id)))}
              />
              <span>
                {t(`tpl.${tpl.id}`)}
                <span className="muted">
                  {' '}
                  {tpl.weekdays.map((d) => i18n.weekdaysShort[d]).join(', ')}, {i18n.duration(tpl.minutes)}
                </span>
              </span>
            </label>
          ))}
        </fieldset>
      )}

      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      <footer className="modal-actions">
        <span className="spacer" />
        {mode === 'onboarding' ? (
          <button type="button" className="button" onClick={() => dispatch({ type: 'profile/save', profile: null })}>
            {t('onb.skip')}
          </button>
        ) : (
          <button type="button" className="button" onClick={onDone}>
            {t('common.cancel')}
          </button>
        )}
        <button type="submit" className="button primary">
          {mode === 'onboarding' ? t('onb.finish') : t('onb.save')}
        </button>
      </footer>
    </form>
  );

  if (mode === 'edit') return form;
  return (
    <main className="onboarding">
      <header>
        <span className="wordmark" aria-hidden="true">
          2027
        </span>
        <h1>{t('onb.title')}</h1>
        <p className="subhead">{t('onb.lead')}</p>
      </header>
      {form}
    </main>
  );
}
