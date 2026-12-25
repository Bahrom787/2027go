import { habitsOn, marksInWeek } from '../domain/habits';
import type { ISODate } from '../domain/types';
import { useStore } from '../state/store';

/** Habits of one day with a box to mark each. Used on the habits page, in the calendar day and on the home screen. */
export function HabitList({ date, empty }: { date: ISODate; empty?: string }) {
  const { data, dispatch, i18n } = useStore();
  const { t } = i18n;
  const list = habitsOn(data.life, date);
  if (list.length === 0) return empty ? <p className="muted">{empty}</p> : null;
  return (
    <ul className="rows habit-list">
      {list.map(({ habit, done, stage }) => (
        <li key={habit.id} className={done ? 'resolved' : undefined}>
          <input type="checkbox" className="check small" checked={done} aria-label={t(done ? 'hab.unmark' : 'hab.mark', { title: habit.title })} onChange={() => dispatch({ type: 'habit/toggle', id: habit.id, date })} />
          <span className="grow">
            <strong>{habit.title}</strong>
            <span className="muted">
              {[habit.time, habit.minutes ? i18n.duration(habit.minutes) : '', stage?.text, habit.rhythm.kind === 'perWeek' ? t('hab.weekCount', { done: marksInWeek(data.life, habit.id, date), times: habit.rhythm.times }) : ''].filter(Boolean).join(' · ')}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}
