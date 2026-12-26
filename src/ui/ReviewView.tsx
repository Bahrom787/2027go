import { reportText } from '../domain/ai';
import { AskAi } from './AskAi';
import { useEffect, useState, type ReactNode } from 'react';
import { clampToYear, monthOf } from '../domain/dates';
import { periodOf, quarterOf, reviewFacts, reviewId, shiftPeriod, snapshotOf, type Period, type ReviewKind } from '../domain/review';
import { ExportBar, PeriodCompare, SnapshotNote, YearReplayView } from './ReviewExtras';
import type { Key } from '../i18n';
import type { Review } from '../domain/types';
import { useStore } from '../state/store';
import { Field, ProgressBar, Segmented } from './controls';
import { Icon } from './Icon';
import { Block } from './StudyBits';

const KINDS: readonly ReviewKind[] = ['day', 'week', 'month', 'quarter', 'year'];

/** One line of a review: a name and what the records say. */
function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <li>
      <span className="muted">{name}</span>
      <span>{children}</span>
    </li>
  );
}

/**
 * A week or a month as the records show it, with room for the person's own words.
 * A review is never required, never graded, and shows «Нет данных» where nothing was recorded.
 */
export function ReviewView() {
  const { data, dispatch, today, i18n, reviewAt, go } = useStore();
  const { t } = i18n;
  const day = clampToYear(today);
  const [period, setPeriod] = useState<Period>(() => periodOf(reviewAt?.kind ?? 'week', reviewAt?.date ?? day));
  useEffect(() => {
    if (reviewAt) setPeriod(periodOf(reviewAt.kind, reviewAt.date));
  }, [reviewAt]);
  const id = reviewId(period);
  const saved = data.reviews.find((r) => r.id === id);
  const [draft, setDraft] = useState({ good: saved?.good ?? '', hard: saved?.hard ?? '', next: saved?.next ?? '' });
  const [message, setMessage] = useState('');
  // biome-ignore lint/correctness/useExhaustiveDependencies: the form follows the period on screen, not every change of the saved text
  useEffect(() => {
    setDraft({ good: saved?.good ?? '', hard: saved?.hard ?? '', next: saved?.next ?? '' });
    setMessage('');
  }, [id]);

  const facts = reviewFacts(data, period, today);
  const before = shiftPeriod(period, -1);
  const after = shiftPeriod(period, 1);
  const short = (date: string) => i18n.date(date, { day: 'numeric', month: 'long' });
  const title = (p: Pick<Period, 'kind' | 'start' | 'end'>): string => {
    if (p.kind === 'day') return i18n.date(p.start, { day: 'numeric', month: 'long', weekday: 'long' });
    if (p.kind === 'week') return t('rv.weekOf', { from: short(p.start), to: short(p.end) });
    if (p.kind === 'quarter') return t('rv.quarterOf', { n: quarterOf(p.start), from: i18n.months[monthOf(p.start) - 1]!, to: i18n.months[monthOf(p.end) - 1]! });
    if (p.kind === 'year') return t('rv.yearOf');
    return t('rv.monthOf', { month: i18n.months[monthOf(p.start) - 1]! });
  };
  const upcoming = period.start > today;
  const running = !upcoming && period.end >= today;
  const number = (value: number) => value.toLocaleString(i18n.locale === 'ru' ? 'ru-RU' : 'en-US', { maximumFractionDigits: 2 });
  const filled = draft.good.trim() !== '' || draft.hard.trim() !== '' || draft.next.trim() !== '';

  const save = (numbersOnly = false) => {
    if (!filled && !numbersOnly) return;
    // The numbers of the period are kept with the words, as they stand at this moment.
    const review: Review = { id, kind: period.kind, start: period.start, good: draft.good.trim(), hard: draft.hard.trim(), next: draft.next.trim(), savedAt: day, snapshot: snapshotOf(facts, day) };
    dispatch({ type: 'review/save', review });
    setMessage(t(filled ? 'rv.saved' : 'rv.savedNumbers'));
  };

  return (
    <div className="stack review">
      <div className="cal-bar">
        <Segmented label={t('rv.kind')} value={period.kind} onChange={(kind) => setPeriod(periodOf(kind, period.start <= day && period.end >= day ? day : clampToYear(period.start)))} options={KINDS.map((k) => ({ value: k, label: t(`rv.kind.${k}`) }))} />
        <div className="day-nav">
          <button type="button" className="icon-button" aria-label={t('rv.prev')} disabled={!before} onClick={() => before && setPeriod(before)}><Icon name="left" /></button>
          <strong className="review-title">{title(period)}</strong>
          <button type="button" className="icon-button" aria-label={t('rv.next')} disabled={!after} onClick={() => after && setPeriod(after)}><Icon name="right" /></button>
        </div>
      </div>
      <p className="hint">{t(upcoming ? 'rv.upcoming' : running ? 'rv.running' : 'rv.optional')}</p>
      <ExportBar period={period} facts={facts} review={saved} title={title(period)} />
      {period.kind === 'year' && <YearReplayView />}

      <div className="study-grid">
        <Block title={t('rv.plan')}>
          {!facts.hasData ? (
            <p className="muted">{t('month.noData')}</p>
          ) : (
            <>
              {facts.plan.sessions > 0 ? (
                <>
                  <p>{t('goals.done', { done: i18n.duration(facts.plan.doneMinutes), planned: i18n.duration(facts.plan.plannedMinutes) })}</p>
                  <ProgressBar percent={facts.plan.percent} label={t('rv.plan')} />
                </>
              ) : (
                <p className="muted">{t('rv.noPlan')}</p>
              )}
              <ul className="facts">
                {facts.plan.sessions > 0 && <Fact name={t('rv.sessions')}>{t('month.goalsDone', { done: facts.plan.sessionsDone, n: facts.plan.sessions })}</Fact>}
                {facts.plan.missed > 0 && <Fact name={t('rv.open')}>{t('rv.openN', { n: facts.plan.missed })}</Fact>}
                {facts.moved > 0 && <Fact name={t('rv.moved')}>{facts.moved}</Fact>}
                {facts.released > 0 && <Fact name={t('rv.released')}>{facts.released}</Fact>}
                {facts.freeMinutes !== null && <Fact name={t('rv.free')}>{i18n.duration(facts.freeMinutes)}</Fact>}
              </ul>
              {facts.plan.missed > 0 && <p className="hint">{t('rv.openHint')}</p>}
            </>
          )}
        </Block>

        <Block title={t('rv.goals')}>
          {facts.goals.length === 0 && facts.milestones.length === 0 && facts.metrics.length === 0 ? (
            <p className="muted">{t('month.noData')}</p>
          ) : (
            <>
              <ul className="mini-goals">
                {facts.goals.map(({ goal, plan }) => (
                  <li key={goal.id} style={{ ['--gh' as string]: goal.hue }}>
                    <span>{goal.title}</span>
                    <span className="muted">{t('month.goalsDone', { done: plan.sessionsDone, n: plan.sessions })}</span>
                    <ProgressBar percent={plan.percent} label={goal.title} />
                  </li>
                ))}
              </ul>
              {facts.milestones.length > 0 && (
                <>
                  <h3>{t('rv.milestones')}</h3>
                  <ul className="facts">
                    {facts.milestones.map(({ goal, milestone }) => <Fact key={milestone.id} name={goal.title}>{milestone.title}</Fact>)}
                  </ul>
                </>
              )}
              {facts.metrics.length > 0 && (
                <>
                  <h3>{t('rv.metrics')}</h3>
                  <ul className="facts">
                    {facts.metrics.map(({ goal, metric, from, to }) => (
                      <Fact key={metric.id} name={`${goal.title}: ${metric.name}`}>{t('rv.metricChange', { from: number(from), to: number(to), unit: metric.unit ? ` ${metric.unit}` : '' })}</Fact>
                    ))}
                  </ul>
                </>
              )}
            </>
          )}
        </Block>

        {facts.projects.length > 0 && (
          <Block title={t('rv.projects')}>
            <ul className="facts">
              {facts.projects.map(({ project, minutes, stages }) => (
                <Fact key={project.id} name={project.name}>{[minutes > 0 ? i18n.duration(minutes) : '', ...stages.map((title) => t('rv.stageDone', { title }))].filter(Boolean).join(' · ')}</Fact>
              ))}
            </ul>
          </Block>
        )}

        {!data.settings.hiddenSections.includes('kb') && facts.knowledge.cards + facts.knowledge.finished.length + facts.knowledge.notes + facts.knowledge.quotes > 0 && (
          <Block title={t('rev.kb')}>
            <ul className="facts">
              {facts.knowledge.cards > 0 && <Fact name={t('rev.kb.cards')}>{facts.knowledge.cards}</Fact>}
              {facts.knowledge.finished.length > 0 && <Fact name={t('rev.kb.finished')}>{facts.knowledge.finished.join(', ')}</Fact>}
              {facts.knowledge.notes > 0 && <Fact name={t('rev.kb.notes')}>{facts.knowledge.notes}</Fact>}
              {facts.knowledge.quotes > 0 && <Fact name={t('rev.kb.quotes')}>{facts.knowledge.quotes}</Fact>}
            </ul>
          </Block>
        )}

        <Block title={t('rv.life')}>
          <ul className="facts">
            <Fact name={t('rv.study')}>{facts.mocks.length + facts.practicesDone === 0 ? t('month.noData') : t('rv.studyN', { mocks: facts.mocks.length, practices: facts.practicesDone })}</Fact>
            <Fact name={t('rv.sleep')}>{facts.sleep ? t('rv.sleepN', { time: i18n.duration(facts.sleep.averageMinutes), n: facts.sleep.nights }) : t('month.noData')}</Fact>
            <Fact name={t('rv.trainings')}>{facts.trainings ? t('rv.trainingsN', { n: facts.trainings.count, time: i18n.duration(facts.trainings.minutes) }) : t('month.noData')}</Fact>
            <Fact name={t('rv.rest')}>{t('rv.restN', { rest: facts.restDays, free: facts.freeDays, easy: facts.easyDays })}</Fact>
          </ul>
          <p className="hint">{t('rv.restHint')}</p>
        </Block>

        {facts.ahead && (
          <Block title={t(`rv.ahead.${period.kind}` as Key)}>
            <p>{t('rv.aheadPlan', { planned: i18n.duration(facts.ahead.plannedMinutes), room: i18n.duration(facts.ahead.roomMinutes) })}</p>
            {facts.ahead.roomMinutes > 0 && <ProgressBar percent={(facts.ahead.plannedMinutes / facts.ahead.roomMinutes) * 100} label={t('rv.aheadLabel')} tone="time" />}
            {facts.ahead.unplaced > 0 && <p className="notice">{t('rv.aheadUnplaced', { n: facts.ahead.unplaced })}</p>}
            <div className="actions">
              <button type="button" className="button small" onClick={() => go('calendar', clampToYear(shiftPeriod(period, 1)!.start), period.kind === 'quarter' ? 'month' : period.kind)}>{t('rv.aheadOpen')}</button>
            </div>
          </Block>
        )}
        <PeriodCompare period={period} facts={facts} title={title} />
      </div>

      <Block title={t('rv.own')} meta={saved ? t('rv.savedOn', { date: short(saved.savedAt) }) : undefined}>
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <Field label={t(`rv.good.${period.kind}` as Key)}>{(fid) => <textarea id={fid} rows={3} maxLength={4000} value={draft.good} onChange={(e) => setDraft({ ...draft, good: e.target.value })} />}</Field>
          <Field label={t(`rv.hard.${period.kind}` as Key)}>{(fid) => <textarea id={fid} rows={3} maxLength={4000} value={draft.hard} onChange={(e) => setDraft({ ...draft, hard: e.target.value })} />}</Field>
          <Field label={t(`rv.next.${period.kind}` as Key)}>{(fid) => <textarea id={fid} rows={3} maxLength={4000} value={draft.next} onChange={(e) => setDraft({ ...draft, next: e.target.value })} />}</Field>
          <div className="actions">
            <button type="submit" className="button primary" disabled={!filled}>{t('rv.save')}</button>
            {!filled && !upcoming && facts.hasData && <button type="button" className="button" onClick={() => save(true)}>{t('rv.saveNumbers')}</button>}
            {saved && (
              <button type="button" className="button" onClick={() => { dispatch({ type: 'review/delete', id }); setDraft({ good: '', hard: '', next: '' }); setMessage(''); }}>
                {t('rv.delete')}
              </button>
            )}
          </div>
          {message && <p className="notice" role="status">{message}</p>}
        </form>
        {saved && <SnapshotNote review={saved} facts={facts} />}
        <p className="hint">{t('rv.private')}</p>
        {facts.hasData && <div className="actions"><AskAi label="ai.ask.review" draft={() => ({ mode: 'analyst', prompt: t('ai.prompt.review', { period: title(period) }), document: { title: t('ai.doc.review', { period: title(period) }), text: reportText(facts) } })} /></div>}
      </Block>

      {data.reviews.length > 0 && (
        <Block title={t('rv.history')} meta={String(data.reviews.length)}>
          <ul className="rows">
            {[...data.reviews].sort((a, b) => b.start.localeCompare(a.start)).map((r) => {
              const p = periodOf(r.kind, r.start);
              return (
                <li key={r.id}>
                  <button type="button" className="row-open grow" onClick={() => setPeriod(p)}>
                    <strong>{title(p)}</strong>
                    <span className="clip">{[t(`rv.kind.${r.kind}` as Key), ...([r.good, r.hard, r.next].some(Boolean) ? [r.good, r.hard, r.next].filter(Boolean) : [t('rv.numbersOnly')])].join(' · ')}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </Block>
      )}
    </div>
  );
}
