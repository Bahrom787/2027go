import { useRef, useState, type FormEvent } from 'react';
import { clampToYear, todayISO } from '../domain/dates';
import { newId } from '../domain/defaults';
import { isReviewTask, planReviews, REVIEW_COST, REVIEW_HORIZON, REVIEW_SESSION_MAX, reviewTasks, type ReviewPlan } from '../domain/reviewplan';
import { mergeStudy, schoolCatalog, studyCount } from '../domain/study';
import type { CatalogSubject, Study } from '../domain/types';
import { useStore } from '../state/store';
import { exportStudy, importStudy } from '../storage/storage';
import { Field } from './controls';
import { download } from './download';
import { Icon } from './Icon';
import { Block } from './StudyBits';

/** Offers time for the coming reviews. Nothing is put in the calendar until the person agrees. */
export function ReviewPlanner() {
  const { data, dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const [plan, setPlan] = useState<ReviewPlan | null>(null);
  const start = clampToYear(today);
  const planned = data.tasks.filter((x) => isReviewTask(x) && x.status === 'planned' && x.deletedAt === null && x.date >= start).length;
  const day = (date: string) => i18n.date(date, { weekday: 'short', day: 'numeric', month: 'long' });
  return (
    <>
      {planned > 0 && <p>{t('st.rpPlanned', { n: planned })}</p>}
      <div className="actions">
        <button type="button" className="button" onClick={() => setPlan(planReviews(data, today))}>
          {t(planned > 0 ? 'st.rpUpdate' : 'st.rpOffer')}
        </button>
        {planned > 0 && !plan && (
          <button type="button" className="button" onClick={() => dispatch({ type: 'study/plan-reviews', tasks: [] })}>
            {t('st.rpClear')}
          </button>
        )}
      </div>
      {plan && (
        <div className="preview">
          <h3>{t('st.rpPreview')}</h3>
          {plan.sessions.length === 0 && plan.waiting.length === 0 && <p>{t('st.rpNothing', { days: REVIEW_HORIZON })}</p>}
          {plan.sessions.map((s) => (
            <p key={s.date}>{t('st.rpSession', { date: day(s.date), items: s.items, time: i18n.duration(s.minutes) })}</p>
          ))}
          {plan.waiting.map((w) => (
            <p key={w.date} className="muted">
              {t('st.rpWaiting', { date: day(w.date), items: w.items })}
            </p>
          ))}
          <div className="actions">
            <button type="button" className="button" onClick={() => setPlan(null)}>
              {t('common.cancel')}
            </button>
            {plan.sessions.length > 0 && (
              <button
                type="button"
                className="button primary"
                onClick={() => {
                  dispatch({ type: 'study/plan-reviews', tasks: reviewTasks(plan, (items) => t('st.rpTask', { n: items })) });
                  setPlan(null);
                }}
              >
                {t('st.rpApply')}
              </button>
            )}
          </div>
        </div>
      )}
      <p className="hint">{t('st.rpHint', { card: REVIEW_COST.card, mistake: REVIEW_COST.mistake, max: REVIEW_SESSION_MAX })}</p>
    </>
  );
}

/** Saving the study centre to a file and reading it back, apart from the rest of the planner. */
export function StudyTransfer() {
  const { data, dispatch, i18n } = useStore();
  const { t } = i18n;
  const input = useRef<HTMLInputElement>(null);
  const [incoming, setIncoming] = useState<Study | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);
  const read = async (file: File | undefined) => {
    if (!file) return;
    setMessage(null);
    setConfirming(false);
    try {
      setIncoming(importStudy(await file.text()));
    } catch {
      setIncoming(null);
      setMessage({ text: t('st.ioBad'), tone: 'error' });
    }
    if (input.current) input.current.value = '';
  };
  const finish = (study: Study, text: string) => {
    dispatch({ type: 'study/replace', study });
    setIncoming(null);
    setConfirming(false);
    setMessage({ text, tone: 'ok' });
  };
  const fresh = incoming ? studyCount(mergeStudy(data.study, incoming)) - studyCount(data.study) : 0;
  return (
    <Block title={t('st.io')}>
      <div className="actions">
        <button type="button" className="button" onClick={() => download(exportStudy(data.study), 'application/json', `2027-study-${todayISO(new Date(), data.settings.timeZone)}.json`)}>
          {t('st.ioExport')}
        </button>
        <button type="button" className="button" onClick={() => input.current?.click()}>
          {t('st.ioImport')}
        </button>
        <input ref={input} type="file" accept="application/json,.json" hidden aria-label={t('st.ioImport')} onChange={(e) => void read(e.target.files?.[0])} />
      </div>
      {incoming && (
        <div className="confirm" role="alert">
          <p>{t('st.ioFound', { n: studyCount(incoming), fresh })}</p>
          {confirming && <p>{t('st.ioReplaceConfirm')}</p>}
          <div className="actions">
            <button type="button" className="button" onClick={() => { setIncoming(null); setConfirming(false); }}>
              {t('common.cancel')}
            </button>
            {!confirming && (
              <button type="button" className="button primary" onClick={() => finish(mergeStudy(data.study, incoming), t('st.ioMerged', { n: fresh }))}>
                {t('st.ioMerge')}
              </button>
            )}
            <button type="button" className="button danger" onClick={() => (confirming ? finish(incoming, t('st.ioReplaced')) : setConfirming(true))}>
              {t(confirming ? 'st.ioReplaceYes' : 'st.ioReplace')}
            </button>
          </div>
        </div>
      )}
      {message && (
        <p className={message.tone === 'error' ? 'notice error' : 'notice'} role={message.tone === 'error' ? 'alert' : 'status'}>
          {message.text}
        </p>
      )}
      <p className="hint">{t('st.ioHint')}</p>
    </Block>
  );
}

/** The list of school subjects to pick from. Every entry can be changed, removed or added. */
export function SubjectCatalog({ onPick }: { onPick: (entry: CatalogSubject) => void }) {
  const { data, dispatch, i18n } = useStore();
  const { t } = i18n;
  const [editing, setEditing] = useState<{ id: string | null; title: string; topics: string } | null>(null);
  const [resetting, setResetting] = useState(false);
  const { study } = data;
  const catalog = schoolCatalog(study, i18n.locale, (id) => t(`sug.${id as 'math'}`));
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!editing?.title.trim()) return;
    const entry = { id: editing.id ?? newId(), title: editing.title.trim(), topics: [...new Set(editing.topics.split('\n').map((x) => x.trim()).filter(Boolean))] };
    dispatch({ type: 'study/catalog', catalog: editing.id ? catalog.map((x) => (x.id === entry.id ? entry : x)) : [...catalog, entry] });
    setEditing(null);
  };
  return (
    <Block title={t('st.catalog')}>
      {catalog.length === 0 ? (
        <p className="muted">{t('st.catEmpty')}</p>
      ) : (
        <ul className="rows">
          {catalog.map((entry) => (
            <li key={entry.id}>
              <span className="grow">
                <strong>{entry.title}</strong>
                <span className="muted">{entry.topics.length > 0 ? entry.topics.join(', ') : t('st.catNoTopics')}</span>
              </span>
              {!study.subjects.some((s) => s.title === entry.title) && (
                <button type="button" className="button small" aria-label={t('st.catPickLabel', { title: entry.title })} onClick={() => onPick(entry)}>
                  {t('st.catPick')}
                </button>
              )}
              <button type="button" className="icon-button" aria-label={t('st.catEditLabel', { title: entry.title })} onClick={() => setEditing({ id: entry.id, title: entry.title, topics: entry.topics.join('\n') })}>
                <Icon name="edit" size={16} />
              </button>
              <button type="button" className="icon-button" aria-label={t('month.remove', { text: entry.title })} onClick={() => dispatch({ type: 'study/catalog', catalog: catalog.filter((x) => x.id !== entry.id) })}>
                <Icon name="close" size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {editing ? (
        <form className="stack" onSubmit={save}>
          <Field label={t('st.catTitle')}>{(id) => <input id={id} value={editing.title} maxLength={60} onChange={(e) => setEditing({ ...editing, title: e.target.value })} />}</Field>
          <Field label={t('st.catTopics')} hint={t('st.catTopicsHint')}>
            {(id) => <textarea id={id} rows={6} maxLength={4000} value={editing.topics} onChange={(e) => setEditing({ ...editing, topics: e.target.value })} />}
          </Field>
          <div className="actions">
            <button type="button" className="button" onClick={() => setEditing(null)}>
              {t('common.cancel')}
            </button>
            <button type="submit" className="button primary">
              {t('common.save')}
            </button>
          </div>
        </form>
      ) : (
        <div className="actions">
          <button type="button" className="button add" onClick={() => setEditing({ id: null, title: '', topics: '' })}>
            <Icon name="plus" size={18} /> {t('st.catNew')}
          </button>
          {study.catalog !== null && !resetting && (
            <button type="button" className="button" onClick={() => setResetting(true)}>
              {t('st.catReset')}
            </button>
          )}
        </div>
      )}
      {resetting && (
        <div className="confirm" role="alert">
          <p>{t('st.catResetConfirm')}</p>
          <div className="actions">
            <button type="button" className="button" onClick={() => setResetting(false)}>
              {t('common.cancel')}
            </button>
            <button type="button" className="button danger" onClick={() => { dispatch({ type: 'study/catalog', catalog: null }); setResetting(false); }}>
              {t('st.catResetYes')}
            </button>
          </div>
        </div>
      )}
      <p className="hint">{t('st.catHint')}</p>
    </Block>
  );
}
