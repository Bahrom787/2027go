import { handleSync, type SyncEnv } from '../../../server/sync';

/** Cloudflare Pages Function: every request under /api/sync goes to the synchronisation server. */
export const onRequest = (context: { request: Request; env: SyncEnv }): Promise<Response> => handleSync(context.request, context.env);
