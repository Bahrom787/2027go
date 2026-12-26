// This section loads on demand and brings the Russian texts of such sections with it.
import '../i18n/ru.more';
import { lazy, Suspense, useDeferredValue, useEffect, useRef, useState, type FormEvent } from 'react';
import { newId } from '../domain/defaults';
import { categoriesOf, KB_LIMITS, MATERIAL_STATES, parseTags, readPercent, searchKb, searchSections, type Hit, type Section } from '../domain/kb';
import type { KbMaterial, KbQuote, MaterialKind, MaterialState } from '../domain/types';
import type { Key } from '../i18n';
import { useStore, type KbTab } from '../state/store';
import { loadSections, pastedArticle, readMaterial, removeMaterial, storeMaterial, type Imported } from '../storage/materials';
import { Field, ProgressBar, Segmented } from './controls';
import { useMore } from './More';
import { Icon } from './Icon';
import { PlanSession } from './PlanSession';
import { Block } from './StudyBits';

const Reader = lazy(() => import('./Reader'));
const KnowledgeMore = lazy(() => import('./KnowledgeMore'));

const TABS: readonly KbTab[] = ['library', 'notes', 'cards', 'quotes'];
const ACCEPT = '.pdf,.epub,.txt,.md,.html,.htm';

/** Fields common to every material: what it is called, who wrote it, where it is filed and where it came from. */
function MaterialForm({ material, draft, onDone }: { material: KbMaterial | null; draft: { kind: MaterialKind; imported?: Imported; file?: File } | null; onDone: (saved: boolean) => void }) {
  const { data, dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const kind = material?.kind ?? draft?.kind ?? 'paper';
  const guess = draft?.file ? draft.file.name.replace(/\.[^.]+$/, '') : '';
  const [title, setTitle] = useState(material?.title ?? (draft?.imported?.title || guess));
  const [author, setAuthor] = useState(material?.author ?? draft?.imported?.author ?? '');
  const [category, setCategory] = useState(material?.category ?? '');
  const [tags, setTags] = useState((material?.tags ?? []).join(', '));
  const [source, setSource] = useState(material?.source ?? '');
  const [note, setNote] = useState(material?.note ?? '');
  const [goalId, setGoalId] = useState(material?.goalId ?? '');
  const [pages, setPages] = useState(String(material?.parts || ''));
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pasted = kind === 'article' && !material && !draft?.imported;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) return setError(t('kb.err.title'));
    const parts = kind === 'paper' ? Math.round(Number(pages)) || 0 : 0;
    if (kind === 'paper' && (parts < 0 || parts > 100_000)) return setError(t('kb.err.pages'));
    const common = { title: title.trim().slice(0, KB_LIMITS.title), author: author.trim(), category: category.trim(), tags: parseTags(tags), source: source.trim(), note, goalId: goalId || null };
    if (material) {
      dispatch({ type: 'kb/save', list: 'materials', item: { ...material, ...common, ...(kind === 'paper' ? { parts, position: Math.min(material.position, parts) } : {}) } });
      return onDone(true);
    }
    const id = newId();
    let imported = draft?.imported;
    if (pasted) {
      if (text.trim().length < 20) return setError(t('kb.err.text'));
      imported = pastedArticle(text);
    }
    if (kind !== 'paper') {
      if (!imported) return setError(t('kb.err.read'));
      setBusy(true);
      const stored = await storeMaterial(id, draft?.file ?? null, imported.sections);
      setBusy(false);
      if (!stored) return setError(t('kb.err.store'));
    }
    dispatch({
      type: 'kb/save', list: 'materials',
      item: { id, kind, ...common, state: 'planned', parts: kind === 'paper' ? parts : (imported?.parts ?? 0), position: 0, size: draft?.file?.size ?? 0, fileName: draft?.file?.name ?? '', chars: imported?.chars ?? 0, addedAt: today, openedAt: null, finishedAt: null },
    });
    onDone(true);
  };
  return (
    <form className="stack sub-form" onSubmit={(e) => void submit(e)} noValidate>
      {draft?.imported && <p className="hint">{t(draft.imported.kind === 'pdf' ? 'kb.readPdf' : 'kb.readText', { n: draft.imported.parts, chars: draft.imported.chars.toLocaleString(i18n.locale) })}{draft.imported.kind === 'pdf' && draft.imported.chars === 0 ? ` ${t('kb.noTextLayer')}` : ''}</p>}
      <Field label={t('kb.title')}>{(id) => <input id={id} value={title} maxLength={KB_LIMITS.title} onChange={(e) => { setTitle(e.target.value); setError(''); }} />}</Field>
      <Field label={t('kb.author')}>{(id) => <input id={id} value={author} maxLength={KB_LIMITS.title} onChange={(e) => setAuthor(e.target.value)} />}</Field>
      {pasted && <Field label={t('kb.articleText')} hint={t('kb.articleHint')}>{(id) => <textarea id={id} rows={8} value={text} onChange={(e) => { setText(e.target.value); setError(''); }} />}</Field>}
      {kind === 'paper' && <Field label={t('kb.pages')} hint={t('kb.pagesHint')}>{(id) => <input id={id} type="number" min={0} max={100000} value={pages} onChange={(e) => setPages(e.target.value)} />}</Field>}
      <Field label={t('kb.category')}>{(id) => (<><input id={id} list={`${id}-list`} value={category} maxLength={80} onChange={(e) => setCategory(e.target.value)} /><datalist id={`${id}-list`}>{categoriesOf(data.kb).map((c) => <option key={c} value={c} />)}</datalist></>)}</Field>
      <Field label={t('kb.tags')} hint={t('kb.tagsHint')}>{(id) => <input id={id} value={tags} onChange={(e) => setTags(e.target.value)} />}</Field>
      <Field label={t('kb.source')} hint={t('kb.sourceHint')}>{(id) => <input id={id} value={source} maxLength={500} onChange={(e) => setSource(e.target.value)} />}</Field>
      <Field label={t('kb.note')}>{(id) => <textarea id={id} rows={2} value={note} maxLength={5000} onChange={(e) => setNote(e.target.value)} />}</Field>
      {data.goals.length > 0 && (
        <Field label={t('kb.goal')} hint={t('kb.goalHint')}>{(id) => (
          <select id={id} value={goalId} onChange={(e) => setGoalId(e.target.value)}>
            <option value="">{t('kb.noGoal')}</option>
            {data.goals.filter((g) => g.state !== 'archived' || g.id === goalId).map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}
          </select>
        )}</Field>
      )}
      {error && <p className="notice error" role="alert">{error}</p>}
      <div className="actions">
        <button type="submit" className="button primary" disabled={busy}>{t(material ? 'common.save' : 'kb.add')}</button>
        <button type="button" className="button" onClick={() => onDone(false)}>{t('common.cancel')}</button>
      </div>
    </form>
  );
}

function MaterialCard({ material, onRead }: { material: KbMaterial; onRead: () => void }) {
  const { data, dispatch, today, i18n, openKb, setKbTab } = useStore();
  const { t } = i18n;
  const [edit, setEdit] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const percent = readPercent(material);
  const readable = material.kind !== 'paper';
  const summary = data.kb.notes.find((n) => n.kind === 'summary' && n.materialId === material.id);
  const setState = (state: MaterialState) => dispatch({ type: 'kb/save', list: 'materials', item: { ...material, state, finishedAt: state === 'done' ? today : null } });
  const setPage = (value: string) => {
    const position = Math.max(0, Math.min(Math.round(Number(value)) || 0, material.parts || 100_000));
    dispatch({ type: 'kb/position', id: material.id, position });
  };
  const openSummary = () => {
    if (summary) return openKb({ type: 'note', id: summary.id });
    const id = newId();
    dispatch({ type: 'kb/save', list: 'notes', item: { id, kind: 'summary', title: t('kb.summaryOf', { title: material.title }).slice(0, KB_LIMITS.title), body: '', category: material.category, tags: [], materialId: material.id, pinned: false, createdAt: today, updatedAt: today } });
    setKbTab('notes');
    openKb({ type: 'note', id });
  };
  const facts = [t(`kb.kind.${material.kind}` as Key), material.author, material.category, material.size > 0 ? (material.size >= 1024 * 1024 ? t('kb.mb', { n: (material.size / 1024 / 1024).toFixed(1) }) : t('kb.kbytes', { n: Math.max(1, Math.round(material.size / 1024)) })) : '', material.parts > 0 ? t(material.kind === 'pdf' || material.kind === 'paper' ? 'kb.nPages' : 'kb.nParts', { n: material.parts }) : ''].filter(Boolean);
  return (
    <li className={material.state === 'done' || material.state === 'paused' ? 'goal resting' : 'goal'}>
      <div className="goal-head">
        <div>
          <h2>{material.title}</h2>
          <p className="muted">{facts.join(' · ')}</p>
        </div>
        {readable && <button type="button" className="button primary small" aria-label={t('kb.readOf', { title: material.title })} onClick={onRead}>{t(material.position > 0 && material.state !== 'done' ? 'kb.continue' : 'kb.read')}</button>}
      </div>
      {material.tags.length > 0 && <p className="tags">{material.tags.map((tag) => <span key={tag} className="tag">#{tag}</span>)}</p>}
      {material.note && <p className="goal-note">{material.note}</p>}
      {material.source && <p className="muted">{t('kb.sourceIs', { source: material.source })}</p>}
      {percent === null ? <p className="muted">{t('kb.noLength')}</p> : <ProgressBar percent={percent} label={t('kb.progressOf', { title: material.title })} />}
      <div className="plan-form">
        <Field label={t('kb.state')}>{(id) => (
          <select id={id} value={material.state} onChange={(e) => setState(e.target.value as MaterialState)}>
            {MATERIAL_STATES.map((s) => <option key={s} value={s}>{t(`kb.state.${s}` as Key)}</option>)}
          </select>
        )}</Field>
        {!readable && material.state !== 'done' && <Field label={t('kb.pageNow')}>{(id) => <input id={id} type="number" min={0} max={material.parts || 100000} value={material.position} onChange={(e) => setPage(e.target.value)} />}</Field>}
      </div>
      {edit && <MaterialForm material={material} draft={null} onDone={() => setEdit(false)} />}
      <div className="actions">
        <button type="button" className="button small" aria-label={`${t(summary ? 'kb.summaryOpen' : 'kb.summaryNew')}: ${material.title}`} onClick={openSummary}>{t(summary ? 'kb.summaryOpen' : 'kb.summaryNew')}</button>
        {!edit && <button type="button" className="button small" aria-label={t('kb.editOf', { title: material.title })} onClick={() => setEdit(true)}>{t('common.edit')}</button>}
        {!confirm && <button type="button" className="button small" aria-label={t('kb.deleteOf', { title: material.title })} onClick={() => setConfirm(true)}>{t('common.delete')}</button>}
      </div>
      {material.state !== 'done' && <PlanSession title={t('kb.planTitle', { title: material.title })} label={t('kb.planOf', { title: material.title })} goalId={material.goalId} />}
      {confirm && (
        <div className="notice warn" role="alert">
          <span>{t('kb.deleteConfirm')}</span>
          <div className="actions">
            <button type="button" className="button danger small" onClick={() => { void removeMaterial(material.id); dispatch({ type: 'kb/delete', list: 'materials', id: material.id }); }}>{t('kb.deleteYes')}</button>
            <button type="button" className="button small" onClick={() => setConfirm(false)}>{t('common.cancel')}</button>
          </div>
        </div>
      )}
    </li>
  );
}

function Library({ onRead }: { onRead: (id: string, part?: number) => void }) {
  const { data, i18n } = useStore();
  const { t } = i18n;
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<{ kind: MaterialKind; imported?: Imported; file?: File } | null>(null);
  const [progress, setProgress] = useState('');
  const [message, setMessage] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);
  const [state, setState] = useState<'all' | MaterialState>('all');
  const [category, setCategory] = useState('');
  const [tag, setTag] = useState('');
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setMessage(null);
    setDraft(null);
    setProgress(t('kb.reading', { name: file.name }));
    try {
      const imported = await readMaterial(file, (done, total) => setProgress(t('kb.readingPage', { done, total })));
      setDraft({ kind: imported.kind, imported, file });
    } catch (error) {
      setMessage({ text: t(`kb.err.file.${error instanceof Error ? error.message : 'read'}` as Key), tone: 'error' });
    }
    setProgress('');
    if (input.current) input.current.value = '';
  };
  const { materials } = data.kb;
  const order = (m: KbMaterial) => ['reading', 'planned', 'paused', 'done'].indexOf(m.state);
  const shown = materials
    .filter((m) => (state === 'all' || m.state === state) && (category === '' || m.category === category) && (tag === '' || m.tags.includes(tag)))
    .sort((a, b) => order(a) - order(b) || (b.openedAt ?? '').localeCompare(a.openedAt ?? '') || a.title.localeCompare(b.title));
  const portion = useMore(shown);
  const categories = [...new Set(materials.map((m) => m.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const tags = [...new Set(materials.flatMap((m) => m.tags))].sort((a, b) => a.localeCompare(b));
  return (
    <div className="stack">
      <div className="actions">
        <button type="button" className="button primary" onClick={() => input.current?.click()}><Icon name="plus" size={18} /> {t('kb.addFile')}</button>
        <button type="button" className="button" onClick={() => { setMessage(null); setDraft({ kind: 'article' }); }}>{t('kb.addArticle')}</button>
        <button type="button" className="button" onClick={() => { setMessage(null); setDraft({ kind: 'paper' }); }}>{t('kb.addPaper')}</button>
        <input ref={input} type="file" accept={ACCEPT} className="visually-hidden" aria-label={t('kb.fileInput')} onChange={(e) => void pick(e.target.files?.[0])} />
      </div>
      <p className="hint">{t('kb.legal')}</p>
      {progress && <p className="notice" role="status">{progress}</p>}
      {message && <p className={`notice ${message.tone}`} role={message.tone === 'error' ? 'alert' : 'status'}>{message.text}</p>}
      {draft && (
        <Block title={t(draft.kind === 'article' && !draft.file ? 'kb.addArticle' : draft.kind === 'paper' ? 'kb.addPaper' : 'kb.newMaterial')}>
          <MaterialForm key={draft.file?.name ?? draft.kind} material={null} draft={draft} onDone={(saved) => { setDraft(null); if (saved) setMessage({ text: t('kb.added'), tone: 'ok' }); }} />
        </Block>
      )}
      {materials.length === 0 && !draft && (
        <div className="empty">
          <h2>{t('kb.empty.title')}</h2>
          <p>{t('kb.empty.text')}</p>
        </div>
      )}
      {materials.length > 0 && (
        <div className="plan-form">
          <Field label={t('kb.filter.state')}>{(id) => (
            <select id={id} value={state} onChange={(e) => setState(e.target.value as 'all' | MaterialState)}>
              <option value="all">{t('kb.filter.all')}</option>
              {MATERIAL_STATES.map((s) => <option key={s} value={s}>{t(`kb.state.${s}` as Key)}</option>)}
            </select>
          )}</Field>
          {categories.length > 0 && <Field label={t('kb.category')}>{(id) => <select id={id} value={category} onChange={(e) => setCategory(e.target.value)}><option value="">{t('kb.filter.any')}</option>{categories.map((c) => <option key={c} value={c}>{c}</option>)}</select>}</Field>}
          {tags.length > 0 && <Field label={t('kb.tag')}>{(id) => <select id={id} value={tag} onChange={(e) => setTag(e.target.value)}><option value="">{t('kb.filter.any')}</option>{tags.map((x) => <option key={x} value={x}>{x}</option>)}</select>}</Field>}
        </div>
      )}
      {materials.length > 0 && shown.length === 0 && <p className="muted">{t('kb.filter.none')}</p>}
      <ul className="goals">
        {portion.shown.map((m) => <MaterialCard key={m.id} material={m} onRead={() => onRead(m.id)} />)}
      </ul>
      {portion.more}
    </div>
  );
}

/** Search over everything in the centre. Titles, notes, quotes and cards answer at once; the text of materials is read from the device one by one. */
function Search({ query, onOpen }: { query: string; onOpen: (hit: Hit) => void }) {
  const { data, i18n } = useStore();
  const { t } = i18n;
  const [text, setText] = useState<{ query: string; hits: Hit[]; done: boolean }>({ query: '', hits: [], done: false });
  const materials = data.kb.materials;
  useEffect(() => {
    let live = true;
    setText({ query, hits: [], done: false });
    void (async () => {
      const found: Hit[] = [];
      for (const m of materials) {
        if (m.chars === 0) continue;
        const sections: Section[] = await loadSections(m.id);
        if (!live) return;
        found.push(...searchSections(m, sections, query, 8));
        setText({ query, hits: [...found], done: false });
      }
      if (live) setText({ query, hits: found, done: true });
    })();
    return () => {
      live = false;
    };
  }, [query, materials]);
  const quick = searchKb(data.kb, query);
  const all = [...quick, ...(text.query === query ? text.hits : [])];
  const place = (hit: Hit) => (hit.part === undefined ? '' : ` · ${t('kb.place', { n: hit.part + 1 })}`);
  return (
    <Block title={t('kb.search.results')} meta={text.done || text.query !== query ? t('kb.search.found', { n: all.length }) : t('kb.search.going')}>
      {all.length === 0 && text.done && <p className="muted">{t('kb.search.none')}</p>}
      <ul className="rows">
        {all.map((hit, i) => (
          <li key={`${hit.type}-${hit.id}-${hit.part ?? ''}-${i}`}>
            <button type="button" className="row-open" onClick={() => onOpen(hit)}>
              <strong>{hit.title || t('kb.untitled')}</strong>
              <span className="muted">{t(`kb.hit.${hit.type}` as Key)}{place(hit)}</span>
              <span>{hit.snippet}</span>
            </button>
          </li>
        ))}
      </ul>
    </Block>
  );
}

export function KnowledgeView() {
  const { data, i18n, kbTab, setKbTab, kbTarget, openKb } = useStore();
  const { t } = i18n;
  const tabs = TABS.filter((tab) => !data.settings.hiddenSections.includes(`kb.${tab}`));
  const tab = tabs.includes(kbTab) ? kbTab : tabs[0];
  const content = useDeferredValue(tab);
  const [query, setQuery] = useState('');
  const search = useDeferredValue(query.trim());
  const reading = kbTarget?.type === 'material' ? data.kb.materials.find((m) => m.id === kbTarget.id && m.kind !== 'paper') : undefined;
  const open = (hit: Hit) => {
    setQuery('');
    if (hit.type === 'note') return openKb({ type: 'note', id: hit.id });
    if (hit.type === 'card') return setKbTab('cards');
    if (hit.type === 'quote') {
      const quote = data.kb.quotes.find((q) => q.id === hit.id);
      const material = data.kb.materials.find((m) => m.id === quote?.materialId);
      if (material && material.kind !== 'paper') return openKb({ type: 'material', id: material.id, ...(quote?.part === null || quote?.part === undefined ? {} : { part: quote.part }) });
      return setKbTab('quotes');
    }
    const material = data.kb.materials.find((m) => m.id === hit.id);
    if (material && material.kind !== 'paper') return openKb({ type: 'material', id: hit.id, ...(hit.part === undefined ? {} : { part: hit.part }) });
    openKb(null);
    setKbTab('library');
  };
  if (reading && kbTarget?.type === 'material') {
    return (
      <section className="view study-view kb-view">
        <Suspense fallback={<p className="muted">{t('app.loading')}</p>}>
          <Reader key={reading.id} material={reading} start={kbTarget.part} onClose={() => openKb(null)} />
        </Suspense>
      </section>
    );
  }
  return (
    <section className="view study-view kb-view">
      <header className="view-head">
        <h1>{t('kb.heading')}</h1>
      </header>
      <div className="kb-search">
        <Field label={t('kb.search')} hint={t('kb.search.hint')}>{(id) => <input id={id} type="search" value={query} maxLength={200} onChange={(e) => setQuery(e.target.value)} />}</Field>
      </div>
      {search.length >= 2 ? <Search query={search} onOpen={open} /> : (
        <>
          {tabs.length > 1 && (
            <div className="cal-bar">
              <Segmented label={t('kb.tab')} value={tab ?? 'library'} onChange={(next) => { openKb(null); setKbTab(next); }} options={tabs.map((x) => ({ value: x, label: t(`kb.tab.${x}`) }))} />
            </div>
          )}
          {tabs.length === 0 && <p className="empty">{t('sec.allHidden')}</p>}
          <Suspense fallback={<p className="muted">{t('app.loading')}</p>}>
            {content === 'library' && <Library onRead={(id, part) => openKb({ type: 'material', id, ...(part === undefined ? {} : { part }) })} />}
            {content && content !== 'library' && <KnowledgeMore tab={content} />}
          </Suspense>
        </>
      )}
    </section>
  );
}

/** A form for a quote; used by the reader and by the list of quotes. */
export function QuoteForm({ quote, materialId, part, text = '', onDone }: { quote: KbQuote | null; materialId: string | null; part: number | null; text?: string; onDone: () => void }) {
  const { data, dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const [value, setValue] = useState(quote?.text ?? text);
  const [note, setNote] = useState(quote?.note ?? '');
  const [tags, setTags] = useState((quote?.tags ?? []).join(', '));
  const [from, setFrom] = useState(quote?.materialId ?? materialId ?? '');
  const [page, setPage] = useState(quote?.part !== null && quote?.part !== undefined ? String(quote.part + 1) : part !== null ? String(part + 1) : '');
  const [error, setError] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!value.trim()) return setError(t('kb.err.quote'));
    const n = Math.round(Number(page));
    dispatch({ type: 'kb/save', list: 'quotes', item: { id: quote?.id ?? newId(), materialId: from || null, part: from && n >= 1 ? n - 1 : null, text: value.trim().slice(0, KB_LIMITS.quote), note, tags: parseTags(tags), createdAt: quote?.createdAt ?? today } });
    onDone();
  };
  return (
    <form className="stack sub-form" onSubmit={submit} noValidate>
      <Field label={t('kb.quote.text')}>{(id) => <textarea id={id} rows={4} value={value} maxLength={KB_LIMITS.quote} onChange={(e) => { setValue(e.target.value); setError(''); }} />}</Field>
      {materialId === null && (
        <div className="plan-form">
          <Field label={t('kb.quote.from')}>{(id) => (
            <select id={id} value={from} onChange={(e) => setFrom(e.target.value)}>
              <option value="">{t('kb.quote.noMaterial')}</option>
              {data.kb.materials.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
            </select>
          )}</Field>
          {from && <Field label={t('kb.quote.page')}>{(id) => <input id={id} type="number" min={1} value={page} onChange={(e) => setPage(e.target.value)} />}</Field>}
        </div>
      )}
      <Field label={t('kb.quote.note')}>{(id) => <input id={id} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />}</Field>
      <Field label={t('kb.tags')}>{(id) => <input id={id} value={tags} onChange={(e) => setTags(e.target.value)} />}</Field>
      {error && <p className="notice error" role="alert">{error}</p>}
      <div className="actions">
        <button type="submit" className="button primary">{t('kb.quote.save')}</button>
        <button type="button" className="button" onClick={onDone}>{t('common.cancel')}</button>
      </div>
    </form>
  );
}

