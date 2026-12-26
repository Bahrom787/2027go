/**
 * A small reader and writer of ZIP files, enough for two jobs: reading EPUB books the person adds
 * and packing a full backup (records together with files). Nothing is executed and nothing is fetched:
 * the reader only slices the file it was given.
 *
 * Reading supports stored and deflated entries; ZIP64, encryption and split archives are refused.
 * Writing stores entries without compression: PDF and EPUB files are compressed already.
 */

export interface ZipEntry {
  name: string;
  size: number;
  packed: number;
  method: number;
  offset: number;
}

/** Limits that keep a crafted archive from exhausting memory. */
export const ZIP_LIMITS = { entries: 20_000, entry: 600 * 1024 * 1024 } as const;

const u16 = (v: DataView, at: number) => v.getUint16(at, true);
const u32 = (v: DataView, at: number) => v.getUint32(at, true);
const view = async (blob: Blob) => new DataView(await blob.arrayBuffer());
const decoder = new TextDecoder('utf-8');

let table: Uint32Array | null = null;
function crcTable(): Uint32Array {
  if (table) return table;
  table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
}

/** CRC-32 of the bytes, continuing from an earlier value. */
export function crc32(bytes: Uint8Array, seed = 0): number {
  const t = crcTable();
  let c = ~seed >>> 0;
  for (let i = 0; i < bytes.length; i++) c = (t[(c ^ (bytes[i] as number)) & 0xff] as number) ^ (c >>> 8);
  return ~c >>> 0;
}

/** Reads the list of entries. Throws `not-a-zip` or `unsupported-zip`. */
export async function readZip(file: Blob): Promise<ZipEntry[]> {
  if (file.size < 22) throw new Error('not-a-zip');
  const tailSize = Math.min(file.size, 65_557);
  const tail = await view(file.slice(file.size - tailSize));
  let end = -1;
  for (let i = tailSize - 22; i >= 0; i--) {
    if (u32(tail, i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error('not-a-zip');
  const count = u16(tail, end + 10);
  const dirSize = u32(tail, end + 12);
  const dirOffset = u32(tail, end + 16);
  if (count === 0xffff || dirSize === 0xffffffff || dirOffset === 0xffffffff) throw new Error('unsupported-zip');
  if (count > ZIP_LIMITS.entries || dirOffset + dirSize > file.size) throw new Error('unsupported-zip');
  const dir = await view(file.slice(dirOffset, dirOffset + dirSize));
  const entries: ZipEntry[] = [];
  let at = 0;
  for (let i = 0; i < count; i++) {
    if (at + 46 > dir.byteLength || u32(dir, at) !== 0x02014b50) throw new Error('not-a-zip');
    const flags = u16(dir, at + 8);
    const method = u16(dir, at + 10);
    const packed = u32(dir, at + 20);
    const size = u32(dir, at + 24);
    const nameLength = u16(dir, at + 28);
    const extra = u16(dir, at + 30);
    const comment = u16(dir, at + 32);
    const offset = u32(dir, at + 42);
    const name = decoder.decode(new Uint8Array(dir.buffer, dir.byteOffset + at + 46, nameLength));
    if (flags & 1) throw new Error('unsupported-zip');
    if (size > ZIP_LIMITS.entry || packed > file.size) throw new Error('unsupported-zip');
    if (!name.endsWith('/')) entries.push({ name, size, packed, method, offset });
    at += 46 + nameLength + extra + comment;
  }
  return entries;
}

/** The bytes of one entry, unpacked. */
export async function readEntry(file: Blob, entry: ZipEntry): Promise<Uint8Array> {
  const head = await view(file.slice(entry.offset, entry.offset + 30));
  if (head.byteLength < 30 || u32(head, 0) !== 0x04034b50) throw new Error('not-a-zip');
  const start = entry.offset + 30 + u16(head, 26) + u16(head, 28);
  const packed = file.slice(start, start + entry.packed);
  if (entry.method === 0) return new Uint8Array(await packed.arrayBuffer());
  if (entry.method !== 8 || typeof DecompressionStream === 'undefined') throw new Error('unsupported-zip');
  const stream = packed.stream().pipeThrough(new DecompressionStream('deflate-raw') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    // An entry that unpacks to more than its header promised is not trusted.
    if (total > entry.size || total > ZIP_LIMITS.entry) {
      void reader.cancel();
      throw new Error('unsupported-zip');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let pos = 0;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  return out;
}

export const entryText = async (file: Blob, entry: ZipEntry) => decoder.decode(await readEntry(file, entry));

async function blobCrc(blob: Blob): Promise<number> {
  let crc = 0;
  const step = 4 * 1024 * 1024;
  for (let at = 0; at < blob.size; at += step) crc = crc32(new Uint8Array(await blob.slice(at, at + step).arrayBuffer()), crc);
  return crc;
}

/** Packs the files into one archive without compression. File contents are not copied into memory. */
export async function writeZip(items: { name: string; data: Blob }[]): Promise<Blob> {
  const encoder = new TextEncoder();
  const parts: BlobPart[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  for (const item of items) {
    const name = encoder.encode(item.name);
    const size = item.data.size;
    if (size >= 0xffffffff || offset >= 0xffffffff) throw new Error('too-large');
    const crc = await blobCrc(item.data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // names are UTF-8
    local.setUint32(14, crc, true);
    local.setUint32(18, size, true);
    local.setUint32(22, size, true);
    local.setUint16(26, name.length, true);
    parts.push(local.buffer, name as BlobPart, item.data);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    central.setUint16(6, 20, true);
    central.setUint16(8, 0x0800, true);
    central.setUint32(16, crc, true);
    central.setUint32(20, size, true);
    central.setUint32(24, size, true);
    central.setUint16(28, name.length, true);
    central.setUint32(42, offset, true);
    directory.push(new Uint8Array(central.buffer), name);
    offset += 30 + name.length + size;
  }
  const dirSize = directory.reduce((sum, part) => sum + part.length, 0);
  if (offset + dirSize >= 0xffffffff || items.length >= 0xffff) throw new Error('too-large');
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, items.length, true);
  end.setUint16(10, items.length, true);
  end.setUint32(12, dirSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...(directory as BlobPart[]), end.buffer], { type: 'application/zip' });
}
