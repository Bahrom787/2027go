import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { clampToYear, isValidISO } from '../domain/dates';
import { newId } from '../domain/defaults';
import { summarize } from '../domain/progress';
import { dueToday, IELTS_MODULES, IELTS_SECTIONS, ieltsOverall, OFFICIAL, SAT_SECTIONS, satTotal, sectionStats, weakTopics } from '../domain/study';
import type { Essay, MockResult, TopicStatus } from '../domain/types';
import { useStore } from '../state/store';
import { Field, Segmented } from './controls';
import { GoalForm } from './GoalForm';
import { Icon } from './Icon';
import { Modal } from './Modal';

type Tab = 'overview' | 'sat' | 'ielts' | 'subjects';
const TABS: readonly Tab[] = ['overview', 'sat', 'ielts', 'subjects'];
const STATUSES: readonly TopicStatus[] = ['new', 'learning', 'mastered'];
const SUGGESTED = ['math', 'physics', 'chinese', 'cs', 'csca'] as const;
/** Topic lists named in the owner's specification for two school subjects. */
const SCHOOL_TOPICS: Record<string, { ru: string[]; en: string[] }> = {
  math: {
    ru: ['Алгебра', 'Уравнения', 'Неравенства', 'Системы уравнений', 'Функции', 'Геометрия', 'Тригонометрия', 'Вероятность', 'Статистика'],
    en: ['Algebra', 'Equations', 'Inequalities', 'Systems of equations', 'Functions', 'Geometry', 'Trigonometry', 'Probability', 'Statistics'],
  },
  physics: { ru: ['Механика', 'Термодинамика', 'Электричество', 'Оптика'], en: ['Mechanics', 'Thermodynamics', 'Electricity', 'Optics'] },
};
const host = (url: string) => new URL(url).hostname.replace(/^www\./, '');

/** Where a rule or a catalogue comes from and when it was checked. */
function Source({ url, checked }: { url: string; checked: string }) {
  const { i18n } = useStore();
  return (
    <p className="hint">
      {i18n.t('st.source', { date: i18n.date(checked, { day: 'numeric', month: 'long', year: 'numeric' }) })}{' '}
      <a href={url} target="_blank" rel="noopener noreferrer">
        {host(url)}
      </a>
    </p>
  );
}

/** A small line of results over time. Drawn only when there are at least two results. */
function Trend({ values }: { values: number[] }) {
  const { i18n } = useStore();
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const span = Math.max(...values) - min || 1;
  const points = values.map((v, i) => `${(i / (values.length - 1)) * 116 + 2},${30 - ((v - min) / span) * 26}`).join(' ');
  return (
    <svg className="trend" viewBox="0 0 120 34" role="img" aria-label={i18n.t('st.trend', { values: values.join(', ') })}>
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Block({ title, meta, children }: { title: string; meta?: string; children: ReactNode }) {
  return (
    <section className="panel study-block">
      <header>
        <h2>{title}</h2>
        {meta && <span className="muted">{meta}</span>}
      </header>
      {children}
    </section>
  );
}

/** Review of everything due today: one item at a time, no score, no penalty. */
function ReviewDialog({ onClose }: { onClose: () => void }) {
  const { data, dispatch, today, i18n } = useStore();
  const { t } = i18n;
  // The queue is fixed when the dialog opens, so answering does not reshuffle it.
  const [queue] = useState(() => {
    const due = dueToday(data.study, today);
    return [
      ...due.mistakes.map((m) => ({ list: 'mistakes' as const, id: m.id, front: m.what, back: [m.why, m.fix].filter(Boolean).join('\n\n') })),
      ...due.cards.map((c) => ({ list: 'cards' as const, id: c.id, front: c.front, back: c.back })),
    ];
  });
  const [index, setIndex] = useState(0);
  const [shown, setShown] = useState(false);
  const item = queue[index];
  const answer = (remembered: boolean) => {
    if (!item) return;
    dispatch({ type: 'study/review', list: item.list, id: item.id, remembered });
    setShown(false);
    setIndex(index + 1);
  };
  return (
    <Modal title={t('st.review.title')} onClose={onClose}>
      <div className="modal-body">
        {!item ? (
          <p>{t('st.review.done')}</p>
        ) : (
          <>
            <p className="muted">
              {t(item.list === 'cards' ? 'st.review.card' : 'st.review.mistake')}, {t('st.review.left', { n: queue.length - index })}
            </p>
            <p className="review-front">{item.front}</p>
            {shown && <p className="review-back">{item.back || '—'}</p>}
          </>
        )}
        <footer className="modal-actions">
          <span className="spacer" />
          {!item ? (
            <button type="button" className="button primary" onClick={onClose}>
              {t('common.close')}
            </button>
          ) : !shown ? (
            <button type="button" className="button primary" onClick={() => setShown(true)}>
              {t('st.review.show')}
            </button>
          ) : (
            <>
              <button type="button" className="button" onClick={() => answer(false)}>
                {t('st.review.no')}
              </button>
              <button type="button" className="button primary" onClick={() => answer(true)}>
                {t('st.review.yes')}
              </button>
            </>
          )}
        </footer>
      </div>
    </Modal>
  );
}

/** Everything kept for one section: its preparation plan, topics, mistake log, cards and materials. */
function SectionPanel({ section, title, schoolKey }: { section: string; title: string; schoolKey?: string }) {
  const { data, dispatch, today, i18n, tasksByGoal } = useStore();
  const { t } = i18n;
  const { study } = data;
  const [planning, setPlanning] = useState(false);
  const [topic, setTopic] = useState('');
  const [mistake, setMistake] = useState({ topicId: '', what: '', why: '', fix: '' });
  const [card, setCard] = useState({ front: '', back: '' });
  const [material, setMaterial] = useState({ title: '', url: '', note: '' });
  const day = clampToYear(today);
  const topics = study.topics.filter((x) => x.section === section);
  const mistakes = study.mistakes.filter((x) => x.section === section).sort((a, b) => Number(a.resolved) - Number(b.resolved) || b.createdAt.localeCompare(a.createdAt));
  const cards = study.cards.filter((x) => x.section === section);
  const materials = study.materials.filter((x) => x.section === section);
  const stats = sectionStats(study, section, today);
  const plans = data.goals.filter((g) => g.section === section);
  const weak = weakTopics(study, section);
  const official = section === 'sat-math' || section === 'sat-rw' ? OFFICIAL.satDomains[section] : schoolKey ? SCHOOL_TOPICS[schoolKey]?.[i18n.locale] : undefined;
  const missing = (official ?? []).filter((name) => !topics.some((x) => x.title === name));
  const addTopics = (names: readonly string[]) => {
    for (const name of names) dispatch({ type: 'study/save', list: 'topics', item: { id: newId(), section, title: name, status: 'new', note: '' } });
  };
  const submit = (run: () => void) => (event: FormEvent) => {
    event.preventDefault();
    run();
  };

  return (
    <div className="study-grid">
      <Block title={t('st.plans')}>
        {plans.length === 0 ? (
          <p className="muted">{t('st.planNone')}</p>
        ) : (
          <ul className="mini-goals">
            {plans.map((goal) => {
              const p = summarize(tasksByGoal.get(goal.id) ?? [], today);
              return (
                <li key={goal.id} style={{ ['--gh' as string]: goal.hue }}>
                  <span>{goal.title}</span>
                  <span className="muted">{p.sessions > 0 ? t('goals.done', { done: i18n.duration(p.doneMinutes), planned: i18n.duration(p.plannedMinutes) }) : t('month.noData')}</span>
                </li>
              );
            })}
          </ul>
        )}
        <button type="button" className="button add" onClick={() => setPlanning(true)}>
          <Icon name="plus" size={18} /> {t('st.planCreate')}
        </button>
        <p className="hint">{t('st.planHint')}</p>
      </Block>

      <Block title={t('st.topics')} meta={stats.topics > 0 ? t('st.topicsDone', { done: stats.mastered, n: stats.topics }) : undefined}>
        {topics.length > 0 && (
          <ul className="rows">
            {topics.map((x) => (
              <li key={x.id}>
                <span className="grow">{x.title}</span>
                <select className="narrow-select" value={x.status} aria-label={t('st.topicStatus', { title: x.title })} onChange={(e) => dispatch({ type: 'study/save', list: 'topics', item: { ...x, status: e.target.value as TopicStatus } })}>
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {t(`tstatus.${s}`)}
                    </option>
                  ))}
                </select>
                <button type="button" className="icon-button" aria-label={t('month.remove', { text: x.title })} onClick={() => dispatch({ type: 'study/delete', list: 'topics', id: x.id })}>
                  <Icon name="close" size={16} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <form className="quick" onSubmit={submit(() => { if (topic.trim()) { addTopics([topic.trim()]); setTopic(''); } })}>
          <input value={topic} maxLength={120} placeholder={t('st.topicNew')} aria-label={t('st.topicNew')} onChange={(e) => setTopic(e.target.value)} />
          <button type="submit" className="button">
            {t('home.add')}
          </button>
        </form>
        {missing.length > 0 && (
          <button type="button" className="button add" onClick={() => addTopics(missing)}>
            {t(schoolKey ? 'st.fromSpec' : 'st.official')}
          </button>
        )}
        {(section === 'sat-math' || section === 'sat-rw') && <Source url={OFFICIAL.satDomains.source} checked={OFFICIAL.satDomains.checked} />}
      </Block>

      <Block title={t('st.mistakes')} meta={stats.openMistakes > 0 ? String(stats.openMistakes) : undefined}>
        <form
          className="stack"
          onSubmit={submit(() => {
            if (!mistake.what.trim()) return;
            dispatch({ type: 'study/save', list: 'mistakes', item: { id: newId(), section, topicId: mistake.topicId || null, what: mistake.what.trim(), why: mistake.why.trim(), fix: mistake.fix.trim(), createdAt: day, resolved: false, box: 0, due: day } });
            setMistake({ topicId: mistake.topicId, what: '', why: '', fix: '' });
          })}
        >
          <Field label={t('st.mWhat')}>{(id) => <textarea id={id} rows={2} maxLength={1000} value={mistake.what} onChange={(e) => setMistake({ ...mistake, what: e.target.value })} />}</Field>
          <div className="row">
            <Field label={t('st.mWhy')}>{(id) => <input id={id} maxLength={500} value={mistake.why} onChange={(e) => setMistake({ ...mistake, why: e.target.value })} />}</Field>
            <Field label={t('st.mFix')}>{(id) => <input id={id} maxLength={500} value={mistake.fix} onChange={(e) => setMistake({ ...mistake, fix: e.target.value })} />}</Field>
          </div>
          <div className="quick">
            <select value={mistake.topicId} aria-label={t('st.mTopic')} onChange={(e) => setMistake({ ...mistake, topicId: e.target.value })}>
              <option value="">{t('st.mNoTopic')}</option>
              {topics.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.title}
                </option>
              ))}
            </select>
            <button type="submit" className="button">
              {t('st.mAdd')}
            </button>
          </div>
        </form>
        {weak.length > 0 && (
          <div className="preview">
            <h3>{t('st.weak')}</h3>
            {weak.map((w) => (
              <p key={w.topic.id}>{t('st.weakItem', { title: w.topic.title, n: w.open })}</p>
            ))}
          </div>
        )}
        {mistakes.length === 0 ? (
          <p className="muted">{t('st.mEmpty')}</p>
        ) : (
          <ul className="rows">
            {mistakes.map((m) => (
              <li key={m.id} className={m.resolved ? 'resolved' : undefined}>
                <input type="checkbox" className="check small" checked={m.resolved} aria-label={t('st.mResolve', { text: m.what })} onChange={() => dispatch({ type: 'study/save', list: 'mistakes', item: { ...m, resolved: !m.resolved } })} />
                <span className="grow">
                  <strong>{m.what}</strong>
                  <span className="muted">
                    {[topics.find((x) => x.id === m.topicId)?.title, m.why, m.fix].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <button type="button" className="icon-button" aria-label={t('month.remove', { text: m.what })} onClick={() => dispatch({ type: 'study/delete', list: 'mistakes', id: m.id })}>
                  <Icon name="close" size={16} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Block>

      <Block title={t('st.cards')} meta={cards.length > 0 ? t('st.cCount', { n: cards.length, due: cards.filter((c) => c.due <= today).length }) : undefined}>
        <form
          className="quick"
          onSubmit={submit(() => {
            if (!card.front.trim()) return;
            dispatch({ type: 'study/save', list: 'cards', item: { id: newId(), section, front: card.front.trim(), back: card.back.trim(), box: 0, due: day } });
            setCard({ front: '', back: '' });
          })}
        >
          <input value={card.front} maxLength={300} placeholder={t('st.cFront')} aria-label={t('st.cFront')} onChange={(e) => setCard({ ...card, front: e.target.value })} />
          <input value={card.back} maxLength={600} placeholder={t('st.cBack')} aria-label={t('st.cBack')} onChange={(e) => setCard({ ...card, back: e.target.value })} />
          <button type="submit" className="button">
            {t('st.cAdd')}
          </button>
        </form>
        {cards.length > 0 && (
          <ul className="rows">
            {cards.map((c) => (
              <li key={c.id}>
                <span className="grow">
                  <strong>{c.front}</strong>
                  <span className="muted">{c.back}</span>
                </span>
                <button type="button" className="icon-button" aria-label={t('month.remove', { text: c.front })} onClick={() => dispatch({ type: 'study/delete', list: 'cards', id: c.id })}>
                  <Icon name="close" size={16} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="hint">{t('st.reviewHint')}</p>
      </Block>

      <Block title={t('st.materials')}>
        <form
          className="quick"
          onSubmit={submit(() => {
            if (!material.title.trim()) return;
            dispatch({ type: 'study/save', list: 'materials', item: { id: newId(), section, title: material.title.trim(), url: /^https?:\/\//.test(material.url.trim()) ? material.url.trim() : '', note: '' } });
            setMaterial({ title: '', url: '', note: '' });
          })}
        >
          <input value={material.title} maxLength={160} placeholder={t('st.matTitle')} aria-label={t('st.matTitle')} onChange={(e) => setMaterial({ ...material, title: e.target.value })} />
          <input value={material.url} type="url" maxLength={500} placeholder={t('st.matUrl')} aria-label={t('st.matUrl')} onChange={(e) => setMaterial({ ...material, url: e.target.value })} />
          <button type="submit" className="button">
            {t('st.matAdd')}
          </button>
        </form>
        {materials.length > 0 && (
          <ul className="rows">
            {materials.map((m) => (
              <li key={m.id}>
                <span className="grow">
                  {m.url ? (
                    <a href={m.url} target="_blank" rel="noopener noreferrer">
                      {m.title}
                    </a>
                  ) : (
                    m.title
                  )}
                </span>
                <button type="button" className="icon-button" aria-label={t('month.remove', { text: m.title })} onClick={() => dispatch({ type: 'study/delete', list: 'materials', id: m.id })}>
                  <Icon name="close" size={16} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Block>
      {planning && <GoalForm goal={null} preset={{ title, section }} onClose={() => setPlanning(false)} />}
    </div>
  );
}

interface ResultsProps {
  exam: string;
  /** Parts of the score, with the limits of each. */
  parts: { key: string; label: string; min: number; max: number; step: number }[];
  /** Whether the highest possible score is entered by the person (school tests). */
  withMax?: boolean;
  summary: (result: MockResult) => string | null;
  value: (result: MockResult) => number | null;
  children?: ReactNode;
}

/** Practice test results of one exam: a form, the history and the trend. */
function Results({ exam, parts, withMax, summary, value, children }: ResultsProps) {
  const { data, dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const [date, setDate] = useState(clampToYear(today));
  const [scores, setScores] = useState<Record<string, string>>({});
  const [max, setMax] = useState('100');
  const [error, setError] = useState('');
  const results = data.study.results.filter((r) => r.exam === exam).sort((a, b) => a.date.localeCompare(b.date));
  const trend = results.map(value).filter((v): v is number => v !== null);

  const add = (event: FormEvent) => {
    event.preventDefault();
    const limit = withMax ? Number(max) : null;
    const parsed = Object.fromEntries(parts.map((p) => [p.key, Number(scores[p.key])]));
    const ok = isValidISO(date) && parts.every((p) => scores[p.key] !== undefined && scores[p.key] !== '' && parsed[p.key]! >= p.min && parsed[p.key]! <= (limit ?? p.max)) && (!withMax || (limit !== null && limit > 0));
    if (!ok) return setError(t('st.rErr'));
    dispatch({ type: 'study/save', list: 'results', item: { id: newId(), exam, date, scores: parsed, max: limit, note: '' } });
    setScores({});
    setError('');
  };

  return (
    <Block title={t('st.results')}>
      <form className="stack" onSubmit={add} noValidate>
        <div className="score-row">
          <Field label={t('st.rDate')}>{(id) => <input id={id} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}</Field>
          {parts.map((p) => (
            <Field key={p.key} label={p.label}>
              {(id) => <input id={id} type="number" inputMode="decimal" min={p.min} max={p.max} step={p.step} value={scores[p.key] ?? ''} onChange={(e) => setScores({ ...scores, [p.key]: e.target.value })} />}
            </Field>
          ))}
          {withMax && <Field label={t('st.rMax')}>{(id) => <input id={id} type="number" inputMode="numeric" min={1} value={max} onChange={(e) => setMax(e.target.value)} />}</Field>}
        </div>
        <button type="submit" className="button add">
          {t('st.rAdd')}
        </button>
        {error && (
          <p className="notice error" role="alert">
            {error}
          </p>
        )}
      </form>
      {children}
      {results.length === 0 ? (
        <p className="muted">{t('month.noData')}</p>
      ) : (
        <>
          <Trend values={trend} />
          <ul className="rows">
            {[...results].reverse().map((r) => (
              <li key={r.id}>
                <span className="grow">
                  <strong>{i18n.date(r.date, { day: 'numeric', month: 'long' })}</strong>
                  <span className="muted">{parts.map((p) => `${p.label} ${r.scores[p.key] ?? '—'}`).join(' · ')}{r.max ? ` / ${r.max}` : ''}</span>
                </span>
                {summary(r) && <strong>{summary(r)}</strong>}
                <button type="button" className="icon-button" aria-label={t('month.remove', { text: i18n.date(r.date, { day: 'numeric', month: 'long' }) })} onClick={() => dispatch({ type: 'study/delete', list: 'results', id: r.id })}>
                  <Icon name="close" size={16} />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Block>
  );
}

const CRITERIA = ['task', 'coherence', 'lexical', 'grammar'] as const;

/** IELTS essays with the person's own marks by the four Writing criteria. */
function Essays() {
  const { data, dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const blank = { prompt: '', text: '', review: '', task: '', coherence: '', lexical: '', grammar: '' };
  const [draft, setDraft] = useState(blank);
  const own = (essay: Essay) => {
    const marks = CRITERIA.map((c) => essay.scores[c]).filter((v): v is number => v !== null);
    return marks.length === 4 ? Math.floor((marks.reduce((a, b) => a + b, 0) / 4) * 2) / 2 : null;
  };
  const mark = (value: string) => (value === '' || Number.isNaN(Number(value)) ? null : Math.min(9, Math.max(0, Math.round(Number(value) * 2) / 2)));
  return (
    <Block title={t('st.essays')}>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          if (!draft.prompt.trim() && !draft.text.trim()) return;
          dispatch({
            type: 'study/save', list: 'essays',
            item: { id: newId(), date: clampToYear(today), prompt: draft.prompt.trim(), text: draft.text.trim(), review: draft.review.trim(), scores: { task: mark(draft.task), coherence: mark(draft.coherence), lexical: mark(draft.lexical), grammar: mark(draft.grammar) } },
          });
          setDraft(blank);
        }}
      >
        <Field label={t('st.ePrompt')}>{(id) => <input id={id} maxLength={500} value={draft.prompt} onChange={(e) => setDraft({ ...draft, prompt: e.target.value })} />}</Field>
        <Field label={t('st.eText')}>{(id) => <textarea id={id} rows={5} maxLength={8000} value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} />}</Field>
        <div className="score-row">
          {CRITERIA.map((c) => (
            <Field key={c} label={t(`crit.${c}`)}>
              {(id) => <input id={id} type="number" inputMode="decimal" min={0} max={9} step={0.5} value={draft[c]} onChange={(e) => setDraft({ ...draft, [c]: e.target.value })} />}
            </Field>
          ))}
        </div>
        <Field label={t('st.eReview')}>{(id) => <textarea id={id} rows={3} maxLength={4000} value={draft.review} onChange={(e) => setDraft({ ...draft, review: e.target.value })} />}</Field>
        <button type="submit" className="button add">
          {t('st.eAdd')}
        </button>
        <p className="hint">{t('st.eOwn')}</p>
      </form>
      {data.study.essays.length > 0 && (
        <ul className="rows">
          {[...data.study.essays].reverse().map((essay) => (
            <li key={essay.id}>
              <details className="grow">
                <summary>
                  <strong>{essay.prompt || i18n.date(essay.date, { day: 'numeric', month: 'long' })}</strong>{' '}
                  <span className="muted">
                    {i18n.date(essay.date, { day: 'numeric', month: 'short' })}
                    {own(essay) !== null && `, ${t('st.eBand', { n: own(essay)!.toFixed(1) })}`}
                  </span>
                </summary>
                <p className="essay-text">{essay.text}</p>
                {essay.review && <p className="essay-text muted">{essay.review}</p>}
              </details>
              <button type="button" className="icon-button" aria-label={t('month.remove', { text: essay.prompt || essay.date })} onClick={() => dispatch({ type: 'study/delete', list: 'essays', id: essay.id })}>
                <Icon name="close" size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Block>
  );
}

export function StudyView() {
  const { data, dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const [tab, setTab] = useState<Tab>('overview');
  const [sat, setSat] = useState<(typeof SAT_SECTIONS)[number]>('sat-math');
  const [ielts, setIelts] = useState<(typeof IELTS_SECTIONS)[number]>('ielts-listening');
  const [subjectId, setSubjectId] = useState('');
  const [name, setName] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { study } = data;
  const due = useMemo(() => dueToday(study, today), [study, today]);
  const dueCount = due.cards.length + due.mistakes.length;
  const subject = study.subjects.find((s) => s.id === subjectId) ?? study.subjects[0];
  const weak = weakTopics(study);
  const sectionName = (id: string) => study.subjects.find((s) => s.id === id)?.title ?? t(`sec.${id as (typeof SAT_SECTIONS)[number]}`);
  const addSubject = (title: string) => {
    if (!title.trim() || study.subjects.some((s) => s.title === title.trim())) return;
    const id = newId();
    dispatch({ type: 'study/save', list: 'subjects', item: { id, title: title.trim() } });
    setSubjectId(id);
    setName('');
  };
  // Results of the same day keep the order they were entered in: the last one entered is the latest.
  const of = (exam: string) => study.results.filter((r) => r.exam === exam);
  const latest = (exam: string) => of(exam).reduce<MockResult | undefined>((best, r) => (!best || r.date >= best.date ? r : best), undefined);
  const firstOf = (exam: string) => of(exam).reduce<MockResult | undefined>((best, r) => (!best || r.date < best.date ? r : best), undefined);

  return (
    <section className="view wide study-view">
      <header className="view-head">
        <h1>{t('nav.study')}</h1>
      </header>
      <div className="cal-bar">
        <Segmented label={t('st.tab')} value={tab} onChange={setTab} options={TABS.map((x) => ({ value: x, label: t(`st.tab.${x}`) }))} />
      </div>

      {tab === 'overview' && (
        <div className="study-grid">
          <Block title={t('widget.study')}>
            <p>{dueCount > 0 ? t('st.due', { n: dueCount }) : t('st.nothingDue')}</p>
            {dueCount > 0 && (
              <button type="button" className="button primary" onClick={() => setReviewing(true)}>
                {t('st.startReview')}
              </button>
            )}
            <p className="hint">{t('st.reviewHint')}</p>
          </Block>
          <Block title={t('st.weak')}>
            {weak.length === 0 ? (
              <p className="muted">{t('month.noData')}</p>
            ) : (
              <ul className="rows">
                {weak.slice(0, 8).map((w) => (
                  <li key={w.topic.id}>
                    <span className="grow">{t('st.weakItem', { title: w.topic.title, n: w.open })}</span>
                    <span className="muted">{sectionName(w.topic.section)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Block>
          <Block title={t('st.results')}>
            {(['sat', 'ielts'] as const).map((exam) => {
              const r = latest(exam);
              const total = r ? (exam === 'sat' ? satTotal(r.scores) : ieltsOverall(r.scores)) : null;
              return (
                <p key={exam}>
                  <strong>{exam === 'sat' ? 'SAT' : 'IELTS'}</strong>{' '}
                  {r && total !== null ? `${exam === 'sat' ? total : total.toFixed(1)}, ${i18n.date(r.date, { day: 'numeric', month: 'long' })}` : <span className="muted">{t('month.noData')}</span>}
                </p>
              );
            })}
          </Block>
          <Block title={t('st.plans')}>
            {data.goals.filter((g) => g.section).length === 0 ? (
              <p className="muted">{t('st.planNone')}</p>
            ) : (
              <ul className="rows">
                {data.goals.filter((g) => g.section).map((g) => (
                  <li key={g.id}>
                    <span className="grow">{g.title}</span>
                    <span className="muted">{sectionName(g.section!)}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="hint">{t('st.planHint')}</p>
          </Block>
        </div>
      )}

      {tab === 'sat' && (
        <>
          <Results
            exam="sat"
            parts={[
              { key: 'math', label: 'Math', min: OFFICIAL.satScores.min, max: OFFICIAL.satScores.max, step: 10 },
              { key: 'rw', label: 'Reading & Writing', min: OFFICIAL.satScores.min, max: OFFICIAL.satScores.max, step: 10 },
            ]}
            summary={(r) => (satTotal(r.scores) === null ? null : t('st.rTotal', { n: satTotal(r.scores)! }))}
            value={(r) => satTotal(r.scores)}
          >
            <p className="hint">{t('st.satScale')}</p>
            <Source url={OFFICIAL.satScores.source} checked={OFFICIAL.satScores.checked} />
          </Results>
          <div className="cal-bar">
            <Segmented label={t('st.section')} value={sat} onChange={setSat} options={SAT_SECTIONS.map((x) => ({ value: x, label: t(`sec.${x}`) }))} />
          </div>
          <SectionPanel key={sat} section={sat} title={`SAT ${t(`sec.${sat}`)}`} />
        </>
      )}

      {tab === 'ielts' && (
        <>
          <Results
            exam="ielts"
            parts={IELTS_MODULES.map((m) => ({ key: m, label: t(`sec.ielts-${m}`), min: 0, max: 9, step: 0.5 }))}
            summary={(r) => (ieltsOverall(r.scores) === null ? null : t('st.rOverall', { n: ieltsOverall(r.scores)!.toFixed(1) }))}
            value={(r) => ieltsOverall(r.scores)}
          >
            {latest('ielts') && (
              <ul className="modules">
                {IELTS_MODULES.map((m) => {
                  const now = latest('ielts')!.scores[m];
                  const was = firstOf('ielts')!.scores[m];
                  const change = typeof now === 'number' && typeof was === 'number' ? now - was : 0;
                  return (
                    <li key={m}>
                      <span className="muted">{t(`sec.ielts-${m}`)}</span>
                      <strong>{typeof now === 'number' ? now.toFixed(1) : '—'}</strong>
                      {change !== 0 && <span className="muted">{change > 0 ? `+${change.toFixed(1)}` : change.toFixed(1)}</span>}
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="hint">{t('st.ieltsRule')}</p>
            <Source url={OFFICIAL.ieltsBand.source} checked={OFFICIAL.ieltsBand.checked} />
          </Results>
          <div className="cal-bar">
            <Segmented label={t('st.section')} value={ielts} onChange={setIelts} options={IELTS_SECTIONS.map((x) => ({ value: x, label: t(`sec.${x}`) }))} />
          </div>
          {ielts === 'ielts-writing' && <Essays />}
          <SectionPanel key={ielts} section={ielts} title={`IELTS ${t(`sec.${ielts}`)}`} />
        </>
      )}

      {tab === 'subjects' && (
        <>
          <Block title={t('st.subjects')}>
            {study.subjects.length === 0 && <p className="muted">{t('st.subjectsEmpty')}</p>}
            <form className="quick" onSubmit={(e) => { e.preventDefault(); addSubject(name); }}>
              <input value={name} maxLength={60} placeholder={t('st.subjectNew')} aria-label={t('st.subjectNew')} onChange={(e) => setName(e.target.value)} />
              <button type="submit" className="button">
                {t('st.subjectAdd')}
              </button>
            </form>
            <div className="chips">
              {SUGGESTED.filter((s) => !study.subjects.some((x) => x.title === t(`sug.${s}`))).map((s) => (
                <button key={s} type="button" className="button small" onClick={() => addSubject(t(`sug.${s}`))}>
                  {t(`sug.${s}`)}
                </button>
              ))}
            </div>
            {subject && (
              <div className="quick">
                <select value={subject.id} aria-label={t('st.subjectPick')} onChange={(e) => { setSubjectId(e.target.value); setConfirmDelete(false); }}>
                  {study.subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
                <button type="button" className="button danger" onClick={() => setConfirmDelete(true)}>
                  {t('st.subjectDelete')}
                </button>
              </div>
            )}
            {subject && confirmDelete && (
              <div className="confirm" role="alert">
                <p>{t('st.subjectDeleteConfirm')}</p>
                <div className="actions">
                  <button type="button" className="button" onClick={() => setConfirmDelete(false)}>
                    {t('common.cancel')}
                  </button>
                  <button type="button" className="button danger" onClick={() => { dispatch({ type: 'study/delete', list: 'subjects', id: subject.id }); setConfirmDelete(false); setSubjectId(''); }}>
                    {t('goal.deleteYes')}
                  </button>
                </div>
              </div>
            )}
          </Block>
          {subject && (
            <>
              <Results
                key={`r${subject.id}`}
                exam={subject.id}
                withMax
                parts={[{ key: 'score', label: t('st.rScore'), min: 0, max: 100000, step: 1 }]}
                summary={(r) => (r.max ? `${Math.round(((r.scores.score ?? 0) / r.max) * 100)}%` : null)}
                value={(r) => (r.max ? Math.round(((r.scores.score ?? 0) / r.max) * 100) : null)}
              />
              <SectionPanel key={subject.id} section={subject.id} title={subject.title} schoolKey={SUGGESTED.find((s) => t(`sug.${s}`) === subject.title)} />
            </>
          )}
        </>
      )}
      {reviewing && <ReviewDialog onClose={() => setReviewing(false)} />}
    </section>
  );
}
