/**
 * GitHub, read only. This is the one place in the app that reaches the network, and it does so
 * only when the person has switched the integration on and asked for a refresh. It sends GET requests
 * to api.github.com and nothing else: no data of the app ever leaves the device.
 */

const API = 'https://api.github.com';
/** Pages of GitHub the app links to. Any other address in an answer is dropped. */
const SITE = 'https://github.com/';

export interface GhRepo {
  fullName: string;
  description: string;
  url: string;
  private: boolean;
  defaultBranch: string;
  stars: number;
  forks: number;
  openIssues: number;
  pushedAt: string;
  language: string;
  topics: string[];
  homepage: string;
  license: string;
  archived: boolean;
}
export interface GhBranch { name: string; protected: boolean; sha: string }
export interface GhCommit { sha: string; message: string; author: string; date: string; url: string }
export interface GhPull { number: number; title: string; state: 'open' | 'closed' | 'merged'; draft: boolean; author: string; updatedAt: string; url: string; head: string; base: string }
export interface GhIssue { number: number; title: string; author: string; createdAt: string; comments: number; labels: string[]; url: string }
export interface GhRun { id: number; name: string; title: string; status: string; conclusion: string; branch: string; event: string; createdAt: string; url: string }
export interface GhRelease { tag: string; name: string; publishedAt: string; prerelease: boolean; url: string }

export interface GhSnapshot {
  repo: GhRepo;
  branches: GhBranch[];
  commits: GhCommit[];
  pulls: GhPull[];
  issues: GhIssue[];
  runs: GhRun[];
  releases: GhRelease[];
  /** When the answers were received. */
  fetchedAt: string;
}

export interface GhLimit { remaining: number; limit: number; resetAt: string }

export type GhErrorKind = 'off' | 'auth' | 'limit' | 'missing' | 'network' | 'answer';
export class GhError extends Error {
  constructor(public kind: GhErrorKind, public status = 0) {
    super(`github-${kind}`);
  }
}

export interface GhAccess {
  /** The integration must be on: with it off no request is made. */
  enabled: boolean;
  /** A read-only token; empty for public repositories only. */
  token: string;
  /** Replaces `fetch` in tests. */
  fetcher?: typeof fetch;
}

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, max = 300) => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const page = (v: unknown) => (typeof v === 'string' && v.startsWith(SITE) ? v.slice(0, 300) : '');
const items = (v: unknown): Rec[] => (Array.isArray(v) ? v.filter(isRec) : []);
const login = (v: unknown) => (isRec(v) ? text(v.login, 60) : '');

let lastLimit: GhLimit | null = null;
/** How many requests GitHub still allows this hour, as its last answer said. */
export const githubLimit = () => lastLimit;

async function get(path: string, access: GhAccess): Promise<unknown> {
  if (!access.enabled) throw new GhError('off');
  const headers: Record<string, string> = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
  if (access.token) headers.Authorization = `Bearer ${access.token}`;
  let response: Response;
  try {
    // GET only; no cookies and no referrer go with the request.
    response = await (access.fetcher ?? fetch)(`${API}${path}`, { method: 'GET', headers, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' });
  } catch {
    throw new GhError('network');
  }
  const remaining = Number(response.headers.get('x-ratelimit-remaining'));
  const limit = Number(response.headers.get('x-ratelimit-limit'));
  const reset = Number(response.headers.get('x-ratelimit-reset'));
  if (Number.isFinite(remaining) && Number.isFinite(limit) && limit > 0) lastLimit = { remaining, limit, resetAt: Number.isFinite(reset) && reset > 0 ? new Date(reset * 1000).toISOString() : '' };
  if (response.status === 401) throw new GhError('auth', 401);
  if (response.status === 403 || response.status === 429) throw new GhError(lastLimit?.remaining === 0 ? 'limit' : 'auth', response.status);
  if (response.status === 404) throw new GhError('missing', 404);
  if (!response.ok) throw new GhError('answer', response.status);
  try {
    return await response.json();
  } catch {
    throw new GhError('answer', response.status);
  }
}

function repoFrom(raw: unknown): GhRepo {
  if (!isRec(raw) || !text(raw.full_name)) throw new GhError('answer');
  return {
    fullName: text(raw.full_name, 140), description: text(raw.description, 400), url: page(raw.html_url), private: raw.private === true,
    defaultBranch: text(raw.default_branch, 100), stars: num(raw.stargazers_count), forks: num(raw.forks_count), openIssues: num(raw.open_issues_count),
    pushedAt: text(raw.pushed_at, 30), language: text(raw.language, 40), topics: Array.isArray(raw.topics) ? raw.topics.filter((x): x is string => typeof x === 'string').slice(0, 20).map((x) => x.slice(0, 50)) : [],
    homepage: text(raw.homepage, 200), license: isRec(raw.license) ? text(raw.license.spdx_id, 40) : '', archived: raw.archived === true,
  };
}

/** Repositories of a user, most recently pushed first. With a token, the token owner's own repositories, private ones included. */
export async function listRepos(user: string, access: GhAccess): Promise<GhRepo[]> {
  const path = access.token ? '/user/repos?per_page=100&sort=pushed&affiliation=owner' : `/users/${encodeURIComponent(user)}/repos?per_page=100&sort=pushed`;
  return items(await get(path, access)).map(repoFrom);
}

/** Everything the project page shows about a repository, read in seven requests. */
export async function repoSnapshot(repo: string, access: GhAccess, now: Date = new Date()): Promise<GhSnapshot> {
  const base = `/repos/${repo.split('/').map(encodeURIComponent).join('/')}`;
  // The repository itself must answer; the lists are optional: an empty repository or one without Actions has none.
  const optional = (path: string) => get(path, access).catch((error: unknown) => (error instanceof GhError && (error.kind === 'missing' || error.kind === 'answer') ? [] : Promise.reject(error)));
  const [info, branches, commits, pulls, issues, runs, releases] = await Promise.all([
    get(base, access), optional(`${base}/branches?per_page=30`), optional(`${base}/commits?per_page=20`), optional(`${base}/pulls?state=all&per_page=20&sort=updated&direction=desc`),
    optional(`${base}/issues?state=open&per_page=30`), optional(`${base}/actions/runs?per_page=10`), optional(`${base}/releases?per_page=10`),
  ]);
  return {
    repo: repoFrom(info),
    branches: items(branches).map((b) => ({ name: text(b.name, 120), protected: b.protected === true, sha: isRec(b.commit) ? text(b.commit.sha, 40) : '' })),
    // Only the name of the author is kept: the e-mail address GitHub sends is never read.
    commits: items(commits).map((c) => {
      const commit = isRec(c.commit) ? c.commit : {};
      const author = isRec(commit.author) ? commit.author : {};
      return { sha: text(c.sha, 40), message: text(commit.message, 300).split('\n')[0]!, author: text(author.name, 80), date: text(author.date, 30), url: page(c.html_url) };
    }),
    pulls: items(pulls).map((p) => ({
      number: num(p.number), title: text(p.title), state: p.merged_at ? 'merged' as const : p.state === 'open' ? 'open' as const : 'closed' as const, draft: p.draft === true,
      author: login(p.user), updatedAt: text(p.updated_at, 30), url: page(p.html_url), head: isRec(p.head) ? text(p.head.ref, 120) : '', base: isRec(p.base) ? text(p.base.ref, 120) : '',
    })),
    // The issues list of GitHub includes pull requests; those are shown in their own list.
    issues: items(issues).filter((i) => !('pull_request' in i)).map((i) => ({ number: num(i.number), title: text(i.title), author: login(i.user), createdAt: text(i.created_at, 30), comments: num(i.comments), labels: items(i.labels).map((l) => text(l.name, 50)).filter(Boolean).slice(0, 8), url: page(i.html_url) })),
    runs: items(isRec(runs) ? runs.workflow_runs : []).map((r) => ({ id: num(r.id), name: text(r.name, 120), title: text(r.display_title, 200), status: text(r.status, 30), conclusion: text(r.conclusion, 30), branch: text(r.head_branch, 120), event: text(r.event, 40), createdAt: text(r.created_at, 30), url: page(r.html_url) })),
    releases: items(releases).filter((r) => r.draft !== true).map((r) => ({ tag: text(r.tag_name, 80), name: text(r.name, 160), publishedAt: text(r.published_at, 30), prerelease: r.prerelease === true, url: page(r.html_url) })),
    fetchedAt: now.toISOString(),
  };
}

/** Checks a token without reading anything but the name it belongs to and what it may do. */
export async function checkToken(access: GhAccess): Promise<{ login: string }> {
  const me = await get('/user', access);
  if (!isRec(me) || !text(me.login)) throw new GhError('answer');
  return { login: text(me.login, 60) };
}
