import { monthDays, yearDays, daysBefore, weekdayOrder } from '../domain/dates';
import { dayStats, summarize, yearPosition, type DayState } from '../domain/progress';
import { useStore } from '../state/store';
import { ProgressBar } from './controls';
import { DayCell } from './DayCell';

const LEGEND: readonly DayState[] = ['empty', 'upcoming', 'partial', 'done', 'missed'];

export function YearView() {
  const { data, today, i18n, go, tasksByDate, limitFor } = useStore();
  const { t } = i18n;
  const total = summarize(data.tasks, today);
  const position = yearPosition(today);
  const overloadedDays = yearDays().filter((d) => dayStats(tasksByDate.get(d), d, today, limitFor(d)).overloaded).length;
  const futureUnplaced = data.unplaced.filter((u) => u.date >= today).length;

  return (
    <section className="year-view">
      <p className="subhead">
        {total.plannedMinutes > 0
          ? t('year.done', { done: i18n.duration(total.doneMinutes), planned: i18n.duration(total.plannedMinutes) })
          : t('year.empty.title')}
      </p>
      <div className="year-bars">
        <div>
          <p>
            {t('year.planBar')} <strong>{Math.round(total.percent)}%</strong>
          </p>
          <ProgressBar percent={total.percent} label={t('year.planBar')} />
        </div>
        <div>
          <p>
            {t('year.timeBar')}{' '}
            <span className="muted">
              {position.elapsedDays > 0 ? t('year.dayOf', { n: position.elapsedDays }) : t('year.notStarted')}
            </span>
          </p>
          <ProgressBar percent={position.percent} label={t('year.timeBar')} tone="time" />
        </div>
      </div>

      {data.goals.length === 0 && data.tasks.length === 0 && (
        <div className="empty">
          <p>{t('year.empty.text')}</p>
          <button type="button" className="button primary" onClick={() => go('goals')}>
            {t('day.addGoal')}
          </button>
        </div>
      )}
      {overloadedDays > 0 && (
        <p className="notice warn" role="status">
          {t('year.overloadedDays', { n: overloadedDays })}
        </p>
      )}
      {futureUnplaced > 0 && (
        <p className="notice warn" role="status">
          {t('year.unplaced', { n: futureUnplaced })}
        </p>
      )}

      <div className="months">
        {i18n.months.map((name, index) => {
          const days = monthDays(index + 1);
          const offset = daysBefore(days[0]!, data.settings.weekStart);
          const monthTasks = days.flatMap((d) => tasksByDate.get(d) ?? []);
          const month = summarize(monthTasks, today);
          return (
            <section key={name} className="month" aria-label={name}>
              <header>
                <h2>
                  <button type="button" className="link" onClick={() => go('calendar', days[0]!, 'month')}>
                    {name}
                  </button>
                </h2>
                {month.plannedMinutes > 0 && <span className="muted">{t('year.monthPercent', { n: Math.round(month.percent) })}</span>}
              </header>
              <div className="month-grid">
                {weekdayOrder(data.settings.weekStart).map((w) => (
                  <span key={w} className="month-wd" aria-hidden="true">
                    {i18n.weekdaysShort[w]}
                  </span>
                ))}
                {Array.from({ length: offset }, (_, i) => (
                  <span key={`pad${i}`} />
                ))}
                {days.map((d) => (
                  <DayCell key={d} date={d} />
                ))}
              </div>
            </section>
          );
        })}
      </div>

      <ul className="legend">
        {LEGEND.map((state) => (
          <li key={state}>
            <span className={`cell sample ${state}`} style={{ ['--fill' as string]: state === 'partial' ? '50%' : '100%', ['--load' as string]: '0.6' }} aria-hidden="true" />
            {t(`year.legend.${state}`)}
          </li>
        ))}
        <li>
          <span className="cell sample upcoming over" style={{ ['--load' as string]: '1' }} aria-hidden="true" />
          {t('year.legend.overloaded')}
        </li>
      </ul>
    </section>
  );
}
