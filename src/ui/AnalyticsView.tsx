import { useState } from 'react';
import { buckets, calendarProgress, comparePeriods, goalLines, lifeBalance, toCsv, type Bucket, type BucketUnit, type CompareRow } from '../domain/analytics';
import { clampToYear, monthOf } from '../domain/dates';
import { stageProgress } from '../domain/dev';
import { periodOf, reviewFacts, shiftPeriod } from '../domain/review';
import type { AnalyticsWidget, AnalyticsWidgetId } from '../domain/types';
import type { Key } from '../i18n';
import { useStore } from '../state/store';
import { BarChart, LineChart, Ring, type BarRow } from './Chart';
import { Field, ProgressBar } from './controls';
import { download } from './download';
import { Block } from './StudyBits';

const RANGES = [
  { id: 'w8', unit: 'week', count: 8 },
  { id: 'w12', unit: 'week', count: 12 },
  { id: 'm6', unit: 'month', count: 6 },
  { id: 'm12', unit: 'month', count: 12 },
] as const satisfies readonly { id: string; unit: BucketUnit; count: number }[];

/** Two periods side by side, with the plain difference. Nothing here says that more or less is better. */
export function CompareTable({ rows, nowLabel, beforeLabel }: { rows: CompareRow[]; nowLabel: string; beforeLabel: string }) {
  const { i18n } = useStore();
  const { t } = i18n;
  const minutes = new Set<CompareRow['key']>(['doneMinutes', 'projectMinutes', 'sleepAverage']);
  const show = (key: CompareRow['key'], v: number | null) => (v === null ? t('month.noData') : minutes.has(key) ? i18n.duration(v) : String(v));
  const delta = (row: CompareRow) => {
    if (row.now === null || row.before === null) return '—';
    const d = row.now - row.before;
    if (d === 0) return t('an.same');
    const size = minutes.has(row.key) ? i18n.duration(Math.abs(d)) : String(Math.abs(d));
    return `${d > 0 ? '+' : '−'}${size}`;
  };
  if (rows.length === 0) return <p className="muted">{t('month.noData')}</p>;
  return (
    // On a narrow screen the table scrolls sideways; the region takes focus so that the keyboard can scroll it too.
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable from the keyboard
    <section className="table-wrap" aria-label={t('an.compareTable')} tabIndex={0}>
      <table className="chart-table">
        <thead>
          <tr>
            <th scope="col">{t('an.what')}</th>
            <th scope="col">{beforeLabel}</th>
            <th scope="col">{nowLabel}</th>
            <th scope="col">{t('an.difference')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <th scope="row">{t(`an.row.${row.key}` as Key)}</th>
              <td>{show(row.key, row.before)}</td>
              <td>{show(row.key, row.now)}</td>
              <td>{delta(row)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/**
 * Analytics: the person's own records, counted. Blocks can be hidden and reordered. There are no ratings,
 * and a block with nothing recorded says so.
 */
export function AnalyticsView() {
  const { data, dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const [rangeId, setRangeId] = useState<(typeof RANGES)[number]['id']>('w8');
  const [setup, setSetup] = useState(false);
  const range = RANGES.find((r) => r.id === rangeId) ?? RANGES[0];
  const series = buckets(data, range.unit, today, range.count);
  const day = clampToYear(today);
  const label = (b: Bucket) => (range.unit === 'week' ? i18n.date(b.start, { day: 'numeric', month: 'numeric' }) : i18n.months[monthOf(b.start) - 1]!.slice(0, 3));
  const hours = (m: number) => `${(m / 60).toLocaleString(i18n.locale, { maximumFractionDigits: 1 })} ${t('dur.h')}`;
  const rows = (pick: (b: Bucket) => number | null, behind?: (b: Bucket) => number | null): BarRow[] => series.map((b) => ({ label: label(b), value: pick(b), ...(behind ? { behind: behind(b) } : {}) }));
  const blank = (v: number) => (v > 0 ? v : null);
  const span = series.length > 0 ? { from: series[0]!.start, to: series.at(-1)!.end } : { from: day, to: day };
  const widgets = data.settings.analytics;
  const saveWidgets = (next: AnalyticsWidget[]) => dispatch({ type: 'settings/update', patch: { analytics: next } });
  const move = (index: number, step: -1 | 1) => {
    const next = [...widgets];
    const [item] = next.splice(index, 1);
    next.splice(index + step, 0, item!);
    saveWidgets(next);
  };
  const exportCsv = () => {
    const head = ['from', 'to', 'planned_minutes', 'done_minutes', 'sessions', 'sessions_done', 'study_minutes', 'project_minutes', 'trainings', 'training_minutes', 'sleep_average_minutes', 'sleep_nights', 'rest_days', 'free_days', 'cards_reviewed'];
    const body = series.map((b) => [b.start, b.end, b.plannedMinutes, b.doneMinutes, b.sessions, b.sessionsDone, b.studyMinutes, b.projectMinutes, b.trainings, b.trainingMinutes, b.sleepAverage, b.sleepNights, b.restDays, b.freeDays, b.cards]);
    download(toCsv([head, ...body]), 'text/csv', `2027-analytics-${range.unit}-${day}.csv`);
  };

  const now = periodOf(range.unit, day);
  const before = shiftPeriod(now, -1);
  const short = (d: string) => i18n.date(d, { day: 'numeric', month: 'short' });
  const periodName = (p: { start: string; end: string }) => (range.unit === 'week' ? `${short(p.start)} – ${short(p.end)}` : i18n.months[monthOf(p.start) - 1]!);

  const render: Record<AnalyticsWidgetId, () => React.ReactNode> = {
    calendar: () => {
      const c = calendarProgress(today);
      return (
        <>
          <div className="rings">
            <Ring percent={c.year} label={t('an.ring.year')} />
            <Ring percent={c.month} label={t('an.ring.month')} />
            <Ring percent={c.week} label={t('an.ring.week')} />
          </div>
          <p className="hint">{t('an.days', { elapsed: c.elapsedDays, remaining: c.remainingDays })}</p>
        </>
      );
    },
    compare: () => (before ? <CompareTable rows={comparePeriods(reviewFacts(data, now, today), reviewFacts(data, before, today))} nowLabel={periodName(now)} beforeLabel={periodName(before)} /> : <p className="muted">{t('an.noBefore')}</p>),
    plan: () => <BarChart title={t('an.w.plan')} rows={rows((b) => (b.sessions > 0 ? b.doneMinutes : null), (b) => (b.sessions > 0 ? b.plannedMinutes : null))} format={hours} legend={{ value: t('an.done'), behind: t('an.planned') }} />,
    balance: () => {
      const areas = lifeBalance(data, span.from, span.to);
      const top = Math.max(...areas.map((a) => a.done + a.scheduled));
      if (top === 0) return <p className="muted">{t('month.noData')}</p>;
      return (
        <>
          <ul className="balance">
            {areas.map((a) => (
              <li key={a.area}>
                <span className="balance-name">{t(`an.area.${a.area}` as Key)}</span>
                <span className="balance-bar" aria-hidden="true">
                  <span className="done" style={{ width: `${(a.done / top) * 100}%` }} />
                  <span className="scheduled" style={{ width: `${(a.scheduled / top) * 100}%` }} />
                </span>
                <span className="balance-value">{a.done + a.scheduled === 0 ? t('month.noData') : t('an.balanceValue', { done: hours(a.done), scheduled: hours(a.scheduled) })}</span>
              </li>
            ))}
          </ul>
          <p className="hint">{t('an.balanceHint')}</p>
        </>
      );
    },
    goals: () => {
      const lines = goalLines(data, today);
      if (lines.length === 0) return <p className="muted">{t('an.noGoals')}</p>;
      return (
        <ul className="stack">
          {lines.map((line) => (
            <li key={line.goal.id} className="stack-tight">
              <strong>{line.goal.title}</strong>
              {line.stages !== null && <ProgressBar percent={line.stages} label={t('an.goalStages', { title: line.goal.title })} />}
              {line.metrics.map((m) => <ProgressBar key={m.name} percent={m.percent} label={m.name} />)}
              <span className="muted">{line.sessions > 0 ? t('month.goalsDone', { done: line.sessionsDone, n: line.sessions }) : line.stages === null && line.metrics.length === 0 ? t('month.noData') : ''}</span>
            </li>
          ))}
        </ul>
      );
    },
    study: () => {
      const results = [...data.study.results].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);
      const topics = data.study.topics.filter((x) => x.parent === null);
      return (
        <>
          <BarChart title={t('an.w.study')} rows={rows((b) => blank(b.studyMinutes))} format={hours} />
          <ul className="facts">
            <li><span className="muted">{t('an.topics')}</span><span>{topics.length > 0 ? t('an.topicsN', { done: topics.filter((x) => x.status === 'mastered').length, n: topics.length }) : t('month.noData')}</span></li>
            <li><span className="muted">{t('an.mistakes')}</span><span>{data.study.mistakes.length > 0 ? t('an.mistakesN', { open: data.study.mistakes.filter((m) => !m.resolved).length, n: data.study.mistakes.length }) : t('month.noData')}</span></li>
            <li><span className="muted">{t('an.cards')}</span><span>{series.some((b) => b.cards > 0) ? series.reduce((sum, b) => sum + b.cards, 0) : t('month.noData')}</span></li>
          </ul>
          {results.length > 0 && (
            <ul className="rows">
              {results.map((r) => <li key={r.id}><span className="grow"><strong>{r.exam}</strong><span className="muted">{i18n.date(r.date, { day: 'numeric', month: 'long' })}</span></span><span>{Object.entries(r.scores).map(([k, v]) => `${k} ${v}`).join(', ')}</span></li>)}
            </ul>
          )}
        </>
      );
    },
    projects: () => {
      const active = data.dev.projects.filter((p) => p.state === 'active');
      return (
        <>
          <BarChart title={t('an.w.projects')} rows={rows((b) => blank(b.projectMinutes))} format={hours} />
          {active.length > 0 && (
            <ul className="stack">
              {active.map((p) => {
                const s = stageProgress(p);
                return <li key={p.id} className="stack-tight"><strong>{p.name}</strong>{s.percent === null ? <span className="muted">{t('an.noStages')}</span> : <ProgressBar percent={s.percent} label={t('an.projectStages', { title: p.name, done: s.done, n: s.total })} />}</li>;
              })}
            </ul>
          )}
        </>
      );
    },
    training: () => (
      <>
        <BarChart title={t('an.w.training')} rows={rows((b) => blank(b.trainingMinutes))} format={hours} />
        <p className="hint">{t('an.trainingN', { n: series.reduce((sum, b) => sum + b.trainings, 0) })}</p>
      </>
    ),
    sleep: () => (
      <>
        <LineChart title={t('an.sleepAverage')} rows={rows((b) => b.sleepAverage)} format={(m) => i18n.duration(Math.round(m))} />
        <p className="hint">{t('an.sleepHint', { n: series.reduce((sum, b) => sum + b.sleepNights, 0) })}</p>
      </>
    ),
    rest: () => (
      <>
        <BarChart title={t('an.w.rest')} rows={rows((b) => b.freeDays, (b) => b.restDays)} format={(v) => String(v)} legend={{ value: t('an.freeDays'), behind: t('an.restDays') }} />
        <p className="hint">{t('an.restHint')}</p>
      </>
    ),
  };

  return (
    <div className="stack analytics">
      <div className="cal-bar no-print">
        <Field label={t('an.range')}>{(id) => <select id={id} value={rangeId} onChange={(e) => setRangeId(e.target.value as typeof rangeId)}>{RANGES.map((r) => <option key={r.id} value={r.id}>{t(`an.range.${r.id}` as Key)}</option>)}</select>}</Field>
        <div className="actions">
          <button type="button" className="button small" aria-expanded={setup} onClick={() => setSetup(!setup)}>{t('an.setup')}</button>
          <button type="button" className="button small" onClick={exportCsv}>{t('an.csv')}</button>
          <button type="button" className="button small" onClick={() => window.print()}>{t('an.pdf')}</button>
        </div>
      </div>
      <p className="hint">{t('an.intro')}</p>
      {setup && (
        <Block title={t('an.setup')}>
          <ul className="rows">
            {widgets.map((w, i) => (
              <li key={w.id}>
                <label className="inline-check grow">
                  <input type="checkbox" checked={w.visible} onChange={(e) => saveWidgets(widgets.map((x) => (x.id === w.id ? { ...x, visible: e.target.checked } : x)))} />
                  <span>{t(`an.w.${w.id}` as Key)}</span>
                </label>
                <button type="button" className="button small" disabled={i === 0} aria-label={t('an.up', { title: t(`an.w.${w.id}` as Key) })} onClick={() => move(i, -1)}>↑</button>
                <button type="button" className="button small" disabled={i === widgets.length - 1} aria-label={t('an.down', { title: t(`an.w.${w.id}` as Key) })} onClick={() => move(i, 1)}>↓</button>
              </li>
            ))}
          </ul>
          <p className="hint">{t('an.setupHint')}</p>
        </Block>
      )}
      <div className="study-grid">
        {widgets.filter((w) => w.visible).map((w) => <Block key={w.id} title={t(`an.w.${w.id}` as Key)}>{render[w.id]()}</Block>)}
      </div>
      {widgets.every((w) => !w.visible) && <p className="muted">{t('an.allHidden')}</p>}
    </div>
  );
}
