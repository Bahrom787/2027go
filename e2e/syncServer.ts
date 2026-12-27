import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { LocalDb } from '../server/sqlite';
import { startLocalServer } from '../server/local';

/**
 * The built app together with the synchronisation server at one address: the home server itself
 * (server/local.ts), over a SQLite file in a fresh data folder. On Cloudflare the same /api/sync code runs over D1.
 */
export async function serveWithSync(options: { configured?: boolean; setupCode?: string } = {}): Promise<{ url: string; db: LocalDb | null; calls: string[]; close: () => Promise<void> }> {
  // SYNC_E2E_URL points the scenarios at a server that is already running, e.g. Cloudflare's own local runtime
  // (`wrangler pages dev dist --d1 DB --binding SYNC_SETUP_CODE=setup-code-for-tests`), to check the real thing.
  if (process.env.SYNC_E2E_URL && options.configured !== false) return { url: process.env.SYNC_E2E_URL, db: null, calls: [], close: async () => undefined };
  const dir = mkdtempSync(join(tmpdir(), '2027go-e2e-'));
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ setupCode: options.setupCode ?? 'setup-code-for-tests', controlToken: 'c'.repeat(43) }));
  const calls: string[] = [];
  const server = await startLocalServer({ root: join(process.cwd(), 'dist'), dir, port: 0, sync: options.configured !== false, observe: (call) => calls.push(call) });
  return { url: server.url, db: server.db, calls, close: server.close };
}
