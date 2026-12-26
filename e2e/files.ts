import { writeZip } from '../src/storage/zip';

/** A small PDF with one line of text on each page, built by hand so that no binary file lives in the repository. */
export function makePdf(pages: string[]): Buffer {
  const objects: string[] = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  pages.forEach((text, i) => {
    const stream = `BT /F1 24 Tf 72 720 Td (${text}) Tj ET`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${5 + i * 2} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`);
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((object, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/** A 1×1 PNG. */
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

/** An EPUB book of two chapters. The first carries a picture from inside the book, a picture from another site and a script. */
export async function makeEpub(options: { locked?: boolean } = {}): Promise<Buffer> {
  const xhtml = (title: string, body: string) => `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>${title}</title></head><body>${body}</body></html>`;
  const entries: Record<string, string | Buffer> = {
    mimetype: 'application/epub+zip',
    'META-INF/container.xml': '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    'OEBPS/content.opf': '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Путь воина</dc:title><dc:creator>Мастер Оку</dc:creator></metadata><manifest><item id="c1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="text/ch2.xhtml" media-type="application/xhtml+xml"/><item id="p" href="img/pic.png" media-type="image/png"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>',
    'OEBPS/text/ch1.xhtml': xhtml('Первая', '<h1>Начало пути</h1><p>Терпение важнее силы.</p><img src="../img/pic.png" alt="Схема стойки"/><img src="https://tracker.example/pixel.png" alt="чужая"/><script>document.title = "взломано";</script><p onclick="document.title=1">Дыхание ведёт движение.</p>'),
    'OEBPS/text/ch2.xhtml': xhtml('Вторая', '<h1>Равновесие</h1><p>Каждое движение начинается с опоры.</p><blockquote>Упал семь раз — встань восемь.</blockquote>'),
    'OEBPS/img/pic.png': PIXEL,
  };
  if (options.locked) entries['META-INF/encryption.xml'] = '<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:EncryptedData><enc:CipherData><enc:CipherReference URI="OEBPS/text/ch1.xhtml"/></enc:CipherData></enc:EncryptedData></encryption>';
  const blob = await writeZip(Object.entries(entries).map(([name, data]) => ({ name, data: new Blob([data as BlobPart]) })));
  return Buffer.from(await blob.arrayBuffer());
}

export const TEXT_BOOK = `Глава 1\n\n${'Утро начинается с тишины. '.repeat(30)}\n\nВнимание — редкая вещь, береги его.\n\nГлава 2\n\n${'Вечером подводят итог дня. '.repeat(30)}\n\nОтдых — часть работы, а не награда за неё.`;
