import { AskAi } from './AskAi';
import { useState, type FormEvent } from 'react';
import { newId } from '../domain/defaults';
import { backlinks, bodyParts, categoriesOf, decksOf, dueCards, fold, KB_LIMITS, nextInterval, noteByTitle, parseTags, CARD_GRADES } from '../domain/kb';
import type { CardGrade, KbCard, KbNote, KbQuote } from '../domain/types';
import type { Key } from '../i18n';
import { useStore, type KbTab } from '../state/store';
import { Field } from './controls';
import { Icon } from './Icon';
import { QuoteForm } from './KnowledgeView';
import { PlanSession } from './PlanSession';
import { Block } from './StudyBits';

type CardDraft = { card: KbCard | null; front?: string; back?: string; noteId?: string | null; materialId?: string | null };

export function CardForm({ draft, onDone }: { draft: CardDraft; onDone: () => void }) {
  const { data, dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const [front, setFront] = useState(draft.card?.front ?? draft.front ?? '');
  const [back, setBack] = useState(draft.card?.back ?? draft.back ?? '');
  const [deck, setDeck] = useState(draft.card?.deck ?? '');
  const [error, setError] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!front.trim() || !back.trim()) return setError(t('kb.err.card'));
    const base = draft.card ?? { id: newId(), noteId: draft.noteId ?? null, materialId: draft.materialId ?? null, createdAt: today, due: today, interval: 0, reviews: 0, lastAt: null, paused: false };
    dispatch({ type: 'kb/save', list: 'cards', item: { ...base, front: front.trim().slice(0, KB_LIMITS.card), back: back.trim().slice(0, KB_LIMITS.card), deck: deck.trim().slice(0, 80) } });
    onDone();
  };
  return (
    <form className="stack sub-form" onSubmit={submit} noValidate>
      <Field label={t('kb.card.front')}>{(id) => <textarea id={id} rows={2} value={front} maxLength={KB_LIMITS.card} onChange={(e) => { setFront(e.target.value); setError(''); }} />}</Field>
      <Field label={t('kb.card.back')}>{(id) => <textarea id={id} rows={3} value={back} maxLength={KB_LIMITS.card} onChange={(e) => { setBack(e.target.value); setError(''); }} />}</Field>
      <Field label={t('kb.card.deck')} hint={t('kb.card.deckHint')}>{(id) => (<><input id={id} list={`${id}-list`} value={deck} maxLength={80} onChange={(e) => setDeck(e.target.value)} /><datalist id={`${id}-list`}>{decksOf(data.kb.cards).map((d) => <option key={d} value={d} />)}</datalist></>)}</Field>
      {error && <p className="notice error" role="alert">{error}</p>}
      <div className="actions">
        <button type="submit" className="button primary">{t('kb.card.save')}</button>
        <button type="button" className="button" onClick={onDone}>{t('common.cancel')}</button>
      </div>
    </form>
  );
}

function NoteForm({ note, title = '', onDone }: { note: KbNote | null; title?: string; onDone: (id: string | null) => void }) {
  const { data, dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const [name, setName] = useState(note?.title ?? title);
  const [kind, setKind] = useState<KbNote['kind']>(note?.kind ?? 'note');
  const [body, setBody] = useState(note?.body ?? '');
  const [category, setCategory] = useState(note?.category ?? '');
  const [tags, setTags] = useState((note?.tags ?? []).join(', '));
  const [materialId, setMaterialId] = useState(note?.materialId ?? '');
  const [error, setError] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return setError(t('kb.err.title'));
    // Links find a note by its title, so two notes may not share one.
    if (data.kb.notes.some((n) => n.id !== note?.id && fold(n.title) === fold(name.trim()))) return setError(t('kb.err.noteTaken'));
    const id = note?.id ?? newId();
    dispatch({ type: 'kb/save', list: 'notes', item: { id, kind, title: name.trim().slice(0, KB_LIMITS.title), body: body.slice(0, KB_LIMITS.note), category: category.trim(), tags: parseTags(tags), materialId: materialId || null, pinned: note?.pinned ?? false, createdAt: note?.createdAt ?? today, updatedAt: today } });
    onDone(id);
  };
  return (
    <form className="stack sub-form" onSubmit={submit} noValidate>
      <Field label={t('kb.title')}>{(id) => <input id={id} value={name} maxLength={KB_LIMITS.title} onChange={(e) => { setName(e.target.value); setError(''); }} />}</Field>
      <div className="plan-form">
        <Field label={t('kb.note.kind')}>{(id) => <select id={id} value={kind} onChange={(e) => setKind(e.target.value as KbNote['kind'])}><option value="note">{t('kb.note.kind.note')}</option><option value="summary">{t('kb.note.kind.summary')}</option></select>}</Field>
        {data.kb.materials.length > 0 && (
          <Field label={t('kb.note.material')}>{(id) => (
            <select id={id} value={materialId} onChange={(e) => setMaterialId(e.target.value)}>
              <option value="">{t('kb.quote.noMaterial')}</option>
              {data.kb.materials.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
            </select>
          )}</Field>
        )}
      </div>
      <Field label={t('kb.note.body')} hint={t('kb.note.bodyHint')}>{(id) => <textarea id={id} rows={12} value={body} maxLength={KB_LIMITS.note} onChange={(e) => setBody(e.target.value)} />}</Field>
      <Field label={t('kb.category')}>{(id) => (<><input id={id} list={`${id}-list`} value={category} maxLength={80} onChange={(e) => setCategory(e.target.value)} /><datalist id={`${id}-list`}>{categoriesOf(data.kb).map((c) => <option key={c} value={c} />)}</datalist></>)}</Field>
      <Field label={t('kb.tags')} hint={t('kb.tagsHint')}>{(id) => <input id={id} value={tags} onChange={(e) => setTags(e.target.value)} />}</Field>
      {error && <p className="notice error" role="alert">{error}</p>}
      <div className="actions">
        <button type="submit" className="button primary">{t('kb.note.save')}</button>
        <button type="button" className="button" onClick={() => onDone(null)}>{t('common.cancel')}</button>
      </div>
    </form>
  );
}

function NotePage({ note, onNew }: { note: KbNote; onNew: (title: string) => void }) {
  const { data, dispatch, i18n, openKb } = useStore();
  const { t } = i18n;
  const [edit, setEdit] = useState(false);
  const [card, setCard] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const material = data.kb.materials.find((m) => m.id === note.materialId);
  const back = backlinks(data.kb.notes, note);
  const facts = [t(`kb.note.kind.${note.kind}` as Key), note.category, t('kb.note.updated', { date: i18n.date(note.updatedAt, { day: 'numeric', month: 'long', year: 'numeric' }) })].filter(Boolean);
  if (edit) return <Block title={t('kb.note.edit')}><NoteForm note={note} onDone={() => setEdit(false)} /></Block>;
  return (
    <div className="stack">
      <div className="actions">
        <button type="button" className="button" onClick={() => openKb(null)}><Icon name="left" size={18} /> {t('kb.note.all')}</button>
      </div>
      <Block title={note.title} meta={facts.join(' · ')}>
        {note.tags.length > 0 && <p className="tags">{note.tags.map((tag) => <span key={tag} className="tag">#{tag}</span>)}</p>}
        {material && (
          <p className="muted">
            {t('kb.note.about')}{' '}
            {material.kind === 'paper' ? material.title : <button type="button" className="link" onClick={() => openKb({ type: 'material', id: material.id })}>{material.title}</button>}
          </p>
        )}
        {note.body.trim() === '' ? <p className="muted">{t('kb.note.empty')}</p> : (
          <div className="note-body">
            {bodyParts(note.body).map((piece, i) => {
              if ('text' in piece) return <span key={i}>{piece.text}</span>;
              const target = noteByTitle(data.kb.notes, piece.link);
              return target
                ? <button key={i} type="button" className="link" onClick={() => openKb({ type: 'note', id: target.id })}>{target.title}</button>
                : <button key={i} type="button" className="link missing" aria-label={t('kb.note.create', { title: piece.link })} onClick={() => onNew(piece.link)}>{piece.link}</button>;
            })}
          </div>
        )}
        <div className="actions">
          <button type="button" className="button small" onClick={() => setEdit(true)}>{t('common.edit')}</button>
          <button type="button" className="button small" onClick={() => dispatch({ type: 'kb/save', list: 'notes', item: { ...note, pinned: !note.pinned } })}>{t(note.pinned ? 'kb.note.unpin' : 'kb.note.pin')}</button>
          <button type="button" className="button small" onClick={() => setCard(true)}>{t('kb.note.card')}</button>
          {note.body.trim() !== '' && <AskAi label="ai.ask.note" draft={() => ({ mode: 'teacher', prompt: t('ai.prompt.note'), document: { title: note.title, text: note.body } })} />}
          {!confirm && <button type="button" className="button small" onClick={() => setConfirm(true)}>{t('common.delete')}</button>}
        </div>
        {confirm && (
          <div className="notice warn" role="alert">
            <span>{t('kb.note.deleteConfirm')}</span>
            <div className="actions">
              <button type="button" className="button danger small" onClick={() => { dispatch({ type: 'kb/delete', list: 'notes', id: note.id }); openKb(null); }}>{t('kb.deleteYes')}</button>
              <button type="button" className="button small" onClick={() => setConfirm(false)}>{t('common.cancel')}</button>
            </div>
          </div>
        )}
      </Block>
      {card && <Block title={t('kb.card.new')}><CardForm draft={{ card: null, noteId: note.id, materialId: note.materialId, front: note.title }} onDone={() => setCard(false)} /></Block>}
      <Block title={t('kb.note.backlinks')}>
        {back.length === 0 ? <p className="muted">{t('kb.note.noBacklinks')}</p> : (
          <ul className="rows">
            {back.map((n) => <li key={n.id}><button type="button" className="row-open" onClick={() => openKb({ type: 'note', id: n.id })}><strong>{n.title}</strong></button></li>)}
          </ul>
        )}
      </Block>
    </div>
  );
}

function Notes() {
  const { data, i18n, kbTarget, openKb } = useStore();
  const { t } = i18n;
  const [form, setForm] = useState<{ title: string } | null>(null);
  const [kind, setKind] = useState<'all' | KbNote['kind']>('all');
  const [category, setCategory] = useState('');
  const [tag, setTag] = useState('');
  const { notes } = data.kb;
  const opened = kbTarget?.type === 'note' ? notes.find((n) => n.id === kbTarget.id) : undefined;
  if (form) return <Block title={t('kb.note.new')}><NoteForm key={form.title} note={null} title={form.title} onDone={(id) => { setForm(null); if (id) openKb({ type: 'note', id }); }} /></Block>;
  if (opened) return <NotePage key={opened.id} note={opened} onNew={(title) => setForm({ title })} />;
  const categories = [...new Set(notes.map((n) => n.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const tags = [...new Set(notes.flatMap((n) => n.tags))].sort((a, b) => a.localeCompare(b));
  const shown = notes
    .filter((n) => (kind === 'all' || n.kind === kind) && (category === '' || n.category === category) && (tag === '' || n.tags.includes(tag)))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt) || a.title.localeCompare(b.title));
  return (
    <div className="stack">
      <div className="actions">
        <button type="button" className="button primary" onClick={() => setForm({ title: '' })}><Icon name="plus" size={18} /> {t('kb.note.new')}</button>
      </div>
      {notes.length === 0 ? (
        <div className="empty">
          <h2>{t('kb.note.emptyTitle')}</h2>
          <p>{t('kb.note.emptyText')}</p>
        </div>
      ) : (
        <div className="plan-form">
          <Field label={t('kb.note.kind')}>{(id) => <select id={id} value={kind} onChange={(e) => setKind(e.target.value as 'all' | KbNote['kind'])}><option value="all">{t('kb.filter.all')}</option><option value="note">{t('kb.note.kind.note')}</option><option value="summary">{t('kb.note.kind.summary')}</option></select>}</Field>
          {categories.length > 0 && <Field label={t('kb.category')}>{(id) => <select id={id} value={category} onChange={(e) => setCategory(e.target.value)}><option value="">{t('kb.filter.any')}</option>{categories.map((c) => <option key={c} value={c}>{c}</option>)}</select>}</Field>}
          {tags.length > 0 && <Field label={t('kb.tag')}>{(id) => <select id={id} value={tag} onChange={(e) => setTag(e.target.value)}><option value="">{t('kb.filter.any')}</option>{tags.map((x) => <option key={x} value={x}>{x}</option>)}</select>}</Field>}
        </div>
      )}
      {notes.length > 0 && shown.length === 0 && <p className="muted">{t('kb.filter.none')}</p>}
      <ul className="rows panel">
        {shown.map((n) => (
          <li key={n.id}>
            <button type="button" className="row-open" onClick={() => openKb({ type: 'note', id: n.id })}>
              <strong>{n.title}</strong>
              <span className="muted">{[n.pinned ? t('kb.note.pinned') : '', t(`kb.note.kind.${n.kind}` as Key), n.category, ...n.tags.map((x) => `#${x}`)].filter(Boolean).join(' · ')}</span>
              {n.body.trim() && <span>{n.body.trim().replace(/\s+/g, ' ').slice(0, 140)}</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One sitting with the cards whose day has come. The list is fixed when the sitting starts and can be left at any moment. */
function Sitting({ ids, onEnd }: { ids: string[]; onEnd: () => void }) {
  const { data, dispatch, i18n } = useStore();
  const { t } = i18n;
  const [index, setIndex] = useState(0);
  const [shown, setShown] = useState(false);
  const card = data.kb.cards.find((c) => c.id === ids[index]);
  const gap = (grade: CardGrade) => (card ? t('kb.card.inDays', { n: nextInterval(card, grade) }) : '');
  if (!card) {
    return (
      <Block title={t('kb.card.sitting')}>
        <p role="status">{t('kb.card.sittingDone', { n: ids.length })}</p>
        <div className="actions"><button type="button" className="button primary" onClick={onEnd}>{t('kb.card.back2list')}</button></div>
      </Block>
    );
  }
  const grade = (value: CardGrade) => {
    dispatch({ type: 'kb/grade', id: card.id, grade: value });
    setShown(false);
    setIndex(index + 1);
  };
  return (
    <Block title={t('kb.card.sitting')} meta={t('kb.card.nOf', { i: index + 1, n: ids.length })}>
      {card.deck && <p className="muted">{card.deck}</p>}
      <p className="card-face">{card.front}</p>
      {shown ? (
        <>
          <p className="card-face card-answer" role="status">{card.back}</p>
          <div className="actions">
            {CARD_GRADES.map((g) => <button key={g} type="button" className="button" onClick={() => grade(g)}>{t(`kb.card.grade.${g}` as Key)} <span className="muted">{gap(g)}</span></button>)}
          </div>
        </>
      ) : (
        <div className="actions"><button type="button" className="button primary" onClick={() => setShown(true)}>{t('kb.card.show')}</button></div>
      )}
      <div className="actions"><button type="button" className="button small" onClick={onEnd}>{t('kb.card.stop')}</button></div>
    </Block>
  );
}

function Cards() {
  const { data, dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const [form, setForm] = useState<CardDraft | null>(null);
  const [deck, setDeck] = useState('');
  const [limit, setLimit] = useState(20);
  const [sitting, setSitting] = useState<string[] | null>(null);
  const { cards } = data.kb;
  const decks = decksOf(cards);
  const due = dueCards(cards, today, deck);
  if (sitting) return <Sitting ids={sitting} onEnd={() => setSitting(null)} />;
  const shown = cards.filter((c) => deck === '' || c.deck === deck).sort((a, b) => a.due.localeCompare(b.due) || a.front.localeCompare(b.front));
  return (
    <div className="stack">
      <div className="actions">
        <button type="button" className="button primary" onClick={() => setForm({ card: null })}><Icon name="plus" size={18} /> {t('kb.card.new')}</button>
      </div>
      {form && <Block title={t(form.card ? 'kb.card.edit' : 'kb.card.new')}><CardForm key={form.card?.id ?? 'new'} draft={form} onDone={() => setForm(null)} /></Block>}
      {cards.length === 0 && !form ? (
        <div className="empty">
          <h2>{t('kb.card.emptyTitle')}</h2>
          <p>{t('kb.card.emptyText')}</p>
        </div>
      ) : cards.length > 0 && (
        <Block title={t('kb.card.today')} meta={t('kb.card.waiting', { n: due.length })}>
          <p className="hint">{t('kb.card.calm')}</p>
          <div className="plan-form">
            {decks.length > 0 && <Field label={t('kb.card.deck')}>{(id) => <select id={id} value={deck} onChange={(e) => setDeck(e.target.value)}><option value="">{t('kb.card.allDecks')}</option>{decks.map((d) => <option key={d} value={d}>{d}</option>)}</select>}</Field>}
            <Field label={t('kb.card.limit')}>{(id) => <select id={id} value={limit} onChange={(e) => setLimit(Number(e.target.value))}>{[10, 20, 50].map((n) => <option key={n} value={n}>{n}</option>)}</select>}</Field>
          </div>
          <div className="actions">
            <button type="button" className="button primary" disabled={due.length === 0} onClick={() => setSitting(due.slice(0, limit).map((c) => c.id))}>{t('kb.card.start')}</button>
          </div>
          <PlanSession title={t('kb.card.planTitle')} label={t('kb.card.planLabel')} />
        </Block>
      )}
      {shown.length > 0 && (
        <Block title={t('kb.card.all')} meta={String(shown.length)}>
          <ul className="rows">
            {shown.map((c) => (
              <li key={c.id} className="row-line">
                <div className="row-text">
                  <strong>{c.front}</strong>
                  <span>{c.back}</span>
                  <span className="muted">{[c.deck, c.paused ? t('kb.card.paused') : c.due <= today ? t('kb.card.dueNow') : t('kb.card.dueOn', { date: i18n.date(c.due, { day: 'numeric', month: 'long' }) })].filter(Boolean).join(' · ')}</span>
                </div>
                <div className="actions">
                  <button type="button" className="button small" aria-label={t('kb.card.editOf', { front: c.front })} onClick={() => setForm({ card: c })}>{t('common.edit')}</button>
                  <button type="button" className="button small" aria-label={t(c.paused ? 'kb.card.resumeOf' : 'kb.card.pauseOf', { front: c.front })} onClick={() => dispatch({ type: 'kb/save', list: 'cards', item: { ...c, paused: !c.paused } })}>{t(c.paused ? 'kb.card.resume' : 'kb.card.pause')}</button>
                  <button type="button" className="button small" aria-label={t('kb.card.deleteOf', { front: c.front })} onClick={() => dispatch({ type: 'kb/delete', list: 'cards', id: c.id })}>{t('common.delete')}</button>
                </div>
              </li>
            ))}
          </ul>
        </Block>
      )}
    </div>
  );
}

function Quotes() {
  const { data, dispatch, i18n, openKb } = useStore();
  const { t } = i18n;
  const [form, setForm] = useState<{ quote: KbQuote | null } | null>(null);
  const [card, setCard] = useState<KbQuote | null>(null);
  const [from, setFrom] = useState('');
  const [tag, setTag] = useState('');
  const { quotes, materials } = data.kb;
  const tags = [...new Set(quotes.flatMap((q) => q.tags))].sort((a, b) => a.localeCompare(b));
  const sources = materials.filter((m) => quotes.some((q) => q.materialId === m.id));
  const shown = quotes.filter((q) => (from === '' || q.materialId === from) && (tag === '' || q.tags.includes(tag))).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (
    <div className="stack">
      <div className="actions">
        <button type="button" className="button primary" onClick={() => setForm({ quote: null })}><Icon name="plus" size={18} /> {t('kb.quote.new')}</button>
      </div>
      <p className="hint">{t('kb.quote.hint')}</p>
      {form && <Block title={t(form.quote ? 'kb.quote.edit' : 'kb.quote.new')}><QuoteForm key={form.quote?.id ?? 'new'} quote={form.quote} materialId={null} part={null} onDone={() => setForm(null)} /></Block>}
      {card && <Block title={t('kb.card.new')}><CardForm key={card.id} draft={{ card: null, back: card.text, materialId: card.materialId }} onDone={() => setCard(null)} /></Block>}
      {quotes.length === 0 && !form && (
        <div className="empty">
          <h2>{t('kb.quote.emptyTitle')}</h2>
          <p>{t('kb.quote.emptyText')}</p>
        </div>
      )}
      {quotes.length > 0 && (sources.length > 0 || tags.length > 0) && (
        <div className="plan-form">
          {sources.length > 0 && <Field label={t('kb.quote.from')}>{(id) => <select id={id} value={from} onChange={(e) => setFrom(e.target.value)}><option value="">{t('kb.filter.any')}</option>{sources.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}</select>}</Field>}
          {tags.length > 0 && <Field label={t('kb.tag')}>{(id) => <select id={id} value={tag} onChange={(e) => setTag(e.target.value)}><option value="">{t('kb.filter.any')}</option>{tags.map((x) => <option key={x} value={x}>{x}</option>)}</select>}</Field>}
        </div>
      )}
      <ul className="goals">
        {shown.map((q) => {
          const material = materials.find((m) => m.id === q.materialId);
          const place = material ? `${material.title}${q.part !== null ? ` · ${t('kb.place', { n: q.part + 1 })}` : ''}` : t('kb.quote.noSource');
          return (
            <li key={q.id} className="goal">
              <blockquote className="quote">{q.text}</blockquote>
              <p className="muted">{place}</p>
              {q.note && <p className="goal-note">{q.note}</p>}
              {q.tags.length > 0 && <p className="tags">{q.tags.map((x) => <span key={x} className="tag">#{x}</span>)}</p>}
              <div className="actions">
                {material && material.kind !== 'paper' && <button type="button" className="button small" onClick={() => openKb({ type: 'material', id: material.id, ...(q.part === null ? {} : { part: q.part }) })}>{t('kb.quote.open')}</button>}
                <button type="button" className="button small" onClick={() => setForm({ quote: q })}>{t('common.edit')}</button>
                <button type="button" className="button small" onClick={() => setCard(q)}>{t('kb.note.card')}</button>
                <button type="button" className="button small" onClick={() => dispatch({ type: 'kb/delete', list: 'quotes', id: q.id })}>{t('common.delete')}</button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default function KnowledgeMore({ tab }: { tab: Exclude<KbTab, 'library'> }) {
  if (tab === 'notes') return <Notes />;
  if (tab === 'cards') return <Cards />;
  return <Quotes />;
}
