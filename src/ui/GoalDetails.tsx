import { AskAi } from './AskAi';
import { useState, type FormEvent } from 'react';
import { clampToYear, isInYear, isValidISO, YEAR_END, YEAR_START } from '../domain/dates';
import { newId } from '../domain/defaults';
import { metricProgress, metricValue } from '../domain/goals';
import type { Goal, Metric, Milestone } from '../domain/types';
import type { Key } from '../i18n';
import { useStore } from '../state/store';
import { Field, ProgressBar } from './controls';
import { Icon } from './Icon';

const WEIGHTS = [1, 2, 3, 4, 5] as const;

/** A small line of the recorded values of an indicator, with the target as a dashed line. Drawn only from real entries. */
function MetricChart({ metric, label }: { metric: Metric; label: string }) {
  const values = [metric.start, ...metric.log.map((e) => e.value)];
  const all = [...values, metric.target];
  const min = Math.min(...all);
  const max = Math.max(...all);
  const y = (v: number) => (max === min ? 20 : 36 - ((v - min) / (max - min)) * 32);
  const x = (i: number) => (values.length === 1 ? 0 : (i / (values.length - 1)) * 200);
  return (
    <svg className="metric-chart" viewBox="0 0 200 40" preserveAspectRatio="none" role="img" aria-label={label}>
      <line x1="0" x2="200" y1={y(metric.target)} y2={y(metric.target)} className="metric-target" />
      <polyline points={values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')} className="metric-line" />
    </svg>
  );
}

function MilestoneForm({ goal, milestone, onDone }: { goal: Goal; milestone: Milestone | null; onDone: () => void }) {
  const { dispatch, i18n } = useStore();
  const { t } = i18n;
  const [title, setTitle] = useState(milestone?.title ?? '');
  const [due, setDue] = useState(milestone?.due ?? '');
  const [weight, setWeight] = useState(milestone?.weight ?? 1);
  const [error, setError] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) return setError(t('ms.errTitle'));
    if (due !== '' && !(isValidISO(due) && isInYear(due))) return setError(t('ms.errDue'));
    dispatch({
      type: 'goal/milestone',
      goalId: goal.id,
      milestone: { id: milestone?.id ?? newId(), title: title.trim(), due: due === '' ? null : due, weight, done: milestone?.done ?? false, doneAt: milestone?.doneAt ?? null, steps: milestone?.steps ?? [] },
    });
    onDone();
  };
  return (
    <form className="stack sub-form" onSubmit={submit} noValidate>
      <Field label={t('ms.title')}>{(id) => <input id={id} value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} />}</Field>
      <div className="row">
        <Field label={t('ms.due')} hint={t('ms.dueHint')}>{(id) => <input id={id} type="date" min={YEAR_START} max={YEAR_END} value={due} onChange={(e) => setDue(e.target.value)} />}</Field>
        <Field label={t('ms.weight')} hint={t('ms.weightHint')}>
          {(id) => (
            <select id={id} value={weight} onChange={(e) => setWeight(Number(e.target.value))}>
              {WEIGHTS.map((w) => <option key={w} value={w}>{w}</option>)}
            </select>
          )}
        </Field>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button type="submit" className="button primary">{t(milestone ? 'ms.save' : 'ms.add')}</button>
        <button type="button" className="button" onClick={onDone}>{t('common.cancel')}</button>
      </div>
    </form>
  );
}

function MetricForm({ goal, metric, onDone }: { goal: Goal; metric: Metric | null; onDone: () => void }) {
  const { dispatch, i18n } = useStore();
  const { t } = i18n;
  const [name, setName] = useState(metric?.name ?? '');
  const [unit, setUnit] = useState(metric?.unit ?? '');
  const [start, setStart] = useState(metric ? String(metric.start) : '');
  const [target, setTarget] = useState(metric ? String(metric.target) : '');
  const [error, setError] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const from = Number(start.replace(',', '.'));
    const to = Number(target.replace(',', '.'));
    if (!name.trim()) return setError(t('mt.errName'));
    if (start.trim() === '' || target.trim() === '' || !Number.isFinite(from) || !Number.isFinite(to)) return setError(t('mt.errNumbers'));
    if (from === to) return setError(t('mt.errSame'));
    dispatch({ type: 'goal/metric', goalId: goal.id, metric: { id: metric?.id ?? newId(), name: name.trim(), unit: unit.trim(), start: from, target: to, log: metric?.log ?? [] } });
    onDone();
  };
  return (
    <form className="stack sub-form" onSubmit={submit} noValidate>
      <div className="row">
        <Field label={t('mt.name')}>{(id) => <input id={id} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />}</Field>
        <Field label={t('mt.unit')}>{(id) => <input id={id} value={unit} maxLength={20} onChange={(e) => setUnit(e.target.value)} />}</Field>
      </div>
      <div className="row">
        <Field label={t('mt.start')}>{(id) => <input id={id} inputMode="decimal" value={start} maxLength={12} onChange={(e) => setStart(e.target.value)} />}</Field>
        <Field label={t('mt.target')}>{(id) => <input id={id} inputMode="decimal" value={target} maxLength={12} onChange={(e) => setTarget(e.target.value)} />}</Field>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button type="submit" className="button primary">{t(metric ? 'mt.save' : 'mt.add')}</button>
        <button type="button" className="button" onClick={onDone}>{t('common.cancel')}</button>
      </div>
    </form>
  );
}

/** Stages, indicators and the history of one goal. */
export function GoalDetails({ goal }: { goal: Goal }) {
  const { dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const [milestoneForm, setMilestoneForm] = useState<{ item: Milestone | null } | null>(null);
  const [metricForm, setMetricForm] = useState<{ item: Metric | null } | null>(null);
  const [steps, setSteps] = useState<Record<string, string>>({});
  const [values, setValues] = useState<Record<string, string>>({});
  const save = (milestone: Milestone) => dispatch({ type: 'goal/milestone', goalId: goal.id, milestone });
  const number = (value: number) => value.toLocaleString(i18n.locale === 'ru' ? 'ru-RU' : 'en-US', { maximumFractionDigits: 2 });
  const day = (date: string) => i18n.date(date, { day: 'numeric', month: 'long' });
  const [dates, setDates] = useState<Record<string, string>>({});
  const [history, setHistory] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ id: string; text: string } | null>(null);
  const todayDate = clampToYear(today);
  const measure = (metric: Metric) => {
    const text = (values[metric.id] ?? '').trim();
    const value = Number(text.replace(',', '.'));
    const date = dates[metric.id] || todayDate;
    if (text === '' || !Number.isFinite(value)) return setProblem({ id: metric.id, text: t('mt.errValue') });
    // A value belongs to a day that has already come: today or an earlier day of the year.
    if (!isValidISO(date) || !isInYear(date) || date > todayDate) return setProblem({ id: metric.id, text: t('mt.errDate') });
    dispatch({ type: 'goal/measure', goalId: goal.id, metricId: metric.id, value, date });
    setValues({ ...values, [metric.id]: '' });
    setProblem(null);
  };

  return (
    <div className="goal-details">
      <div className="actions"><AskAi label="ai.ask.goal" draft={() => ({ mode: 'analyst', prompt: t('ai.prompt.goal', { title: goal.title }) })} /></div>
      <section>
        <h3>{t('ms.heading')}</h3>
        {goal.milestones.length === 0 && !milestoneForm && <p className="muted">{t('ms.empty')}</p>}
        <ul className="milestones">
          {goal.milestones.map((m) => (
            <li key={m.id} className={m.done ? 'done' : undefined}>
              <div className="milestone-head">
                <label className="inline-check">
                  <input type="checkbox" checked={m.done} aria-label={t('ms.reachedOf', { title: m.title })} onChange={(e) => save({ ...m, done: e.target.checked })} />
                  <span>{m.title}</span>
                </label>
                <span className="muted">
                  {[m.done && m.doneAt ? t('ms.reachedOn', { date: day(m.doneAt) }) : m.due ? t('ms.dueOn', { date: day(m.due) }) : '', m.weight > 1 ? t('ms.weightOf', { n: m.weight }) : ''].filter(Boolean).join(' · ')}
                </span>
                <button type="button" className="icon-button" aria-label={t('ms.editOf', { title: m.title })} onClick={() => setMilestoneForm({ item: m })}><Icon name="edit" size={16} /></button>
                <button type="button" className="icon-button" aria-label={t('month.remove', { text: m.title })} onClick={() => dispatch({ type: 'goal/milestoneDelete', goalId: goal.id, id: m.id })}><Icon name="close" size={16} /></button>
              </div>
              {m.steps.length > 0 && (
                <ul className="checklist">
                  {m.steps.map((s) => (
                    <li key={s.id}>
                      <label className={s.done ? 'done' : undefined}>
                        <input type="checkbox" checked={s.done} onChange={(e) => save({ ...m, steps: m.steps.map((x) => (x.id === s.id ? { ...x, done: e.target.checked } : x)) })} />
                        <span>{s.text}</span>
                      </label>
                      <button type="button" className="icon-button" aria-label={t('month.remove', { text: s.text })} onClick={() => save({ ...m, steps: m.steps.filter((x) => x.id !== s.id) })}><Icon name="close" size={14} /></button>
                    </li>
                  ))}
                </ul>
              )}
              <form
                className="quick"
                onSubmit={(event) => {
                  event.preventDefault();
                  const text = (steps[m.id] ?? '').trim();
                  if (!text) return;
                  save({ ...m, steps: [...m.steps, { id: newId(), text, done: false }] });
                  setSteps({ ...steps, [m.id]: '' });
                }}
              >
                <input value={steps[m.id] ?? ''} maxLength={160} placeholder={t('ms.stepNew')} aria-label={t('ms.stepNewOf', { title: m.title })} onChange={(e) => setSteps({ ...steps, [m.id]: e.target.value })} />
                <button type="submit" className="button small">{t('ms.stepAdd')}</button>
              </form>
            </li>
          ))}
        </ul>
        {milestoneForm ? (
          <MilestoneForm key={milestoneForm.item?.id ?? 'new'} goal={goal} milestone={milestoneForm.item} onDone={() => setMilestoneForm(null)} />
        ) : (
          <button type="button" className="button small" onClick={() => setMilestoneForm({ item: null })}><Icon name="plus" size={16} /> {t('ms.new')}</button>
        )}
      </section>

      <section>
        <h3>{t('mt.heading')}</h3>
        {goal.metrics.length === 0 && !metricForm && <p className="muted">{t('mt.empty')}</p>}
        <ul className="metrics">
          {goal.metrics.map((metric) => {
            const progress = metricProgress(metric);
            const unit = metric.unit ? ` ${metric.unit}` : '';
            return (
              <li key={metric.id}>
                <div className="milestone-head">
                  <strong>{metric.name}</strong>
                  <span className="muted">{t('mt.range', { start: number(metric.start), target: number(metric.target), unit })}</span>
                  <button type="button" className="icon-button" aria-label={t('ms.editOf', { title: metric.name })} onClick={() => setMetricForm({ item: metric })}><Icon name="edit" size={16} /></button>
                  <button type="button" className="icon-button" aria-label={t('month.remove', { text: metric.name })} onClick={() => dispatch({ type: 'goal/metricDelete', goalId: goal.id, id: metric.id })}><Icon name="close" size={16} /></button>
                </div>
                <p>{metric.log.length === 0 ? t('mt.noEntries') : t('mt.now', { value: number(metricValue(metric)), unit, date: day(metric.log.at(-1)!.date) })}</p>
                {progress !== null && <ProgressBar percent={progress} label={t('mt.progressOf', { name: metric.name })} />}
                {metric.log.length >= 2 && <MetricChart metric={metric} label={t('mt.chartOf', { name: metric.name, n: metric.log.length })} />}
                <form className="quick" noValidate onSubmit={(event) => { event.preventDefault(); measure(metric); }}>
                  <input inputMode="decimal" value={values[metric.id] ?? ''} maxLength={12} placeholder={t('mt.value')} aria-label={t('mt.valueOf', { name: metric.name })} onChange={(e) => setValues({ ...values, [metric.id]: e.target.value })} />
                  <input type="date" min={YEAR_START} max={todayDate} value={dates[metric.id] ?? todayDate} aria-label={t('mt.dateOf', { name: metric.name })} onChange={(e) => setDates({ ...dates, [metric.id]: e.target.value })} />
                  <button type="submit" className="button small">{t('mt.record')}</button>
                </form>
                {problem?.id === metric.id && <p className="error" role="alert">{problem.text}</p>}
                <p className="hint">{t('mt.pastHint')}</p>
                {metric.log.length > 0 && (
                  <>
                    <button type="button" className="button small" aria-expanded={history === metric.id} aria-label={t('mt.entriesOf', { name: metric.name })} onClick={() => setHistory(history === metric.id ? null : metric.id)}>
                      {t('mt.entries', { n: metric.log.length })}
                    </button>
                    {history === metric.id && (
                      <ul className="facts metric-entries">
                        {[...metric.log].reverse().map((entry) => (
                          <li key={entry.date}>
                            <span className="muted">{i18n.date(entry.date, { day: 'numeric', month: 'long' })}</span>
                            <span>
                              {number(entry.value)}{unit}{' '}
                              <button type="button" className="link" aria-label={t('mt.fixOf', { name: metric.name, date: i18n.date(entry.date, { day: 'numeric', month: 'long' }) })} onClick={() => { setValues({ ...values, [metric.id]: String(entry.value) }); setDates({ ...dates, [metric.id]: entry.date }); }}>{t('mt.fix')}</button>{' '}
                              <button type="button" className="link" aria-label={t('mt.dropOf', { name: metric.name, date: i18n.date(entry.date, { day: 'numeric', month: 'long' }) })} onClick={() => dispatch({ type: 'goal/measureDelete', goalId: goal.id, metricId: metric.id, date: entry.date })}>{t('mt.drop')}</button>
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
              </li>
            );
          })}
        </ul>
        {metricForm ? (
          <MetricForm key={metricForm.item?.id ?? 'new'} goal={goal} metric={metricForm.item} onDone={() => setMetricForm(null)} />
        ) : (
          <button type="button" className="button small" onClick={() => setMetricForm({ item: null })}><Icon name="plus" size={16} /> {t('mt.new')}</button>
        )}
      </section>

      <section>
        <h3>{t('gh.heading')}</h3>
        {goal.history.length === 0 ? <p className="muted">{t('gh.empty')}</p> : (
          <ul className="goal-history">
            {[...goal.history].reverse().slice(0, 12).map((h, i) => (
              <li key={`${goal.history.length - i}`}>
                <span className="muted">{day(h.at)}</span>
                <span>{t(`gh.${h.kind}` as Key, { text: h.text })}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
