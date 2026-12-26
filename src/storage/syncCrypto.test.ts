// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { deriveSyncKeys, newVaultId, open, PASSPHRASE_MIN, readVaultId, seal, showVaultId } from './syncCrypto';

// Fewer rounds than the app uses, so that the tests stay quick; the scheme is the same.
const ROUNDS = 1000;
const TEXT = JSON.stringify({ note: 'Личная запись', list: Array.from({ length: 50 }, (_, i) => `задача ${i}`) });

describe('encryption of synchronised records', () => {
  it('opens what it sealed, and never writes the same bytes twice', async () => {
    const vault = newVaultId();
    const { key } = await deriveSyncKeys('длинная парольная фраза', vault, ROUNDS);
    const first = await seal(TEXT, key, vault);
    const second = await seal(TEXT, key, vault);
    expect(await open(first, key, vault)).toBe(TEXT);
    expect(await open(second, key, vault)).toBe(TEXT);
    expect(Buffer.from(first).equals(Buffer.from(second))).toBe(false);
    expect(Buffer.from(first).toString('latin1')).not.toContain('note');
    expect(Buffer.from(first).toString('utf8')).not.toContain('Личная');
  });

  it('refuses bytes that were changed on the way, cut short, or are not a sealed state at all', async () => {
    const vault = newVaultId();
    const { key } = await deriveSyncKeys('длинная парольная фраза', vault, ROUNDS);
    const sealed = await seal(TEXT, key, vault);
    for (const at of [8, 20, sealed.length - 1]) {
      const changed = sealed.slice();
      changed[at] = changed[at]! ^ 1;
      await expect(open(changed, key, vault)).rejects.toThrow();
    }
    await expect(open(sealed.slice(0, sealed.length - 4), key, vault)).rejects.toThrow();
    await expect(open(new TextEncoder().encode(TEXT), key, vault)).rejects.toThrow();
    await expect(open(new Uint8Array(0), key, vault)).rejects.toThrow();
  });

  it('a state sealed for one vault does not open as another vault, nor with another passphrase', async () => {
    const vault = newVaultId();
    const other = newVaultId();
    const mine = await deriveSyncKeys('длинная парольная фраза', vault, ROUNDS);
    const sealed = await seal(TEXT, mine.key, vault);
    await expect(open(sealed, mine.key, other)).rejects.toThrow();
    const wrong = await deriveSyncKeys('другая парольная фраза', vault, ROUNDS);
    await expect(open(sealed, wrong.key, vault)).rejects.toThrow();
    expect(wrong.token).not.toBe(mine.token);
    // The same passphrase in another vault gives another key and another token.
    const elsewhere = await deriveSyncKeys('длинная парольная фраза', other, ROUNDS);
    expect(elsewhere.token).not.toBe(mine.token);
    await expect(open(sealed, elsewhere.key, vault)).rejects.toThrow();
  });

  it('the key cannot be taken out of the browser, and the token says nothing about the passphrase', async () => {
    const vault = newVaultId();
    const { key, token } = await deriveSyncKeys('длинная парольная фраза', vault, ROUNDS);
    expect(key.extractable).toBe(false);
    expect(key.algorithm).toMatchObject({ name: 'AES-GCM', length: 256 });
    await expect(crypto.subtle.exportKey('raw', key)).rejects.toThrow();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(PASSPHRASE_MIN).toBeGreaterThanOrEqual(12);
  });

  it('shows the vault code in groups and reads it back however it was typed', () => {
    const vault = newVaultId();
    expect(vault).toMatch(/^[0-9a-f]{32}$/);
    expect(showVaultId(vault)).toMatch(/^([0-9a-f]{4}-){7}[0-9a-f]{4}$/);
    expect(readVaultId(` ${showVaultId(vault).toUpperCase()} `)).toBe(vault);
    expect(readVaultId('не код')).toBeNull();
  });
});
