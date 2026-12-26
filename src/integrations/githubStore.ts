import { local } from '../storage/db';
import type { GhRepo, GhSnapshot } from './github';

/**
 * What the GitHub integration keeps on this device: the access token and the last answers.
 * None of it is part of the data, so none of it travels in a backup file.
 */
const TOKEN = 'github-token';
const CACHE = 'github-cache';
const REPOS = 'github-repos';
/** How many repositories the cache keeps; the oldest answers are dropped first. */
const CACHE_LIMIT = 30;

export const loadToken = async () => (await local.get<string>(TOKEN)) ?? '';
export const saveToken = (token: string) => local.set(TOKEN, token);
export const clearToken = () => local.remove(TOKEN);

type Cache = Record<string, GhSnapshot>;
const readCache = async (): Promise<Cache> => (await local.get<Cache>(CACHE)) ?? {};

export const loadSnapshot = async (repo: string): Promise<GhSnapshot | null> => (await readCache())[repo.toLowerCase()] ?? null;
export const loadSnapshots = readCache;

export async function saveSnapshot(repo: string, snapshot: GhSnapshot): Promise<void> {
  const cache = { ...(await readCache()), [repo.toLowerCase()]: snapshot };
  const kept = Object.entries(cache).sort((a, b) => b[1].fetchedAt.localeCompare(a[1].fetchedAt)).slice(0, CACHE_LIMIT);
  await local.set(CACHE, Object.fromEntries(kept));
}

export const loadRepos = async () => (await local.get<{ repos: GhRepo[]; fetchedAt: string }>(REPOS)) ?? null;
export const saveRepos = (repos: GhRepo[], fetchedAt: string) => local.set(REPOS, { repos, fetchedAt });

/** Forgets everything GitHub-related on this device: the token and the cached answers. */
export async function clearGithub(): Promise<void> {
  await Promise.all([local.remove(TOKEN), local.remove(CACHE), local.remove(REPOS)]);
}
