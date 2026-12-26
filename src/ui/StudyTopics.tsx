import { AskAi } from './AskAi';
import { useState, type FormEvent } from 'react';
import { clampToYear } from '../domain/dates';
import { newId } from '../domain/defaults';
import { CATALOGS, sectionStats, topicTree, WEAK, weakTopics, type WeakTopic } from '../domain/study';
import type { Practice, Topic, TopicStatus } from '../domain/types';
import { useStore } from '../state/store';
import { Field } from './controls';
import { Icon } from './Icon';
import { Modal } from './Modal';
import { Block, Source } from './StudyBits';

const STATUSES: readonly TopicStatus[] = ['new', 'learning', 'mastered'];
const submit = (run: () => void) => (event: FormEvent) => {
  event.preventDefault();
  run();
};

function StatusSelect({ topic }: { topic: Topic }) {
  const { dispatch, i18n } = useStore();
  return (
    <select className="narrow-select" value={topic.status} aria-label={i18n.t('st.topicStatus', { title: topic.title })} onChange={(e) => dispatch({ type: 'study/save', list: 'topics', item: { ...topic, status: e.target.value as TopicStatus } })}>
      {STATUSES.map((s) => (
        <option key={s} value={s}>
          {i18n.t(`tstatus.${s}`)}
        </option>
      ))}
    </select>
  );
}

/** What makes a topic weak, in words: open mistakes, practice results, or both. */
export function WeakList({ section, limit, withSection }: { section?: string; limit?: number; withSection?: (id: string) => string }) {
  const { data, today, i18n } = useStore();
  const { t } = i18n;
  const weak = weakTopics(data.study, section, today);
  const line = (w: WeakTopic) =>
    [w.open > 0 && t('st.weakOpen', { n: w.open }), w.percent !== null && w.percent < WEAK.belowPercent && t('st.weakPractice', { correct: w.correct, answered: w.answered, percent: w.percent })].filter(Boolean).join('; ');
  return (
    <>
      {weak.length === 0 ? (
        <p className="muted">{t('month.noData')}</p>
      ) : (
        <ul className="rows">
          {(limit ? weak.slice(0, limit) : weak).map((w) => (
            <li key={w.topic.id}>
              <span className="grow">
                <strong>{w.topic.title}</strong>
                <span className="muted">{line(w)}</span>
              </span>
              {withSection && <span className="muted">{withSection(w.topic.section)}</span>}
            </li>
          ))}
        </ul>
      )}
      <p className="hint">{t('st.weakRule', { days: WEAK.days, min: WEAK.minAnswers, percent: WEAK.belowPercent })}</p>
    </>
  );
}

const resultOf = (correct: string, total: string): { correct: number; total: number } | null => {
  const c = Number(correct);
  const n = Number(total);
  return correct.trim() !== '' && total.trim() !== '' && Number.isInteger(c) && Number.isInteger(n) && n >= 1 && n <= 100000 && c >= 0 && c <= n ? { correct: c, total: n } : null;
};

function PracticeRow({ item, topicTitle }: { item: Practice; topicTitle?: string }) {
  const { dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const [open, setOpen] = useState(false);
  const [correct, setCorrect] = useState('');
  const [total, setTotal] = useState('');
  const [error, setError] = useState(false);
  const done = item.total !== null && item.correct !== null;
  const save = () => {
    const result = resultOf(correct, total);
    if (!result) return setError(true);
    dispatch({ type: 'study/save', list: 'practice', item: { ...item, ...result, date: clampToYear(today) } });
    setOpen(false);
  };
  return (
    <li className="practice-row">
      <span className="grow">
        <strong>{item.title}</strong>
        <span className="muted">
          {[topicTitle, i18n.date(item.date, { day: 'numeric', month: 'long' }), done ? t('st.pResult', { correct: item.correct!, total: item.total!, percent: Math.round((item.correct! / item.total!) * 100) }) : t('st.pOpen')].filter(Boolean).join(' · ')}
        </span>
        {open && (
          <form className="quick" onSubmit={submit(save)}>
            <input inputMode="numeric" value={correct} placeholder={t('st.pCorrect')} aria-label={t('st.pCorrect')} onChange={(e) => { setCorrect(e.target.value); setError(false); }} />
            <input inputMode="numeric" value={total} placeholder={t('st.pTotal')} aria-label={t('st.pTotal')} onChange={(e) => { setTotal(e.target.value); setError(false); }} />
            <button type="submit" className="button">
              {t('common.save')}
            </button>
            {error && <p className="error" role="alert">{t('st.pBad')}</p>}
          </form>
        )}
      </span>
      {!done && !open && (
        <button type="button" className="button small" onClick={() => setOpen(true)}>
          {t('st.pRecord')}
        </button>
      )}
      <button type="button" className="icon-button" aria-label={t('month.remove', { text: item.title })} onClick={() => dispatch({ type: 'study/delete', list: 'practice', id: item.id })}>
        <Icon name="close" size={16} />
      </button>
    </li>
  );
}

/** Practice assignments of a section, or of one topic when `topicId` is given. */
export function PracticeList({ section, topicId }: { section: string; topicId?: string }) {
  const { data, dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const [title, setTitle] = useState('');
  const [topic, setTopic] = useState('');
  const [correct, setCorrect] = useState('');
  const [total, setTotal] = useState('');
  const [error, setError] = useState(false);
  const tree = topicTree(data.study, section);
  const items = data.study.practice
    .filter((p) => p.section === section && (!topicId || p.topicId === topicId))
    .sort((a, b) => Number(a.total !== null) - Number(b.total !== null) || b.date.localeCompare(a.date));
  const add = () => {
    if (!title.trim()) return;
    const empty = correct.trim() === '' && total.trim() === '';
    const result = resultOf(correct, total);
    if (!empty && !result) return setError(true);
    dispatch({ type: 'study/save', list: 'practice', item: { id: newId(), section, topicId: topicId ?? (topic || null), title: title.trim(), date: clampToYear(today), correct: result?.correct ?? null, total: result?.total ?? null, note: '' } });
    setTitle('');
    setCorrect('');
    setTotal('');
    setError(false);
  };
  return (
    <>
      <form className="stack" onSubmit={submit(add)}>
        <div className="quick">
          <input value={title} maxLength={160} placeholder={t('st.pTitle')} aria-label={t('st.pTitle')} onChange={(e) => setTitle(e.target.value)} />
          {!topicId && (
            <select value={topic} aria-label={t('st.mTopic')} onChange={(e) => setTopic(e.target.value)}>
              <option value="">{t('st.mNoTopic')}</option>
              {tree.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.parent ? `— ${x.title}` : x.title}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="quick">
          <input inputMode="numeric" value={correct} placeholder={t('st.pCorrect')} aria-label={t('st.pCorrect')} onChange={(e) => { setCorrect(e.target.value); setError(false); }} />
          <input inputMode="numeric" value={total} placeholder={t('st.pTotal')} aria-label={t('st.pTotal')} onChange={(e) => { setTotal(e.target.value); setError(false); }} />
          <button type="submit" className="button">
            {t('st.pAdd')}
          </button>
        </div>
        {error && <p className="error" role="alert">{t('st.pBad')}</p>}
      </form>
      {items.length === 0 ? (
        <p className="muted">{t('st.pEmpty')}</p>
      ) : (
        <ul className="rows">
          {items.map((p) => (
            <PracticeRow key={p.id} item={p} topicTitle={topicId ? undefined : tree.find((x) => x.id === p.topicId)?.title} />
          ))}
        </ul>
      )}
      {!topicId && <p className="hint">{t('st.pHint')}</p>}
    </>
  );
}

/** One topic in full: its name, state, the person's summary, subtopics and assignments. */
function TopicDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, dispatch, i18n } = useStore();
  const { t } = i18n;
  const topic = data.study.topics.find((x) => x.id === id);
  const [title, setTitle] = useState(topic?.title ?? '');
  const [note, setNote] = useState(topic?.note ?? '');
  const [child, setChild] = useState('');
  const [saved, setSaved] = useState(false);
  if (!topic) return null;
  const children = data.study.topics.filter((x) => x.parent === topic.id);
  const save = () => {
    if (!title.trim()) return;
    dispatch({ type: 'study/save', list: 'topics', item: { ...topic, title: title.trim(), note: note.trim() } });
    setSaved(true);
  };
  return (
    <Modal title={topic.title} onClose={onClose}>
      <div className="modal-body">
        <form className="stack" onSubmit={submit(save)}>
          <Field label={t('st.topicName')}>{(fid) => <input id={fid} value={title} maxLength={120} onChange={(e) => { setTitle(e.target.value); setSaved(false); }} />}</Field>
          <Field label={t('st.topicNote')} hint={t('st.topicNoteHint')}>
            {(fid) => <textarea id={fid} rows={6} maxLength={8000} value={note} onChange={(e) => { setNote(e.target.value); setSaved(false); }} />}
          </Field>
          <div className="quick">
            <StatusSelect topic={topic} />
            <button type="submit" className="button primary">
              {t('common.save')}
            </button>
            {saved && <span className="muted" role="status">{t('st.topicSaved')}</span>}
          </div>
        </form>
        {topic.parent === null && (
          <>
            <h3>{t('st.subtopics')}</h3>
            {children.length > 0 && (
              <ul className="rows">
                {children.map((x) => (
                  <li key={x.id}>
                    <span className="grow">{x.title}</span>
                    <StatusSelect topic={x} />
                    <button type="button" className="icon-button" aria-label={t('month.remove', { text: x.title })} onClick={() => dispatch({ type: 'study/delete', list: 'topics', id: x.id })}>
                      <Icon name="close" size={16} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <form
              className="quick"
              onSubmit={submit(() => {
                if (!child.trim()) return;
                dispatch({ type: 'study/save', list: 'topics', item: { id: newId(), section: topic.section, title: child.trim(), status: 'new', note: '', parent: topic.id } });
                setChild('');
              })}
            >
              <input value={child} maxLength={120} placeholder={t('st.subtopicNew')} aria-label={t('st.subtopicNew')} onChange={(e) => setChild(e.target.value)} />
              <button type="submit" className="button">
                {t('home.add')}
              </button>
            </form>
          </>
        )}
        <h3>{t('st.practice')}</h3>
        <PracticeList section={topic.section} topicId={topic.id} />
        <footer className="modal-actions">
          {/* The dialog closes so that the assistant's panel is not left behind it. */}
          <AskAi label="ai.ask.topic" after={onClose} draft={() => ({ mode: 'teacher', prompt: t('ai.prompt.topic', { title: topic.title }), ...(topic.note.trim() ? { document: { title: topic.title, text: topic.note } } : {}) })} />
          <span className="spacer" />
          <button type="button" className="button" onClick={onClose}>
            {t('common.close')}
          </button>
        </footer>
      </div>
    </Modal>
  );
}

/** Topics of a section with their subtopics, and the ready list from the official description where there is one. */
export function TopicsBlock({ section }: { section: string }) {
  const { data, dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const [name, setName] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const { study } = data;
  const tree = topicTree(study, section);
  const stats = sectionStats(study, section, today);
  const catalog = CATALOGS[section];
  const top = (title: string) => tree.find((x) => !x.parent && x.title === title);
  const missing = (catalog?.groups ?? []).some((g) => {
    const parent = top(g.title);
    return !parent || g.items.some((item) => !tree.some((x) => x.parent === parent.id && x.title === item));
  });
  const addCatalog = () => {
    for (const g of catalog?.groups ?? []) {
      const parent = top(g.title);
      const parentId = parent?.id ?? newId();
      if (!parent) dispatch({ type: 'study/save', list: 'topics', item: { id: parentId, section, title: g.title, status: 'new', note: '', parent: null } });
      for (const item of g.items) {
        if (!tree.some((x) => x.parent === parentId && x.title === item)) dispatch({ type: 'study/save', list: 'topics', item: { id: newId(), section, title: item, status: 'new', note: '', parent: parentId } });
      }
    }
  };
  const marks = (x: Topic) => [x.note && t('st.hasNote'), study.practice.some((p) => p.topicId === x.id) && t('st.hasPractice', { n: study.practice.filter((p) => p.topicId === x.id).length })].filter(Boolean).join(' · ');

  return (
    <Block title={t('st.topics')} meta={stats.topics > 0 ? t('st.topicsDone', { done: stats.mastered, n: stats.topics }) : undefined}>
      {tree.length > 0 && (
        <ul className="rows topics">
          {tree.map((x) => (
            <li key={x.id} className={x.parent ? 'sub' : undefined}>
              <button type="button" className="row-open grow" onClick={() => setOpenId(x.id)}>
                <span>{x.title}</span>
                {marks(x) && <span className="muted">{marks(x)}</span>}
              </button>
              <StatusSelect topic={x} />
              <button type="button" className="icon-button" aria-label={t('month.remove', { text: x.title })} onClick={() => dispatch({ type: 'study/delete', list: 'topics', id: x.id })}>
                <Icon name="close" size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="quick"
        onSubmit={submit(() => {
          if (!name.trim()) return;
          dispatch({ type: 'study/save', list: 'topics', item: { id: newId(), section, title: name.trim(), status: 'new', note: '', parent: null } });
          setName('');
        })}
      >
        <input value={name} maxLength={120} placeholder={t('st.topicNew')} aria-label={t('st.topicNew')} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="button">
          {t('home.add')}
        </button>
      </form>
      {tree.length > 0 && <p className="hint">{t('st.topicHint')}</p>}
      {catalog && missing && (
        <button type="button" className="button add" onClick={addCatalog}>
          {t('st.official')}
        </button>
      )}
      {catalog && <Source urls={catalog.sources} checked={catalog.checked} />}
      {!catalog && (section === 'ielts-vocabulary' || section === 'ielts-grammar') && <p className="hint">{t('st.noCatalog')}</p>}
      {openId && <TopicDialog key={openId} id={openId} onClose={() => setOpenId(null)} />}
    </Block>
  );
}
