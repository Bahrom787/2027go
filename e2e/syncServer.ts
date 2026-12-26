import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, normalize } from 'node:path';
import { handleSync, type SyncEnv } from '../server/sync';
import { memoryDb } from '../server/testing/sqlite';

/**
 * The built app together with the synchronisation server at one address, the way Cloudflare serves them:
 * static files from `dist`, and /api/sync answered by the very code that is deployed, over SQLite.
 */
export async function serveWithSync(options: { configured?: boolean; setupCode?: string } = {}): Promise<{ url: string; db: ReturnType<typeof memoryDb> | null; calls: string[]; close: () => Promise<void> }> {
  // SYNC_E2E_URL points the scenarios at a server that is already running, e.g. Cloudflare's own local runtime
  // (`wrangler pages dev dist --d1 DB --binding SYNC_SETUP_CODE=setup-code-for-tests`), to check the real thing.
  if (process.env.SYNC_E2E_URL && options.configured !== false) return { url: process.env.SYNC_E2E_URL, db: null, calls: [], close: async () => undefined };
  const root = join(process.cwd(), 'dist');
  const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };
  const db = memoryDb();
  const env: SyncEnv = options.configured === false ? {} : { DB: db, SYNC_SETUP_CODE: options.setupCode ?? 'setup-code-for-tests' };
  const calls: string[] = [];
  const server = createServer((request, response) => {
    const path = normalize(decodeURIComponent((request.url ?? '/').split('?')[0] ?? '/')).replace(/^(\.\.[/\\])+/, '');
    if (path.startsWith('/api/')) {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        calls.push(`${request.method} ${path}`);
        const headers = new Headers();
        for (const [name, value] of Object.entries(request.headers)) if (typeof value === 'string') headers.set(name, value);
        const body = Buffer.concat(chunks);
        void handleSync(new Request(`http://${request.headers.host}${request.url}`, { method: request.method ?? 'GET', headers, ...(body.length > 0 ? { body: new Uint8Array(body) } : {}) }), env).then(async (answer) => {
          response.writeHead(answer.status, Object.fromEntries(answer.headers));
          response.end(Buffer.from(await answer.arrayBuffer()));
        });
      });
      return;
    }
    try {
      const file = path === '/' ? '/index.html' : path;
      response.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
      response.end(readFileSync(join(root, file)));
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://localhost:${(server.address() as AddressInfo).port}/`, db, calls, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}
