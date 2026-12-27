import { useEffect, useState } from 'react';
import { local } from '../storage/db';

const LAST = 'last-backup';
const FIRST = 'first-use';
const DAY = 86_400_000;
/** After how many days without a backup the home screen mentions it. */
export const BACKUP_AFTER_DAYS = 7;
/** A new installation is left alone for its first days. */
const QUIET_FIRST_DAYS = 3;

export const noteBackup = (now: Date = new Date()) => local.set(LAST, now.toISOString());

/**
 * How long ago the last backup file was saved on this device. `due` is true when it is time to mention it:
 * a week without a backup, or a few days of use with none at all.
 */
export function useBackupAge(now: Date): { last: string | null; days: number | null; due: boolean; ready: boolean; refresh: () => void } {
  const [state, setState] = useState<{ last: string | null; first: string | null; ready: boolean }>({ last: null, first: null, ready: false });
  const [tick, setTick] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `tick` asks for a fresh read after a backup is saved
  useEffect(() => {
    let live = true;
    void (async () => {
      const last = (await local.get<string>(LAST)) ?? null;
      let first = (await local.get<string>(FIRST)) ?? null;
      if (!first) {
        first = new Date().toISOString();
        await local.set(FIRST, first);
      }
      if (live) setState({ last, first, ready: true });
    })();
    return () => {
      live = false;
    };
  }, [tick]);
  // The clock of the screen may be a little behind the moment a backup was saved: never show a negative age.
  const since = (iso: string | null) => (iso ? Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / DAY)) : null);
  const days = since(state.last);
  const used = since(state.first) ?? 0;
  const due = state.ready && (days === null ? used >= QUIET_FIRST_DAYS : days >= BACKUP_AFTER_DAYS);
  return { last: state.last, days, due, ready: state.ready, refresh: () => setTick((n) => n + 1) };
}

/** Whether the browser has promised not to clear the data of the app on its own; null where it cannot say. */
export async function storagePersisted(): Promise<boolean | null> {
  try {
    return navigator.storage?.persisted ? await navigator.storage.persisted() : null;
  } catch {
    return null;
  }
}

/** How much the browser keeps for this app and how much it allows, in bytes; null where it cannot say. */
export async function storageSpace(): Promise<{ used: number; quota: number } | null> {
  try {
    const estimate = navigator.storage?.estimate ? await navigator.storage.estimate() : null;
    return estimate && typeof estimate.usage === 'number' && typeof estimate.quota === 'number' && estimate.quota > 0 ? { used: estimate.usage, quota: estimate.quota } : null;
  } catch {
    return null;
  }
}

export async function askToPersist(): Promise<boolean | null> {
  try {
    return navigator.storage?.persist ? await navigator.storage.persist() : null;
  } catch {
    return null;
  }
}
