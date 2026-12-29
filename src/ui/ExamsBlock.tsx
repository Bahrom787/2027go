import { useState } from 'react';
import { isValidISO } from '../domain/dates';
import { newId } from '../domain/defaults';
import type { Exam, ExamKind } from '../domain/types';
import { isTime } from '../domain/time';
import { useStore } from '../state/store';
import { Field } from './controls';
import { ExamList } from './ExamList';
import { Block } from './StudyBits';

const KINDS: readonly ExamKind[] = ['sat', 'ielts', 'school', 'admission', 'other'];
const blank = (date: string): Exam => ({ id: '', title: '', kind: 'sat', date, time: null, place: '', confirmed: false, note: '' });

/**
 * Dates of exams. A date stays provisional until the person confirms it (registration done or official schedule
 * read). Every exam shows in the calendar on its day; a morning reminder comes with "About exams and deadlines".
 */
export function ExamsBlock() {
  const { data, dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const exams = data.study.exams;
  const [draft, setDraft] = useState<Exam | null>(null);
  const upcoming = exams.filter((e) => e.date >= today);
  const past = exams.filter((e) => e.date < today);
  const valid = draft !== null && draft.title.trim() !== '' && isValidISO(draft.date) && (draft.time === null || isTime(draft.time));
  const save = () => {
    if (!draft || !valid) return;
    dispatch({ type: 'study/save', list: 'exams', item: { ...draft, id: draft.id || newId(), title: draft.title.trim(), place: draft.place.trim(), note: draft.note.trim() } });
    setDraft(null);
  };
  return (
    <Block title={t('examf.title')}>
      {upcoming.length === 0 && !draft && <p className="muted">{t('examf.none')}</p>}
      {upcoming.length > 0 && (
        <ul className="rows">
          {upcoming.map((e) => (
            <li key={e.id} className="tool-row">
              <span className="grow">
                <ExamList exams={[e]} withDate />
              </span>
              <button type="button" className="button small" aria-label={`${t('examf.edit')}: ${e.title}`} onClick={() => setDraft(e)}>{t('examf.edit')}</button>
              <button type="button" className="button small" aria-label={`${t('common.delete')}: ${e.title}`} onClick={() => dispatch({ type: 'study/delete', list: 'exams', id: e.id })}>{t('common.delete')}</button>
            </li>
          ))}
        </ul>
      )}
      {past.length > 0 && <p className="hint">{t('examf.past', { n: past.length })}</p>}
      {draft ? (
        <form className="stack sub-form" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <Field label={t('examf.name')}>
            {(id) => <input id={id} type="text" maxLength={200} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />}
          </Field>
          <div className="form-row">
            <Field label={t('examf.kind')}>
              {(id) => (
                <select id={id} value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as ExamKind })}>
                  {KINDS.map((k) => <option key={k} value={k}>{t(`examf.kind.${k}`)}</option>)}
                </select>
              )}
            </Field>
            <Field label={t('examf.date')}>
              {(id) => <input id={id} type="date" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} />}
            </Field>
            <Field label={t('examf.time')}>
              {(id) => <input id={id} type="time" value={draft.time ?? ''} onChange={(e) => setDraft({ ...draft, time: e.target.value || null })} />}
            </Field>
          </div>
          <Field label={t('examf.place')}>
            {(id) => <input id={id} type="text" maxLength={200} value={draft.place} onChange={(e) => setDraft({ ...draft, place: e.target.value })} />}
          </Field>
          <label className="toggle">
            <input type="checkbox" checked={draft.confirmed} onChange={(e) => setDraft({ ...draft, confirmed: e.target.checked })} />
            <span>{t('examf.confirmed')}</span>
          </label>
          <Field label={t('examf.note')}>
            {(id) => <textarea id={id} rows={2} maxLength={2000} value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} />}
          </Field>
          <div className="actions">
            <button type="submit" className="button primary" disabled={!valid}>{t('common.save')}</button>
            <button type="button" className="button" onClick={() => setDraft(null)}>{t('common.cancel')}</button>
          </div>
        </form>
      ) : (
        <button type="button" className="button" onClick={() => setDraft(blank(today))}>{t('examf.add')}</button>
      )}
      <p className="hint">{t('examf.hint')}</p>
    </Block>
  );
}
