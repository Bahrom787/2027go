import { useEffect, useRef, useState } from 'react';
import { isInYear, minuteOfDay } from '../domain/dates';
import { dueReminders, remindersOn, type Reminder } from '../domain/reminders';
import type { Key } from '../i18n';
import { useStore } from '../state/store';
import { taskTitle } from './taskTitle';
import { Icon } from './Icon';

const SHOWN_KEY = '2027go:reminders-shown';

/**
 * A system notification, always silent. Through the service worker where there is one: Chrome on Android allows
 * notifications only that way. Otherwise the page's own notification. A refusal of the browser is not an error:
 * the reminder is on the screen anyway.
 */
async function showSystem(text: string, tag: string): Promise<void> {
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    if (registration) {
      await registration.showNotification('2027', { body: text, tag, silent: true, icon: './icons/icon-192.png' });
      return;
    }
  } catch {
    // falls through to the page's own notification
  }
  try {
    new Notification('2027', { body: text, tag, silent: true });
  } catch {
    // the browser does not allow notifications from a page
  }
}

/**
 * Silent reminders. They appear as a note on the screen and, when the person allowed it,
 * as a system notification that never makes a sound. They work while the app is open.
 */
export function Reminders() {
  const { data, today, now, i18n, tasksByDate } = useStore();
  const { t } = i18n;
  const [toasts, setToasts] = useState<{ key: string; text: string }[]>([]);
  const shown = useRef<Set<string> | null>(null);
  if (shown.current === null) {
    try {
      shown.current = new Set(JSON.parse(sessionStorage.getItem(SHOWN_KEY) ?? '[]') as string[]);
    } catch {
      shown.current = new Set();
    }
  }
  const { notify, timeZone } = data.settings;
  const tasks = tasksByDate.get(today);

  useEffect(() => {
    if (!isInYear(today) || shown.current === null) return;
    const minute = minuteOfDay(now, timeZone);
    const goals = new Map(data.goals.map((g) => [g.id, g]));
    const due = dueReminders(remindersOn(data, today, tasks ?? [], (task) => taskTitle(task, goals), notify), minute, shown.current, notify);
    if (due.length === 0) return;
    const titleOf = (r: Reminder) => (r.kind === 'prayer' ? t(`pray.${r.title}` as Key) : r.title);
    const text = (r: Reminder) =>
      r.kind === 'windDown' ? t('remind.windDown') : r.kind === 'deadline' ? t('remind.deadline', { title: r.title }) : r.kind === 'exam' ? t('remind.exam', { title: r.title }) : r.kind === 'examTomorrow' ? t('remind.examTomorrow', { title: r.title }) : r.kind === 'review' ? t(r.title === 'month' ? 'remind.review.month' : 'remind.review.week') : r.start > minute ? t('remind.in', { title: titleOf(r), time: i18n.duration(r.start - minute) }) : t('remind.now', { title: titleOf(r) });
    for (const r of due) {
      shown.current.add(r.key);
      if (notify.system && 'Notification' in window && Notification.permission === 'granted') void showSystem(text(r), r.key);
    }
    try {
      sessionStorage.setItem(SHOWN_KEY, JSON.stringify([...shown.current].filter((key) => key.startsWith(today))));
    } catch {
      /* the reminder is still shown on screen */
    }
    setToasts((list) => [...list, ...due.map((r) => ({ key: r.key, text: text(r) }))]);
  }, [data, today, now, tasks, notify, timeZone, i18n, t]);

  if (toasts.length === 0) return null;
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <p key={toast.key} className="toast">
          <Icon name="bell" size={18} />
          <span>{toast.text}</span>
          <button type="button" className="icon-button" aria-label={t('common.close')} onClick={() => setToasts((list) => list.filter((x) => x.key !== toast.key))}>
            <Icon name="close" size={16} />
          </button>
        </p>
      ))}
    </div>
  );
}
