import { KB_LIMITS, materialFileId, materialTextId, sectionText, type Section } from '../domain/kb';
import { decodeText, epubBook, htmlArticle, pageSection, textSections, type Parsed } from '../domain/reading';
import type { MaterialKind } from '../domain/types';
import { files } from './db';
import { entryText, readEntry, readZip, type ZipEntry } from './zip';

/** What was read from a file the person added, before it is saved. */
export interface Imported extends Parsed {
  kind: Exclude<MaterialKind, 'paper'>;
  chars: number;
  /** Pages of a PDF; for other kinds the number of sections. */
  parts: number;
}

export type ImportError = 'kind' | 'size' | 'read' | 'drm' | 'empty' | 'locked';

const count = (sections: Section[]) => sections.reduce((sum, s) => sum + sectionText(s).length, 0);

export function kindOf(name: string): Exclude<MaterialKind, 'paper'> | null {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  return ext === 'pdf' ? 'pdf' : ext === 'epub' ? 'epub' : ext === 'txt' || ext === 'md' ? 'txt' : ext === 'html' || ext === 'htm' ? 'article' : null;
}

/** pdf.js is large, so it is loaded only when a PDF is added or opened. Its worker is a file of this app, not of another site. */
export async function openPdf(file: Blob) {
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  // Fonts and colour tables that a file does not carry are not fetched from anywhere: the page is drawn with what the device has.
  return pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), useSystemFonts: true, useWorkerFetch: false, useWasm: false, enableXfa: false, stopAtErrors: false }).promise;
}

/** Frees the memory and the worker of an opened PDF. */
export const closePdf = (doc: Awaited<ReturnType<typeof openPdf>>) => void doc.loadingTask.destroy().catch(() => {});

async function pdfText(file: Blob, progress: (done: number, total: number) => void): Promise<Imported> {
  let doc: Awaited<ReturnType<typeof openPdf>>;
  try {
    doc = await openPdf(file);
  } catch (error) {
    throw new Error((error as { name?: string }).name === 'PasswordException' ? 'locked' : 'read');
  }
  try {
    const sections: Section[] = [];
    let chars = 0;
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      const lines: string[] = [];
      let line = '';
      for (const item of content.items) {
        if (!('str' in item)) continue;
        line += item.str;
        if (item.hasEOL) {
          lines.push(line);
          line = '';
        }
      }
      if (line) lines.push(line);
      const section = pageSection(lines);
      chars += sectionText(section).length;
      // Past the limit pages are kept without their text: they can be read, but not searched.
      sections.push(chars > KB_LIMITS.text ? { title: '', blocks: [] } : section);
      page.cleanup();
      progress(n, doc.numPages);
    }
    const info = ((await doc.getMetadata().catch(() => null))?.info ?? {}) as { Title?: unknown; Author?: unknown };
    const text = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, KB_LIMITS.title) : '');
    return { kind: 'pdf', title: text(info.Title), author: text(info.Author), sections, chars: Math.min(chars, KB_LIMITS.text), parts: doc.numPages };
  } finally {
    closePdf(doc);
  }
}

/** Reads a file the person chose. Nothing is saved yet. Throws an `ImportError` name. */
export async function readMaterial(file: File, progress: (done: number, total: number) => void = () => {}): Promise<Imported> {
  const kind = kindOf(file.name);
  if (!kind) throw new Error('kind');
  if (file.size === 0) throw new Error('empty');
  if (file.size > KB_LIMITS.file) throw new Error('size');
  try {
    if (kind === 'pdf') return await pdfText(file, progress);
    let parsed: Parsed;
    if (kind === 'epub') {
      const entries = await readZip(file);
      const byName = new Map(entries.map((e) => [e.name, e]));
      parsed = await epubBook([...byName.keys()], (name) => entryText(file, byName.get(name) as ZipEntry));
    } else {
      if (file.size > KB_LIMITS.text) throw new Error('size');
      const text = decodeText(new Uint8Array(await file.arrayBuffer()));
      parsed = kind === 'article' ? htmlArticle(text) : { title: '', author: '', sections: textSections(text) };
    }
    if (parsed.sections.length === 0) throw new Error('empty');
    return { kind, ...parsed, chars: count(parsed.sections), parts: parsed.sections.length };
  } catch (error) {
    const name = error instanceof Error ? error.message : '';
    throw new Error(['size', 'drm', 'empty', 'locked'].includes(name) ? name : name === 'too-large' ? 'size' : 'read');
  }
}

/** An article the person pasted as text. */
export function pastedArticle(text: string): Imported {
  const sections = textSections(text.slice(0, KB_LIMITS.text));
  return { kind: 'article', title: '', author: '', sections, chars: count(sections), parts: sections.length };
}

/** Saves the file and its text on the device. False when the device refused, for example for lack of space. */
export async function storeMaterial(id: string, file: Blob | null, sections: Section[]): Promise<boolean> {
  if (file && !(await files.put(materialFileId(id), file))) return false;
  if (await files.put(materialTextId(id), new Blob([JSON.stringify(sections)], { type: 'application/json' }))) return true;
  if (file) await files.remove(materialFileId(id));
  return false;
}

export const removeMaterial = (id: string) => Promise.all([files.remove(materialFileId(id)), files.remove(materialTextId(id))]);
export const loadFile = (id: string) => files.get(materialFileId(id));

const isBlock = (b: unknown): boolean => {
  if (typeof b !== 'object' || b === null) return false;
  const x = b as { t?: unknown; text?: unknown; src?: unknown };
  return typeof x.text === 'string' && (x.t === 'img' ? typeof x.src === 'string' : ['h', 'p', 'q', 'li', 'pre'].includes(x.t as string));
};

/** Checks sections read back from the device or from a backup file: anything of another shape is dropped. */
export function sectionsFrom(raw: unknown): Section[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((s): s is { title?: unknown; blocks: unknown[] } => typeof s === 'object' && s !== null && Array.isArray((s as { blocks?: unknown }).blocks)).map((s) => ({ title: typeof s.title === 'string' ? s.title.slice(0, KB_LIMITS.title) : '', blocks: s.blocks.filter(isBlock) as Section['blocks'] }));
}

/** The text of a material, section by section. An empty list when the text is missing. */
export async function loadSections(id: string): Promise<Section[]> {
  const blob = await files.get(materialTextId(id));
  if (!blob) return [];
  try {
    return sectionsFrom(JSON.parse(await blob.text()));
  } catch {
    return [];
  }
}

const IMAGE_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };

/** Pictures of an EPUB book, taken out of the stored file one by one when a chapter is shown. */
export async function bookImages(id: string): Promise<(path: string) => Promise<Blob | null>> {
  const file = await loadFile(id);
  if (!file) return async () => null;
  const entries = new Map((await readZip(file).catch(() => [])).map((e) => [e.name, e]));
  return async (path) => {
    const entry = entries.get(path);
    const type = IMAGE_TYPES[path.toLowerCase().split('.').pop() ?? ''];
    if (!entry || !type || entry.size > 20 * 1024 * 1024) return null;
    try {
      return new Blob([(await readEntry(file, entry)) as BlobPart], { type });
    } catch {
      return null;
    }
  };
}
