import { examsOn } from '../domain/exams';
import { dayStats } from '../domain/progress';
import type { ISODate } from '../domain/types';
import { useStore } from '../state/store';

/** One day of the 365-day map: a square that fills as the day's plan gets done. Opens the day. */
export function DayCell({ date }: { date: ISODate }) {
  const { today, i18n, go, tasksByDate, limitFor, data } = useStore();
  const { t } = i18n;
  const limit = limitFor(date);
  const s = dayStats(tasksByDate.get(date), date, today, limit);
  const stateName = t(`year.legend.${s.overloaded ? 'overloaded' : s.state}`);
  const dateName = i18n.date(date, { day: 'numeric', month: 'long' });
  const exams = examsOn(data.study.exams, date);
  const base =
    s.count > 0
      ? t('year.cellLoad', { date: dateName, state: stateName, load: i18n.duration(s.plannedMinutes) })
      : t('year.cell', { date: dateName, state: stateName });
  const label = exams.length > 0 ? `${base}. ${t('exam.on', { titles: exams.map((e) => e.title).join(', ') })}` : base;
  return (
    <button
      type="button"
      className={`cell ${s.state}${s.overloaded ? ' over' : ''}${date === today ? ' today' : ''}${exams.length > 0 ? ' exam' : ''}`}
      style={{
        ['--fill' as string]: `${Math.round(s.ratio * 100)}%`,
        ['--load' as string]: (limit > 0 ? Math.min(1, s.plannedMinutes / limit) : 1).toFixed(2),
      }}
      aria-label={label}
      title={label}
      onClick={() => go('calendar', date, 'day')}
    >
      {Number(date.slice(8))}
    </button>
  );
}
