// This section loads on demand and brings the Russian texts of such sections with it.
import '../i18n/ru.more';
import { useState } from 'react';
import { milestoneProgress, metricProgress, metricValue, previewState, type StatePreview } from '../domain/goals';
import { summarize } from '../domain/progress';
import type { Goal, GoalState } from '../domain/types';
import { useStore } from '../state/store';
import { ProgressBar, Segmented } from './controls';
import { GoalDetails } from './GoalDetails';
import { GoalForm } from './GoalForm';
import { Icon } from './Icon';
import { AnalyticsView } from './AnalyticsView';
import { ReviewView } from './ReviewView';

const STATES: readonly GoalState[] = ['active', 'paused', 'done', 'archived'];
/** What a goal in each state can become, in the order the buttons are shown. */
const MOVES: Record<GoalState, readonly GoalState[]> = {
  active: ['paused', 'done', 'archived'],
  paused: ['active', 'archived'],
  done: ['active', 'archived'],
  archived: ['active'],
};

export function GoalsView() {
  const { data, dispatch, today, i18n, tasksByGoal, goalsTab, setGoalsTab } = useStore();
  const { t } = i18n;
  const [form, setForm] = useState<{ goal: Goal | null } | null>(null);
  const [shown, setShown] = useState<GoalState>('active');
  const [open, setOpen] = useState<string | null>(null);
  const [pending, setPending] = useState<{ id: string; state: GoalState; preview: StatePreview } | null>(null);
  const shortDate = (date: string) => i18n.date(date, { day: 'numeric', month: 'short' });
  const number = (value: number) => value.toLocaleString(i18n.locale === 'ru' ? 'ru-RU' : 'en-US', { maximumFractionDigits: 2 });
  const count = (state: GoalState) => data.goals.filter((g) => g.state === state).length;
  // The filter is offered only while some goal is at rest; without it the list is the goals in progress.
  const resting = data.goals.some((g) => g.state !== 'active');
  const current: GoalState = resting ? shown : 'active';
  const list = data.goals.filter((g) => g.state === current);
  // The first button of a paused, reached or archived goal brings it back; the wording says from where.
  const moveLabel = (goal: Goal, state: GoalState) => t(state === 'active' ? (goal.state === 'paused' ? 'gs.resume' : 'gs.restore') : `gs.to.${state}`);

  return (
    <section className="view goals-view">
      <header className="view-head">
        <h1>{t('goals.title')}</h1>
        {goalsTab === 'goals' && (
          <button type="button" className="button primary" onClick={() => setForm({ goal: null })}>
            <Icon name="plus" size={18} /> {t('goals.add')}
          </button>
        )}
      </header>
      <div className="cal-bar">
        <Segmented label={t('goals.tab')} value={goalsTab} onChange={setGoalsTab} options={[{ value: 'goals', label: t('goals.tab.goals') }, { value: 'reviews', label: t('goals.tab.reviews') }, { value: 'analytics', label: t('goals.tab.analytics') }]} />
      </div>

      {goalsTab === 'reviews' ? (
        <ReviewView />
      ) : goalsTab === 'analytics' ? (
        <AnalyticsView />
      ) : data.goals.length === 0 ? (
        <div className="empty">
          <h2>{t('goals.empty.title')}</h2>
          <p>{t('goals.empty.text')}</p>
        </div>
      ) : (
        <>
          {resting && (
            <div className="cal-bar">
              <Segmented label={t('gs.filter')} value={current} onChange={setShown} options={STATES.map((s) => ({ value: s, label: `${t(`gs.${s}`)} · ${count(s)}` }))} />
            </div>
          )}
          {list.length === 0 && <p className="empty">{t('gs.none')}</p>}
          <ul className="goals">
            {list.map((goal) => {
              const tasks = tasksByGoal.get(goal.id) ?? [];
              const p = summarize(tasks, today);
              const stages = milestoneProgress(goal);
              const unplaced = goal.state === 'active' ? data.unplaced.filter((u) => u.goalId === goal.id && u.date >= today).length : 0;
              const days = goal.weekdays.length === 7 ? t('goals.everyDay') : goal.weekdays.map((d) => i18n.weekdaysShort[d]).join(', ');
              const pace = p.paceMinutes > 0 ? t('goals.ahead', { time: i18n.duration(p.paceMinutes) }) : p.paceMinutes < 0 ? t('goals.behind', { time: i18n.duration(-p.paceMinutes) }) : t('goals.onTrack');
              const ask = pending?.id === goal.id ? pending : null;
              return (
                <li key={goal.id} className={goal.state === 'active' ? 'goal' : 'goal resting'} style={{ ['--gh' as string]: goal.hue }}>
                  <div className="goal-head">
                    <div>
                      <h2>{goal.title}</h2>
                      <p className="muted">
                        {goal.state !== 'active' && <span className="mark ok">{t(`gs.one.${goal.state}`)}</span>}
                        {goal.state !== 'active' && ' '}
                        {t(`category.${goal.category}`)}
                        {'. '}
                        {t('goals.schedule', { days, minutes: i18n.duration(goal.minutesPerSession) })}
                        {', '}
                        {t(`slot.${goal.slot}`).toLowerCase()}
                      </p>
                      <p className="muted">{t('goals.range', { from: shortDate(goal.startDate), to: shortDate(goal.endDate) })}</p>
                    </div>
                    <button type="button" className="button small" onClick={() => setForm({ goal })} aria-label={`${t('common.edit')}: ${goal.title}`}>
                      {t('common.edit')}
                    </button>
                  </div>
                  {goal.note && <p className="goal-note">{goal.note}</p>}
                  {data.dev.projects.some((p) => p.goalId === goal.id) && <p className="muted">{t('goals.projects', { names: data.dev.projects.filter((p) => p.goalId === goal.id).map((p) => p.name).join(', ') })}</p>}

                  {/* Three separate measures: time given to the goal, stages reached, and indicators. They are never blended into one number. */}
                  <div className="goal-measure">
                    <span className="muted">{t('goals.m.time')}</span>
                    {goal.state === 'active' ? (
                      <>
                        <div className="goal-progress">
                          <strong className="goal-percent">{Math.round(p.percent)}%</strong>
                          <ProgressBar percent={p.percent} label={t('goals.progressLabel', { title: goal.title })} />
                        </div>
                        <p className="goal-facts">
                          <span>{t('goals.done', { done: i18n.duration(p.doneMinutes), planned: i18n.duration(p.plannedMinutes) })}</span>
                          <span>{t('goals.sessions', { done: p.sessionsDone, n: p.sessions })}</span>
                          <span>{pace}</span>
                          {p.missed > 0 && <span>{t('goals.missed', { n: p.missed })}</span>}
                        </p>
                      </>
                    ) : (
                      // A goal at rest has no plan to be measured against: only what was actually done is shown.
                      <p className="goal-facts">
                        <span>{t('goals.doneOnly', { done: i18n.duration(p.doneMinutes) })}</span>
                        <span>{t('goals.sessionsDone', { n: p.sessionsDone })}</span>
                      </p>
                    )}
                  </div>
                  <div className="goal-measure">
                    <span className="muted">{t('goals.m.stages')}</span>
                    {stages.percent === null ? (
                      <p className="muted">{t('goals.m.noStages')}</p>
                    ) : (
                      <div className="goal-progress">
                        <strong className="goal-percent">{Math.round(stages.percent)}%</strong>
                        <ProgressBar percent={stages.percent} label={t('goals.stagesLabel', { title: goal.title })} />
                      </div>
                    )}
                    {stages.percent !== null && <p className="goal-facts"><span>{t('goals.stagesDone', { done: stages.done, n: stages.total })}</span></p>}
                  </div>
                  {goal.metrics.length > 0 && (
                    <div className="goal-measure">
                      <span className="muted">{t('goals.m.metrics')}</span>
                      <ul className="goal-metrics">
                        {goal.metrics.map((metric) => {
                          const progress = metricProgress(metric);
                          return (
                            <li key={metric.id}>
                              <span>{metric.name}</span>
                              <span className="muted">{t('goals.metricNow', { value: number(metricValue(metric)), target: number(metric.target), unit: metric.unit ? ` ${metric.unit}` : '' })}</span>
                              {progress !== null && <ProgressBar percent={progress} label={t('mt.progressOf', { name: metric.name })} />}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}

                  {unplaced > 0 && (
                    <p className="notice warn" role="status">
                      {t('goals.unplaced', { n: unplaced })}
                    </p>
                  )}

                  <div className="actions">
                    <button type="button" className="button small" aria-expanded={open === goal.id} aria-label={t('goals.detailsOf', { title: goal.title })} onClick={() => setOpen(open === goal.id ? null : goal.id)}>
                      {t('goals.details')}
                    </button>
                    {MOVES[goal.state].map((state) => (
                      <button key={state} type="button" className="button small" aria-label={`${moveLabel(goal, state)}: ${goal.title}`} onClick={() => setPending({ id: goal.id, state, preview: previewState(data, goal.id, state, today) })}>
                        {moveLabel(goal, state)}
                      </button>
                    ))}
                  </div>

                  {ask && (
                    <section className="confirm" aria-label={moveLabel(goal, ask.state)}>
                      <p>{t(`gs.ask.${ask.state}`)}</p>
                      <ul className="facts">
                        {ask.state !== 'active' && <li><span className="muted">{t('gs.p.removed')}</span><span>{ask.preview.removed > 0 ? t('gs.p.removedN', { n: ask.preview.removed, time: i18n.duration(ask.preview.removedMinutes) }) : t('gs.p.nothing')}</span></li>}
                        {ask.state !== 'active' && ask.preview.kept > 0 && <li><span className="muted">{t('gs.p.kept')}</span><span>{ask.preview.kept}</span></li>}
                        {ask.state === 'active' && <li><span className="muted">{t('gs.p.added')}</span><span>{ask.preview.added}</span></li>}
                        {ask.state === 'active' && ask.preview.unplaced > 0 && <li><span className="muted">{t('gs.p.unplaced')}</span><span>{ask.preview.unplaced}</span></li>}
                      </ul>
                      <p className="hint">{t('gs.p.safe')}</p>
                      <div className="actions">
                        <button type="button" className="button" onClick={() => setPending(null)}>{t('common.cancel')}</button>
                        <button
                          type="button"
                          className="button primary"
                          onClick={() => {
                            dispatch({ type: 'goal/state', id: goal.id, state: ask.state });
                            setPending(null);
                          }}
                        >
                          {t('gs.confirm')}
                        </button>
                      </div>
                    </section>
                  )}

                  {open === goal.id && <GoalDetails goal={goal} />}
                </li>
              );
            })}
          </ul>
        </>
      )}

      {form && <GoalForm goal={form.goal} onClose={() => setForm(null)} />}
    </section>
  );
}
