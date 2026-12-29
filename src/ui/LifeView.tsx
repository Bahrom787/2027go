// This section loads on demand and brings the Russian texts of such sections with it.
import '../i18n/ru.more';
import { lazy, Suspense, useEffect, useState, type FormEvent, useDeferredValue } from 'react';
import { addDays, clampToYear, isInYear, isValidISO, weekdayOrder } from '../domain/dates';
import { routineOf } from '../domain/day';
import { newId } from '../domain/defaults';
import { HISTORY_WEEKS, historyOf, isPaused, marksBetween, RHYTHM_KINDS } from '../domain/habits';
import { clock, fromMinutes, isTime } from '../domain/time';
import type { Habit, HabitRhythm, JournalEntry, Level, LifeNote, Weekday } from '../domain/types';
import { hardStretch, loadReport, sleepAverage, sleepMinutes, sleepSeries } from '../domain/wellbeing';
import type { Key } from '../i18n';
import { type LifeTab, useStore } from '../state/store';
import { OpenGate, Protected, useVault } from './vault';
import { openMarks } from '../domain/vault';
import { Field, Segmented, WeekdayPicker } from './controls';
import { HabitList } from './HabitList';
import { Icon } from './Icon';
import { Modal } from './Modal';
import { PlansChanged, type Reason } from './PlansChanged';
import { Block } from './StudyBits';

// The encyclopedia is large, so it is loaded only when its tab is opened.
const SpiritView = lazy(() => import('./SpiritView').then((m) => ({ default: m.SpiritView })));
const KarateView = lazy(() => import('./KarateView').then((m) => ({ default: m.KarateView })));

type Tab = LifeTab;
const TABS: readonly Tab[] = ['habits', 'feeling', 'sleep', 'load', 'notes', 'karate', 'spirit'];
const LEVELS: readonly Level[] = [1, 2, 3, 4, 5];
const whole = (text: string, min: number, max: number) => (/^\d+$/.test(text.trim()) && Number(text) >= min && Number(text) <= max ? Number(text) : null);

function LevelSelect({ id, scale, value, onChange }: { id: string; scale: 'mood' | 'energy' | 'quality'; value: Level | null; onChange: (value: Level | null) => void }) {
  const { i18n } = useStore();
  return (
    <select id={id} value={value ?? ''} onChange={(e) => onChange(e.target.value ? (Number(e.target.value) as Level) : null)}>
      <option value="">{i18n.t('life.levelNone')}</option>
      {LEVELS.map((n) => (
        <option key={n} value={n}>
          {i18n.t(`life.${scale}.${n}` as Key)}
        </option>
      ))}
    </select>
  );
}

function HabitForm({ habit, onClose }: { habit: Habit | null; onClose: () => void }) {
  const { dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const day = clampToYear(today);
  const [title, setTitle] = useState(habit?.title ?? '');
  const [note, setNote] = useState(habit?.note ?? '');
  const [kind, setKind] = useState<HabitRhythm['kind']>(habit?.rhythm.kind ?? 'daily');
  const [weekdays, setWeekdays] = useState<Weekday[]>(habit?.rhythm.kind === 'weekdays' ? habit.rhythm.weekdays : [0, 2, 4]);
  const [times, setTimes] = useState(habit?.rhythm.kind === 'perWeek' ? String(habit.rhythm.times) : '3');
  const [every, setEvery] = useState(habit?.rhythm.kind === 'interval' ? String(habit.rhythm.every) : '2');
  const [time, setTime] = useState(habit?.time ?? '');
  const [remind, setRemind] = useState(habit?.remind ?? false);
  const [minutes, setMinutes] = useState(habit?.minutes ? String(habit.minutes) : '');
  const [from, setFrom] = useState(habit?.from ?? day);
  const [stages, setStages] = useState(habit?.stages ?? []);
  const [pauseUntil, setPauseUntil] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const paused = habit ? habit.pausedFrom !== null && (habit.pausedUntil === null || habit.pausedUntil >= day) : false;

  const rhythm = (): HabitRhythm | null => {
    if (kind === 'daily') return { kind };
    if (kind === 'weekdays') return weekdays.length > 0 ? { kind, weekdays: [...weekdays].sort() } : null;
    if (kind === 'perWeek') return whole(times, 1, 7) ? { kind, times: Number(times) } : null;
    return whole(every, 2, 60) ? { kind, every: Number(every) } : null;
  };
  const build = (): Habit | null => {
    const r = rhythm();
    const problem = !title.trim() ? 'hab.errTitle' : !r ? 'hab.errRhythm' : minutes.trim() && whole(minutes, 1, 600) === null ? 'hab.errMinutes' : !isValidISO(from) || !isInYear(from) ? 'hab.errFrom' : time && !isTime(time) ? 'hab.errTime' : null;
    if (problem || !r) {
      setError(t(problem ?? 'hab.errRhythm'));
      return null;
    }
    return {
      id: habit?.id ?? newId(), title: title.trim(), note: note.trim(), rhythm: r, time: time || null, remind: remind && Boolean(time), minutes: whole(minutes, 1, 600), from,
      pausedFrom: habit?.pausedFrom ?? null, pausedUntil: habit?.pausedUntil ?? null, archived: habit?.archived ?? false,
      stages: stages.filter((s) => s.text.trim() && isValidISO(s.from)).map((s) => ({ ...s, text: s.text.trim() })),
    };
  };
  const save = (patch: Partial<Habit> = {}) => {
    const next = build();
    if (!next) return;
    dispatch({ type: 'life/save', list: 'habits', item: { ...next, ...patch } });
    onClose();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save();
  };

  return (
    <Modal title={t(habit ? 'hab.edit' : 'hab.new')} onClose={onClose}>
      <form className="modal-body" onSubmit={submit}>
        <Field label={t('hab.title')}>{(id) => <input id={id} value={title} maxLength={120} onChange={(e) => { setTitle(e.target.value); setError(null); }} />}</Field>
        <Field label={t('hab.rhythm')}>
          {(id) => (
            <select id={id} value={kind} onChange={(e) => { setKind(e.target.value as HabitRhythm['kind']); setError(null); }}>
              {RHYTHM_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`hab.rhythm.${k}`)}
                </option>
              ))}
            </select>
          )}
        </Field>
        {kind === 'weekdays' && <WeekdayPicker label={t('hab.weekdays')} value={weekdays} onChange={setWeekdays} />}
        {kind === 'perWeek' && <Field label={t('hab.times')}>{(id) => <input id={id} inputMode="numeric" maxLength={1} value={times} onChange={(e) => setTimes(e.target.value)} />}</Field>}
        {kind === 'interval' && <Field label={t('hab.every')}>{(id) => <input id={id} inputMode="numeric" maxLength={2} value={every} onChange={(e) => setEvery(e.target.value)} />}</Field>}
        <div className="row">
          <Field label={t('hab.time')} hint={t('hab.timeHint')}>{(id) => <input id={id} type="time" value={time} onChange={(e) => setTime(e.target.value)} />}</Field>
          <Field label={t('hab.from')}>{(id) => <input id={id} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />}</Field>
        </div>
        <Field label={t('hab.minutes')} hint={t('hab.minutesHint')}>{(id) => <input id={id} inputMode="numeric" maxLength={3} value={minutes} onChange={(e) => { setMinutes(e.target.value); setError(null); }} />}</Field>
        <label className="inline-check">
          <input type="checkbox" checked={remind && Boolean(time)} disabled={!time} onChange={(e) => setRemind(e.target.checked)} />
          <span>{t('hab.remind')}</span>
        </label>
        <Field label={t('hab.note')}>{(id) => <textarea id={id} rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>

        <fieldset className="source-form">
          <legend>{t('hab.stages')}</legend>
          <p className="hint">{t('hab.stagesHint')}</p>
          {stages.map((stage, index) => (
            <div key={stage.id} className="quick">
              <input type="date" value={stage.from} aria-label={t('hab.stageFrom', { n: index + 1 })} onChange={(e) => setStages(stages.map((s) => (s.id === stage.id ? { ...s, from: e.target.value } : s)))} />
              <input value={stage.text} maxLength={200} placeholder={t('hab.stageText')} aria-label={t('hab.stageTextOf', { n: index + 1 })} onChange={(e) => setStages(stages.map((s) => (s.id === stage.id ? { ...s, text: e.target.value } : s)))} />
              <button type="button" className="icon-button" aria-label={t('hab.stageRemove', { n: index + 1 })} onClick={() => setStages(stages.filter((s) => s.id !== stage.id))}>
                <Icon name="close" size={16} />
              </button>
            </div>
          ))}
          <button type="button" className="button small" onClick={() => setStages([...stages, { id: newId(), from: stages.length === 0 ? from : day, text: '' }])}>
            {t('hab.stageAdd')}
          </button>
        </fieldset>

        {habit && (
          <fieldset className="source-form">
            <legend>{t('hab.pause')}</legend>
            {paused ? (
              <>
                <p>{habit.pausedUntil ? t('hab.pausedUntil', { date: i18n.date(habit.pausedUntil, { day: 'numeric', month: 'long' }) }) : t('hab.pausedOpen')}</p>
                <button type="button" className="button" onClick={() => save({ pausedFrom: null, pausedUntil: null })}>
                  {t('hab.resume')}
                </button>
              </>
            ) : (
              <>
                <Field label={t('hab.pauseUntil')} hint={t('hab.pauseHint')}>{(id) => <input id={id} type="date" value={pauseUntil} min={day} onChange={(e) => setPauseUntil(e.target.value)} />}</Field>
                <button type="button" className="button" onClick={() => save({ pausedFrom: day, pausedUntil: isValidISO(pauseUntil) && pauseUntil >= day ? pauseUntil : null })}>
                  {t('hab.pauseDo')}
                </button>
              </>
            )}
          </fieldset>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {confirmDelete && habit && (
          <div className="confirm" role="alert">
            <p>{t('hab.deleteConfirm')}</p>
            <div className="actions">
              <button type="button" className="button" onClick={() => setConfirmDelete(false)}>
                {t('common.cancel')}
              </button>
              <button type="button" className="button danger" onClick={() => { dispatch({ type: 'life/delete', list: 'habits', id: habit.id }); onClose(); }}>
                {t('goal.deleteYes')}
              </button>
            </div>
          </div>
        )}
        <footer className="modal-actions">
          {habit && !confirmDelete && (
            <>
              <button type="button" className="button danger" onClick={() => setConfirmDelete(true)}>
                {t('common.delete')}
              </button>
              <button type="button" className="button" onClick={() => save({ archived: !habit.archived })}>
                {t(habit.archived ? 'hab.unarchive' : 'hab.archive')}
              </button>
            </>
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

function Habits() {
  const { data, dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const [form, setForm] = useState<{ habit: Habit | null } | null>(null);
  const { life } = data;
  const day = clampToYear(today);
  const active = life.habits.filter((h) => !h.archived);
  const archived = life.habits.filter((h) => h.archived);
  const rhythmText = (habit: Habit) => {
    const r = habit.rhythm;
    if (r.kind === 'weekdays') return r.weekdays.map((d) => i18n.weekdaysShort[d]).join(', ');
    if (r.kind === 'perWeek') return t('hab.perWeekText', { n: r.times });
    if (r.kind === 'interval') return t('hab.intervalText', { n: r.every });
    return t('hab.rhythm.daily');
  };
  const since = addDays(day, -(HISTORY_WEEKS * 7 - 1));
  return (
    <div className="study-grid">
      <Block title={t('hab.today')}>
        <HabitList date={day} empty={t(active.length === 0 ? 'hab.none' : 'hab.noneToday')} />
        <button type="button" className="button add" onClick={() => setForm({ habit: null })}>
          <Icon name="plus" size={18} /> {t('hab.new')}
        </button>
        <p className="hint">{t('hab.gentle')}</p>
      </Block>
      {active.map((habit) => (
        <Block key={habit.id} title={habit.title} meta={rhythmText(habit)}>
          {isPaused(habit, day) && <p className="muted">{habit.pausedUntil ? t('hab.pausedUntil', { date: i18n.date(habit.pausedUntil, { day: 'numeric', month: 'long' }) }) : t('hab.pausedOpen')}</p>}
          {habit.note && <p className="muted">{habit.note}</p>}
          <section className="habit-grid" aria-label={t('hab.history', { title: habit.title })}>
            <div className="habit-week head" aria-hidden="true">
              {weekdayOrder(data.settings.weekStart).map((d) => (
                <span key={d}>{i18n.weekdaysShort[d]}</span>
              ))}
            </div>
            {historyOf(habit, life, day, undefined, data.settings.weekStart).map((week) => (
              <div key={week[0]!.date} className="habit-week">
                {week.map(({ date, state }) => {
                  const label = `${i18n.date(date, { day: 'numeric', month: 'long' })}: ${t(`hab.state.${state}`)}`;
                  return state === 'ahead' || date < habit.from ? (
                    <span key={date} className={`habit-day ${date < habit.from ? 'off' : state}`} title={label} />
                  ) : (
                    <button key={date} type="button" className={`habit-day ${state}`} aria-label={label} aria-pressed={state === 'done'} title={label} onClick={() => dispatch({ type: 'habit/toggle', id: habit.id, date })} />
                  );
                })}
              </div>
            ))}
          </section>
          {life.showStats && <p className="muted">{t('hab.count', { n: marksBetween(life, habit.id, since, day), weeks: HISTORY_WEEKS })}</p>}
          <button type="button" className="button small" aria-label={t('hab.editOf', { title: habit.title })} onClick={() => setForm({ habit })}>
            {t('common.edit')}
          </button>
        </Block>
      ))}
      {archived.length > 0 && (
        <Block title={t('hab.archiveList')}>
          <ul className="rows">
            {archived.map((habit) => (
              <li key={habit.id}>
                <span className="grow">{habit.title}</span>
                <button type="button" className="button small" aria-label={t('hab.editOf', { title: habit.title })} onClick={() => setForm({ habit })}>
                  {t('common.edit')}
                </button>
              </li>
            ))}
          </ul>
        </Block>
      )}
      {form && <HabitForm habit={form.habit} onClose={() => setForm(null)} />}
    </div>
  );
}

function Feeling() {
  const { data } = useStore();
  return (
    <Protected>
      <OpenGate texts={data.life.journal.flatMap((e) => [e.stress, e.good, e.gratitude, e.text, e.marks ?? ''])}>
        <FeelingOpen />
      </OpenGate>
    </Protected>
  );
}

function FeelingOpen() {
  const { data, dispatch, today, i18n } = useStore();
  const { read, seal, sealMarks } = useVault();
  const { t } = i18n;
  const { life } = data;
  const day = clampToYear(today);
  const blank = (date: string): JournalEntry => ({ id: newId(), date, mood: null, energy: null, stress: '', good: '', gratitude: '', text: '' });
  const readable = (e: JournalEntry): JournalEntry => ({ ...openMarks(e, read), stress: read(e.stress), good: read(e.good), gratitude: read(e.gratitude), text: read(e.text) });
  const journal = life.journal.map((e) => openMarks(e, read));
  const found = (date: string) => life.journal.find((e) => e.date === date);
  const [entry, setEntry] = useState<JournalEntry>(() => {
    const e = found(day);
    return e ? readable(e) : blank(day);
  });
  const [saved, setSaved] = useState(false);
  const set = (patch: Partial<JournalEntry>) => {
    setEntry({ ...entry, ...patch });
    setSaved(false);
  };
  const pickDate = (date: string) => {
    const e = found(date);
    setEntry(e ? readable(e) : blank(date));
    setSaved(false);
  };
  const empty = entry.mood === null && entry.energy === null && ![entry.stress, entry.good, entry.gratitude, entry.text].some((x) => x.trim());
  const recent = [...journal].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10);
  const last14 = journal.filter((e) => e.date > addDays(day, -14) && e.date <= day);
  const moods = last14.map((e) => e.mood).filter((m): m is Level => m !== null);
  const common = LEVELS.map((n) => ({ n, count: moods.filter((m) => m === n).length })).sort((a, b) => b.count - a.count || b.n - a.n)[0];
  const area = (key: 'stress' | 'good' | 'gratitude' | 'text', rows: number) => (
    <Field label={t(`feel.${key}`)}>{(id) => <textarea id={id} rows={rows} maxLength={4000} value={entry[key]} onChange={(e) => set({ [key]: e.target.value })} />}</Field>
  );
  return (
    <div className="study-grid">
      <Block title={t('feel.entry')}>
        <form
          className="stack"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!isValidISO(entry.date) || empty) return;
            dispatch({ type: 'life/save', list: 'journal', item: await sealMarks({ ...entry, stress: await seal(entry.stress.trim()), good: await seal(entry.good.trim()), gratitude: await seal(entry.gratitude.trim()), text: await seal(entry.text.trim()) }) });
            setSaved(true);
          }}
        >
          <Field label={t('feel.date')}>{(id) => <input id={id} type="date" value={entry.date} max={day} onChange={(e) => pickDate(e.target.value)} />}</Field>
          <div className="row">
            <Field label={t('feel.mood')}>{(id) => <LevelSelect id={id} scale="mood" value={entry.mood} onChange={(mood) => set({ mood })} />}</Field>
            <Field label={t('feel.energy')}>{(id) => <LevelSelect id={id} scale="energy" value={entry.energy} onChange={(energy) => set({ energy })} />}</Field>
          </div>
          {area('good', 2)}
          {area('gratitude', 2)}
          {area('stress', 2)}
          {area('text', 4)}
          <div className="quick">
            <button type="submit" className="button primary" disabled={empty}>
              {t('feel.save')}
            </button>
            {saved && <span className="muted" role="status">{t('st.topicSaved')}</span>}
          </div>
        </form>
        <p className="hint">{t('feel.private')}</p>
      </Block>

      <Block title={t('feel.recent')}>
        {hardStretch(journal, day) && <p className="notice">{t('feel.support')}</p>}
        {recent.length === 0 ? (
          <p className="muted">{t('feel.none')}</p>
        ) : (
          <ul className="rows">
            {recent.map((e) => (
              <li key={e.id}>
                <span className="grow">
                  <strong>{i18n.date(e.date, { weekday: 'short', day: 'numeric', month: 'long' })}</strong>
                  <span className="muted">{[e.mood && t(`life.mood.${e.mood}` as Key), e.energy && t(`life.energy.${e.energy}` as Key)].filter(Boolean).join(' · ')}</span>
                  {[e.good, e.gratitude, e.stress, e.text].map(read).filter(Boolean).map((x) => (
                    <span key={x} className="clip">
                      {x}
                    </span>
                  ))}
                </span>
                <button type="button" className="icon-button" aria-label={t('feel.open', { date: i18n.date(e.date, { day: 'numeric', month: 'long' }) })} onClick={() => pickDate(e.date)}>
                  <Icon name="edit" size={16} />
                </button>
                <button type="button" className="icon-button" aria-label={t('feel.remove', { date: i18n.date(e.date, { day: 'numeric', month: 'long' }) })} onClick={() => dispatch({ type: 'life/delete', list: 'journal', id: e.id })}>
                  <Icon name="close" size={16} />
                </button>
              </li>
            ))}
          </ul>
        )}
        {life.showStats && last14.length > 0 && <p className="muted">{t('feel.summary', { n: last14.length })}{common && common.count > 0 ? ` ${t('feel.common', { mood: t(`life.mood.${common.n}` as Key) })}` : ''}</p>}
        <label className="inline-check">
          <input type="checkbox" checked={life.showStats} onChange={(e) => dispatch({ type: 'life/stats', show: e.target.checked })} />
          <span>{t('life.stats')}</span>
        </label>
        <p className="hint">{t('feel.safety')}</p>
      </Block>
      <Relax />
    </div>
  );
}

const BREATH = { inhale: 4, exhale: 6, cycles: 12 } as const;

/** A few simple things to do to unwind. All voluntary, none of them a treatment. */
function Relax() {
  const { i18n } = useStore();
  const { t } = i18n;
  const [left, setLeft] = useState<number | null>(null);
  const cycle = BREATH.inhale + BREATH.exhale;
  useEffect(() => {
    if (left === null) return;
    const timer = window.setTimeout(() => setLeft(left > 1 ? left - 1 : null), 1000);
    return () => window.clearTimeout(timer);
  }, [left]);
  const into = left === null ? 0 : (BREATH.cycles * cycle - left) % cycle;
  const inhaling = into < BREATH.inhale;
  return (
    <Block title={t('relax.title')}>
      <p className="hint">{t('relax.intro')}</p>
      <h3>{t('relax.breath')}</h3>
      <p>{t('relax.breathText', { inhale: BREATH.inhale, exhale: BREATH.exhale })}</p>
      {left !== null && (
        <p className="pacer" role="status">
          {t(inhaling ? 'relax.in' : 'relax.out', { n: inhaling ? BREATH.inhale - into : cycle - into })}
        </p>
      )}
      <button type="button" className="button" onClick={() => setLeft(left === null ? BREATH.cycles * cycle : null)}>
        {t(left === null ? 'relax.start' : 'relax.stop')}
      </button>
      <h3>{t('relax.ground')}</h3>
      <p>{t('relax.groundText')}</p>
      <h3>{t('relax.muscle')}</h3>
      <p>{t('relax.muscleText')}</p>
      <h3>{t('relax.pause')}</h3>
      <p>{t('relax.pauseText')}</p>
    </Block>
  );
}

function Sleep({ openPlans }: { openPlans: (reason: Reason) => void }) {
  const { data, dispatch, today, i18n, go } = useStore();
  const { t } = i18n;
  const { life } = data;
  const day = clampToYear(today);
  const routine = routineOf(data);
  const existing = (date: string) => life.sleep.find((e) => e.date === date);
  const [date, setDate] = useState(day);
  const [bed, setBed] = useState(existing(day)?.bed ?? fromMinutes(routine.bed % 1440));
  const [wake, setWake] = useState(existing(day)?.wake ?? fromMinutes(routine.wake));
  const [quality, setQuality] = useState<Level | null>(existing(day)?.quality ?? null);
  const [nap, setNap] = useState(String(existing(day)?.napMinutes ?? 0));
  const [note, setNote] = useState(existing(day)?.note ?? '');
  const [error, setError] = useState(false);
  const pickDate = (value: string) => {
    setDate(value);
    const e = existing(value);
    if (e) {
      setBed(e.bed);
      setWake(e.wake);
      setQuality(e.quality);
      setNap(String(e.napMinutes));
      setNote(e.note);
    }
  };
  const valid = isValidISO(date) && isTime(bed) && isTime(wake) && whole(nap || '0', 0, 720) !== null;
  const target = (data.profile?.sleepTargetHours ?? 8) * 60;
  const week = sleepAverage(life.sleep, day, 7);
  const month = sleepAverage(life.sleep, day, 30);
  const series = sleepSeries(life.sleep, day, 14);
  const top = Math.max(target, ...series.map((s) => s.minutes ?? 0)) + 60;
  const report = loadReport(data, day);
  const short = report.advice.includes('sleepShort');
  return (
    <div className="study-grid">
      <Block title={t('sleep.log')}>
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            if (!valid) return setError(true);
            dispatch({ type: 'sleep/save', entry: { date, bed, wake, quality, napMinutes: Number(nap || '0'), note: note.trim() } });
            setError(false);
          }}
        >
          <Field label={t('sleep.date')} hint={t('sleep.dateHint')}>{(id) => <input id={id} type="date" value={date} max={day} onChange={(e) => pickDate(e.target.value)} />}</Field>
          <div className="row">
            <Field label={t('sleep.bed')}>{(id) => <input id={id} type="time" value={bed} onChange={(e) => setBed(e.target.value)} />}</Field>
            <Field label={t('sleep.wake')}>{(id) => <input id={id} type="time" value={wake} onChange={(e) => setWake(e.target.value)} />}</Field>
          </div>
          {isTime(bed) && isTime(wake) && <p className="muted">{t('sleep.length', { time: i18n.duration(sleepMinutes({ bed, wake })) })}</p>}
          <div className="row">
            <Field label={t('sleep.quality')}>{(id) => <LevelSelect id={id} scale="quality" value={quality} onChange={setQuality} />}</Field>
            <Field label={t('sleep.nap')}>{(id) => <input id={id} inputMode="numeric" maxLength={3} value={nap} onChange={(e) => setNap(e.target.value)} />}</Field>
          </div>
          <Field label={t('sleep.note')}>{(id) => <input id={id} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
          {error && (
            <p className="error" role="alert">
              {t('sleep.err')}
            </p>
          )}
          <button type="submit" className="button primary">
            {t(existing(date) ? 'sleep.update' : 'sleep.save')}
          </button>
        </form>
      </Block>

      <Block title={t('sleep.summary')} meta={t('sleep.target', { time: i18n.duration(target) })}>
        {life.sleep.length === 0 ? (
          <p className="muted">{t('sleep.none')}</p>
        ) : (
          <>
            {life.showStats && (
              <>
                <p>{week ? t('sleep.week', { time: i18n.duration(week.minutes), n: week.nights }) : t('sleep.weekNone')}</p>
                <p>{month ? t('sleep.month', { time: i18n.duration(month.minutes), n: month.nights }) : t('sleep.monthNone')}</p>
                <svg className="sleep-chart" viewBox="0 0 280 90" role="img" aria-label={t('sleep.chart', { values: series.map((s) => (s.minutes === null ? '—' : i18n.duration(s.minutes))).join(', ') })}>
                  <line x1="0" x2="280" y1={84 - (target / top) * 80} y2={84 - (target / top) * 80} className="sleep-target" />
                  {series.map((s, i) => (s.minutes === null ? null : <rect key={s.date} x={i * 20 + 3} width="14" rx="3" y={84 - (s.minutes / top) * 80} height={(s.minutes / top) * 80} className={s.minutes < target ? 'sleep-bar low' : 'sleep-bar'} />))}
                </svg>
                <p className="hint">{t('sleep.chartHint')}</p>
              </>
            )}
            <ul className="rows">
              {[...life.sleep].reverse().slice(0, 7).map((e) => (
                <li key={e.date}>
                  <span className="grow">
                    <strong>
                      {i18n.date(e.date, { weekday: 'short', day: 'numeric', month: 'long' })}: {i18n.duration(sleepMinutes(e))}
                    </strong>
                    <span className="muted">{[`${clock(e.bed)} – ${clock(e.wake)}`, e.quality && t(`life.quality.${e.quality}` as Key), e.napMinutes > 0 && t('sleep.napOf', { time: i18n.duration(e.napMinutes) }), e.note].filter(Boolean).join(' · ')}</span>
                  </span>
                  <button type="button" className="icon-button" aria-label={t('sleep.remove', { date: i18n.date(e.date, { day: 'numeric', month: 'long' }) })} onClick={() => dispatch({ type: 'sleep/delete', date: e.date })}>
                    <Icon name="close" size={16} />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </Block>

      <Block title={t('sleep.protect')}>
        {short && week && <p className="notice">{t('sleep.short', { time: i18n.duration(week.minutes), target: i18n.duration(target) })}</p>}
        {report.sleepConflicts.length > 0 ? (
          <>
            <p>{t('sleep.conflicts')}</p>
            <div className="chips">
              {report.sleepConflicts.map((d) => (
                <button key={d} type="button" className="button small" onClick={() => go('calendar', d, 'day')}>
                  {i18n.date(d, { weekday: 'short', day: 'numeric', month: 'long' })}
                </button>
              ))}
            </div>
          </>
        ) : (
          <p className="muted">{t('sleep.noConflicts')}</p>
        )}
        <p>{t('sleep.advice')}</p>
        <button type="button" className="button" onClick={() => openPlans('event')}>
          <Icon name="shuffle" size={18} /> {t('plans.title')}
        </button>
      </Block>
    </div>
  );
}

function Load({ openPlans }: { openPlans: (reason: Reason) => void }) {
  const { data, today, i18n, go } = useStore();
  const { t } = i18n;
  const day = clampToYear(today);
  const report = loadReport(data, day);
  const dates = (list: string[]) => (
    <div className="chips">
      {list.map((d) => (
        <button key={d} type="button" className="button small" onClick={() => go('calendar', d, 'day')}>
          {i18n.date(d, { weekday: 'short', day: 'numeric', month: 'long' })}
        </button>
      ))}
    </div>
  );
  return (
    <div className="study-grid">
      <Block title={t('load.title')}>
        <p>{t('load.week', { planned: i18n.duration(report.week.planned), limit: i18n.duration(report.week.limit) })}</p>
        <p>{t('load.nextWeek', { planned: i18n.duration(report.nextWeek.planned), limit: i18n.duration(report.nextWeek.limit) })}</p>
        <p>{t('load.free', { n: report.freeDays })}</p>
        <p>{t('load.run', { n: report.longestRun })}</p>
        {report.habitMinutes > 0 && <p>{t('load.habits', { time: i18n.duration(report.habitMinutes) })}</p>}
        {report.overloaded.length > 0 && (
          <>
            <p>{t('load.overloaded')}</p>
            {dates(report.overloaded)}
          </>
        )}
        <p className="hint">{t('load.hint')}</p>
      </Block>

      <Block title={t('load.advice')}>
        {report.advice.length === 0 ? (
          <p className="muted">{t('load.fine')}</p>
        ) : (
          <ul className="rows">
            {report.advice.map((a) => (
              <li key={a}>
                <span className="grow">{t(`load.advice.${a}`)}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="hint">{t('load.never')}</p>
      </Block>

      <Block title={t('load.recovery')}>
        <p>{t('load.recoveryText')}</p>
        <div className="actions">
          <button type="button" className="button primary" onClick={() => openPlans('rest')}>
            {t('load.rest')}
          </button>
          <button type="button" className="button" onClick={() => openPlans('low')}>
            {t('load.low')}
          </button>
        </div>
        {report.easedDays.length > 0 && (
          <>
            <p>{t('load.eased')}</p>
            <ul className="rows">
              {report.easedDays.map((d) => (
                <li key={d}>
                  <span className="grow">{i18n.date(d, { weekday: 'short', day: 'numeric', month: 'long' })}</span>
                  <span className="muted">{t(`mode.${data.dayModes[d] ?? 'normal'}`)}</span>
                </li>
              ))}
            </ul>
            <button type="button" className="button" onClick={() => openPlans('normal')}>
              {t('load.normal')}
            </button>
          </>
        )}
        <p className="hint">{t('load.recoveryHint')}</p>
      </Block>
    </div>
  );
}

function Notes() {
  const { data } = useStore();
  return (
    <Protected>
      <OpenGate texts={data.life.notes.map((n) => n.text)}>
        <NotesOpen />
      </OpenGate>
    </Protected>
  );
}

function NotesOpen() {
  const { data, dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const { read, seal } = useVault();
  const blank = (): LifeNote => ({ id: newId(), title: '', text: '', updatedAt: clampToYear(today) });
  const [note, setNote] = useState<LifeNote>(blank);
  const editing = data.life.notes.some((n) => n.id === note.id);
  const notes = [...data.life.notes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return (
    <div className="study-grid">
      <Block title={t(editing ? 'note.edit' : 'note.new')}>
        <form
          className="stack"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!note.title.trim() && !note.text.trim()) return;
            dispatch({ type: 'life/save', list: 'notes', item: { ...note, title: note.title.trim() || t('note.untitled'), text: await seal(note.text), updatedAt: clampToYear(today) } });
            setNote(blank());
          }}
        >
          <Field label={t('note.title')}>{(id) => <input id={id} value={note.title} maxLength={160} onChange={(e) => setNote({ ...note, title: e.target.value })} />}</Field>
          <Field label={t('note.text')}>{(id) => <textarea id={id} rows={6} maxLength={20000} value={note.text} onChange={(e) => setNote({ ...note, text: e.target.value })} />}</Field>
          <div className="actions">
            <button type="submit" className="button primary">
              {t('note.save')}
            </button>
            {editing && (
              <button type="button" className="button" onClick={() => setNote(blank())}>
                {t('common.cancel')}
              </button>
            )}
          </div>
        </form>
        <p className="hint">{t('feel.private')}</p>
      </Block>
      <Block title={t('note.list')} meta={notes.length > 0 ? String(notes.length) : undefined}>
        {notes.length === 0 ? (
          <p className="muted">{t('note.none')}</p>
        ) : (
          <ul className="rows">
            {notes.map((n) => (
              <li key={n.id}>
                <span className="grow">
                  <strong>{n.title}</strong>
                  <span className="muted">{i18n.date(n.updatedAt, { day: 'numeric', month: 'long' })}</span>
                  {n.text && <span className="clip">{read(n.text)}</span>}
                </span>
                <button type="button" className="icon-button" aria-label={t('note.open', { title: n.title })} onClick={() => setNote({ ...n, text: read(n.text) })}>
                  <Icon name="edit" size={16} />
                </button>
                <button type="button" className="icon-button" aria-label={t('month.remove', { text: n.title })} onClick={() => { dispatch({ type: 'life/delete', list: 'notes', id: n.id }); if (note.id === n.id) setNote(blank()); }}>
                  <Icon name="close" size={16} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Block>
    </div>
  );
}

export function LifeView() {
  const { data, today, i18n, lifeTab: chosen, setLifeTab: setTab } = useStore();
  const { t } = i18n;
  const tabs = TABS.filter((x) => !data.settings.hiddenSections.includes(`life.${x}`));
  const tab = tabs.includes(chosen) ? chosen : tabs[0];
  // The tab bar follows the choice at once; the content follows when its code is there, and the open tab stays until then.
  const content = useDeferredValue(tab);
  const [plans, setPlans] = useState<Reason | null>(null);
  return (
    <section className="view wide study-view">
      <header className="view-head">
        <h1>{t('nav.life')}</h1>
      </header>
      <div className="cal-bar">
        {tab && <Segmented label={t('life.tab')} value={tab} onChange={setTab} options={tabs.map((x) => ({ value: x, label: t(`life.tab.${x}`) }))} />}
      </div>
      {!tab && <p className="muted">{t('sec.allHidden')}</p>}
      {/* One boundary for all tabs: the content is a deferred value, so the open tab stays in place while another one loads. */}
      <Suspense fallback={<p className="muted">{t('kar.loading')}</p>}>
        {content === 'karate' && <KarateView />}
        {content === 'spirit' && <SpiritView />}
        {content === 'habits' && <Habits />}
        {content === 'feeling' && <Feeling />}
        {content === 'sleep' && <Sleep openPlans={setPlans} />}
        {content === 'load' && <Load openPlans={setPlans} />}
        {content === 'notes' && <Notes />}
      </Suspense>
      {plans && <PlansChanged date={clampToYear(today)} initial={plans} onClose={() => setPlans(null)} />}
    </section>
  );
}
