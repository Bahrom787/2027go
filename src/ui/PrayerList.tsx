import { minuteOfDay } from '../domain/dates';
import { nextPrayer, PRAYERS, prayerTimes, utcOffsetOn } from '../domain/prayer';
import { prayerInput } from '../domain/spirit';
import { fromMinutes } from '../domain/time';
import type { ISODate } from '../domain/types';
import { useStore } from '../state/store';

/** The five prayer times of a day in one line; nothing is marked as done or missed. */
export function PrayerList({ date }: { date: ISODate }) {
  const { data, today, now, i18n } = useStore();
  const { t } = i18n;
  if (!data.spirit.place) return null;
  const times = prayerTimes(date, prayerInput(data.spirit, utcOffsetOn(date, data.settings.timeZone)));
  const next = date === today ? nextPrayer(times, minuteOfDay(now, data.settings.timeZone)) : null;
  return (
    <ul className="prayer-line">
      {PRAYERS.map((p) => (
        <li key={p} className={p === next ? 'next' : undefined}>
          <span>{t(`pray.${p}`)}</span>
          <strong>{times[p] === null ? t('pray.none') : fromMinutes(times[p]!)}</strong>
        </li>
      ))}
    </ul>
  );
}
