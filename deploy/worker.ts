import { handleSync, type SyncEnv } from '../server/sync';

/**
 * The same app as a Cloudflare Worker with static assets, for accounts where a new project is created as
 * a Worker rather than as a Pages project: requests under /api/sync go to the synchronisation server,
 * everything else is the app's own files. See deploy/wrangler.workers.example.jsonc and docs/DEPLOYMENT.md.
 */
interface Env extends SyncEnv {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return new URL(request.url).pathname.startsWith('/api/sync') ? handleSync(request, env) : env.ASSETS.fetch(request);
  },
};
