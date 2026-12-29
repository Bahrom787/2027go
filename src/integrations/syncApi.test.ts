import { describe, expect, it } from 'vitest';
import { pull, SyncError } from './syncApi';

const access = (status: number, body: string, type = 'text/html') => ({
  base: 'https://pc.tail1.ts.net',
  vaultId: 'a'.repeat(32),
  token: 't'.repeat(43),
  fetcher: (async () => new Response(body, { status, headers: { 'Content-Type': type } })) as typeof fetch,
});
const failure = async (status: number, body: string, type?: string) => {
  const error = await pull(access(status, body, type), 0).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(SyncError);
  return (error as SyncError).kind;
};

describe('answers of a host in front of the server', () => {
  it('a proxy whose server is switched off means "no connection", and the changes wait', async () => {
    for (const status of [502, 503, 504]) expect(await failure(status, 'Bad Gateway')).toBe('offline');
  });

  it("the server's own answers keep their meaning", async () => {
    expect(await failure(503, JSON.stringify({ error: 'not-configured' }), 'application/json')).toBe('not-configured');
    expect(await failure(500, 'oops')).toBe('server');
    expect(await failure(404, 'no such page')).toBe('not-configured');
  });
});
