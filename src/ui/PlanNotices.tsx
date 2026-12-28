import { earlyStartOn, type Placed, type DayData } from '../domain/day';
import type { Task } from '../domain/types';
import { useStore } from '../state/store';

/**
 * What does not fit in a day's plan beyond sleep and event overlaps: a start before wake-up, and
 * tasks whose set time collides with an event, another task, the night or midnight.
 */
export function PlanNotices({ data, date, tasks, placed, title, className = 'notice warn' }: { data: DayData; date: string; tasks: Task[]; placed: Placed[]; title: (task: Task) => string; className?: string }) {
  const { i18n } = useStore();
  const { t } = i18n;
  const early = earlyStartOn(data, date, tasks);
  const clashed = placed.filter((p) => p.clash);
  const clock = (minutes: number) => `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  return (
    <>
      {early && (
        <p className={className} role="status">
          {t('cal.earlyStart', { start: early.firstStart, wake: early.wake })}
        </p>
      )}
      {clashed.map((p) => (
        <p key={`clash-${p.task.id}`} className={className} role="status">
          {t('cal.taskClash', { title: title(p.task), time: clock(p.start), reasons: p.clashes.map((c) => t(`cal.clash.${c}`)).join(', ') })}
        </p>
      ))}
    </>
  );
}
