import { monthDays, weekdayOf, yearDays } from '../domain/dates';
import { dayStats, summarize, yearPosition, type DayState } from '../domain/progress';
import { useStore } from '../state/store';
import { ProgressBar } from './controls';

const LEGEND: readonly DayState[] = ['empty', 'upcoming', 'partial', 'done', 'missed'];

export function YearView() {
  const { data, today, i18n, go, tasksByDate, limitFor } = useStore();
  const { t } = i18n;
  const total = summarize(data.tasks, today);
  const position = yearPosition(today);
  const overloadedDays = yearDays().filter((d) => dayStats(tasksByDate.get(d), d, today, limitFor(d)).overloaded).length;
  const futureUnplaced = data.unplaced.filter((u) => u.date >= today).length;

  return (
    <section className="view year-view">
      <header className="view-head">
        <div>
          <h1>2027</h1>
          <p className="subhead">
            {total.plannedMinutes > 0
              ? t('year.done', { done: i18n.duration(total.doneMinutes), planned: i18n.duration(total.plannedMinutes) })
              : t('year.empty.title')}
          </p>
        </div>
      </header>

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
          const offset = weekdayOf(days[0]!);
          const monthTasks = days.flatMap((d) => tasksByDate.get(d) ?? []);
          const month = summarize(monthTasks, today);
          return (
            <section key={name} className="month" aria-label={name}>
              <header>
                <h2>{name}</h2>
                {month.plannedMinutes > 0 && <span className="muted">{t('year.monthPercent', { n: Math.round(month.percent) })}</span>}
              </header>
              <div className="month-grid">
                {i18n.weekdaysShort.map((w) => (
                  <span key={w} className="month-wd" aria-hidden="true">
                    {w}
                  </span>
                ))}
                {Array.from({ length: offset }, (_, i) => (
                  <span key={`pad${i}`} />
                ))}
                {days.map((d) => {
                  const limit = limitFor(d);
                  const s = dayStats(tasksByDate.get(d), d, today, limit);
                  const stateName = t(`year.legend.${s.overloaded ? 'overloaded' : s.state}`);
                  const dateName = i18n.date(d, { day: 'numeric', month: 'long' });
                  const label =
                    s.count > 0
                      ? t('year.cellLoad', { date: dateName, state: stateName, load: i18n.duration(s.plannedMinutes) })
                      : t('year.cell', { date: dateName, state: stateName });
                  return (
                    <button
                      key={d}
                      type="button"
                      className={`cell ${s.state}${s.overloaded ? ' over' : ''}${d === today ? ' today' : ''}`}
                      style={{
                        ['--fill' as string]: `${Math.round(s.ratio * 100)}%`,
                        ['--load' as string]: (limit > 0 ? Math.min(1, s.plannedMinutes / limit) : 1).toFixed(2),
                      }}
                      aria-label={label}
                      title={label}
                      onClick={() => go('day', d)}
                    >
                      {Number(d.slice(8))}
                    </button>
                  );
                })}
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
