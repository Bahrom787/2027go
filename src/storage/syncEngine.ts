import { emptyData } from '../domain/defaults';
import { countChanges, mergeData, resolveConflicts, stable, type Conflict, type MergeRules } from '../domain/merge';
import type { AppData } from '../domain/types';
import { createVault, deleteVault, history, pruneHistory, pull, pullRevision, push, serverReady, SyncError, type RevisionInfo, type SyncAccess, type SyncFailure } from '../integrations/syncApi';
import { files, local } from './db';
import { DATA_VERSION, sanitize } from './storage';
import { deriveSyncKeys, newVaultId, open, readVaultId, seal } from './syncCrypto';

/**
 * Synchronisation between the person's devices through their own server (see docs/SYNC_ARCHITECTURE.md).
 *
 * Each round: fetch the server's sealed state, open it, merge it with this device's data against the state
 * both agreed on last time, let the person decide what the merge cannot, apply the result here and store it
 * there — on the condition that no other device stored something in between. Nothing is ever replaced
 * wholesale, and before this device's data changes a copy of it is kept.
 *
 * Changes made without a network simply stay on the device: the difference between the data and the last
 * agreed state *is* the queue, it survives a restart, and it goes out with the next round.
 */

const RECORD = 'sync';
const BASE = 'sync-base';
const SNAPSHOT = 'syncsnap:';
export const SNAPSHOTS_KEPT = 5;
/** D1 holds 2 MB in a value; the server refuses more than this. */
const MAX_BYTES = 1_900_000;

/** Where two devices may both add to the same number or move the same marker, no question is asked. */
export const SYNC_RULES: MergeRules = { sum: [/^kb\.reviewed\./], maxFields: { 'kb.materials': ['position'] } };

export interface SyncSetup {
  vaultId: string;
  key: CryptoKey;
  token: string;
  deviceId: string;
  deviceName: string;
  /** The revision of the server this device last agreed with; 0 before the first round. */
  rev: number;
  lastSyncAt: string | null;
}

export type SyncProblem = SyncFailure | 'newer-app' | 'wrong-key' | 'bad-code' | 'short-passphrase';
export interface SyncStatus {
  state: 'off' | 'idle' | 'working' | 'conflicts' | 'failed';
  vaultId: string;
  deviceName: string;
  rev: number;
  lastSyncAt: string | null;
  /** Records changed on this device since the last round: what waits to be sent. */
  unsent: number;
  conflicts: Conflict[];
  problem: SyncProblem | null;
}
export type SyncResult = { kind: 'off' | 'idle' | 'pushed' | 'pulled' | 'merged' | 'conflicts' } | { kind: 'failed'; problem: SyncProblem };

/** The app's side of a round: the data as it is this instant, and a way to put merged data in its place. */
export interface SyncHost {
  read: () => AppData;
  write: (next: AppData) => void;
  base?: string;
  fetcher?: typeof fetch;
  /** Lowered only by tests. */
  iterations?: number;
}

let status: SyncStatus = { state: 'off', vaultId: '', deviceName: '', rev: 0, lastSyncAt: null, unsent: 0, conflicts: [], problem: null };
const listeners = new Set<() => void>();
const setStatus = (patch: Partial<SyncStatus>) => {
  const wasOff = status.state === 'off';
  status = { ...status, ...patch };
  // The app loads the background runner only once synchronisation is switched on; this is how it learns of it.
  if (wasOff && status.state !== 'off' && typeof window !== 'undefined') window.dispatchEvent(new Event('2027:sync-on'));
  for (const listener of listeners) listener();
};
export const syncStatus = () => status;
export const onSyncStatus = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

interface Pending {
  mine: AppData;
  theirs: AppData;
  merged: AppData;
  conflicts: Conflict[];
  rev: number;
}
let pending: Pending | null = null;
let running: Promise<SyncResult> | null = null;

export async function loadSync(): Promise<SyncSetup | null> {
  const stored = await local.get<Partial<SyncSetup>>(RECORD);
  if (!stored?.key || typeof stored.vaultId !== 'string' || typeof stored.token !== 'string' || typeof stored.deviceId !== 'string') return null;
  return { vaultId: stored.vaultId, key: stored.key, token: stored.token, deviceId: stored.deviceId, deviceName: typeof stored.deviceName === 'string' ? stored.deviceName : '', rev: Number(stored.rev) || 0, lastSyncAt: typeof stored.lastSyncAt === 'string' ? stored.lastSyncAt : null };
}

/** Reads the device's synchronisation settings into the status; called once when the app starts. */
export async function initSync(): Promise<boolean> {
  const setup = await loadSync();
  if (!setup) return false;
  if (status.state === 'off') setStatus({ state: 'idle', vaultId: setup.vaultId, deviceName: setup.deviceName, rev: setup.rev, lastSyncAt: setup.lastSyncAt });
  return true;
}

/**
 * What travels: everything except choices that belong to one device. Whether the assistant is on and
 * whether data may go to an outside service is decided on each device by the person in front of it.
 */
export function shared(data: AppData): AppData {
  return { ...data, ai: { ...data.ai, enabled: false, sensitiveConsent: false, providers: data.ai.providers.map((p) => ({ ...p, consent: false })) } };
}
/** Another device's data with this device's own choices put back. */
export function withLocal(data: AppData, mine: AppData): AppData {
  const consent = new Map(mine.ai.providers.map((p) => [p.id, p.consent]));
  return { ...data, ai: { ...data.ai, enabled: mine.ai.enabled, sensitiveConsent: mine.ai.sensitiveConsent, providers: data.ai.providers.map((p) => ({ ...p, consent: consent.get(p.id) ?? false })) } };
}
const fingerprint = (data: AppData) => stable(shared(data));
/** A device that holds nothing of the person's yet: it takes the other side's state without questions. */
function blank(data: AppData): boolean {
  const core = (d: AppData) => stable({ ...shared(d), settings: null, profile: null, onboarded: false });
  return core(data) === core(emptyData());
}

async function readState(bytes: Uint8Array, setup: SyncSetup): Promise<AppData> {
  let parsed: { app?: unknown; kind?: unknown; formatVersion?: unknown; data?: unknown };
  try {
    parsed = JSON.parse(await open(bytes, setup.key, setup.vaultId)) as typeof parsed;
  } catch {
    throw new Error('wrong-key');
  }
  if (parsed.app !== '2027go' || parsed.kind !== 'sync' || typeof parsed.formatVersion !== 'number') throw new Error('wrong-key');
  // A state written by a newer version of the app is left alone: this device asks to be updated instead.
  if (parsed.formatVersion > DATA_VERSION) throw new Error('newer-app');
  return sanitize(parsed.data);
}

async function upload(data: AppData, expected: number, setup: SyncSetup, access: SyncAccess): Promise<number> {
  const payload = JSON.stringify({ app: '2027go', kind: 'sync', formatVersion: DATA_VERSION, savedAt: new Date().toISOString(), device: setup.deviceName, data: shared(data) });
  const bytes = await seal(payload, setup.key, setup.vaultId);
  if (bytes.length > MAX_BYTES) throw new SyncError('too-large');
  return push(access, expected, bytes, crypto.randomUUID(), setup.deviceId);
}

async function remember(setup: SyncSetup, rev: number, agreed: AppData): Promise<SyncSetup> {
  const next = { ...setup, rev, lastSyncAt: new Date().toISOString() };
  // The agreed state first: if the tab closes between the two writes, the next round merges again, which is harmless.
  await local.set(BASE, JSON.stringify(shared(agreed)));
  await local.set(RECORD, next);
  setStatus({ rev, lastSyncAt: next.lastSyncAt, unsent: 0 });
  return next;
}

/** Keeps this device's data as it was before a merge or a restore changed it. */
async function snapshot(data: AppData): Promise<void> {
  await files.put(`${SNAPSHOT}${new Date().toISOString()}`, new Blob([JSON.stringify(data)], { type: 'application/json' }));
  for (const old of (await listSnapshots()).slice(SNAPSHOTS_KEPT)) await files.remove(`${SNAPSHOT}${old}`);
}
export const listSnapshots = async () => (await files.keys(SNAPSHOT)).map((key) => key.slice(SNAPSHOT.length)).sort().reverse();
export async function readSnapshot(at: string): Promise<AppData | null> {
  const blob = await files.get(`${SNAPSHOT}${at}`);
  try {
    return blob ? sanitize(JSON.parse(await blob.text())) : null;
  } catch {
    return null;
  }
}

async function baseOf(mine: AppData): Promise<AppData | null> {
  const text = await local.get<string>(BASE);
  if (typeof text !== 'string') return null;
  try {
    return withLocal(sanitize(JSON.parse(text)), mine);
  } catch {
    return null;
  }
}

/** How many records of this device differ from the last agreed state. */
export async function countUnsent(data: AppData): Promise<number> {
  if (status.state === 'off') return 0;
  const base = await baseOf(data);
  const unsent = base === null ? 1 : countChanges(shared(base), shared(data));
  if (unsent !== status.unsent) setStatus({ unsent });
  return unsent;
}

const problemOf = (error: unknown): SyncProblem => (error instanceof SyncError ? error.kind : error instanceof Error && (error.message === 'newer-app' || error.message === 'wrong-key') ? error.message : 'server');

/**
 * Applies an agreed result here and stores it there. Resolves null when the round has to start over:
 * the person edited something meanwhile, or another device stored a state first.
 */
async function settle(host: SyncHost, setup: SyncSetup, access: SyncAccess, mine: AppData, theirs: AppData | null, next: AppData, remoteRev: number): Promise<SyncResult | null> {
  if (host.read() !== mine) return null;
  const result = fingerprint(next);
  const changesHere = result !== fingerprint(mine);
  const changesThere = theirs === null || result !== fingerprint(theirs);
  if (changesHere) {
    await snapshot(mine);
    host.write(withLocal(next, mine));
  }
  let rev = remoteRev;
  if (changesThere) {
    try {
      rev = await upload(next, remoteRev, setup, access);
    } catch (error) {
      if (!(error instanceof SyncError) || error.kind !== 'changed') throw error;
      // Another device was first. This device already holds the merge; what both agree on is still the state that was fetched.
      if (theirs) await remember(setup, remoteRev, theirs);
      return null;
    }
  }
  await remember(setup, rev, next);
  return { kind: changesHere ? (changesThere ? 'merged' : 'pulled') : changesThere ? 'pushed' : 'idle' };
}

async function round(host: SyncHost): Promise<SyncResult> {
  let setup = await loadSync();
  if (!setup) return { kind: 'off' };
  const access: SyncAccess = { vaultId: setup.vaultId, token: setup.token, ...(host.base !== undefined ? { base: host.base } : {}), ...(host.fetcher ? { fetcher: host.fetcher } : {}) };
  setStatus({ state: 'working', problem: null });
  try {
    for (let attempt = 0; attempt < 5; attempt++) {
      setup = (await loadSync()) ?? setup;
      const mine = host.read();
      const base = await baseOf(mine);
      const remote = await pull(access, setup.rev);
      let result: SyncResult | null;
      if (remote.bytes === null) {
        // Nothing new on the server: this device's changes, if there are any, go up.
        if (base !== null && remote.rev === setup.rev && fingerprint(base) === fingerprint(mine)) {
          setStatus({ state: 'idle', unsent: 0 });
          return { kind: 'idle' };
        }
        result = await settle(host, setup, access, mine, null, mine, remote.rev);
      } else {
        const theirs = withLocal(await readState(remote.bytes, setup), mine);
        if (base === null && blank(mine)) result = await settle(host, setup, access, mine, theirs, theirs, remote.rev);
        else {
          const merged = mergeData(base, mine, theirs, SYNC_RULES);
          if (merged.conflicts.length > 0) {
            pending = { mine, theirs, merged: merged.data, conflicts: merged.conflicts, rev: remote.rev };
            setStatus({ state: 'conflicts', conflicts: merged.conflicts });
            return { kind: 'conflicts' };
          }
          result = await settle(host, setup, access, mine, theirs, sanitize(merged.data), remote.rev);
        }
      }
      if (result) {
        pending = null;
        setStatus({ state: 'idle', conflicts: [] });
        return result;
      }
    }
    throw new SyncError('changed');
  } catch (error) {
    const problem = problemOf(error);
    setStatus({ state: 'failed', problem });
    return { kind: 'failed', problem };
  }
}

/** One round of synchronisation. A second call while a round is running joins it. */
export function syncNow(host: SyncHost): Promise<SyncResult> {
  running ??= round(host).finally(() => {
    running = null;
  });
  return running;
}

/** Continues after the person chose, for every conflict, whose version stays. */
export async function resolveSync(host: SyncHost, choices: ('mine' | 'theirs')[]): Promise<SyncResult> {
  const waiting = pending;
  const setup = await loadSync();
  if (!waiting || !setup) return syncNow(host);
  pending = null;
  setStatus({ state: 'working', conflicts: [] });
  try {
    const access: SyncAccess = { vaultId: setup.vaultId, token: setup.token, ...(host.base !== undefined ? { base: host.base } : {}), ...(host.fetcher ? { fetcher: host.fetcher } : {}) };
    const next = sanitize(resolveConflicts(waiting.merged, waiting.conflicts, choices));
    const result = await settle(host, setup, access, waiting.mine, waiting.theirs, next, waiting.rev);
    if (result) {
      setStatus({ state: 'idle' });
      return result;
    }
  } catch (error) {
    const problem = problemOf(error);
    setStatus({ state: 'failed', problem });
    return { kind: 'failed', problem };
  }
  // Something changed while the person was choosing: the round runs again with the fresh data.
  return syncNow(host);
}

const deviceId = () => [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');

async function connect(host: SyncHost, vaultId: string, passphrase: string, deviceName: string, create: string | null): Promise<SyncResult> {
  setStatus({ state: 'working', problem: null });
  try {
    const access = { ...(host.base !== undefined ? { base: host.base } : {}), ...(host.fetcher ? { fetcher: host.fetcher } : {}) };
    if (!(await serverReady(access))) throw new SyncError('not-configured');
    const keys = await deriveSyncKeys(passphrase, vaultId, host.iterations);
    const full: SyncAccess = { ...access, vaultId, token: keys.token };
    if (create !== null) await createVault(full, create);
    // Joining: the token is checked by the server, and the passphrase by opening what is stored there.
    const remote = await pull(full, 0);
    const setup: SyncSetup = { vaultId, key: keys.key, token: keys.token, deviceId: deviceId(), deviceName: deviceName.trim().slice(0, 40), rev: 0, lastSyncAt: null };
    if (remote.bytes) await readState(remote.bytes, setup);
    await local.remove(BASE);
    await local.set(RECORD, setup);
    setStatus({ state: 'idle', vaultId, deviceName: setup.deviceName, rev: 0, lastSyncAt: null, conflicts: [], unsent: 0 });
  } catch (error) {
    const problem = problemOf(error);
    setStatus({ state: 'off', problem });
    return { kind: 'failed', problem };
  }
  return syncNow(host);
}

/** Switches synchronisation on with a new vault. The setup code is the deployment's own secret. */
export const startSync = (host: SyncHost, passphrase: string, setupCode: string, deviceName: string) => connect(host, newVaultId(), passphrase, deviceName, setupCode);

/** Connects this device to a vault that another device created. */
export async function joinSync(host: SyncHost, code: string, passphrase: string, deviceName: string): Promise<SyncResult> {
  const vaultId = readVaultId(code);
  if (!vaultId) {
    setStatus({ problem: 'bad-code' });
    return { kind: 'failed', problem: 'bad-code' };
  }
  return connect(host, vaultId, passphrase, deviceName, null);
}

/**
 * Called before a restored copy replaces the records on this device. What the device agreed with the server
 * before no longer describes its records: if it were kept, records made after the copy was saved would look
 * deleted here and would be deleted on every device. So it is forgotten, and the next round meets the server as
 * at the first synchronisation: records from both sides are kept, and records that differ are put to the person.
 * A question that was waiting is dropped, because it was about the records being replaced.
 */
export async function afterRestore(): Promise<void> {
  if (running) await running;
  pending = null;
  const setup = await loadSync();
  if (!setup) return;
  await local.remove(BASE);
  await local.set(RECORD, { ...setup, rev: 0 });
  setStatus({ state: 'idle', rev: 0, conflicts: [] });
}

/** Switches synchronisation off on this device. The data stays here; nothing is touched on the server. */
export async function stopSync(): Promise<void> {
  pending = null;
  await local.remove(RECORD);
  await local.remove(BASE);
  setStatus({ state: 'off', vaultId: '', deviceName: '', rev: 0, lastSyncAt: null, unsent: 0, conflicts: [], problem: null });
}

/** Removes everything this vault holds on the server, then switches synchronisation off here. */
export async function eraseRemote(host: SyncHost): Promise<SyncProblem | null> {
  const setup = await loadSync();
  if (!setup) return null;
  try {
    await deleteVault({ vaultId: setup.vaultId, token: setup.token, ...(host.base !== undefined ? { base: host.base } : {}), ...(host.fetcher ? { fetcher: host.fetcher } : {}) });
  } catch (error) {
    return problemOf(error);
  }
  await stopSync();
  return null;
}

/** Deletes the older versions kept by the server; the latest state and this device's data stay as they are. */
export async function forgetOldVersions(host: SyncHost): Promise<SyncProblem | null> {
  const setup = await loadSync();
  if (!setup) return null;
  try {
    await pruneHistory({ vaultId: setup.vaultId, token: setup.token, ...(host.base !== undefined ? { base: host.base } : {}), ...(host.fetcher ? { fetcher: host.fetcher } : {}) });
    return null;
  } catch (error) {
    return problemOf(error);
  }
}

export async function listVersions(host: SyncHost): Promise<RevisionInfo[]> {
  const setup = await loadSync();
  if (!setup) return [];
  return (await history({ vaultId: setup.vaultId, token: setup.token, ...(host.base !== undefined ? { base: host.base } : {}), ...(host.fetcher ? { fetcher: host.fetcher } : {}) })).revisions;
}

/** Fetches and opens an earlier state without changing anything. */
export async function readVersion(host: SyncHost, rev: number): Promise<AppData> {
  const setup = await loadSync();
  if (!setup) throw new SyncError('unauthorized');
  const remote = await pullRevision({ vaultId: setup.vaultId, token: setup.token, ...(host.base !== undefined ? { base: host.base } : {}), ...(host.fetcher ? { fetcher: host.fetcher } : {}) }, rev);
  return readState(remote.bytes, setup);
}

/**
 * Brings an earlier state (from the server or from a copy kept on this device) back. This device's present
 * data is kept as a copy first; the restored state then travels to the other devices as an ordinary change.
 */
export async function restoreState(host: SyncHost, data: AppData): Promise<SyncResult> {
  const mine = host.read();
  await snapshot(mine);
  host.write(withLocal(data, mine));
  return status.state === 'off' ? { kind: 'off' } : syncNow(host);
}
