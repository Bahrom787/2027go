/**
 * Requests to the synchronisation server. The server lives at the app's own address (/api/sync), so no
 * other site is contacted. Nothing here runs unless the person has switched synchronisation on.
 * What is sent: the vault's id, the access token and sealed bytes. Never the passphrase or the key.
 */
export type SyncFailure = 'offline' | 'not-configured' | 'unauthorized' | 'too-many-attempts' | 'wrong-setup-code' | 'vault-exists' | 'no-room' | 'too-large' | 'changed' | 'server';
export class SyncError extends Error {
  constructor(public readonly kind: SyncFailure, public readonly rev?: number) {
    super(`sync-${kind}`);
  }
}

export interface SyncAccess {
  vaultId: string;
  token: string;
  /** Where the server is; empty for the app's own address. Tests pass another. */
  base?: string;
  fetcher?: typeof fetch;
}
export interface RemoteState {
  rev: number;
  bytes: Uint8Array;
  savedAt: number;
  device: string;
}
export interface RevisionInfo {
  rev: number;
  savedAt: number;
  device: string;
  size: number;
}

async function call(access: SyncAccess, method: string, path: string, init: { headers?: Record<string, string>; body?: Uint8Array } = {}): Promise<Response> {
  let response: Response;
  try {
    response = await (access.fetcher ?? fetch)(`${access.base ?? ''}/api/sync${path}`, {
      method,
      headers: { 'X-Vault': access.vaultId, Authorization: `Bearer ${access.token}`, ...init.headers },
      ...(init.body ? { body: init.body as BodyInit } : {}),
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    });
  } catch {
    throw new SyncError('offline');
  }
  if (response.ok || response.status === 304) return response;
  const rev = Number(response.headers.get('X-Rev') ?? Number.NaN);
  const code = response.headers.get('Content-Type')?.includes('json') ? ((await response.json().catch(() => ({}))) as { error?: string }).error : undefined;
  const known: SyncFailure[] = ['not-configured', 'unauthorized', 'too-many-attempts', 'wrong-setup-code', 'vault-exists', 'no-room', 'too-large', 'changed'];
  // A host without the server (a plain static host, a local preview) answers 404 or 405 with a page, not with the server's JSON.
  if (code === undefined && (response.status === 404 || response.status === 405)) throw new SyncError('not-configured');
  // A proxy in front of a server that is switched off (Tailscale Serve in front of the home server while the computer
  // sleeps) answers 502–504 without the server's JSON: for the person that is "no connection", and the changes wait.
  if (code === undefined && response.status >= 502 && response.status <= 504) throw new SyncError('offline');
  throw new SyncError(known.find((k) => k === code) ?? 'server', Number.isFinite(rev) ? rev : undefined);
}

/** Whether a synchronisation server answers at this address and is set up. Sends nothing about the person. */
export async function serverReady(access: Pick<SyncAccess, 'base' | 'fetcher'>): Promise<boolean> {
  try {
    const response = await (access.fetcher ?? fetch)(`${access.base ?? ''}/api/sync/health`, { credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' });
    const body = (await response.json().catch(() => null)) as { service?: string; ready?: boolean } | null;
    return response.ok && body?.service === '2027-sync' && body.ready === true;
  } catch {
    throw new SyncError('offline');
  }
}

export async function createVault(access: SyncAccess, setupCode: string): Promise<void> {
  await call(access, 'POST', '/vault', { headers: { 'X-Setup-Code': setupCode } });
}

/** The latest state, or null when the server has nothing newer than `known` (or nothing at all, with rev 0). */
export async function pull(access: SyncAccess, known: number): Promise<RemoteState | { rev: number; bytes: null }> {
  const response = await call(access, 'GET', '/state', known > 0 ? { headers: { 'If-None-Match': `"${known}"` } } : {});
  const rev = Number(response.headers.get('X-Rev') ?? 0);
  if (response.status === 304 || response.status === 204) return { rev, bytes: null };
  return { rev, bytes: new Uint8Array(await response.arrayBuffer()), savedAt: Number(response.headers.get('X-Saved-At') ?? 0), device: response.headers.get('X-Device') ?? '' };
}

export async function pullRevision(access: SyncAccess, rev: number): Promise<RemoteState> {
  const response = await call(access, 'GET', `/state?rev=${rev}`);
  return { rev, bytes: new Uint8Array(await response.arrayBuffer()), savedAt: Number(response.headers.get('X-Saved-At') ?? 0), device: response.headers.get('X-Device') ?? '' };
}

/** Stores a new state on top of revision `expected`. Throws `changed` (with the server's revision) when another device was first. */
export async function push(access: SyncAccess, expected: number, bytes: Uint8Array, changeId: string, device: string): Promise<number> {
  const send = () => call(access, 'PUT', '/state', { headers: { 'If-Match': `"${expected}"`, 'X-Change-Id': changeId, 'X-Device': device, 'Content-Type': 'application/octet-stream' }, body: bytes });
  let response: Response;
  try {
    response = await send();
  } catch (error) {
    // The answer may have been lost after the server stored the state. The same upload is sent once more:
    // the server recognises it by its id and does not store it twice.
    if (!(error instanceof SyncError) || error.kind !== 'offline') throw error;
    response = await send();
  }
  return ((await response.json()) as { rev: number }).rev;
}

export async function history(access: SyncAccess): Promise<{ head: number; revisions: RevisionInfo[] }> {
  return (await (await call(access, 'GET', '/history')).json()) as { head: number; revisions: RevisionInfo[] };
}

/** Deletes every version on the server except the latest one. */
export async function pruneHistory(access: SyncAccess): Promise<number> {
  return ((await (await call(access, 'DELETE', '/history')).json()) as { deleted: number }).deleted;
}

export async function deleteVault(access: SyncAccess): Promise<void> {
  await call(access, 'DELETE', '/vault');
}
