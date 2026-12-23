import { useMemo, useRef, useState, type FormEvent } from 'react';
import { YEAR_END, YEAR_START } from '../domain/dates';
import { newId } from '../domain/defaults';
import { freeMinutes, fromMinutes, isTime, sleepConflicts, toMinutes, weekdayCapacity } from '../domain/profile';
import { GOAL_TEMPLATES } from '../domain/templates';
import type { Commitment, Goal, Profile, Weekday } from '../domain/types';
import { useStore } from '../state/store';
import { importData } from '../storage/storage';
import { Field, Segmented, WeekdayPicker } from './controls';
import { Icon } from './Icon';

const validCommitment = (c: Commitment) =>
  c.title.trim() !== '' && c.weekdays.length > 0 && isTime(c.start) && isTime(c.end) && toMinutes(c.end) > toMinutes(c.start);

/** Free time per weekday and sleep conflicts for a profile. Shown while editing and in settings. */
export function ProfileSummary({ profile }: { profile: Profile }) {
  const { data, i18n } = useStore();
  const { t } = i18n;
  const capacity = weekdayCapacity(profile, data.settings);
  const conflicts = sleepConflicts(profile);
  return (
    <div className="profile-summary">
      <ul className="week-rows">
        {i18n.weekdaysShort.map((name, day) => (
          <li key={name}>
            <strong>{name}</strong>
            <span>
              {t('onb.weekRow', { free: i18n.duration(freeMinutes(profile, day as Weekday)), cap: i18n.duration(capacity[day]!) })}
            </span>
          </li>
        ))}
      </ul>
      {conflicts.length > 0 && (
        <div className="notice warn" role="status">
          <Icon name="warn" size={18} />
          <div>
            {conflicts.map((c) => (
              <p key={c.weekday}>
                {t('onb.conflict', {
                  day: i18n.weekdaysShort[c.weekday]!,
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
  const [commitments, setCommitments] = useState<Commitment[]>(data.profile?.commitments ?? []);
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  const hours = Number(target);
  const sleepOk = isTime(wakeTime) && Number.isFinite(hours) && hours >= 4 && hours <= 12;
  const draft: Profile | null = useMemo(
    () =>
      sleepOk
        ? { wakeTime, sleepTargetHours: Math.round(hours * 2) / 2, commitments: commitments.filter(validCommitment), updatedAt: new Date().toISOString() }
        : null,
    [sleepOk, wakeTime, hours, commitments],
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
      createdAt: new Date().toISOString(),
    }));
    dispatch({ type: 'profile/save', profile: draft, goals });
    onDone?.();
  };

  const loadFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const imported = importData(await file.text());
      dispatch({ type: 'data/replace', data: { ...imported, onboarded: true } });
    } catch {
      setError(t('settings.importBad'));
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
              <input ref={fileInput} type="file" accept="application/json,.json" hidden aria-label={t('onb.import.button')} onChange={(e) => void loadFile(e.target.files?.[0])} />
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
        {sleepOk && <p className="hint">{t('onb.sleepHint', { time: fromMinutes(toMinutes(wakeTime) - hours * 60) })}</p>}
      </section>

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
            <WeekdayPicker label={t('onb.cDays')} value={c.weekdays} onChange={(weekdays) => patch(c.id, { weekdays })} />
          </div>
        ))}
        <button
          type="button"
          className="button add"
          onClick={() => setCommitments((list) => [...list, { id: newId(), title: '', weekdays: [0, 1, 2, 3, 4], start: '08:00', end: '15:00' }])}
        >
          <Icon name="plus" size={18} /> {t('onb.cAdd')}
        </button>
      </section>

      {draft && (
        <section className="panel">
          <h2>{t('onb.week')}</h2>
          <ProfileSummary profile={draft} />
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
