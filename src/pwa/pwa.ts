/**
 * Installation and work without a network.
 *
 * A service worker keeps the files of the app on the device, so the app opens with no connection.
 * It never touches the person's data: the data lives in IndexedDB and is not part of any cache.
 * A new version of the app waits until the person agrees to switch to it; nothing reloads by itself
 * in the middle of typing.
 */

import { whenSaved } from '../storage/db';

export type PwaState =
  /** The browser cannot keep the app for work without a network, or this is a development run. */
  | 'off'
  | 'installing'
  /** The files are on the device: the app opens without a network. */
  | 'ready'
  /** A newer version is downloaded and waits for the person. */
  | 'update'
  /** Another tab has switched to a newer version; this one has to be reloaded. */
  | 'stale';

interface InstallPrompt extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let state: PwaState = 'off';
let registration: ServiceWorkerRegistration | null = null;
let installPrompt: InstallPrompt | null = null;
let asked = false;
const listeners = new Set<() => void>();
const emit = () => {
  for (const listener of listeners) listener();
};
const set = (next: PwaState) => {
  if (state === next) return;
  state = next;
  emit();
};

export const pwaState = () => state;
export const canPromptInstall = () => installPrompt !== null;
export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** True when the app runs in its own window, opened from the home screen or the desktop. */
export const isInstalled = () =>
  typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches === true || (navigator as Navigator & { standalone?: boolean }).standalone === true);

export type Platform = 'ios' | 'android' | 'desktop';
export function platform(): Platform {
  const ua = navigator.userAgent;
  // iPadOS presents itself as a Mac; the touch screen tells them apart.
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  return /Android/.test(ua) ? 'android' : 'desktop';
}

function watch(worker: ServiceWorker | null) {
  if (!worker) return;
  worker.addEventListener('statechange', () => {
    if (worker.state === 'installed') set(navigator.serviceWorker.controller ? 'update' : 'ready');
    if (worker.state === 'activated' && state !== 'stale') set('ready');
  });
}

/** Starts keeping the app on the device. Called once, in the built app only. */
export async function startPwa(): Promise<void> {
  if (typeof window === 'undefined') return;
  window.addEventListener('beforeinstallprompt', (event) => {
    // The browser's own banner is held back; the person installs from the settings when they choose to.
    event.preventDefault();
    installPrompt = event as InstallPrompt;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    emit();
  });
  if (!('serviceWorker' in navigator)) return;
  try {
    const had = navigator.serviceWorker.controller !== null;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      // The first worker takes the page over without changing anything. A later one means the files of the
      // app were replaced: the tab that asked for it reloads, any other tab is told to.
      if (!had && !asked && state !== 'update') return;
      if (asked) window.location.reload();
      else set('stale');
    });
    registration = await navigator.serviceWorker.register('./sw.js', { scope: './' });
    set(registration.active ? 'ready' : 'installing');
    if (registration.waiting && navigator.serviceWorker.controller) set('update');
    watch(registration.installing);
    registration.addEventListener('updatefound', () => watch(registration?.installing ?? null));
  } catch {
    set('off');
  }
}

/** Asks the server whether a newer version exists. Resolves false when there is no connection. */
export async function checkForUpdate(): Promise<boolean> {
  if (!registration) return false;
  try {
    await registration.update();
    return true;
  } catch {
    return false;
  }
}

/**
 * Switches to the version that is waiting. The page reloads once the new files are in charge, so every
 * change made so far is written first; the new version keeps a copy of the old data if it changes the format.
 */
export async function applyUpdate(): Promise<void> {
  asked = true;
  await whenSaved();
  const waiting = registration?.waiting;
  if (waiting) waiting.postMessage('skip-waiting');
  else window.location.reload();
}

/** Shows the browser's own question about installing. Resolves true when the person agreed. */
export async function promptInstall(): Promise<boolean> {
  const prompt = installPrompt;
  if (!prompt) return false;
  installPrompt = null;
  emit();
  await prompt.prompt();
  return (await prompt.userChoice).outcome === 'accepted';
}

/** Fetches the newest version of the app, switches to it and reloads. Used when this version cannot read the stored data. */
export async function refreshApp(): Promise<void> {
  await checkForUpdate();
  // Give a freshly found version a moment to finish downloading before switching to it.
  for (let i = 0; i < 20 && registration?.installing; i++) await new Promise((resolve) => window.setTimeout(resolve, 500));
  await applyUpdate();
}
