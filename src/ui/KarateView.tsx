import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { KARATE_INDEX, KARATE_SECTIONS, loadSection, loadTerms, loadTimeline } from '../content/karate';
import { addDays, clampToYear, isValidISO } from '../domain/dates';
import { newId } from '../domain/defaults';
import { eventsOn } from '../domain/events';
import {
  type ArticleBody, type ArticleMeta, articleKey, type Block as ArticleBlock, findArticles, findInBodies, findTerms, parseInline, type SourceRef, type StyleTag, type Term, termKey, type TimelineEvent, trainingInMonth,
} from '../domain/karate';
import type { KarateStyle, Level } from '../domain/types';
import type { Key } from '../i18n';
import { useStore } from '../state/store';
import { Field, Segmented } from './controls';
import { Icon } from './Icon';
import { Block } from './StudyBits';

type Mode = 'library' | 'terms' | 'timeline' | 'journal' | 'saved';
const MODES: readonly Mode[] = ['library', 'terms', 'timeline', 'journal', 'saved'];
const STYLES: readonly KarateStyle[] = ['shotokan', 'kyokushin', 'other'];
const LEVELS: readonly Level[] = [1, 2, 3, 4, 5];
const meta = new Map(KARATE_INDEX.articles.map((a) => [articleKey(a), a]));
const sectionTitle = (id: string) => KARATE_INDEX.sections.find((s) => s.id === id)?.title ?? id;
const host = (url: string) => new URL(url).hostname.replace(/^www\./, '');

/** Loads a part of the encyclopedia once per key; null while it is on its way. */
function useLoaded<T>(key: string, load: () => Promise<T>): T | null {
  const [state, setState] = useState<{ key: string; value: T } | null>(null);
  const loader = useRef(load);
  loader.current = load;
  useEffect(() => {
    let live = true;
    void loader.current().then((value) => live && setState({ key, value }));
    return () => {
      live = false;
    };
  }, [key]);
  return state && state.key === key ? state.value : null;
}

function Text({ text, onOpen }: { text: string; onOpen: (key: string) => void }) {
  return (
    <>
      {parseInline(text).map((part, i) => {
        const key = `${i}`;
        if (part.kind === 'bold') return <strong key={key}>{part.text}</strong>;
        if (part.kind === 'italic') return <em key={key}>{part.text}</em>;
        if (part.kind === 'ref') return <sup key={key} className="ref">[{part.n}]</sup>;
        if (part.kind === 'link' && part.href) return <a key={key} href={part.href} target="_blank" rel="noopener noreferrer">{part.text}</a>;
        if (part.kind === 'link' && part.to && meta.has(part.to)) return <button key={key} type="button" className="link" onClick={() => onOpen(part.to!)}>{part.text}</button>;
        return <span key={key}>{part.text}</span>;
      })}
    </>
  );
}

function Blocks({ blocks, onOpen }: { blocks: ArticleBlock[]; onOpen: (key: string) => void }) {
  const { i18n } = useStore();
  const text = (value: string) => <Text text={value} onOpen={onOpen} />;
  return (
    <>
      {blocks.map((block, i) => {
        const key = `${i}`;
        if (block[0] === 'h') return block[1] === 2 ? <h3 key={key}>{text(block[2])}</h3> : <h4 key={key}>{text(block[2])}</h4>;
        if (block[0] === 'p') return <p key={key}>{text(block[1])}</p>;
        if (block[0] === 'ul' || block[0] === 'ol') {
          const items = block[1].map((item, n) => <li key={`${n}`}>{text(item)}</li>);
          return block[0] === 'ul' ? <ul key={key} className="prose-list">{items}</ul> : <ol key={key} className="prose-list">{items}</ol>;
        }
        if (block[0] === 't') {
          return (
            <div key={key} className="compare-wrap">
              <table className="compare prose-table">
                <thead>
                  <tr>{block[1].map((cell, n) => <th key={`${n}`} scope="col">{text(cell)}</th>)}</tr>
                </thead>
                <tbody>
                  {block[2].map((row, r) => (
                    <tr key={`${r}`}>{row.map((cell, n) => <td key={`${n}`}>{text(cell)}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        const [, kind, title, inner] = block as ['c', 'disputed' | 'info' | 'legend' | 'todo' | 'warning', string, ArticleBlock[]];
        return (
          <aside key={key} className={`callout ${kind}`}>
            <strong>{[i18n.t(`kar.callout.${kind}`), title].filter(Boolean).join(': ')}</strong>
            <Blocks blocks={inner} onOpen={onOpen} />
          </aside>
        );
      })}
    </>
  );
}

function Sources({ list }: { list: SourceRef[] }) {
  const { i18n } = useStore();
  if (list.length === 0) return <p className="muted">{i18n.t('kar.noSources')}</p>;
  return (
    <ol className="prose-list sources">
      {list.map((s, i) => (
        <li key={`${i}`}>
          {[s.author, s.title, s.publisher, s.year, s.pages].filter(Boolean).join('. ')}
          {s.url && (
            <>
              {' '}
              <a href={s.url} target="_blank" rel="noopener noreferrer">{host(s.url)}</a>
            </>
          )}
          {s.accessed && <span className="muted"> {i18n.t('kar.accessed', { date: s.accessed })}</span>}
          {s.note && <span className="muted"> {s.note}</span>}
        </li>
      ))}
    </ol>
  );
}

function FavoriteButton({ id, title }: { id: string; title: string }) {
  const { data, dispatch, i18n } = useStore();
  const on = data.karate.favorites.includes(id);
  return (
    <button type="button" className={on ? 'button small on' : 'button small'} aria-pressed={on} aria-label={i18n.t(on ? 'kar.unfavOf' : 'kar.favOf', { title })} onClick={() => dispatch({ type: 'karate/favorite', key: id })}>
      {i18n.t(on ? 'kar.unfav' : 'kar.fav')}
    </button>
  );
}

function Tags({ article }: { article: ArticleMeta }) {
  const { i18n } = useStore();
  return (
    <span className="source-line">
      {(article.style ?? ['general']).map((s) => <span key={s} className="mark ok">{i18n.t(`kar.style.${s}`)}</span>)}
      <span className={article.status === 'verified' ? 'mark ok' : 'mark'}>{i18n.t(`kar.status.${article.status}`)}</span>
    </span>
  );
}

function Article({ id, onOpen, onBack }: { id: string; onOpen: (key: string) => void; onBack: () => void }) {
  const { data, dispatch, i18n } = useStore();
  const { t } = i18n;
  const article = meta.get(id);
  const bodies = useLoaded(article?.section ?? '', () => loadSection(article?.section ?? ''));
  const saved = data.karate.notes[id] ?? '';
  const [note, setNote] = useState(saved);
  useEffect(() => setNote(saved), [saved]);
  if (!article) return null;
  const body: ArticleBody | undefined = bodies?.[article.slug];
  const facts: [string, string | undefined][] = [
    [t('kar.f.translation'), article.translation], [t('kar.f.movements'), article.movements], [t('kar.f.rank'), article.rank], [t('kar.f.level'), article.level],
    [t('kar.f.born'), article.born], [t('kar.f.died'), article.died], [t('kar.f.birthplace'), article.birthplace], [t('kar.f.founded'), article.founded], [t('kar.f.founder'), article.founder], [t('kar.f.author'), article.author], [t('kar.f.year'), article.year], [t('kar.f.language'), article.language],
  ];
  const rows = body && body.infobox.length > 0 ? body.infobox : facts.filter((f): f is [string, string] => Boolean(f[1]));
  return (
    <article className="panel study-block article">
      <div className="actions">
        <button type="button" className="button small" onClick={onBack}>
          <Icon name="left" size={16} /> {t('kar.back')}
        </button>
        <FavoriteButton id={id} title={article.title} />
      </div>
      <div className="article-head">
        <p className="muted">{sectionTitle(article.section)}</p>
        <h2>{article.title}</h2>
        {(article.titleJa || article.romaji) && <p className="ja">{[article.titleJa, article.kana, article.romaji].filter(Boolean).join(' · ')}</p>}
        <Tags article={article} />
        <p>{article.summary}</p>
      </div>
      {['kata', 'shotokan', 'kyokushinkai'].includes(article.section) && <p className="notice">{t('kar.coach')}</p>}
      {article.status !== 'verified' && <p className="hint">{t('kar.partialHint')}</p>}
      {rows.length > 0 && (
        <div className="compare-wrap">
          <table className="compare infobox">
            <tbody>
              {rows.map(([label, value]) => (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  <td>{value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!bodies ? <p className="muted">{t('kar.loading')}</p> : body ? <div className="prose"><Blocks blocks={body.body} onOpen={onOpen} /></div> : <p className="muted">{t('kar.missing')}</p>}
      {body?.related.some((r) => meta.has(r)) && (
        <>
          <h3>{t('kar.related')}</h3>
          <div className="chips">
            {body.related.filter((r) => meta.has(r)).map((r) => (
              <button key={r} type="button" className="button small" onClick={() => onOpen(r)}>
                {meta.get(r)!.title}
              </button>
            ))}
          </div>
        </>
      )}
      {body && (
        <>
          <h3>{t('kar.sources')}</h3>
          <Sources list={body.sources} />
          <p className="hint">{t('kar.updated', { date: article.updated })}</p>
        </>
      )}
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          dispatch({ type: 'karate/note', key: id, text: note });
        }}
      >
        <Field label={t('kar.myNote')} hint={t('kar.myNoteHint')}>{(fid) => <textarea id={fid} rows={4} maxLength={8000} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
        <div className="quick">
          <button type="submit" className="button" disabled={note.trim() === saved}>
            {t('kar.saveNote')}
          </button>
          {saved && note.trim() === saved && <span className="muted" role="status">{t('st.topicSaved')}</span>}
        </div>
      </form>
    </article>
  );
}

function ArticleRow({ article, onOpen }: { article: ArticleMeta; onOpen: (key: string) => void }) {
  const { data, i18n } = useStore();
  const id = articleKey(article);
  return (
    <li>
      <button type="button" className="row-open grow" aria-label={i18n.t('kar.openOf', { title: article.title })} onClick={() => onOpen(id)}>
        <strong>{article.title}{article.titleJa ? ` · ${article.titleJa}` : ''}</strong>
        <span className="muted">{article.summary}</span>
        <Tags article={article} />
      </button>
      {data.karate.favorites.includes(id) && <span className="muted">★</span>}
    </li>
  );
}

function Library({ onOpen }: { onOpen: (key: string) => void }) {
  const { i18n } = useStore();
  const { t } = i18n;
  const [query, setQuery] = useState('');
  const [section, setSection] = useState<string>('all');
  const [style, setStyle] = useState<StyleTag | 'all'>('all');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [deep, setDeep] = useState<{ query: string; keys: string[] } | null>(null);
  const [searching, setSearching] = useState(false);
  const found = useMemo(() => findArticles(KARATE_INDEX, { query, section, style, verifiedOnly }), [query, section, style, verifiedOnly]);
  const browsing = !query.trim() && section === 'all' && style === 'all' && !verifiedOnly;
  const searchTexts = async () => {
    setSearching(true);
    const keys: string[] = [];
    for (const id of section === 'all' ? KARATE_SECTIONS : [section]) keys.push(...findInBodies(id, await loadSection(id), query));
    setDeep({ query, keys });
    setSearching(false);
  };
  const extra = deep && deep.query === query ? deep.keys.map((k) => meta.get(k)).filter((a): a is ArticleMeta => a !== undefined && !found.includes(a)) : [];
  return (
    <div className="stack">
      <Block title={t('kar.search')}>
        <input type="search" value={query} maxLength={80} placeholder={t('kar.searchHint')} aria-label={t('kar.search')} onChange={(e) => setQuery(e.target.value)} />
        <div className="row">
          <Field label={t('kar.section')}>
            {(id) => (
              <select id={id} value={section} onChange={(e) => setSection(e.target.value)}>
                <option value="all">{t('kar.allSections')}</option>
                {KARATE_INDEX.sections.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
              </select>
            )}
          </Field>
          <Field label={t('kar.styleFilter')}>
            {(id) => (
              <select id={id} value={style} onChange={(e) => setStyle(e.target.value as StyleTag | 'all')}>
                <option value="all">{t('kar.allStyles')}</option>
                {(['shotokan', 'kyokushin', 'general'] as const).map((s) => <option key={s} value={s}>{t(`kar.style.${s}`)}</option>)}
              </select>
            )}
          </Field>
        </div>
        <label className="inline-check">
          <input type="checkbox" checked={verifiedOnly} onChange={(e) => setVerifiedOnly(e.target.checked)} />
          <span>{t('kar.verifiedOnly')}</span>
        </label>
        {query.trim().length >= 2 && (
          <button type="button" className="button" disabled={searching} onClick={() => void searchTexts()}>
            {t(searching ? 'kar.loading' : 'kar.searchTexts')}
          </button>
        )}
        <p className="hint">{t('kar.origin', { n: KARATE_INDEX.articles.filter((a) => a.slug !== '_index').length, commit: KARATE_INDEX.commit })}</p>
      </Block>
      {browsing ? (
        <div className="study-grid">
          {KARATE_INDEX.sections.map((s) => (
            <Block key={s.id} title={s.title} meta={String(KARATE_INDEX.articles.filter((a) => a.section === s.id && a.slug !== '_index').length)}>
              <p>{s.summary}</p>
              <div className="actions">
                <button type="button" className="button small" aria-label={t('kar.introOf', { title: s.title })} onClick={() => onOpen(`${s.id}/_index`)}>
                  {t('kar.intro')}
                </button>
                <button type="button" className="button small" aria-label={t('kar.listOf', { title: s.title })} onClick={() => setSection(s.id)}>
                  {t('kar.list')}
                </button>
              </div>
            </Block>
          ))}
        </div>
      ) : (
        <Block title={t('kar.results')} meta={String(found.length + extra.length)}>
          {found.length + extra.length === 0 ? <p className="muted">{t('kar.nothing')}</p> : <ul className="rows">{[...found, ...extra].slice(0, 80).map((a) => <ArticleRow key={articleKey(a)} article={a} onOpen={onOpen} />)}</ul>}
          {found.length + extra.length > 80 && <p className="hint">{t('kar.more')}</p>}
          {deep && deep.query === query && <p className="hint">{t('kar.inTexts', { n: extra.length })}</p>}
        </Block>
      )}
    </div>
  );
}

function TermRow({ term }: { term: Term }) {
  const { i18n } = useStore();
  return (
    <li>
      <span className="grow">
        <strong>{[term.ru, term.romaji, term.kanji].filter(Boolean).join(' · ')}</strong>
        <span className="muted">{[term.literal && `«${term.literal}»`, i18n.t(`kar.cat.${term.category}` as Key)].filter(Boolean).join(' · ')}</span>
        <span>{term.meaning}</span>
        {term.context && <span className="muted">{term.context}</span>}
        <details>
          <summary>{i18n.t('kar.sources')}</summary>
          <Sources list={term.sources} />
        </details>
      </span>
      <FavoriteButton id={termKey(term)} title={term.ru} />
    </li>
  );
}

function Terms() {
  const { i18n } = useStore();
  const { t } = i18n;
  const terms = useLoaded('terms', loadTerms);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [shown, setShown] = useState(40);
  if (!terms) return <p className="muted">{t('kar.loading')}</p>;
  const categories = [...new Set(terms.map((x) => x.category))];
  const found = findTerms(terms, query, category);
  return (
    <Block title={t('kar.mode.terms')} meta={String(found.length)}>
      <div className="quick">
        <input type="search" value={query} maxLength={60} placeholder={t('kar.termSearch')} aria-label={t('kar.termSearch')} onChange={(e) => { setQuery(e.target.value); setShown(40); }} />
        <select value={category} aria-label={t('kar.termCategory')} onChange={(e) => { setCategory(e.target.value); setShown(40); }}>
          <option value="all">{t('kar.allCategories')}</option>
          {categories.map((c) => <option key={c} value={c}>{t(`kar.cat.${c}` as Key)}</option>)}
        </select>
      </div>
      {found.length === 0 ? <p className="muted">{t('kar.nothing')}</p> : <ul className="rows">{found.slice(0, shown).map((term) => <TermRow key={term.id} term={term} />)}</ul>}
      {found.length > shown && (
        <button type="button" className="button" onClick={() => setShown(shown + 40)}>
          {t('kar.showMore')}
        </button>
      )}
    </Block>
  );
}

function Timeline({ onOpen }: { onOpen: (key: string) => void }) {
  const { i18n } = useStore();
  const { t } = i18n;
  const events = useLoaded('timeline', loadTimeline);
  const [certainty, setCertainty] = useState<TimelineEvent['certainty'] | 'all'>('all');
  if (!events) return <p className="muted">{t('kar.loading')}</p>;
  const list = events.filter((e) => certainty === 'all' || e.certainty === certainty);
  return (
    <Block title={t('kar.mode.timeline')} meta={String(list.length)}>
      <Field label={t('kar.certainty')}>
        {(id) => (
          <select id={id} value={certainty} onChange={(e) => setCertainty(e.target.value as TimelineEvent['certainty'] | 'all')}>
            <option value="all">{t('kar.allEvents')}</option>
            {(['fact', 'disputed', 'legend'] as const).map((c) => <option key={c} value={c}>{t(`kar.certainty.${c}`)}</option>)}
          </select>
        )}
      </Field>
      <ul className="rows">
        {list.map((e) => (
          <li key={`${e.year}${e.title}`}>
            <span className="grow">
              <strong>{e.date ?? e.year} — {e.title}</strong>
              <span>{e.text}</span>
              <span className="source-line">
                <span className={e.certainty === 'fact' ? 'mark ok' : 'mark'}>{t(`kar.certainty.${e.certainty}`)}</span>
                {e.sources.slice(0, 2).map((s) => (s.url ? <a key={s.url} href={s.url} target="_blank" rel="noopener noreferrer">{host(s.url)}</a> : <span key={s.title}>{s.title}</span>))}
              </span>
            </span>
            {e.link && meta.has(e.link) && (
              <button type="button" className="button small" aria-label={t('kar.openOf', { title: meta.get(e.link)!.title })} onClick={() => onOpen(e.link!)}>
                {t('kar.read')}
              </button>
            )}
          </li>
        ))}
      </ul>
    </Block>
  );
}

function Journal() {
  const { data, dispatch, today, i18n, go } = useStore();
  const { t } = i18n;
  const day = clampToYear(today);
  const { karate } = data;
  const [entry, setEntry] = useState({ date: day, style: 'shotokan' as KarateStyle, minutes: '90', focus: '', feeling: null as Level | null, note: '' });
  const [advice, setAdvice] = useState('');
  const [grading, setGrading] = useState({ date: day, style: 'shotokan' as KarateStyle, rank: '', organization: '', result: 'planned' as 'planned' | 'passed' | 'later', note: '' });
  const [award, setAward] = useState({ date: day, title: '', event: '' });
  const submit = (run: () => void) => (event: FormEvent) => {
    event.preventDefault();
    run();
  };
  const styleSelect = (value: KarateStyle, onChange: (s: KarateStyle) => void, id: string) => (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value as KarateStyle)}>
      {STYLES.map((s) => <option key={s} value={s}>{t(`kar.myStyle.${s}`)}</option>)}
    </select>
  );
  const date = (d: string) => i18n.date(d, { day: 'numeric', month: 'long', year: 'numeric' });
  const remove = (list: 'log' | 'advice' | 'gradings' | 'awards', id: string, label: string) => (
    <button type="button" className="icon-button" aria-label={t('month.remove', { text: label })} onClick={() => dispatch({ type: 'karate/delete', list, id })}>
      <Icon name="close" size={16} />
    </button>
  );
  const month = trainingInMonth(karate.log, day.slice(0, 7));
  const sorted = <T extends { date: string }>(list: T[]) => [...list].sort((a, b) => b.date.localeCompare(a.date));
  const coming = Array.from({ length: 7 }, (_, i) => addDays(day, i)).flatMap((d) => eventsOn(data, d).filter((e) => e.category === 'sport').map((e) => ({ d, e })));
  return (
    <div className="study-grid">
      <Block title={t('kar.log')} meta={month.sessions > 0 ? t('kar.logMonth', { n: month.sessions, time: i18n.duration(month.minutes) }) : undefined}>
        <form
          className="stack"
          onSubmit={submit(() => {
            const minutes = Number(entry.minutes);
            if (!isValidISO(entry.date) || !Number.isInteger(minutes) || minutes < 1 || minutes > 600) return;
            dispatch({ type: 'karate/save', list: 'log', item: { id: newId(), date: entry.date, style: entry.style, minutes, focus: entry.focus.trim(), feeling: entry.feeling, note: entry.note.trim() } });
            setEntry({ ...entry, focus: '', note: '', feeling: null });
          })}
        >
          <div className="row">
            <Field label={t('kar.date')}>{(id) => <input id={id} type="date" value={entry.date} onChange={(e) => setEntry({ ...entry, date: e.target.value })} />}</Field>
            <Field label={t('kar.minutes')}>{(id) => <input id={id} inputMode="numeric" maxLength={3} value={entry.minutes} onChange={(e) => setEntry({ ...entry, minutes: e.target.value })} />}</Field>
          </div>
          <div className="row">
            <Field label={t('kar.styleOf')}>{(id) => styleSelect(entry.style, (style) => setEntry({ ...entry, style }), id)}</Field>
            <Field label={t('kar.feeling')}>
              {(id) => (
                <select id={id} value={entry.feeling ?? ''} onChange={(e) => setEntry({ ...entry, feeling: e.target.value ? (Number(e.target.value) as Level) : null })}>
                  <option value="">{t('life.levelNone')}</option>
                  {LEVELS.map((n) => <option key={n} value={n}>{t(`life.energy.${n}` as Key)}</option>)}
                </select>
              )}
            </Field>
          </div>
          <Field label={t('kar.focus')}>{(id) => <input id={id} maxLength={300} value={entry.focus} onChange={(e) => setEntry({ ...entry, focus: e.target.value })} />}</Field>
          <Field label={t('kar.note')}>{(id) => <textarea id={id} rows={2} maxLength={2000} value={entry.note} onChange={(e) => setEntry({ ...entry, note: e.target.value })} />}</Field>
          <button type="submit" className="button primary">
            {t('kar.logAdd')}
          </button>
        </form>
        {karate.log.length === 0 ? (
          <p className="muted">{t('kar.logEmpty')}</p>
        ) : (
          <ul className="rows">
            {sorted(karate.log).slice(0, 20).map((e) => (
              <li key={e.id}>
                <span className="grow">
                  <strong>{date(e.date)}: {i18n.duration(e.minutes)}</strong>
                  <span className="muted">{[t(`kar.myStyle.${e.style}`), e.focus, e.feeling && t(`life.energy.${e.feeling}` as Key)].filter(Boolean).join(' · ')}</span>
                  {e.note && <span className="clip">{e.note}</span>}
                </span>
                {remove('log', e.id, date(e.date))}
              </li>
            ))}
          </ul>
        )}
      </Block>

      <Block title={t('kar.advice')}>
        <form className="quick" onSubmit={submit(() => { if (advice.trim()) { dispatch({ type: 'karate/save', list: 'advice', item: { id: newId(), date: day, text: advice.trim(), done: false } }); setAdvice(''); } })}>
          <input value={advice} maxLength={500} placeholder={t('kar.adviceNew')} aria-label={t('kar.adviceNew')} onChange={(e) => setAdvice(e.target.value)} />
          <button type="submit" className="button">
            {t('home.add')}
          </button>
        </form>
        {karate.advice.length === 0 ? (
          <p className="muted">{t('kar.adviceEmpty')}</p>
        ) : (
          <ul className="rows">
            {sorted(karate.advice).map((a) => (
              <li key={a.id} className={a.done ? 'resolved' : undefined}>
                <input type="checkbox" className="check small" checked={a.done} aria-label={t('kar.adviceDone', { text: a.text })} onChange={() => dispatch({ type: 'karate/save', list: 'advice', item: { ...a, done: !a.done } })} />
                <span className="grow">
                  <strong>{a.text}</strong>
                  <span className="muted">{date(a.date)}</span>
                </span>
                {remove('advice', a.id, a.text)}
              </li>
            ))}
          </ul>
        )}
        <p className="hint">{t('kar.coach')}</p>
      </Block>

      <Block title={t('kar.gradings')}>
        <form
          className="stack"
          onSubmit={submit(() => {
            if (!grading.rank.trim() || !isValidISO(grading.date)) return;
            dispatch({ type: 'karate/save', list: 'gradings', item: { id: newId(), ...grading, rank: grading.rank.trim(), organization: grading.organization.trim(), note: grading.note.trim() } });
            setGrading({ ...grading, rank: '', note: '' });
          })}
        >
          <div className="row">
            <Field label={t('kar.date')}>{(id) => <input id={id} type="date" value={grading.date} onChange={(e) => setGrading({ ...grading, date: e.target.value })} />}</Field>
            <Field label={t('kar.rank')}>{(id) => <input id={id} maxLength={60} value={grading.rank} onChange={(e) => setGrading({ ...grading, rank: e.target.value })} />}</Field>
          </div>
          <div className="row">
            <Field label={t('kar.styleOf')}>{(id) => styleSelect(grading.style, (style) => setGrading({ ...grading, style }), id)}</Field>
            <Field label={t('kar.organization')}>{(id) => <input id={id} maxLength={120} value={grading.organization} onChange={(e) => setGrading({ ...grading, organization: e.target.value })} />}</Field>
          </div>
          <Field label={t('kar.result')}>
            {(id) => (
              <select id={id} value={grading.result} onChange={(e) => setGrading({ ...grading, result: e.target.value as typeof grading.result })}>
                {(['planned', 'passed', 'later'] as const).map((r) => <option key={r} value={r}>{t(`kar.result.${r}`)}</option>)}
              </select>
            )}
          </Field>
          <button type="submit" className="button">
            {t('kar.gradingAdd')}
          </button>
        </form>
        {karate.gradings.length === 0 ? (
          <p className="muted">{t('kar.gradingsEmpty')}</p>
        ) : (
          <ul className="rows">
            {sorted(karate.gradings).map((g) => (
              <li key={g.id}>
                <span className="grow">
                  <strong>{g.rank} — {t(`kar.result.${g.result}`)}</strong>
                  <span className="muted">{[date(g.date), t(`kar.myStyle.${g.style}`), g.organization].filter(Boolean).join(' · ')}</span>
                </span>
                {remove('gradings', g.id, g.rank)}
              </li>
            ))}
          </ul>
        )}
        <p className="hint">{t('kar.gradingHint')}</p>
      </Block>

      <Block title={t('kar.awards')}>
        <form
          className="stack"
          onSubmit={submit(() => {
            if (!award.title.trim() || !isValidISO(award.date)) return;
            dispatch({ type: 'karate/save', list: 'awards', item: { id: newId(), date: award.date, title: award.title.trim(), event: award.event.trim(), note: '' } });
            setAward({ ...award, title: '', event: '' });
          })}
        >
          <div className="row">
            <Field label={t('kar.date')}>{(id) => <input id={id} type="date" value={award.date} onChange={(e) => setAward({ ...award, date: e.target.value })} />}</Field>
            <Field label={t('kar.awardTitle')}>{(id) => <input id={id} maxLength={160} value={award.title} onChange={(e) => setAward({ ...award, title: e.target.value })} />}</Field>
          </div>
          <Field label={t('kar.awardEvent')}>{(id) => <input id={id} maxLength={200} value={award.event} onChange={(e) => setAward({ ...award, event: e.target.value })} />}</Field>
          <button type="submit" className="button">
            {t('kar.awardAdd')}
          </button>
        </form>
        {karate.awards.length === 0 ? (
          <p className="muted">{t('kar.awardsEmpty')}</p>
        ) : (
          <ul className="rows">
            {sorted(karate.awards).map((a) => (
              <li key={a.id}>
                <span className="grow">
                  <strong>{a.title}</strong>
                  <span className="muted">{[date(a.date), a.event].filter(Boolean).join(' · ')}</span>
                </span>
                {remove('awards', a.id, a.title)}
              </li>
            ))}
          </ul>
        )}
      </Block>

      <Block title={t('kar.schedule')}>
        {coming.length === 0 ? (
          <p className="muted">{t('kar.scheduleEmpty')}</p>
        ) : (
          <ul className="rows">
            {coming.map(({ d, e }) => (
              <li key={`${d}${e.id}`}>
                <span className="grow">
                  <strong>{e.title}</strong>
                  <span className="muted">{i18n.date(d, { weekday: 'short', day: 'numeric', month: 'long' })}, {e.start}–{e.end}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
        <button type="button" className="button" onClick={() => go('calendar', day, 'week')}>
          {t('kar.toCalendar')}
        </button>
        <p className="hint">{t('kar.scheduleHint')}</p>
      </Block>
    </div>
  );
}

function Saved({ onOpen }: { onOpen: (key: string) => void }) {
  const { data, i18n } = useStore();
  const { t } = i18n;
  const terms = useLoaded('terms', loadTerms);
  const { favorites, notes } = data.karate;
  const articles = favorites.map((k) => meta.get(k)).filter((a): a is ArticleMeta => a !== undefined);
  const savedTerms = (terms ?? []).filter((x) => favorites.includes(termKey(x)));
  const noted = Object.keys(notes).map((k) => meta.get(k)).filter((a): a is ArticleMeta => a !== undefined);
  const list = (items: ArticleMeta[], empty: Key, extra?: (a: ArticleMeta) => ReactNode) =>
    items.length === 0 ? <p className="muted">{t(empty)}</p> : <ul className="rows">{items.map((a) => extra ? (
      <li key={articleKey(a)}>
        <button type="button" className="row-open grow" aria-label={t('kar.openOf', { title: a.title })} onClick={() => onOpen(articleKey(a))}>
          <strong>{a.title}</strong>
          {extra(a)}
        </button>
      </li>
    ) : <ArticleRow key={articleKey(a)} article={a} onOpen={onOpen} />)}</ul>;
  return (
    <div className="study-grid">
      <Block title={t('kar.favArticles')} meta={articles.length > 0 ? String(articles.length) : undefined}>{list(articles, 'kar.favEmpty')}</Block>
      <Block title={t('kar.favTerms')} meta={savedTerms.length > 0 ? String(savedTerms.length) : undefined}>
        {savedTerms.length === 0 ? <p className="muted">{t('kar.favTermsEmpty')}</p> : <ul className="rows">{savedTerms.map((term) => <TermRow key={term.id} term={term} />)}</ul>}
      </Block>
      <Block title={t('kar.myNotes')} meta={noted.length > 0 ? String(noted.length) : undefined}>
        {list(noted, 'kar.myNotesEmpty', (a) => <span className="clip muted">{notes[articleKey(a)]}</span>)}
      </Block>
    </div>
  );
}

export function KarateView() {
  const { i18n } = useStore();
  const { t } = i18n;
  const [mode, setMode] = useState<Mode>('library');
  const [open, setOpen] = useState<string | null>(null);
  const show = (key: string) => {
    setOpen(key);
    window.scrollTo(0, 0);
  };
  return (
    <>
      <div className="cal-bar">
        <Segmented label={t('kar.mode')} value={mode} onChange={(m) => { setMode(m); setOpen(null); }} options={MODES.map((m) => ({ value: m, label: t(`kar.mode.${m}`) }))} />
      </div>
      {open && <Article key={open} id={open} onOpen={show} onBack={() => setOpen(null)} />}
      {/* The lists stay in place under an open article, so a search is still there on the way back. */}
      <div hidden={open !== null}>
        {mode === 'library' && <Library onOpen={show} />}
        {mode === 'terms' && <Terms />}
        {mode === 'timeline' && <Timeline onOpen={show} />}
        {mode === 'journal' && <Journal />}
        {mode === 'saved' && <Saved onOpen={show} />}
      </div>
    </>
  );
}
