import { describe, expect, it, vi } from 'vitest';
import { checkToken, GhError, githubLimit, listRepos, repoSnapshot } from './github';

type Answer = { status?: number; body: unknown; headers?: Record<string, string> };
/** Stands in for the network: answers by path and remembers what was asked. */
function fakeFetch(answers: Record<string, Answer>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init: init ?? {} });
    const path = url.replace('https://api.github.com', '').split('?')[0]!;
    const answer = answers[path];
    if (!answer) return new Response('{"message":"Not Found"}', { status: 404 });
    return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200, headers: { 'x-ratelimit-limit': '60', 'x-ratelimit-remaining': '53', 'x-ratelimit-reset': '1798790400', ...answer.headers } });
  }) as unknown as typeof fetch;
  return { fetcher, calls };
}

const REPO = '/repos/octo-dev/site';
const answers: Record<string, Answer> = {
  [REPO]: { body: { full_name: 'octo-dev/site', description: 'My site', html_url: 'https://github.com/octo-dev/site', private: false, default_branch: 'main', stargazers_count: 3, forks_count: 1, open_issues_count: 2, pushed_at: '2027-01-03T10:00:00Z', language: 'TypeScript', topics: ['portfolio'], homepage: '', license: { spdx_id: 'MIT' }, archived: false, owner: { login: 'octo-dev', email: 'secret@example.org' } } },
  [`${REPO}/branches`]: { body: [{ name: 'main', protected: true, commit: { sha: 'a'.repeat(40) } }] },
  [`${REPO}/commits`]: { body: [{ sha: 'b'.repeat(40), html_url: 'https://github.com/octo-dev/site/commit/bbb', commit: { message: 'Add header\n\nLong body', author: { name: 'Octo', email: 'secret@example.org', date: '2027-01-03T09:00:00Z' } } }] },
  [`${REPO}/pulls`]: { body: [{ number: 7, title: 'Header', state: 'closed', merged_at: '2027-01-03T09:30:00Z', draft: false, user: { login: 'octo-dev' }, updated_at: '2027-01-03T09:30:00Z', html_url: 'https://github.com/octo-dev/site/pull/7', head: { ref: 'header' }, base: { ref: 'main' } }, { number: 8, title: 'Footer', state: 'open', merged_at: null, draft: true, user: { login: 'octo-dev' }, updated_at: '2027-01-04T09:30:00Z', html_url: 'javascript:alert(1)', head: { ref: 'footer' }, base: { ref: 'main' } }] },
  [`${REPO}/issues`]: { body: [{ number: 5, title: 'Bug', user: { login: 'someone' }, created_at: '2027-01-02T00:00:00Z', comments: 2, labels: [{ name: 'bug' }], html_url: 'https://github.com/octo-dev/site/issues/5' }, { number: 8, title: 'Footer', pull_request: {}, html_url: 'https://github.com/octo-dev/site/pull/8' }] },
  [`${REPO}/actions/runs`]: { body: { total_count: 2, workflow_runs: [{ id: 1, name: 'CI', display_title: 'Add header', status: 'completed', conclusion: 'success', head_branch: 'main', event: 'push', created_at: '2027-01-03T09:01:00Z', html_url: 'https://github.com/octo-dev/site/actions/runs/1' }, { id: 2, name: 'CI', display_title: 'Footer', status: 'in_progress', conclusion: null, head_branch: 'footer', event: 'pull_request', created_at: '2027-01-04T09:31:00Z', html_url: 'https://github.com/octo-dev/site/actions/runs/2' }] } },
  [`${REPO}/releases`]: { body: [{ tag_name: 'v0.1.0', name: 'First', published_at: '2027-01-03T12:00:00Z', prerelease: false, draft: false, html_url: 'https://github.com/octo-dev/site/releases/tag/v0.1.0' }, { tag_name: 'v0.2.0', draft: true }] },
};

describe('GitHub, read only', () => {
  it('makes no request at all while the integration is off', async () => {
    const { fetcher, calls } = fakeFetch(answers);
    await expect(repoSnapshot('octo-dev/site', { enabled: false, token: '', fetcher })).rejects.toMatchObject({ kind: 'off' });
    await expect(listRepos('octo-dev', { enabled: false, token: 'x'.repeat(40), fetcher })).rejects.toBeInstanceOf(GhError);
    expect(calls).toEqual([]);
  });

  it('reads a repository in seven GET requests to api.github.com and nothing else', async () => {
    const { fetcher, calls } = fakeFetch(answers);
    const snapshot = await repoSnapshot('octo-dev/site', { enabled: true, token: '', fetcher }, new Date('2027-01-04T05:00:00Z'));
    expect(calls).toHaveLength(7);
    expect(calls.every((c) => c.url.startsWith('https://api.github.com/repos/octo-dev/site') && c.init.method === 'GET' && c.init.body === undefined && c.init.credentials === 'omit')).toBe(true);
    expect(calls.every((c) => !('Authorization' in (c.init.headers as Record<string, string>)))).toBe(true);
    expect(snapshot.repo).toMatchObject({ fullName: 'octo-dev/site', defaultBranch: 'main', stars: 3, license: 'MIT', topics: ['portfolio'], private: false });
    expect(snapshot.branches).toEqual([{ name: 'main', protected: true, sha: 'a'.repeat(40) }]);
    expect(snapshot.commits).toEqual([{ sha: 'b'.repeat(40), message: 'Add header', author: 'Octo', date: '2027-01-03T09:00:00Z', url: 'https://github.com/octo-dev/site/commit/bbb' }]);
    expect(snapshot.pulls.map((p) => [p.number, p.state, p.draft])).toEqual([[7, 'merged', false], [8, 'open', true]]);
    // Pull requests are not repeated among the issues.
    expect(snapshot.issues.map((i) => i.number)).toEqual([5]);
    expect(snapshot.runs.map((r) => [r.status, r.conclusion])).toEqual([['completed', 'success'], ['in_progress', '']]);
    // Drafts of releases are left out.
    expect(snapshot.releases.map((r) => r.tag)).toEqual(['v0.1.0']);
    expect(snapshot.fetchedAt).toBe('2027-01-04T05:00:00.000Z');
    expect(githubLimit()).toMatchObject({ remaining: 53, limit: 60 });
  });

  it('keeps no e-mail address and no address that is not a page of GitHub', async () => {
    const { fetcher } = fakeFetch(answers);
    const snapshot = await repoSnapshot('octo-dev/site', { enabled: true, token: '', fetcher });
    expect(JSON.stringify(snapshot)).not.toContain('secret@example.org');
    expect(JSON.stringify(snapshot)).not.toContain('javascript:');
    expect(snapshot.pulls[1]!.url).toBe('');
  });

  it('sends the token only as a header, and lists the owner\'s repositories with it', async () => {
    const { fetcher, calls } = fakeFetch({ '/user/repos': { body: [answers[REPO]!.body] }, '/users/octo-dev/repos': { body: [answers[REPO]!.body] }, '/user': { body: { login: 'octo-dev' } } });
    const token = 'T'.repeat(40);
    expect((await listRepos('octo-dev', { enabled: true, token, fetcher })).map((r) => r.fullName)).toEqual(['octo-dev/site']);
    expect(calls[0]!.url).toContain('/user/repos?');
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe(`Bearer ${token}`);
    expect(calls[0]!.url).not.toContain(token);
    await listRepos('octo-dev', { enabled: true, token: '', fetcher });
    expect(calls[1]!.url).toContain('/users/octo-dev/repos?');
    expect(await checkToken({ enabled: true, token, fetcher })).toEqual({ login: 'octo-dev' });
  });

  it('explains what went wrong: a bad token, the hourly limit, a missing repository, no network, an odd answer', async () => {
    const kind = async (work: Promise<unknown>) => work.then(() => 'ok', (error: GhError) => error.kind);
    const on = (fetcher: typeof fetch) => ({ enabled: true, token: '', fetcher });
    expect(await kind(repoSnapshot('octo-dev/site', on(fakeFetch({ [REPO]: { status: 401, body: {} } }).fetcher)))).toBe('auth');
    expect(await kind(repoSnapshot('octo-dev/site', on(fakeFetch({ [REPO]: { status: 403, body: {}, headers: { 'x-ratelimit-remaining': '0' } } }).fetcher)))).toBe('limit');
    expect(await kind(repoSnapshot('octo-dev/gone', on(fakeFetch({}).fetcher)))).toBe('missing');
    expect(await kind(repoSnapshot('octo-dev/site', on((async () => { throw new TypeError('offline'); }) as unknown as typeof fetch)))).toBe('network');
    expect(await kind(repoSnapshot('octo-dev/site', on(fakeFetch({ [REPO]: { body: { nothing: true } } }).fetcher)))).toBe('answer');
    // A repository without Actions or releases still loads: the missing lists are simply empty.
    const bare = await repoSnapshot('octo-dev/site', on(fakeFetch({ [REPO]: answers[REPO]! }).fetcher));
    expect([bare.runs, bare.releases, bare.commits]).toEqual([[], [], []]);
  });
});
