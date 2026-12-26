/**
 * Password protection of a backup file, done by the browser's own cryptography (Web Crypto):
 * the key is derived from the password with PBKDF2-SHA-256 and the file is sealed with AES-256-GCM.
 * The password is never stored and never leaves the device. A forgotten password cannot be recovered.
 *
 * File layout: 8 bytes of mark, 4 bytes of iteration count, 16 bytes of salt, 12 bytes of nonce, sealed bytes.
 */
const MARK = new TextEncoder().encode('2027GO\u0001E');
const ITERATIONS = 600_000;
const HEAD = MARK.length + 4 + 16 + 12;

export const PASSWORD_MIN = 10;

export const canEncrypt = () => typeof crypto !== 'undefined' && typeof crypto.subtle !== 'undefined';

export const PBKDF2_ITERATIONS = ITERATIONS;
export const newSalt = () => crypto.getRandomValues(new Uint8Array(16));

/**
 * Makes the key once, for automatic copies: the browser keeps it in a form that can seal and open files
 * but cannot be read out, so the password itself does not have to be stored.
 */
export const deriveKey = (password: string, salt: Uint8Array, iterations: number = ITERATIONS) => keyFrom(password, salt, iterations);

/** Seals a file with a key made earlier by `deriveKey`. The result opens with the same password, like any protected copy. */
export async function encryptWithKey(file: Blob, key: CryptoKey, salt: Uint8Array, iterations: number): Promise<Blob> {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce as BufferSource }, key, await file.arrayBuffer());
  const count = new DataView(new ArrayBuffer(4));
  count.setUint32(0, iterations, false);
  return new Blob([MARK as BlobPart, count.buffer, salt as BlobPart, nonce as BlobPart, sealed], { type: 'application/octet-stream' });
}

async function keyFrom(password: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function isEncrypted(file: Blob): Promise<boolean> {
  if (file.size < HEAD) return false;
  const head = new Uint8Array(await file.slice(0, MARK.length).arrayBuffer());
  return MARK.every((byte, i) => head[i] === byte);
}

/** Seals the file with the password. `iterations` is lowered only by tests. */
export async function encryptFile(file: Blob, password: string, iterations = ITERATIONS): Promise<Blob> {
  const salt = newSalt();
  return encryptWithKey(file, await keyFrom(password, salt, iterations), salt, iterations);
}

/** Opens a file sealed with a key made earlier by `deriveKey`. Throws `wrong-password` when the key does not fit. */
export async function decryptWithKey(file: Blob, key: CryptoKey): Promise<Blob> {
  if (!(await isEncrypted(file))) throw new Error('not-encrypted');
  const head = new Uint8Array(await file.slice(0, HEAD).arrayBuffer());
  try {
    return new Blob([await crypto.subtle.decrypt({ name: 'AES-GCM', iv: head.slice(MARK.length + 20, HEAD) as BufferSource }, key, await file.slice(HEAD).arrayBuffer())]);
  } catch {
    throw new Error('wrong-password');
  }
}

/** Reads the salt and the number of rounds a sealed file was made with. */
export async function sealedParams(file: Blob): Promise<{ salt: Uint8Array; iterations: number }> {
  const head = new Uint8Array(await file.slice(0, HEAD).arrayBuffer());
  return { iterations: new DataView(head.buffer).getUint32(MARK.length, false), salt: head.slice(MARK.length + 4, MARK.length + 20) };
}

/** Opens a sealed file. Throws `wrong-password` when the password does not fit or the file was changed. */
export async function decryptFile(file: Blob, password: string): Promise<Blob> {
  if (!(await isEncrypted(file))) throw new Error('not-encrypted');
  const head = new Uint8Array(await file.slice(0, HEAD).arrayBuffer());
  const iterations = new DataView(head.buffer).getUint32(MARK.length, false);
  // A count far outside what this app writes would only be there to stall the browser.
  if (iterations < 1 || iterations > 5_000_000) throw new Error('wrong-password');
  const salt = head.slice(MARK.length + 4, MARK.length + 20);
  const nonce = head.slice(MARK.length + 20, HEAD);
  const key = await keyFrom(password, salt, iterations);
  try {
    return new Blob([await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce as BufferSource }, key, await file.slice(HEAD).arrayBuffer())]);
  } catch {
    throw new Error('wrong-password');
  }
}
