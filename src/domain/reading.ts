import { KB_LIMITS, type Block, type Section } from './kb';

/**
 * Turns files the person adds into plain reading material: headings, paragraphs, list items.
 * Markup of a book or a saved page is never shown as markup: only its text and the kind of each
 * block are taken, so nothing in a file can run or load anything.
 */

const SKIP = new Set(['SCRIPT', 'STYLE', 'HEAD', 'NAV', 'NOSCRIPT', 'TEMPLATE', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'MATH', 'FORM', 'BUTTON', 'SELECT', 'TEXTAREA', 'INPUT', 'AUDIO', 'VIDEO', 'CANVAS', 'LINK', 'META', 'TITLE']);
const BLOCK = new Set(['P', 'DIV', 'SECTION', 'ARTICLE', 'MAIN', 'ASIDE', 'HEADER', 'FOOTER', 'UL', 'OL', 'DL', 'DT', 'DD', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TD', 'TH', 'FIGURE', 'FIGCAPTION', 'HR', 'ADDRESS', 'DETAILS', 'SUMMARY', 'BODY']);
type TextKind = 'h' | 'p' | 'q' | 'li' | 'pre';

/** The readable blocks of a piece of a page. `image` turns the address of a picture into its path inside the book, or null to leave it out. */
export function htmlBlocks(root: Element, image?: (src: string) => string | null): Block[] {
  const out: Block[] = [];
  let buffer = '';
  const flush = (kind: TextKind) => {
    const text = kind === 'pre' ? buffer.replace(/\s+$/, '').replace(/^\n+/, '') : buffer.replace(/\s+/g, ' ').trim();
    if (text) out.push({ t: kind, text });
    buffer = '';
  };
  const walk = (node: Node, kind: TextKind) => {
    if (node.nodeType === 3) {
      buffer += node.nodeValue ?? '';
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as Element;
    const tag = el.localName.toUpperCase();
    if (SKIP.has(tag)) return;
    if (tag === 'IMG' || tag === 'IMAGE') {
      const src = el.getAttribute('src') ?? el.getAttribute('href') ?? el.getAttribute('xlink:href') ?? '';
      const path = image && src ? image(src) : null;
      if (path) {
        flush(kind);
        out.push({ t: 'img', src: path, text: (el.getAttribute('alt') ?? '').trim().slice(0, 300) });
      }
      return;
    }
    if (tag === 'BR') {
      buffer += kind === 'pre' ? '\n' : ' ';
      return;
    }
    const own: TextKind | null = /^H[1-6]$/.test(tag) ? 'h' : tag === 'BLOCKQUOTE' ? 'q' : tag === 'LI' ? 'li' : tag === 'PRE' ? 'pre' : BLOCK.has(tag) ? 'p' : null;
    if (own === null) {
      for (const child of el.childNodes) walk(child, kind);
      return;
    }
    // A paragraph inside a quotation or a list item stays a part of it.
    const inner = own === 'p' && kind !== 'h' ? kind : own;
    flush(kind);
    for (const child of el.childNodes) walk(child, inner);
    flush(inner);
  };
  walk(root, 'p');
  flush('p');
  return out;
}

const parseMarkup = (text: string, xml: boolean): Document => {
  const parser = new DOMParser();
  if (xml) {
    const doc = parser.parseFromString(text, 'application/xhtml+xml');
    if (!doc.querySelector('parsererror')) return doc;
  }
  return parser.parseFromString(text, 'text/html');
};

const firstHeading = (blocks: Block[]) => blocks.find((b) => b.t === 'h')?.text.slice(0, KB_LIMITS.title) ?? '';

/** Splits long text into sections of a comfortable size, cutting only between paragraphs. */
function chunk(blocks: Block[], size = 9000): Section[] {
  const sections: Section[] = [];
  let current: Block[] = [];
  let length = 0;
  const close = () => {
    if (current.length > 0) sections.push({ title: firstHeading(current), blocks: current });
    current = [];
    length = 0;
  };
  for (const block of blocks) {
    // A heading starts a new section once the current one has some text in it.
    if ((block.t === 'h' && length > 400) || length > size) close();
    current.push(block);
    length += block.text.length;
  }
  close();
  return sections;
}

const HEADING = /^(#{1,6}\s+.{1,160}|(глава|часть|раздел|chapter|part|section)\s+[\divxlcdmа-яёa-z]{1,12}\.?(\s.{0,120})?)$/i;

/** Plain text as sections. Lines that look like chapter headings and Markdown headings become headings. */
export function textSections(text: string): Section[] {
  const clean = text.replace(/\r\n?/g, '\n').split(String.fromCharCode(0)).join('');
  // Text without empty lines between paragraphs is cut at every line break.
  const pieces = /\n\s*\n/.test(clean) ? clean.split(/\n\s*\n+/) : clean.split('\n');
  const blocks: Block[] = [];
  for (const piece of pieces) {
    const flat = piece.replace(/\s+/g, ' ').trim();
    if (!flat) continue;
    if (flat.length <= 170 && HEADING.test(flat)) blocks.push({ t: 'h', text: flat.replace(/^#{1,6}\s+/, '') });
    else blocks.push({ t: 'p', text: flat });
  }
  return chunk(blocks);
}

/** Decodes a text file: UTF-8 when the bytes are valid UTF-8, UTF-16 by its mark, otherwise Windows-1251, the usual old Cyrillic encoding. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes.length >= 2 && ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff))) return new TextDecoder(bytes[0] === 0xff ? 'utf-16le' : 'utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1251').decode(bytes);
  }
}

export interface Parsed {
  title: string;
  author: string;
  sections: Section[];
}

/** A saved web page: the text of its article, without menus, scripts and forms. */
export function htmlArticle(text: string): Parsed {
  const doc = parseMarkup(text, false);
  const root = doc.querySelector('article') ?? doc.querySelector('main') ?? doc.body;
  const blocks = root ? htmlBlocks(root) : [];
  const title = (doc.querySelector('title')?.textContent ?? '').replace(/\s+/g, ' ').trim() || firstHeading(blocks);
  const author = doc.querySelector('meta[name="author"]')?.getAttribute('content')?.trim() ?? '';
  return { title: title.slice(0, KB_LIMITS.title), author: author.slice(0, KB_LIMITS.title), sections: chunk(blocks) };
}

/** Joins a path inside a book with a relative address found in it; null when the address leaves the book or points outside. */
export function resolvePath(base: string, href: string): string | null {
  const clean = href.split('#')[0]?.split('?')[0] ?? '';
  if (!clean || /^[a-z][a-z0-9+.-]*:/i.test(clean) || clean.startsWith('//')) return null;
  let decoded = clean;
  try {
    decoded = decodeURIComponent(clean);
  } catch {
    // An address that is not valid percent-encoding is used as written.
  }
  const parts = decoded.startsWith('/') ? [] : base.split('/').slice(0, -1);
  for (const piece of decoded.split('/')) {
    if (piece === '' || piece === '.') continue;
    if (piece === '..') {
      if (parts.length === 0) return null;
      parts.pop();
    } else parts.push(piece);
  }
  return parts.join('/');
}

const IMAGE = /\.(png|jpe?g|gif|webp)$/i;

/**
 * Reads an EPUB book from its unpacked files. `read` returns the text of a file inside the book.
 * Throws `not-epub` for a file of another kind and `drm` for a protected book.
 */
export async function epubBook(names: string[], read: (name: string) => Promise<string>): Promise<Parsed> {
  const has = new Set(names);
  if (!has.has('META-INF/container.xml')) throw new Error('not-epub');
  const container = parseMarkup(await read('META-INF/container.xml'), true);
  const opfPath = container.querySelector('rootfile')?.getAttribute('full-path') ?? '';
  if (!opfPath || !has.has(opfPath)) throw new Error('not-epub');
  const opf = new DOMParser().parseFromString(await read(opfPath), 'application/xml');
  if (opf.querySelector('parsererror')) throw new Error('not-epub');
  const byLocal = (name: string) => [...opf.getElementsByTagName('*')].filter((el) => el.localName === name);
  const meta = (name: string) => (byLocal(name)[0]?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, KB_LIMITS.title);
  const items = new Map<string, string>();
  for (const item of byLocal('item')) {
    const id = item.getAttribute('id');
    const path = resolvePath(opfPath, item.getAttribute('href') ?? '');
    if (id && path) items.set(id, path);
  }
  const spine = byLocal('itemref').map((ref) => items.get(ref.getAttribute('idref') ?? '')).filter((path): path is string => typeof path === 'string' && has.has(path));
  if (spine.length === 0) throw new Error('not-epub');
  if (has.has('META-INF/encryption.xml')) {
    // Protected books list their chapters as encrypted. Obfuscated fonts are listed there too and do not matter.
    const encrypted = parseMarkup(await read('META-INF/encryption.xml'), true);
    const locked = new Set([...encrypted.getElementsByTagName('*')].filter((el) => el.localName === 'CipherReference').map((el) => resolvePath('x', el.getAttribute('URI') ?? '')));
    if (spine.some((path) => locked.has(path))) throw new Error('drm');
  }
  const sections: Section[] = [];
  let total = 0;
  for (const path of spine) {
    const doc = parseMarkup(await read(path), true);
    const body = doc.body ?? doc.documentElement;
    const blocks = htmlBlocks(body, (src) => {
      const target = resolvePath(path, src);
      return target && has.has(target) && IMAGE.test(target) ? target : null;
    });
    if (blocks.length === 0) continue;
    total += blocks.reduce((sum, b) => sum + b.text.length, 0);
    if (total > KB_LIMITS.text) throw new Error('too-large');
    // A long chapter is cut into parts so that a place in it can be kept and found again.
    for (const part of chunk(blocks, 14_000)) sections.push({ title: part.title || (doc.querySelector('title')?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, KB_LIMITS.title), blocks: part.blocks });
  }
  if (sections.length === 0) throw new Error('not-epub');
  return { title: meta('title'), author: meta('creator'), sections };
}

/** Lines of a PDF page as a paragraph block: a page is one section, shown as the page itself or as its text. */
export function pageSection(lines: string[]): Section {
  const text = lines.map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
  return { title: '', blocks: text ? [{ t: 'pre', text }] : [] };
}
