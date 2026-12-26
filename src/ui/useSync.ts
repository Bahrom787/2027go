// This section loads on demand and brings the Russian texts of such sections with it.
import '../i18n/ru.more';
import { createElement, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { AppData } from '../domain/types';
import { useStore } from '../state/store';
import { countUnsent, initSync, onSyncStatus, syncNow, syncStatus, type SyncHost } from '../storage/syncEngine';

export const useSyncStatus = () => useSyncExternalStore(onSyncStatus, syncStatus, syncStatus);

/** The app's side of synchronisation: the data as it is right now and a way to put merged data in its place. */
export function useSyncHost(): SyncHost {
  const { data, dispatch } = useStore();
  const current = useRef(data);
  current.current = data;
  return useMemo(
    () => ({
      read: () => current.current,
      write: (next: AppData) => {
        current.current = next;
        dispatch({ type: 'data/merge', data: next });
      },
    }),
    [dispatch],
  );
}

const EVERY = 5 * 60 * 1000;
const AFTER_CHANGE = 20 * 1000;

/**
 * Runs synchronisation in the background once the person has switched it on: when the app opens, when the
 * network comes back, a little after a change, and every few minutes while the app is on screen.
 * While synchronisation is off this does nothing and no request is made.
 */
export function useSyncRunner() {
  const { data } = useStore();
  const host = useSyncHost();
  const on = useSyncStatus().state !== 'off';
  useEffect(() => {
    void initSync().then((ready) => {
      if (ready) void syncNow(host);
    });
  }, [host]);
  useEffect(() => {
    if (!on) return;
    const run = () => {
      if (navigator.onLine !== false && document.visibilityState === 'visible' && syncStatus().state !== 'conflicts') void syncNow(host);
    };
    const timer = window.setInterval(run, EVERY);
    window.addEventListener('online', run);
    document.addEventListener('visibilitychange', run);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', run);
      document.removeEventListener('visibilitychange', run);
    };
  }, [on, host]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a change of the data is what starts the wait
  useEffect(() => {
    if (!on) return;
    const count = window.setTimeout(() => void countUnsent(host.read()), 1500);
    const send = window.setTimeout(() => {
      if (syncStatus().unsent > 0 && syncStatus().state !== 'conflicts' && navigator.onLine !== false) void syncNow(host);
    }, AFTER_CHANGE);
    return () => {
      window.clearTimeout(count);
      window.clearTimeout(send);
    };
  }, [on, host, data]);
}

/**
 * Mounted by the app only on a device where synchronisation is switched on: runs the rounds in the background
 * and, when the same thing was changed on two devices, tells the person that a decision is waiting.
 */
export default function SyncRunner() {
  const { i18n, route, go } = useStore();
  useSyncRunner();
  const waiting = useSyncStatus().state === 'conflicts';
  if (!waiting || route.view === 'settings') return null;
  return createElement('div', { className: 'notice storage-notice', role: 'status' }, createElement('span', null, i18n.t('sync.notice')), createElement('button', { type: 'button', className: 'button small', onClick: () => go('settings') }, i18n.t('sync.noticeOpen')));
}
