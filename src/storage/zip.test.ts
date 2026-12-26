// @vitest-environment node
import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { decryptFile, encryptFile, isEncrypted } from './crypto';
import { crc32, entryText, readEntry, readZip, writeZip } from './zip';

const text = (value: string) => new Blob([value]);

/** A hand-made archive with one deflated entry, the way real EPUB files are packed. */
function deflatedZip(name: string, content: string, claimSize?: number): Blob {
  const raw = new TextEncoder().encode(content);
  const packed = deflateRawSync(raw);
  const nameBytes = new TextEncoder().encode(name);
  const head = (signature: number, length: number) => {
    const v = new DataView(new ArrayBuffer(length));
    v.setUint32(0, signature, true);
    return v;
  };
  const local = head(0x04034b50, 30);
  local.setUint16(8, 8, true);
  local.setUint32(18, packed.length, true);
  local.setUint32(22, claimSize ?? raw.length, true);
  local.setUint16(26, nameBytes.length, true);
  const central = head(0x02014b50, 46);
  central.setUint16(10, 8, true);
  central.setUint32(20, packed.length, true);
  central.setUint32(24, claimSize ?? raw.length, true);
  central.setUint16(28, nameBytes.length, true);
  const end = head(0x06054b50, 22);
  end.setUint16(8, 1, true);
  end.setUint16(10, 1, true);
  end.setUint32(12, 46 + nameBytes.length, true);
  end.setUint32(16, 30 + nameBytes.length + packed.length, true);
  return new Blob([local.buffer, nameBytes, packed, central.buffer, nameBytes, end.buffer]);
}

describe('zip', () => {
  it('computes the standard checksum', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('writes an archive that it reads back, with names in any script', async () => {
    const zip = await writeZip([{ name: 'data.json', data: text('{"a":1}') }, { name: 'files/книга.txt', data: text('Привет') }, { name: 'empty', data: text('') }]);
    const entries = await readZip(zip);
    expect(entries.map((e) => e.name)).toEqual(['data.json', 'files/книга.txt', 'empty']);
    expect(await entryText(zip, entries[0]!)).toBe('{"a":1}');
    expect(await entryText(zip, entries[1]!)).toBe('Привет');
    expect((await readEntry(zip, entries[2]!)).length).toBe(0);
  });

  it('reads a deflated entry', async () => {
    const zip = deflatedZip('chapter.xhtml', '<p>Hello</p>'.repeat(200));
    const [entry] = await readZip(zip);
    expect(entry!.method).toBe(8);
    expect(await entryText(zip, entry!)).toBe('<p>Hello</p>'.repeat(200));
  });

  it('refuses an entry that unpacks to more than it declares', async () => {
    const zip = deflatedZip('bomb', 'A'.repeat(100_000), 10);
    const [entry] = await readZip(zip);
    await expect(readEntry(zip, entry!)).rejects.toThrow('unsupported-zip');
  });

  it('refuses what is not an archive', async () => {
    await expect(readZip(text('just text, long enough to hold a header of a zip file'))).rejects.toThrow('not-a-zip');
    await expect(readZip(text(''))).rejects.toThrow('not-a-zip');
  });
});

describe('password protection', () => {
  it('opens with the right password and with no other', async () => {
    const sealed = await encryptFile(text('личные записи'), 'correct horse battery', 1000);
    expect(await isEncrypted(sealed)).toBe(true);
    expect(await isEncrypted(text('личные записи, открытый файл без защиты паролем'))).toBe(false);
    // The sealed file shows nothing of the content.
    expect(new TextDecoder().decode(await sealed.arrayBuffer())).not.toContain('личные');
    expect(await (await decryptFile(sealed, 'correct horse battery')).text()).toBe('личные записи');
    await expect(decryptFile(sealed, 'wrong password!')).rejects.toThrow('wrong-password');
  });

  it('notices a changed file', async () => {
    const sealed = new Uint8Array(await (await encryptFile(text('a'.repeat(100)), 'correct horse battery', 1000)).arrayBuffer());
    sealed[sealed.length - 5] = (sealed[sealed.length - 5] as number) ^ 1;
    await expect(decryptFile(new Blob([sealed]), 'correct horse battery')).rejects.toThrow('wrong-password');
  });

  it('uses a fresh salt and nonce every time', async () => {
    const a = new Uint8Array(await (await encryptFile(text('same'), 'correct horse battery', 1000)).arrayBuffer());
    const b = new Uint8Array(await (await encryptFile(text('same'), 'correct horse battery', 1000)).arrayBuffer());
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(false);
  });
});
