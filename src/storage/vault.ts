import { SEALED } from '../domain/vault';
import type { Vault } from '../domain/types';

/**
 * Encryption of private texts with a password (stage 10). The browser's own cryptography: PBKDF2-SHA-256 turns the
 * password into an AES-256-GCM key that cannot be read out; every text gets its own random nonce. The password and
 * the key are never stored or sent. A forgotten password cannot be recovered: the protected texts stay encrypted.
 */
export const VAULT_ITERATIONS = 600_000;
export const VAULT_PASSWORD_MIN = 10;
const CHECK = '2027go-vault-check';
const AAD = new TextEncoder().encode('2027go-vault-v1');

const toB64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromB64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function keyFor(password: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function sealText(key: CryptoKey, text: string): Promise<string> {
  if (!text) return text;
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: AAD }, key, new TextEncoder().encode(text)));
  const out = new Uint8Array(12 + sealed.length);
  out.set(nonce);
  out.set(sealed, 12);
  // Base64 of a large text is built in pieces, so a long diary entry does not overflow the call stack.
  let b64 = '';
  for (let i = 0; i < out.length; i += 0x8000) b64 += String.fromCharCode(...out.subarray(i, i + 0x8000));
  return SEALED + btoa(b64);
}

/** Opens an encrypted text; a plain text comes back as it is. Throws when the key does not fit or the text was changed. */
export async function openText(key: CryptoKey, text: string): Promise<string> {
  if (!text.startsWith(SEALED)) return text;
  const bytes = fromB64(text.slice(SEALED.length));
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: AAD }, key, bytes.subarray(12));
  return new TextDecoder().decode(plain);
}

/** A new protection: a random salt and a known text encrypted with the key, to recognise the right password later. */
export async function createVault(password: string, lockMinutes: number, iterations: number = VAULT_ITERATIONS): Promise<{ vault: Vault; key: CryptoKey }> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await keyFor(password, salt, iterations);
  return { key, vault: { salt: toB64(salt), iterations, check: await sealText(key, CHECK), lockMinutes } };
}

/** The key for a protection, or null when the password is wrong. */
export async function keyOf(vault: Vault, password: string): Promise<CryptoKey | null> {
  try {
    const key = await keyFor(password, fromB64(vault.salt), vault.iterations);
    return (await openText(key, vault.check)) === CHECK ? key : null;
  } catch {
    return null;
  }
}

// ——— The unlocked state of this device: the key lives in memory only and is forgotten on locking. ———

let key: CryptoKey | null = null;
let salt = '';
let lastActive = Date.now();
const plain = new Map<string, string>();
const listeners = new Set<() => void>();
let version = 0;
const notify = () => {
  version += 1;
  for (const listener of listeners) listener();
};
/** Changes whenever the key is taken or forgotten, or more texts are opened: screens redraw on it. */
export const vaultVersion = () => version;

export const subscribeVault = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
/** True when the key for this protection is in memory. A key of another protection (another salt) does not count. */
export const isUnlocked = (vault: Vault | null) => vault !== null && key !== null && salt === vault.salt;
export const currentKey = (vault: Vault | null) => (isUnlocked(vault) ? key : null);

export function rememberKey(vault: Vault, next: CryptoKey) {
  key = next;
  salt = vault.salt;
  lastActive = Date.now();
  plain.clear();
  notify();
}

export function lockVault() {
  if (!key) return;
  key = null;
  salt = '';
  plain.clear();
  notify();
}

export const markActive = () => {
  lastActive = Date.now();
};
/** Locks when the device has been left alone longer than the protection allows. */
export function lockIfIdle(vault: Vault | null, now: number = Date.now()) {
  if (key && vault && now - lastActive > vault.lockMinutes * 60_000) lockVault();
}

/** Opened texts are kept in memory while unlocked, so a list does not decrypt the same text twice. */
export const opened = (text: string) => plain.get(text);
export async function openAll(texts: string[]): Promise<void> {
  if (!key) return;
  const k = key;
  let changed = false;
  for (const text of texts) {
    if (plain.has(text)) continue;
    let open = '';
    try {
      open = await openText(k, text);
    } catch {
      // A text that does not open with this key (written under another password) shows as empty.
    }
    // Locked while opening: nothing opened under the old key stays in memory.
    if (key !== k) return;
    plain.set(text, open);
    changed = true;
  }
  if (changed) notify();
}
