import { useState } from 'react';
import { streak, summarize } from '../domain/progress';
import type { Goal } from '../domain/types';
import { useStore } from '../state/store';
import { ProgressBar } from './controls';
import { GoalForm } from './GoalForm';
import { Icon } from './Icon';

export function GoalsView() {
  const { data, today, i18n, tasksByGoal } = useStore();
  const { t } = i18n;
  const [form, setForm] = useState<{ goal: Goal | null } | null>(null);
  const shortDate = (date: string) => i18n.date(date, { day: 'numeric', month: 'short' });

  return (
    <section className="view goals-view">
      <header className="view-head">
        <h1>{t('goals.title')}</h1>
        <button type="button" className="button primary" onClick={() => setForm({ goal: null })}>
          <Icon name="plus" size={18} /> {t('goals.add')}
        </button>
      </header>

      {data.goals.length === 0 ? (
        <div className="empty">
          <h2>{t('goals.empty.title')}</h2>
          <p>{t('goals.empty.text')}</p>
        </div>
      ) : (
        <ul className="goals">
          {data.goals.map((goal) => {
            const tasks = tasksByGoal.get(goal.id) ?? [];
            const p = summarize(tasks, today);
            const run = streak(tasks, today);
            const unplaced = data.unplaced.filter((u) => u.goalId === goal.id && u.date >= today).length;
            const days =
              goal.weekdays.length === 7 ? t('goals.everyDay') : goal.weekdays.map((d) => i18n.weekdaysShort[d]).join(', ');
            const pace =
              p.paceMinutes > 0
                ? t('goals.ahead', { time: i18n.duration(p.paceMinutes) })
                : p.paceMinutes < 0
                  ? t('goals.behind', { time: i18n.duration(-p.paceMinutes) })
                  : t('goals.onTrack');
            return (
              <li key={goal.id} className="goal" style={{ ['--gh' as string]: goal.hue }}>
                <div className="goal-head">
                  <div>
                    <h2>{goal.title}</h2>
                    <p className="muted">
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
                <div className="goal-progress">
                  <strong className="goal-percent">{Math.round(p.percent)}%</strong>
                  <ProgressBar percent={p.percent} label={t('goals.progressLabel', { title: goal.title })} />
                </div>
                <p className="goal-facts">
                  <span>{t('goals.done', { done: i18n.duration(p.doneMinutes), planned: i18n.duration(p.plannedMinutes) })}</span>
                  <span>{t('goals.sessions', { done: p.sessionsDone, n: p.sessions })}</span>
                  <span className={p.paceMinutes < 0 ? 'warn-text' : undefined}>{pace}</span>
                  {run > 1 && <span>{t('goals.streak', { n: run })}</span>}
                  {p.missed > 0 && <span>{t('goals.missed', { n: p.missed })}</span>}
                </p>
                {unplaced > 0 && (
                  <p className="notice warn" role="status">
                    {t('goals.unplaced', { n: unplaced })}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {form && <GoalForm goal={form.goal} onClose={() => setForm(null)} />}
    </section>
  );
}
