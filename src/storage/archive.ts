import { VISION_IMAGE_MAX, visionImageId } from '../domain/tools';
import { KB_LIMITS, materialFileId, materialTextId } from '../domain/kb';
import type { AppData } from '../domain/types';
import { decryptFile, isEncrypted } from './crypto';
import { files } from './db';
import { sectionsFrom } from './materials';
import { exportData, importBackup } from './storage';
import { collectTexts } from './texts';
import { entryText, readEntry, readZip, writeZip, type ZipEntry } from './zip';

/**
 * A full backup: the records together with every file that lives beside them on the device —
 * files attached to tasks, books and documents of the library and the text read from them.
 * It is an ordinary ZIP archive, so it can be opened with any archiver:
 *
 *   backup.json   the same file as a backup of records alone
 *   files.json    the list of files: whose they are, their kind and size
 *   files/0001    the files themselves, in the order of the list
 */

const MARK = '2027go';
const ATTACHMENT_MAX = 5 * 1024 * 1024;
const TYPE = /^[\w.+-]{1,60}\/[\w.+-]{1,80}$/;

export interface BackupFile {
  id: string;
  type: string;
  size: number;
  read: () => Promise<Blob>;
}

export interface OpenedBackup {
  data: AppData;
  texts: Record<string, string>;
  /** Files the backup carries for this data. Empty for a backup of records alone. */
  files: BackupFile[];
  /** True for an archive with files, false for a backup of records alone. */
  full: boolean;
}

/** Every file the data points to: id and the largest size it may have. */
export function fileRefs(data: AppData): Map<string, number> {
  const refs = new Map<string, number>();
  for (const task of data.tasks) for (const a of task.attachments) refs.set(a.id, ATTACHMENT_MAX);
  for (const m of data.kb.materials) {
    if (m.kind === 'paper') continue;
    refs.set(materialTextId(m.id), KB_LIMITS.text * 4);
    if (m.size > 0) refs.set(materialFileId(m.id), KB_LIMITS.file);
  }
  for (const card of data.tools.vision) if (card.image) refs.set(visionImageId(card.id), VISION_IMAGE_MAX);
  return refs;
}

/** Packs the records and the files into one archive. `missing` counts files the data lists but the device no longer has. */
export async function buildFullBackup(data: AppData, now: Date = new Date()): Promise<{ blob: Blob; count: number; missing: number }> {
  const items: { name: string; data: Blob }[] = [];
  const list: { id: string; path: string; type: string; size: number }[] = [];
  let missing = 0;
  for (const id of fileRefs(data).keys()) {
    const blob = await files.get(id);
    if (!blob) {
      missing++;
      continue;
    }
    const path = `files/${String(list.length + 1).padStart(4, '0')}`;
    list.push({ id, path, type: blob.type, size: blob.size });
    items.push({ name: path, data: blob });
  }
  const backup = new Blob([exportData(data, now, await collectTexts(data))], { type: 'application/json' });
  const index = new Blob([JSON.stringify({ app: MARK, kind: 'files', exportedAt: now.toISOString(), items: list }, null, 2)], { type: 'application/json' });
  return { blob: await writeZip([{ name: 'backup.json', data: backup }, { name: 'files.json', data: index }, ...items]), count: list.length, missing };
}

const isZip = async (file: Blob) => {
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  return head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
};

async function openArchive(file: Blob): Promise<OpenedBackup> {
  let entries: ZipEntry[];
  try {
    entries = await readZip(file);
  } catch {
    throw new Error('not-a-backup');
  }
  const byName = new Map(entries.map((e) => [e.name, e]));
  const main = byName.get('backup.json');
  if (!main) throw new Error('not-a-backup');
  const { data, texts } = importBackup(await entryText(file, main));
  const refs = fileRefs(data);
  const carried: BackupFile[] = [];
  const indexEntry = byName.get('files.json');
  if (indexEntry) {
    let index: unknown;
    try {
      index = JSON.parse(await entryText(file, indexEntry));
    } catch {
      index = null;
    }
    const items = typeof index === 'object' && index !== null && Array.isArray((index as { items?: unknown }).items) ? ((index as { items: unknown[] }).items) : [];
    const seen = new Set<string>();
    for (const raw of items) {
      if (typeof raw !== 'object' || raw === null) continue;
      const item = raw as { id?: unknown; path?: unknown; type?: unknown };
      const id = typeof item.id === 'string' ? item.id : '';
      const entry = typeof item.path === 'string' && /^files\/\d{4,6}$/.test(item.path) ? byName.get(item.path) : undefined;
      const limit = refs.get(id);
      // Only files that the restored records point to are taken, each once and no larger than its kind allows.
      if (!entry || limit === undefined || seen.has(id) || entry.size > limit) continue;
      seen.add(id);
      const type = typeof item.type === 'string' && TYPE.test(item.type) ? item.type : 'application/octet-stream';
      carried.push({ id, type, size: entry.size, read: async () => new Blob([(await readEntry(file, entry)) as BlobPart], { type }) });
    }
  }
  return { data, texts, files: carried, full: true };
}

/**
 * Opens a backup of any kind: records alone (JSON), records with files (ZIP), or either of them sealed with a password.
 * Throws `need-password`, `wrong-password`, `not-a-backup` or `unsupported-data`. Nothing on the device changes.
 */
export async function openBackup(file: Blob, password = ''): Promise<OpenedBackup> {
  let inner = file;
  if (await isEncrypted(file)) {
    if (!password) throw new Error('need-password');
    inner = await decryptFile(file, password);
  }
  if (await isZip(inner)) return openArchive(inner);
  let text: string;
  try {
    text = await inner.text();
    JSON.parse(text);
  } catch {
    throw new Error('not-a-backup');
  }
  return { ...importBackup(text), files: [], full: false };
}

/**
 * Puts the files of a backup on the device and removes files that the new records no longer point to.
 * The text of a library material is checked the same way as when it is read from the device.
 */
export async function restoreFiles(next: AppData, carried: BackupFile[], previous: AppData): Promise<{ restored: number; refused: number }> {
  const wanted = fileRefs(next);
  let restored = 0;
  let refused = 0;
  for (const item of carried) {
    if (!wanted.has(item.id)) continue;
    try {
      let blob = await item.read();
      if (item.id.startsWith('kbtext:')) blob = new Blob([JSON.stringify(sectionsFrom(JSON.parse(await blob.text())))], { type: 'application/json' });
      if (await files.put(item.id, blob)) restored++;
      else refused++;
    } catch {
      refused++;
    }
  }
  for (const id of fileRefs(previous).keys()) if (!wanted.has(id)) await files.remove(id);
  return { restored, refused };
}
