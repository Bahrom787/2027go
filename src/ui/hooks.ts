import { useEffect, useState, useSyncExternalStore } from 'react';
import { canPromptInstall, pwaState, subscribe } from '../pwa/pwa';
import { useStore } from '../state/store';

/** Reads the state of installation and of the copy of the app kept on the device. */
export function usePwa() {
  const state = useSyncExternalStore(subscribe, pwaState, () => 'off' as const);
  const promptable = useSyncExternalStore(subscribe, canPromptInstall, () => false);
  return { state, promptable };
}

/**
 * Makes today's automatic copy when the app opens and again when the day changes while it stays open. The code that
 * makes the copy is loaded only then, so it does not weigh on the start of the app.
 */
export function useAutoBackup() {
  const { data, today } = useStore();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setTick((n) => n + 1), 30 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, []);
  // The copy is made from the data as it is at that moment; later edits of the same day wait for tomorrow's copy.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a copy is made once a day, not on every change of the data
  useEffect(() => {
    void import('../storage/autobackup').then((m) => m.runAuto(data, today));
  }, [today, tick]);
}
