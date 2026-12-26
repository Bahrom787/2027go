import { useEffect, useMemo, useRef, useState } from 'react';
import { newId } from '../domain/defaults';
import { searchSections, sectionText, type Block as TextBlock, type Section } from '../domain/kb';
import { AskAi } from './AskAi';
import type { KbMaterial } from '../domain/types';
import { useStore } from '../state/store';
import { local } from '../storage/db';
import { bookImages, closePdf, loadFile, loadSections, openPdf } from '../storage/materials';
import { Field, Segmented } from './controls';
import { QuoteForm } from './KnowledgeView';
import { Block } from './StudyBits';

type Pdf = Awaited<ReturnType<typeof openPdf>>;
const SIZES = [0.9, 1, 1.15, 1.3, 1.5] as const;
const ZOOMS = [1, 1.5, 2] as const;

/** One page of a PDF drawn as a picture. The text of the same page is offered beside it for reading aloud, copying and search. */
function PdfPage({ pdf, n, zoom, label }: { pdf: Pdf; n: number; zoom: number; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    let task: { cancel: () => void; promise: Promise<unknown> } | null = null;
    setFailed(false);
    void (async () => {
      try {
        const page = await pdf.getPage(n + 1);
        const target = canvas.current;
        if (!live || !target || !box.current) return;
        const base = page.getViewport({ scale: 1 });
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        const fit = Math.max(0.2, (box.current.clientWidth / base.width) * zoom);
        const viewport = page.getViewport({ scale: fit * ratio });
        target.width = Math.floor(viewport.width);
        target.height = Math.floor(viewport.height);
        target.style.width = `${Math.floor(viewport.width / ratio)}px`;
        task = page.render({ canvas: target, viewport });
        await task.promise;
      } catch (error) {
        // Turning the page before the last one finished drawing cancels that drawing; that is not a failure.
        if (live && (error as { name?: string }).name !== 'RenderingCancelledException') setFailed(true);
      }
    })();
    return () => {
      live = false;
      task?.cancel();
    };
  }, [pdf, n, zoom]);
  return (
    <div ref={box} className="reader-page">
      <canvas ref={canvas} role="img" aria-label={label} />
      {failed && <p className="notice error" role="alert">{label}</p>}
    </div>
  );
}

/** A picture of an EPUB book, taken out of the stored file when its chapter is shown. */
function BookImage({ get, src, alt }: { get: Promise<(path: string) => Promise<Blob | null>>; src: string; alt: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let made = '';
    let live = true;
    void get.then((read) => read(src)).then((blob) => {
      if (!blob || !live) return;
      made = URL.createObjectURL(blob);
      setUrl(made);
    });
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [get, src]);
  return url ? <img className="reader-img" src={url} alt={alt} /> : null;
}

function Blocks({ blocks, images }: { blocks: TextBlock[]; images: Promise<(path: string) => Promise<Blob | null>> | null }) {
  return (
    <>
      {blocks.map((b, i) => {
        const key = `${i}-${b.t}`;
        if (b.t === 'img') return images ? <BookImage key={key} get={images} src={b.src} alt={b.text} /> : null;
        if (b.t === 'h') return <h3 key={key}>{b.text}</h3>;
        if (b.t === 'q') return <blockquote key={key}>{b.text}</blockquote>;
        if (b.t === 'pre') return <pre key={key}>{b.text}</pre>;
        return <p key={key} className={b.t === 'li' ? 'reader-li' : undefined}>{b.text}</p>;
      })}
    </>
  );
}

export default function Reader({ material, start, onClose }: { material: KbMaterial; start?: number; onClose: () => void }) {
  const { data, dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const isPdf = material.kind === 'pdf';
  const [sections, setSections] = useState<Section[] | null>(null);
  const [pdf, setPdf] = useState<Pdf | null>(null);
  const [noFile, setNoFile] = useState(false);
  const [part, setPart] = useState(start ?? material.position);
  const [mode, setMode] = useState<'page' | 'text'>(isPdf ? 'page' : 'text');
  const [zoom, setZoom] = useState<number>(1);
  const [size, setSize] = useState(1);
  const [quote, setQuote] = useState<string | null>(null);
  const [hint, setHint] = useState('');
  const [mark, setMark] = useState<string | null>(null);
  const [find, setFind] = useState('');
  const text = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    void loadSections(material.id).then((loaded) => live && setSections(loaded));
    void local.get<{ size?: number }>('reader').then((saved) => live && typeof saved?.size === 'number' && saved.size >= 0 && saved.size < SIZES.length && setSize(saved.size));
    return () => {
      live = false;
    };
  }, [material.id]);

  useEffect(() => {
    if (!isPdf) return;
    let live = true;
    let opened: Pdf | null = null;
    void (async () => {
      const file = await loadFile(material.id);
      if (!file) return live && setNoFile(true);
      try {
        opened = await openPdf(file);
        if (live) setPdf(opened);
        else closePdf(opened);
      } catch {
        if (live) setNoFile(true);
      }
    })();
    return () => {
      live = false;
      if (opened) closePdf(opened);
    };
  }, [isPdf, material.id]);

  const count = isPdf ? material.parts : (sections?.length ?? material.parts);
  const last = Math.max(0, count - 1);
  const at = Math.min(Math.max(0, part), last);
  // The place is saved as the person reads, so the material opens where they stopped.
  useEffect(() => {
    dispatch({ type: 'kb/position', id: material.id, position: at });
  }, [dispatch, material.id, at]);

  const images = useMemo(() => (material.kind === 'epub' ? bookImages(material.id) : null), [material.kind, material.id]);
  const section = sections?.[at];
  const go = (next: number) => {
    setPart(Math.min(Math.max(0, next), last));
    setQuote(null);
    setHint('');
    top.current?.scrollIntoView({ block: 'start' });
  };
  const changeSize = (next: number) => {
    setSize(next);
    void local.set('reader', { size: next });
  };
  const takeQuote = () => {
    const selection = window.getSelection();
    const inside = selection && selection.rangeCount > 0 && text.current?.contains(selection.getRangeAt(0).commonAncestorContainer);
    const chosen = inside ? selection.toString().replace(/\s+/g, ' ').trim() : '';
    if (!chosen) return setHint(t(isPdf && mode === 'page' ? 'kb.reader.selectInText' : 'kb.reader.selectFirst'));
    setHint('');
    setQuote(chosen);
  };
  const placeName = (n: number) => (isPdf ? t('kb.page', { n: n + 1 }) : sections?.[n]?.title || t('kb.part', { n: n + 1 }));
  const bookmarks = data.kb.bookmarks.filter((b) => b.materialId === material.id).sort((a, b) => a.part - b.part);
  const quotes = data.kb.quotes.filter((q) => q.materialId === material.id).sort((a, b) => (a.part ?? 0) - (b.part ?? 0));
  const hits = find.trim().length >= 2 && sections ? searchSections(material, sections, find, 50) : [];
  const noText = sections !== null && material.chars === 0;
  const showText = !isPdf || mode === 'text' || noFile;

  return (
    <div className="stack reader" ref={top}>
      <header className="view-head">
        <div>
          <h1>{material.title}</h1>
          {material.author && <p className="muted">{material.author}</p>}
        </div>
        <button type="button" className="button" onClick={onClose}>{t('kb.reader.close')}</button>
      </header>

      <div className="reader-bar">
        <button type="button" className="button small" disabled={at <= 0} onClick={() => go(at - 1)}>{t('kb.reader.prev')}</button>
        <Field label={t(isPdf ? 'kb.reader.pageNo' : 'kb.reader.partNo', { n: count })}>{(id) => <input id={id} type="number" min={1} max={Math.max(1, count)} value={at + 1} onChange={(e) => go(Math.round(Number(e.target.value)) - 1)} />}</Field>
        <button type="button" className="button small" disabled={at >= last} onClick={() => go(at + 1)}>{t('kb.reader.next')}</button>
        {!isPdf && sections && sections.length > 1 && (
          <Field label={t('kb.reader.contents')}>{(id) => (
            <select id={id} value={at} onChange={(e) => go(Number(e.target.value))}>
              {sections.map((s, i) => <option key={i} value={i}>{i + 1}. {s.title || t('kb.part', { n: i + 1 })}</option>)}
            </select>
          )}</Field>
        )}
        {isPdf && !noFile && <Segmented label={t('kb.reader.mode')} value={mode} onChange={setMode} options={[{ value: 'page', label: t('kb.reader.asPage') }, { value: 'text', label: t('kb.reader.asText') }]} />}
        {isPdf && mode === 'page' && !noFile && (
          <Field label={t('kb.reader.zoom')}>{(id) => <select id={id} value={zoom} onChange={(e) => setZoom(Number(e.target.value))}>{ZOOMS.map((z) => <option key={z} value={z}>{Math.round(z * 100)}%</option>)}</select>}</Field>
        )}
        {showText && (
          <div className="actions">
            <button type="button" className="button small" disabled={size <= 0} aria-label={t('kb.reader.smaller')} onClick={() => changeSize(size - 1)}>A−</button>
            <button type="button" className="button small" disabled={size >= SIZES.length - 1} aria-label={t('kb.reader.larger')} onClick={() => changeSize(size + 1)}>A+</button>
          </div>
        )}
      </div>

      {noFile && <p className="notice warn" role="status">{t('kb.reader.noFile')}</p>}
      {sections === null && <p className="muted">{t('app.loading')}</p>}
      {isPdf && mode === 'page' && !noFile && (pdf ? <PdfPage pdf={pdf} n={at} zoom={zoom} label={t('kb.reader.pageLabel', { n: at + 1, title: material.title })} /> : <p className="muted">{t('app.loading')}</p>)}
      {showText && sections !== null && (
        <article ref={text} className="panel reader-text" style={{ fontSize: `${SIZES[size] ?? 1}rem` }} aria-label={t('kb.reader.textOf', { place: placeName(at) })}>
          {section && section.blocks.length > 0 ? <Blocks blocks={section.blocks} images={images} /> : <p className="muted">{t(noText ? 'kb.reader.noText' : 'kb.reader.emptyPage')}</p>}
        </article>
      )}

      <div className="actions">
        <button type="button" className="button small" onClick={takeQuote}>{t('kb.reader.quote')}</button>
        <button type="button" className="button small" onClick={() => setMark(placeName(at))}>{t('kb.reader.bookmark')}</button>
        {section && sectionText(section).trim() !== '' && <AskAi label="ai.ask.page" draft={() => ({ mode: 'teacher', prompt: t('ai.prompt.page'), document: { title: `${material.title}, ${placeName(at)}`, text: sectionText(section) } })} />}
        {at >= last && material.state !== 'done' && <button type="button" className="button small" onClick={() => dispatch({ type: 'kb/save', list: 'materials', item: { ...material, position: at, state: 'done', finishedAt: today } })}>{t('kb.reader.finish')}</button>}
        {material.state === 'done' && <span className="muted" role="status">{t('kb.reader.finished')}</span>}
      </div>
      {hint && <p className="notice" role="status">{hint}</p>}
      {quote !== null && <Block title={t('kb.reader.newQuote')}><QuoteForm quote={null} materialId={material.id} part={at} text={quote} onDone={() => setQuote(null)} /></Block>}
      {mark !== null && (
        <form className="plan-form" onSubmit={(e) => { e.preventDefault(); dispatch({ type: 'kb/save', list: 'bookmarks', item: { id: newId(), materialId: material.id, part: at, label: mark.trim().slice(0, 200) || placeName(at), createdAt: today } }); setMark(null); }}>
          <Field label={t('kb.reader.bookmarkLabel')}>{(id) => <input id={id} value={mark} maxLength={200} onChange={(e) => setMark(e.target.value)} />}</Field>
          <div className="actions">
            <button type="submit" className="button primary small">{t('kb.reader.bookmarkSave')}</button>
            <button type="button" className="button small" onClick={() => setMark(null)}>{t('common.cancel')}</button>
          </div>
        </form>
      )}

      <div className="study-grid">
        <Block title={t('kb.reader.bookmarks')}>
          {bookmarks.length === 0 ? <p className="muted">{t('kb.reader.noBookmarks')}</p> : (
            <ul className="rows">
              {bookmarks.map((b) => (
                <li key={b.id} className="row-line">
                  <button type="button" className="row-open" onClick={() => go(b.part)}><strong>{b.label}</strong><span className="muted">{t('kb.place', { n: b.part + 1 })}</span></button>
                  <button type="button" className="button small" aria-label={t('kb.reader.bookmarkRemove', { label: b.label })} onClick={() => dispatch({ type: 'kb/delete', list: 'bookmarks', id: b.id })}>{t('kb.reader.remove')}</button>
                </li>
              ))}
            </ul>
          )}
        </Block>
        <Block title={t('kb.reader.find')}>
          <Field label={t('kb.reader.findLabel')}>{(id) => <input id={id} type="search" value={find} maxLength={200} onChange={(e) => setFind(e.target.value)} />}</Field>
          {noText && <p className="muted">{t('kb.reader.noText')}</p>}
          {find.trim().length >= 2 && !noText && hits.length === 0 && <p className="muted">{t('kb.search.none')}</p>}
          <ul className="rows">
            {hits.map((hit) => (
              <li key={hit.part}>
                <button type="button" className="row-open" onClick={() => { if (isPdf) setMode('text'); go(hit.part ?? 0); }}><strong>{placeName(hit.part ?? 0)}</strong><span>{hit.snippet}</span></button>
              </li>
            ))}
          </ul>
        </Block>
        <Block title={t('kb.reader.quotes')}>
          {quotes.length === 0 ? <p className="muted">{t('kb.reader.noQuotes')}</p> : (
            <ul className="rows">
              {quotes.map((q) => (
                <li key={q.id}>
                  <button type="button" className="row-open" onClick={() => q.part !== null && go(q.part)}><span>«{q.text}»</span>{q.part !== null && <span className="muted">{t('kb.place', { n: q.part + 1 })}</span>}</button>
                </li>
              ))}
            </ul>
          )}
        </Block>
      </div>
    </div>
  );
}
