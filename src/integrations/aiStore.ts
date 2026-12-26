import { local } from '../storage/db';

/**
 * API keys of the assistant's providers. They stay on this device, apart from the data: they are never
 * part of a backup file, of the repository or of the build. The browser gives a site no protected storage,
 * so a key is kept as it is; the interface says so where the key is entered.
 */
const KEYS = 'ai-keys';

export async function loadKeys(): Promise<Record<string, string>> {
  const stored = await local.get<Record<string, unknown>>(KEYS);
  const keys: Record<string, string> = {};
  if (stored && typeof stored === 'object') for (const [id, key] of Object.entries(stored)) if (typeof key === 'string' && key) keys[id] = key;
  return keys;
}

export async function saveKey(providerId: string, key: string): Promise<boolean> {
  const keys = await loadKeys();
  if (key) keys[providerId] = key;
  else delete keys[providerId];
  return local.set(KEYS, keys);
}

export const clearKeys = () => local.remove(KEYS);
