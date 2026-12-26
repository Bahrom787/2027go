import { describe, expect, it } from 'vitest';
import { emptyKnowledge } from './defaults';
import { backlinks, bodyParts, dueCards, fold, gradeCard, knowledgeFacts, linkTitles, matches, nextInterval, noteByTitle, parseTags, readPercent, renameLinks, searchKb, searchSections, snippet } from './kb';
import { decodeText, epubBook, htmlArticle, htmlBlocks, resolvePath, textSections } from './reading';
import type { KbCard, KbMaterial, KbNote } from './types';

const note = (title: string, body = '', extra: Partial<KbNote> = {}): KbNote => ({ id: title, kind: 'note', title, body, category: '', tags: [], materialId: null, pinned: false, createdAt: '2027-01-04', updatedAt: '2027-01-04', ...extra });
const card = (extra: Partial<KbCard> = {}): KbCard => ({ id: 'c', front: 'Столица Японии', back: 'Токио', deck: 'География', noteId: null, materialId: null, createdAt: '2027-01-04', due: '2027-01-04', interval: 0, reviews: 0, lastAt: null, paused: false, ...extra });
const material = (extra: Partial<KbMaterial> = {}): KbMaterial => ({ id: 'm', kind: 'txt', title: 'Физика для всех', author: 'Ландау', category: 'Наука', tags: ['физика'], source: '', note: '', state: 'reading', parts: 10, position: 3, size: 100, fileName: 'a.txt', chars: 1000, goalId: null, addedAt: '2027-01-02', openedAt: '2027-01-04', finishedAt: null, ...extra });

describe('search', () => {
  it('compares without case, accents and the letter ё', () => {
    expect(fold('Ёлка Élan')).toBe('елка elan');
    expect(matches('Все ёлки зелёные', 'ЗЕЛЕНЫЕ елки')).toBe(true);
    expect(matches('Все ёлки зелёные', 'елки синие')).toBe(false);
    expect(matches('anything', '   ')).toBe(false);
  });

  it('shows the place where the word stands', () => {
    const text = `${'начало '.repeat(40)}закон сохранения энергии ${'конец '.repeat(40)}`;
    const s = snippet(text, 'энергии', 20);
    expect(s).toContain('энергии');
    expect(s.startsWith('…') && s.endsWith('…')).toBe(true);
    expect(s.length).toBeLessThan(60);
  });

  it('finds materials, notes, quotes and cards, each with its kind', () => {
    const kb = { ...emptyKnowledge(), materials: [material()], notes: [note('Импульс', 'Закон сохранения импульса')], quotes: [{ id: 'q', materialId: 'm', part: 2, text: 'Физика — наука о природе', note: '', tags: [], createdAt: '2027-01-04' }], cards: [card({ front: 'Что изучает физика?', back: 'Природу' })] };
    expect(searchKb(kb, 'физика').map((h) => h.type).sort()).toEqual(['card', 'material', 'quote']);
    expect(searchKb(kb, 'импульс').map((h) => [h.type, h.title])).toEqual([['note', 'Импульс']]);
    expect(searchKb(kb, 'физика').find((h) => h.type === 'quote')).toMatchObject({ title: 'Физика для всех', part: 2 });
    expect(searchKb(kb, '')).toEqual([]);
  });

  it('finds the sections of a text where all the words stand together', () => {
    const sections = [{ title: 'Один', blocks: [{ t: 'p' as const, text: 'Про механику и силу' }] }, { title: 'Два', blocks: [{ t: 'p' as const, text: 'Про силу тока' }] }];
    expect(searchSections(material(), sections, 'сила тока')).toEqual([]);
    expect(searchSections(material(), sections, 'силу тока').map((h) => h.part)).toEqual([1]);
    expect(searchSections(material(), sections, 'силу').map((h) => h.part)).toEqual([0, 1]);
  });
});

describe('links between notes', () => {
  const notes = [note('Импульс', 'См. [[Сила]] и [[сила]], а также [[Нет такой]].'), note('Сила', 'Определение'), note('Работа', 'Связана с [[Сила]]')];

  it('reads links written as [[Title]], once each', () => {
    expect(linkTitles(notes[0]!.body)).toEqual(['Сила', 'Нет такой']);
    expect(noteByTitle(notes, ' сила ')?.id).toBe('Сила');
    expect(noteByTitle(notes, 'Нет такой')).toBeUndefined();
  });

  it('knows which notes point to a note', () => {
    expect(backlinks(notes, notes[1]!).map((n) => n.title)).toEqual(['Импульс', 'Работа']);
    expect(backlinks(notes, notes[0]!)).toEqual([]);
  });

  it('cuts a body into text and links', () => {
    expect(bodyParts('a [[B]] c')).toEqual([{ text: 'a ' }, { link: 'B' }, { text: ' c' }]);
    expect(bodyParts('plain')).toEqual([{ text: 'plain' }]);
  });

  it('keeps links alive when a note is renamed', () => {
    const renamed = renameLinks(notes, 'Сила', 'Сила и масса');
    expect(renamed[0]!.body).toBe('См. [[Сила и масса]] и [[Сила и масса]], а также [[Нет такой]].');
    expect(renamed[2]!.body).toBe('Связана с [[Сила и масса]]');
    expect(renameLinks(notes, 'Сила', 'СИЛА')).toBe(notes);
  });
});

describe('cards', () => {
  it('brings a forgotten card back the next day and counts nothing against the person', () => {
    const graded = gradeCard(card({ interval: 30, reviews: 5 }), 'again', '2027-03-01');
    expect(graded).toMatchObject({ interval: 1, due: '2027-03-02', reviews: 6, lastAt: '2027-03-01' });
    expect(Object.keys(graded).sort()).toEqual(Object.keys(card()).sort());
  });

  it('grows the gap of a remembered card, never past a year', () => {
    expect(nextInterval({ interval: 0, reviews: 0 }, 'good')).toBe(2);
    expect(nextInterval({ interval: 0, reviews: 0 }, 'easy')).toBe(4);
    expect(nextInterval({ interval: 2, reviews: 1 }, 'good')).toBe(4);
    expect(nextInterval({ interval: 10, reviews: 3 }, 'hard')).toBe(12);
    expect(nextInterval({ interval: 10, reviews: 3 }, 'good')).toBe(22);
    expect(nextInterval({ interval: 10, reviews: 3 }, 'easy')).toBe(32);
    expect(nextInterval({ interval: 300, reviews: 9 }, 'easy')).toBe(365);
    expect(nextInterval({ interval: 1, reviews: 1 }, 'hard')).toBe(2);
  });

  it('offers cards whose day has come, oldest first, and leaves paused ones alone', () => {
    const cards = [card({ id: 'a', due: '2027-01-05' }), card({ id: 'b', due: '2027-01-03' }), card({ id: 'c', due: '2027-01-04', paused: true }), card({ id: 'd', due: '2027-01-04', deck: 'Физика' })];
    expect(dueCards(cards, '2027-01-04').map((c) => c.id)).toEqual(['b', 'd']);
    expect(dueCards(cards, '2027-01-04', 'Физика').map((c) => c.id)).toEqual(['d']);
    expect(dueCards(cards, '2027-06-01').map((c) => c.id)).toEqual(['b', 'd', 'a']);
  });
});

describe('library', () => {
  it('shows how far a material is read only when its length is known', () => {
    expect(readPercent(material())).toBe(30);
    expect(readPercent(material({ parts: 0 }))).toBeNull();
    expect(readPercent(material({ position: 10 }))).toBe(99);
    expect(readPercent(material({ state: 'done', position: 2 }))).toBe(100);
  });

  it('counts what was done in a period for the review', () => {
    const kb = { ...emptyKnowledge(), reviewed: { '2027-01-04': 5, '2027-01-06': 2, '2027-01-20': 9 }, materials: [material({ state: 'done', finishedAt: '2027-01-05' }), material({ id: 'x', title: 'Другая', state: 'done', finishedAt: '2027-02-01' })], notes: [note('A'), note('B', '', { createdAt: '2027-02-02' })] };
    expect(knowledgeFacts(kb, '2027-01-04', '2027-01-10')).toEqual({ cards: 7, finished: ['Физика для всех'], notes: 1, quotes: 0 });
  });

  it('reads tags typed with commas', () => {
    expect(parseTags('физика, #механика; физика\n оптика ')).toEqual(['физика', 'механика', 'оптика']);
  });
});

describe('reading files', () => {
  it('takes text and block kinds out of a page and nothing that could run', () => {
    const doc = new DOMParser().parseFromString('<body><h1>Заголовок</h1><script>alert(1)</script><p onclick="x()">Первый <b>абзац</b><br>с переносом</p><blockquote><p>Цитата</p></blockquote><ul><li>Раз</li><li><p>Два</p></li></ul><pre>a\n  b</pre><img src="x.png" alt="Схема"><iframe src="https://example.org"></iframe><style>p{}</style></body>', 'text/html');
    expect(htmlBlocks(doc.body)).toEqual([
      { t: 'h', text: 'Заголовок' }, { t: 'p', text: 'Первый абзац с переносом' }, { t: 'q', text: 'Цитата' }, { t: 'li', text: 'Раз' }, { t: 'li', text: 'Два' }, { t: 'pre', text: 'a\n  b' },
    ]);
    expect(htmlBlocks(doc.body, (src) => `img/${src}`).find((b) => b.t === 'img')).toEqual({ t: 'img', src: 'img/x.png', text: 'Схема' });
  });

  it('reads a saved page as an article', () => {
    const page = htmlArticle('<html><head><title>  Как учить слова </title><meta name="author" content="И. Иванов"></head><body><nav>Меню</nav><article><h1>Как учить слова</h1><p>Понемногу.</p></article><footer>Подвал</footer></body></html>');
    expect(page.title).toBe('Как учить слова');
    expect(page.author).toBe('И. Иванов');
    expect(page.sections).toEqual([{ title: 'Как учить слова', blocks: [{ t: 'h', text: 'Как учить слова' }, { t: 'p', text: 'Понемногу.' }] }]);
  });

  it('cuts plain text into sections at chapter headings', () => {
    const body = 'Абзац текста. '.repeat(40);
    const sections = textSections(`Глава 1\n\n${body}\n\n${body}\n\n# Вторая\n\n${body}`);
    expect(sections.map((s) => s.title)).toEqual(['Глава 1', 'Вторая']);
    expect(sections[0]!.blocks.length).toBe(3);
    expect(textSections('строка один\nстрока два')[0]!.blocks).toEqual([{ t: 'p', text: 'строка один' }, { t: 'p', text: 'строка два' }]);
    expect(textSections('   \n\n ')).toEqual([]);
  });

  it('decodes old Cyrillic files as well as UTF-8', () => {
    expect(decodeText(new TextEncoder().encode('Привет'))).toBe('Привет');
    expect(decodeText(new Uint8Array([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]))).toBe('Привет');
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0x1f, 0x04]))).toBe('\ufeffП'.replace('\ufeff', '') || 'П');
  });

  it('resolves addresses inside a book and refuses those that leave it', () => {
    expect(resolvePath('OEBPS/text/ch1.xhtml', '../img/a%20b.png#x')).toBe('OEBPS/img/a b.png');
    expect(resolvePath('OEBPS/ch1.xhtml', 'ch2.xhtml')).toBe('OEBPS/ch2.xhtml');
    expect(resolvePath('ch1.xhtml', '../../etc')).toBeNull();
    expect(resolvePath('ch1.xhtml', 'https://example.org/a.png')).toBeNull();
    expect(resolvePath('ch1.xhtml', '//example.org/a.png')).toBeNull();
  });

  const book: Record<string, string> = {
    'META-INF/container.xml': '<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    'OEBPS/content.opf': '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" xmlns:dc="http://purl.org/dc/elements/1.1/"><metadata><dc:title>Моя книга</dc:title><dc:creator>Автор А.</dc:creator></metadata><manifest><item id="c1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="text/ch2.xhtml" media-type="application/xhtml+xml"/><item id="i" href="img/pic.png" media-type="image/png"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/><itemref idref="missing"/></spine></package>',
    'OEBPS/text/ch1.xhtml': '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Первая</title></head><body><h1>Глава первая</h1><p>Текст первой главы.</p><img src="../img/pic.png" alt="Рисунок"/><img src="https://example.org/track.png"/></body></html>',
    'OEBPS/text/ch2.xhtml': '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Вторая</title></head><body><p>Текст второй главы.</p></body></html>',
    'OEBPS/img/pic.png': '',
  };
  const read = (files: Record<string, string>) => async (name: string) => files[name] ?? '';

  it('reads an EPUB book: title, author, chapters in order, pictures only from inside the book', async () => {
    const parsed = await epubBook(Object.keys(book), read(book));
    expect(parsed.title).toBe('Моя книга');
    expect(parsed.author).toBe('Автор А.');
    expect(parsed.sections.map((s) => s.title)).toEqual(['Глава первая', 'Вторая']);
    expect(parsed.sections[0]!.blocks).toEqual([{ t: 'h', text: 'Глава первая' }, { t: 'p', text: 'Текст первой главы.' }, { t: 'img', src: 'OEBPS/img/pic.png', text: 'Рисунок' }]);
  });

  it('refuses a protected book and a file that is not a book', async () => {
    const locked = { ...book, 'META-INF/encryption.xml': '<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:EncryptedData><enc:CipherData><enc:CipherReference URI="OEBPS/text/ch1.xhtml"/></enc:CipherData></enc:EncryptedData></encryption>' };
    await expect(epubBook(Object.keys(locked), read(locked))).rejects.toThrow('drm');
    const fonts = { ...book, 'META-INF/encryption.xml': locked['META-INF/encryption.xml']!.replace('OEBPS/text/ch1.xhtml', 'OEBPS/fonts/a.otf') };
    await expect(epubBook(Object.keys(fonts), read(fonts))).resolves.toMatchObject({ title: 'Моя книга' });
    await expect(epubBook(['a.txt'], read({}))).rejects.toThrow('not-epub');
  });
});
