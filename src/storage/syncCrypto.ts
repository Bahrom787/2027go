/**
 * Cryptography of synchronisation, all of it the browser's own (Web Crypto):
 *
 *   passphrase ──PBKDF2-SHA-256, 600 000 rounds, salt bound to the vault──▶ master secret
 *   master ──HKDF "enc"──▶ AES-256-GCM key (kept in a form that cannot be read out)
 *   master ──HKDF "auth"─▶ access token (the server keeps only its SHA-256)
 *
 * The server therefore never receives the passphrase or the encryption key, and what it does receive
 * (the token) cannot be turned into the key. Data is compressed, then sealed with a fresh nonce; the vault's
 * id is authenticated together with the data, so a state of one vault cannot be passed off as another's.
 */
const MARK = new TextEncoder().encode('2027SY\u0001');
export const SYNC_ITERATIONS = 600_000;
export const PASSPHRASE_MIN = 12;

const utf8 = (text: string) => new TextEncoder().encode(text);
const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export const newVaultId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
/** The vault's id the way a person reads and types it: eight groups of four. */
export const showVaultId = (id: string) => (id.match(/.{4}/g) ?? []).join('-');
export const readVaultId = (text: string) => {
  const id = text.toLowerCase().replace(/[^0-9a-f]/g, '');
  return id.length === 32 ? id : null;
};

export interface SyncKeys {
  key: CryptoKey;
  token: string;
}

export async function deriveSyncKeys(passphrase: string, vaultId: string, iterations: number = SYNC_ITERATIONS): Promise<SyncKeys> {
  const material = await crypto.subtle.importKey('raw', utf8(passphrase.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const master = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: utf8(`2027go-sync-v1:${vaultId}`), iterations }, material, 256);
  const root = await crypto.subtle.importKey('raw', master, 'HKDF', false, ['deriveKey', 'deriveBits']);
  const params = (info: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: utf8(`2027go-sync-v1:${info}`) });
  const key = await crypto.subtle.deriveKey(params('enc'), root, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const token = base64url(new Uint8Array(await crypto.subtle.deriveBits(params('auth'), root, 256)));
  return { key, token };
}

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  void writer.write(bytes as BufferSource).then(() => writer.close()).catch(() => undefined);
  return new Uint8Array(await new Response(stream.readable).arrayBuffer());
}

/** Compresses and seals a text. */
export async function seal(text: string, key: CryptoKey, vaultId: string): Promise<Uint8Array> {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const packed = await pipe(utf8(text), new CompressionStream('gzip'));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: utf8(vaultId) }, key, packed as BufferSource));
  const out = new Uint8Array(MARK.length + nonce.length + sealed.length);
  out.set(MARK);
  out.set(nonce, MARK.length);
  out.set(sealed, MARK.length + nonce.length);
  return out;
}

/** Opens a sealed state. Throws `wrong-key` when the passphrase does not fit, the vault is another one, or the bytes were changed. */
export async function open(bytes: Uint8Array, key: CryptoKey, vaultId: string): Promise<string> {
  if (bytes.length < MARK.length + 12 + 16 || !MARK.every((b, i) => bytes[i] === b)) throw new Error('wrong-key');
  const nonce = bytes.slice(MARK.length, MARK.length + 12);
  try {
    const packed = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce, additionalData: utf8(vaultId) }, key, bytes.slice(MARK.length + 12) as BufferSource));
    return new TextDecoder().decode(await pipe(packed, new DecompressionStream('gzip')));
  } catch {
    throw new Error('wrong-key');
  }
}
