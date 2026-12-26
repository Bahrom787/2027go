import { useState } from 'react';
import { clampToYear } from '../domain/dates';
import { comparePeriods, toCsv, yearReplay } from '../domain/analytics';
import { reviewFacts, shiftPeriod, snapshotDrift, snapshotOf, type Period, type ReviewFacts } from '../domain/review';
import type { Review, ReviewSnapshot } from '../domain/types';
import type { Key } from '../i18n';
import { useStore } from '../state/store';
import { CompareTable } from './AnalyticsView';
import { download } from './download';
import { Block } from './StudyBits';

const MINUTES = new Set<keyof ReviewSnapshot>(['plannedMinutes', 'doneMinutes', 'projectMinutes', 'trainingMinutes', 'sleepAverage']);

/**
 * The numbers a saved review was written against. If the records were edited afterwards, both are shown:
 * what the review saw then and what the records say now. Nothing is rewritten.
 */
export function SnapshotNote({ review, facts }: { review: Review; facts: ReviewFacts }) {
  const { i18n, today } = useStore();
  const { t } = i18n;
  const snapshot = review.snapshot;
  if (!snapshot) return <p className="hint">{t('rv.snap.none')}</p>;
  const now = snapshotOf(facts, today);
  const changed = snapshotDrift(snapshot, facts, today);
  const show = (key: keyof ReviewSnapshot, value: number) => (MINUTES.has(key) ? i18n.duration(value) : String(value));
  const when = i18n.date(snapshot.takenAt, { day: 'numeric', month: 'long' });
  if (changed.length === 0) return <p className="hint">{t('rv.snap.same', { date: when })}</p>;
  return (
    <div className="stack sub-form">
      <p><strong>{t('rv.snap.title', { date: when })}</strong></p>
      <ul className="facts">
        {changed.map((key) => (
          <li key={key}>
            <span className="muted">{t(`rv.snap.${key}` as Key)}</span>
            <span>{t('rv.snap.thenNow', { was: show(key, snapshot[key]), now: show(key, now[key]) })}</span>
          </li>
        ))}
      </ul>
      <p className="hint">{t('rv.snap.hint')}</p>
    </div>
  );
}

/** This period next to the one before it. */
export function PeriodCompare({ period, facts, title }: { period: Period; facts: ReviewFacts; title: (p: Period) => string }) {
  const { data, today, i18n } = useStore();
  const before = shiftPeriod(period, -1);
  if (!before) return null;
  return (
    <Block title={i18n.t('rv.compare')}>
      <CompareTable rows={comparePeriods(facts, reviewFacts(data, before, today))} nowLabel={title(period)} beforeLabel={title(before)} />
      <p className="hint">{i18n.t('rv.compareHint')}</p>
    </Block>
  );
}

/** The review as files: a table (CSV), the full record (JSON), or a printed page saved as PDF. */
export function ExportBar({ period, facts, review, title }: { period: Period; facts: ReviewFacts; review: Review | undefined; title: string }) {
  const { i18n, today } = useStore();
  const { t } = i18n;
  const numbers = snapshotOf(facts, today);
  const name = `2027-review-${period.kind}-${period.start}`;
  const csv = () => {
    const rows: (string | number | null)[][] = [['period', title], ['from', period.start], ['to', period.end], ['metric', 'value']];
    for (const [key, value] of Object.entries(numbers)) if (key !== 'takenAt') rows.push([key, value as number]);
    for (const g of facts.goals) rows.push([`goal: ${g.goal.title}`, `${g.plan.sessionsDone}/${g.plan.sessions}`]);
    for (const m of facts.milestones) rows.push(['milestone', `${m.goal.title}: ${m.milestone.title}`]);
    for (const r of facts.mocks) rows.push([`exam ${r.date}: ${r.exam}`, Object.entries(r.scores).map(([k, v]) => `${k} ${v}`).join(' ')]);
    if (review) for (const [key, text] of [['good', review.good], ['hard', review.hard], ['next', review.next]] as const) if (text) rows.push([key, text]);
    download(toCsv(rows), 'text/csv', `${name}.csv`);
  };
  const json = () => {
    const body = {
      app: '2027go', kind: 'review', period: { ...period, title }, exportedAt: new Date().toISOString(), numbers,
      goals: facts.goals.map((g) => ({ title: g.goal.title, sessions: g.plan.sessions, sessionsDone: g.plan.sessionsDone })),
      milestones: facts.milestones.map((m) => ({ goal: m.goal.title, title: m.milestone.title, doneAt: m.milestone.doneAt })),
      exams: facts.mocks.map((r) => ({ date: r.date, exam: r.exam, scores: r.scores })),
      finished: facts.knowledge.finished,
      words: review ? { good: review.good, hard: review.hard, next: review.next, savedAt: review.savedAt, snapshot: review.snapshot } : null,
    };
    download(JSON.stringify(body, null, 2), 'application/json', `${name}.json`);
  };
  return (
    <div className="actions no-print">
      <button type="button" className="button small" onClick={csv}>{t('rv.csv')}</button>
      <button type="button" className="button small" onClick={json}>{t('rv.json')}</button>
      <button type="button" className="button small" onClick={() => window.print()}>{t('rv.pdf')}</button>
      <span className="hint">{t('rv.pdfHint')}</span>
    </div>
  );
}

const CHAPTERS = ['summary', 'goals', 'projects', 'study', 'knowledge', 'events', 'time', 'words'] as const;

/**
 * The year, chapter by chapter, from what was actually recorded. A chapter with nothing in it says so.
 * It tells what happened; it does not measure the person.
 */
export function YearReplayView() {
  const { data, today, i18n } = useStore();
  const { t } = i18n;
  const [at, setAt] = useState(0);
  const y = yearReplay(data, today);
  const day = (d: string) => i18n.date(d, { day: 'numeric', month: 'long' });
  const hours = (m: number) => i18n.duration(m);
  const none = <p className="muted">{t('month.noData')}</p>;
  const list = (items: string[]) => (items.length === 0 ? none : <ul className="replay-list">{items.map((x, i) => <li key={`${x}-${i}`}>{x}</li>)}</ul>);
  const numbers = ([
    [y.facts.plan.sessionsDone, String(y.facts.plan.sessionsDone), 'yr.sessions'],
    [y.facts.plan.doneMinutes, hours(y.facts.plan.doneMinutes), 'yr.time'],
    [y.milestones.length, String(y.milestones.length), 'yr.stages'],
    [y.books.length, String(y.books.length), 'yr.books'],
    [y.facts.trainings?.count ?? 0, String(y.facts.trainings?.count ?? 0), 'yr.trainings'],
    [y.facts.restDays, String(y.facts.restDays), 'yr.rest'],
  ] as const).filter(([count]) => count > 0).map(([, shown, key]) => [shown, key] as const);
  const chapters: Record<(typeof CHAPTERS)[number], React.ReactNode> = {
    // Only what there is something to tell about: a zero is left out, not shown as a result.
    summary: !y.facts.hasData || numbers.length === 0 ? none : (
      <ul className="replay-numbers">
        {numbers.map(([value, key]) => <li key={key}><strong>{value}</strong><span>{t(key)}</span></li>)}
      </ul>
    ),
    goals: (
      <>
        <h4>{t('yr.goalsDone')}</h4>
        {list(y.goalsDone.map((g) => g.title))}
        <h4>{t('yr.milestones')}</h4>
        {list(y.milestones.map((m) => `${day(m.date)} — ${m.title} (${m.goal})`))}
      </>
    ),
    projects: (
      <>
        <h4>{t('yr.projectsDone')}</h4>
        {list(y.projectsDone)}
        <h4>{t('yr.skills')}</h4>
        {list(y.skills.map((s) => `${s.title} — ${t(`yr.skill.${s.level}` as Key)}`))}
      </>
    ),
    study: (
      <>
        <h4>{t('yr.exams')}</h4>
        {list(y.exams.map((e) => `${day(e.date)} — ${e.exam}: ${e.scores}`))}
      </>
    ),
    knowledge: (
      <>
        <h4>{t('yr.booksDone')}</h4>
        {list(y.books)}
        <p className="hint">{t('yr.knowledge', { cards: y.facts.knowledge.cards, notes: y.facts.knowledge.notes, quotes: y.facts.knowledge.quotes })}</p>
      </>
    ),
    events: (
      <>
        <h4>{t('yr.events')}</h4>
        {list(y.events.map((e) => `${day(e.date)} — ${e.title}`))}
        <h4>{t('yr.habits')}</h4>
        {list(y.habits.map((h) => t(h.archived ? 'yr.habitPut' : 'yr.habit', { title: h.title, from: day(clampToYear(h.from)), n: h.days })))}
      </>
    ),
    time: y.balance.every((a) => a.done + a.scheduled === 0) ? none : (
      <ul className="facts">
        {y.balance.map((a) => <li key={a.area}><span className="muted">{t(`an.area.${a.area}` as Key)}</span><span>{a.done + a.scheduled === 0 ? t('month.noData') : t('an.balanceValue', { done: hours(a.done), scheduled: hours(a.scheduled) })}</span></li>)}
      </ul>
    ),
    words: y.words.length === 0 ? <p className="muted">{t('yr.noWords')}</p> : (
      <ul className="replay-list">
        {y.words.map((w, i) => <li key={`${w.id}-${i}`}><span className="muted">{t(`rv.kind.${w.kind}` as Key)}, {day(w.start)}:</span> {w.text}</li>)}
      </ul>
    ),
  };
  return (
    <section className="panel replay" aria-label={t('yr.title')}>
      <h3>{t('yr.title')}</h3>
      <p className="hint">{t('yr.intro')}</p>
      <div className="replay-nav no-print" role="tablist" aria-label={t('yr.chapters')}>
        {CHAPTERS.map((c, i) => <button key={c} type="button" role="tab" id={`replay-tab-${c}`} aria-selected={at === i} aria-controls={`replay-${c}`} className={at === i ? 'button small primary' : 'button small'} onClick={() => setAt(i)}>{t(`yr.ch.${c}` as Key)}</button>)}
      </div>
      {CHAPTERS.map((c, i) => (
        <div key={c} role="tabpanel" id={`replay-${c}`} aria-labelledby={`replay-tab-${c}`} className={at === i ? 'replay-chapter' : 'replay-chapter print-only'}>
          <h4 className="replay-title">{t(`yr.ch.${c}` as Key)}</h4>
          {chapters[c]}
        </div>
      ))}
      <div className="actions no-print">
        <button type="button" className="button small" disabled={at === 0} onClick={() => setAt(at - 1)}>{t('yr.prev')}</button>
        <button type="button" className="button small" disabled={at === CHAPTERS.length - 1} onClick={() => setAt(at + 1)}>{t('yr.next')}</button>
      </div>
    </section>
  );
}
