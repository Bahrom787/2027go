import { useState, type FormEvent, type ReactNode } from 'react';
import {
  type AdmissionList, canConfirm, COMPARE_MAX, COMPARE_ROWS, type CompareRow, deadlineTaskId, DOC_KINDS, isStale, PROGRAM_FIELDS, programsOf, progressOf, TRACKER_TEMPLATE, upcomingAdmission, wordCount,
} from '../domain/admission';
import { ADMISSION_CHECKED, ADMISSION_YEAR, SEED_KEYS, seedName, seedUniversity } from '../domain/admissionData';
import { clampToYear, diffDays, isValidISO } from '../domain/dates';
import { newId, TASK_EXTRAS } from '../domain/defaults';
import type { Admission, AdmissionItem, ItemStatus, Letter, Program, ProgramField, Sourced, University, Verified } from '../domain/types';
import type { Key } from '../i18n';
import { useStore } from '../state/store';
import { Field, ProgressBar, Segmented } from './controls';
import { Icon } from './Icon';
import { Modal } from './Modal';
import { Block } from './StudyBits';

const host = (url: string) => new URL(url).hostname.replace(/^www\./, '');
const REQ_KINDS = ['eligibility', 'exams', 'english', 'hsk', 'csca', 'sat', 'tuition', 'procedure', 'other'] as const;
const LANGS = ['zh', 'en', 'zh-en', 'other'] as const;
const STATES: readonly ItemStatus[] = ['todo', 'progress', 'ready', 'sent'];

/** Where a fact comes from, when it was read, which year it is about and whether it is confirmed. */
function SourceLine({ record }: { record: Sourced }) {
  const { today, i18n } = useStore();
  const { t } = i18n;
  return (
    <p className="source-line">
      <span className={record.status === 'confirmed' ? 'mark ok' : 'mark'}>{t(`adm.status.${record.status}`)}</span>
      {record.year !== null && <span>{t('adm.forYear', { year: record.year })}</span>}
      {record.checked && <span>{t('adm.checkedOn', { date: i18n.date(record.checked, { day: 'numeric', month: 'long', year: 'numeric' }) })}</span>}
      {record.checked && isStale(record, today) && <span>{t('adm.stale')}</span>}
      {record.source ? (
        <a href={record.source} target="_blank" rel="noopener noreferrer">
          {host(record.source)}
        </a>
      ) : (
        <span>{t('adm.noSource')}</span>
      )}
    </p>
  );
}

interface FieldSpec {
  key: string;
  label: Key;
  type: 'text' | 'area' | 'select' | 'date' | 'number';
  options?: { value: string; label: string }[];
  required?: boolean;
  max?: number;
  /** Changing a fact takes the confirmation away until the person checks the source again. */
  fact?: boolean;
}

type Values = Record<string, string>;
const SOURCED_DEFAULT: Values = { source: '', checked: '', year: String(ADMISSION_YEAR), status: 'unconfirmed' };

interface RecordDialogProps {
  title: string;
  specs: FieldSpec[];
  initial: Values;
  sourced: boolean;
  isNew: boolean;
  onSave: (values: Values) => void;
  onDelete?: () => void;
  onClose: () => void;
}

/** One form for every kind of record of the admission centre. */
function RecordDialog({ title, specs, initial, sourced, isNew, onSave, onDelete, onClose }: RecordDialogProps) {
  const { today, i18n } = useStore();
  const { t } = i18n;
  const [values, setValues] = useState<Values>(initial);
  const [error, setError] = useState<string | null>(null);
  const [reset, setReset] = useState(false);
  const set = (key: string, value: string, fact = false) => {
    setError(null);
    const dropsConfirmation = fact && sourced && !isNew && values.status === 'confirmed';
    if (dropsConfirmation) setReset(true);
    setValues({ ...values, [key]: value, ...(dropsConfirmation ? { status: 'unconfirmed' } : {}) });
  };
  const asSourced = (): Sourced => ({
    source: (values.source ?? '').trim(),
    checked: isValidISO(values.checked) ? values.checked : null,
    year: /^\d{4}$/.test(values.year ?? '') ? Number(values.year) : null,
    status: values.status as Verified,
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    for (const spec of specs) if (spec.required && !(values[spec.key] ?? '').trim()) return setError(t('adm.errRequired', { field: t(spec.label) }));
    if (sourced) {
      const source = (values.source ?? '').trim();
      if (source && !/^https?:\/\//.test(source)) return setError(t('adm.errSource'));
      if (values.status === 'confirmed' && !canConfirm(asSourced())) return setError(t('adm.errConfirm'));
    }
    onSave(values);
    onClose();
  };
  return (
    <Modal title={title} onClose={onClose}>
      <form className="modal-body" onSubmit={submit}>
        {specs.map((spec) => (
          <Field key={spec.key} label={t(spec.label)}>
            {(id) =>
              spec.type === 'area' ? (
                <textarea id={id} rows={spec.key === 'text' && !sourced ? 14 : 4} maxLength={spec.max ?? 4000} value={values[spec.key] ?? ''} onChange={(e) => set(spec.key, e.target.value, spec.fact)} />
              ) : spec.type === 'select' ? (
                <select id={id} value={values[spec.key] ?? ''} onChange={(e) => set(spec.key, e.target.value, spec.fact)}>
                  {spec.options!.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              ) : (
                <input id={id} type={spec.type === 'date' ? 'date' : 'text'} inputMode={spec.type === 'number' ? 'numeric' : undefined} maxLength={spec.max ?? 300} value={values[spec.key] ?? ''} onChange={(e) => set(spec.key, e.target.value, spec.fact)} />
              )
            }
          </Field>
        ))}
        {!sourced && specs.some((s) => s.key === 'text') && <p className="hint">{t('adm.words', { n: wordCount(values.text ?? '') })}</p>}
        {sourced && (
          <fieldset className="source-form">
            <legend>{t('adm.sourceBlock')}</legend>
            <Field label={t('adm.f.source')} hint={t('adm.f.sourceHint')}>
              {(id) => <input id={id} inputMode="url" maxLength={500} value={values.source ?? ''} onChange={(e) => set('source', e.target.value)} />}
            </Field>
            <div className="row">
              <Field label={t('adm.f.checked')}>{(id) => <input id={id} type="date" value={values.checked ?? ''} onChange={(e) => set('checked', e.target.value)} />}</Field>
              <Field label={t('adm.f.year')}>{(id) => <input id={id} inputMode="numeric" maxLength={4} value={values.year ?? ''} onChange={(e) => set('year', e.target.value)} />}</Field>
            </div>
            <div className="quick">
              <button type="button" className="button small" onClick={() => set('checked', today)}>
                {t('adm.checkedToday')}
              </button>
            </div>
            <Field label={t('adm.f.status')} hint={t('adm.f.statusHint')}>
              {(id) => (
                <select id={id} value={values.status} onChange={(e) => { setReset(false); set('status', e.target.value); }}>
                  <option value="unconfirmed">{t('adm.status.unconfirmed')}</option>
                  <option value="confirmed">{t('adm.status.confirmed')}</option>
                </select>
              )}
            </Field>
            {reset && <p className="hint">{t('adm.resetHint')}</p>}
          </fieldset>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <footer className="modal-actions">
          {onDelete && (
            <button type="button" className="button danger" onClick={() => { onDelete(); onClose(); }}>
              {t('common.delete')}
            </button>
          )}
          <span className="spacer" />
          <button type="button" className="button" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="button primary">
            {t('common.save')}
          </button>
        </footer>
      </form>
    </Modal>
  );
}

type Editing = { list: Exclude<AdmissionList, 'universities'>; id: string | null; preset?: Values } | { list: 'universities'; id: string | null };

const text = (v: unknown) => (v === null || v === undefined ? '' : String(v));

function EditButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="icon-button" aria-label={label} onClick={onClick}>
      <Icon name="edit" size={16} />
    </button>
  );
}

/** Programmes side by side, by the facts kept for each. An empty cell means the source does not say. */
function Compare({ admission }: { admission: Admission }) {
  const { i18n } = useStore();
  const { t } = i18n;
  const [field, setField] = useState<ProgramField | 'all'>('all');
  const [picked, setPicked] = useState<string[]>([]);
  const programs = programsOf(admission, field);
  const chosen = picked.map((id) => admission.programs.find((p) => p.id === id)).filter((p): p is Program => p !== undefined);
  const university = (p: Program) => admission.universities.find((u) => u.id === p.universityId)?.name ?? '';
  const cell = (p: Program, row: CompareRow): ReactNode => {
    if (row === 'university') return university(p);
    if (row === 'field') return t(`adm.field.${p.field}`);
    if (row === 'language') return t(`adm.lang.${p.language}`);
    if (row === 'years') return p.years === null ? '' : t('adm.years', { n: p.years });
    if (row === 'status') return <SourceLine record={p} />;
    return p[row];
  };
  const toggle = (id: string) => setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : picked.length < COMPARE_MAX ? [...picked, id] : picked);
  return (
    <div className="stack">
      <Block title={t('adm.comparePick')} meta={t('adm.comparePicked', { n: chosen.length, max: COMPARE_MAX })}>
        <Field label={t('adm.f.field')}>
          {(id) => (
            <select id={id} value={field} onChange={(e) => setField(e.target.value as ProgramField | 'all')}>
              <option value="all">{t('adm.field.all')}</option>
              {PROGRAM_FIELDS.map((f) => (
                <option key={f} value={f}>
                  {t(`adm.field.${f}`)}
                </option>
              ))}
            </select>
          )}
        </Field>
        {programs.length === 0 ? (
          <p className="muted">{t('adm.compareNone')}</p>
        ) : (
          <ul className="rows">
            {programs.map((p) => (
              <li key={p.id}>
                <label className="pick">
                  <input type="checkbox" checked={picked.includes(p.id)} disabled={!picked.includes(p.id) && picked.length >= COMPARE_MAX} onChange={() => toggle(p.id)} />
                  <span className="grow">
                    <strong>{p.title}</strong>
                    <span className="muted">{[university(p), t(`adm.lang.${p.language}`)].join(' · ')}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </Block>
      {chosen.length > 0 && (
        <section className="panel study-block">
          <header>
            <h2>{t('adm.compare')}</h2>
          </header>
          <div className="compare-wrap">
            <table className="compare">
              <thead>
                <tr>
                  <th scope="col">{t('adm.compareWhat')}</th>
                  {chosen.map((p) => (
                    <th key={p.id} scope="col">
                      {p.title}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {COMPARE_ROWS.map((row) => (
                  <tr key={row}>
                    <th scope="row">{t(`adm.row.${row}`)}</th>
                    {chosen.map((p) => {
                      const value = cell(p, row);
                      return <td key={p.id}>{value === '' ? <span className="muted">{t('adm.notStated')}</span> : value}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="hint">{t('adm.compareHint')}</p>
        </section>
      )}
    </div>
  );
}

export function AdmissionView() {
  const { data, dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const { admission } = data;
  const [mode, setMode] = useState<'cards' | 'compare'>('cards');
  const [currentId, setCurrentId] = useState('');
  const [editing, setEditing] = useState<Editing | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const university = admission.universities.find((u) => u.id === currentId) ?? admission.universities[0];
  const of = <T extends { universityId: string }>(list: T[]) => (university ? list.filter((x) => x.universityId === university.id) : []);
  const day = (date: string, year = false) => i18n.date(date, { day: 'numeric', month: 'long', ...(year ? { year: 'numeric' } : {}) });
  const select = (value: readonly string[], prefix: string) => value.map((v) => ({ value: v, label: t(`${prefix}.${v}` as Key) }));

  const specs: Record<AdmissionList, FieldSpec[]> = {
    universities: [
      { key: 'name', label: 'adm.f.name', type: 'text', required: true, max: 120 },
      { key: 'site', label: 'adm.f.site', type: 'text', max: 300 },
      { key: 'country', label: 'adm.f.country', type: 'text', max: 60 },
      { key: 'city', label: 'adm.f.city', type: 'text', max: 60 },
    ],
    programs: [
      { key: 'title', label: 'adm.f.program', type: 'text', required: true, max: 160, fact: true },
      { key: 'unit', label: 'adm.row.unit', type: 'text', max: 200, fact: true },
      { key: 'field', label: 'adm.f.field', type: 'select', options: select(PROGRAM_FIELDS, 'adm.field') },
      { key: 'language', label: 'adm.row.language', type: 'select', options: select(LANGS, 'adm.lang'), fact: true },
      { key: 'years', label: 'adm.f.years', type: 'number', max: 2, fact: true },
      { key: 'tuition', label: 'adm.row.tuition', type: 'text', fact: true },
      { key: 'hsk', label: 'adm.row.hsk', type: 'text', fact: true },
      { key: 'english', label: 'adm.row.english', type: 'text', fact: true },
      { key: 'csca', label: 'adm.row.csca', type: 'text', fact: true },
      { key: 'sat', label: 'adm.row.sat', type: 'text', fact: true },
      { key: 'deadline', label: 'adm.row.deadline', type: 'text', fact: true },
      { key: 'note', label: 'adm.row.note', type: 'area', max: 1000 },
    ],
    requirements: [
      { key: 'kind', label: 'adm.f.kind', type: 'select', options: select(REQ_KINDS, 'adm.req') },
      { key: 'text', label: 'adm.f.reqText', type: 'area', required: true, max: 2000, fact: true },
    ],
    deadlines: [
      { key: 'title', label: 'adm.f.deadlineTitle', type: 'text', required: true, max: 200, fact: true },
      { key: 'date', label: 'adm.f.date', type: 'date', required: true, fact: true },
      { key: 'note', label: 'adm.row.note', type: 'area', max: 1000 },
    ],
    scholarships: [
      { key: 'kind', label: 'adm.f.kind', type: 'select', options: select(['scholarship', 'grant'], 'adm.sch') },
      { key: 'title', label: 'adm.f.title', type: 'text', required: true, max: 200, fact: true },
      { key: 'text', label: 'adm.f.conditions', type: 'area', max: 2000, fact: true },
    ],
    items: [
      { key: 'group', label: 'adm.f.group', type: 'select', options: select(['document', 'step'], 'adm.group') },
      { key: 'kind', label: 'adm.f.docKind', type: 'select', options: select(DOC_KINDS, 'adm.doc') },
      { key: 'title', label: 'adm.f.title', type: 'text', required: true, max: 200, fact: true },
      { key: 'note', label: 'adm.row.note', type: 'area', max: 1000 },
    ],
    letters: [
      { key: 'title', label: 'adm.f.title', type: 'text', required: true, max: 160 },
      { key: 'targetWords', label: 'adm.f.targetWords', type: 'number', max: 6 },
      { key: 'text', label: 'adm.f.letterText', type: 'area', max: 40000 },
    ],
  };
  const defaults: Record<Exclude<AdmissionList, 'universities'>, Values> = {
    programs: { field: 'cs', language: 'en' },
    requirements: { kind: 'eligibility' },
    deadlines: { date: clampToYear(today) },
    scholarships: { kind: 'scholarship' },
    items: { group: 'document', kind: 'other' },
    letters: {},
  };

  const save = (target: Editing, values: Values) => {
    const v = (key: string) => (values[key] ?? '').trim();
    const sourced: Sourced = { source: v('source'), checked: isValidISO(values.checked) ? values.checked : null, year: /^\d{4}$/.test(v('year')) ? Number(v('year')) : null, status: values.status as Verified };
    const whole = (key: string) => (/^\d+$/.test(v(key)) && Number(v(key)) > 0 ? Number(v(key)) : null);
    if (target.list === 'universities') {
      const id = target.id ?? newId();
      const old = admission.universities.find((u) => u.id === id);
      dispatch({ type: 'adm/save', list: 'universities', item: { id, name: v('name'), site: /^https?:\/\//.test(v('site')) ? v('site') : '', country: v('country'), city: v('city'), note: old?.note ?? '' } });
      setCurrentId(id);
      return;
    }
    if (!university) return;
    const base = { id: target.id ?? newId(), universityId: university.id };
    if (target.list === 'programs') {
      dispatch({ type: 'adm/save', list: 'programs', item: { ...base, ...sourced, title: v('title'), unit: v('unit'), field: values.field as ProgramField, language: values.language as Program['language'], years: whole('years'), tuition: v('tuition'), hsk: v('hsk'), english: v('english'), csca: v('csca'), sat: v('sat'), deadline: v('deadline'), note: v('note') } });
    } else if (target.list === 'requirements') {
      dispatch({ type: 'adm/save', list: 'requirements', item: { ...base, ...sourced, kind: values.kind as (typeof REQ_KINDS)[number], text: v('text') } });
    } else if (target.list === 'deadlines') {
      if (isValidISO(values.date)) dispatch({ type: 'adm/save', list: 'deadlines', item: { ...base, ...sourced, title: v('title'), date: values.date, note: v('note') } });
    } else if (target.list === 'scholarships') {
      dispatch({ type: 'adm/save', list: 'scholarships', item: { ...base, ...sourced, kind: values.kind as 'scholarship' | 'grant', title: v('title'), text: v('text') } });
    } else if (target.list === 'items') {
      const old = admission.items.find((x) => x.id === base.id);
      dispatch({ type: 'adm/save', list: 'items', item: { ...base, ...sourced, group: values.group as AdmissionItem['group'], kind: values.kind as AdmissionItem['kind'], title: v('title'), state: old?.state ?? 'todo', note: v('note') } });
    } else {
      dispatch({ type: 'adm/save', list: 'letters', item: { ...base, title: v('title'), text: values.text ?? '', targetWords: whole('targetWords'), updatedAt: clampToYear(today) } });
    }
  };

  const dialog = () => {
    if (!editing) return null;
    const record = editing.id ? (admission[editing.list] as { id: string }[]).find((x) => x.id === editing.id) : undefined;
    const sourced = editing.list !== 'universities' && editing.list !== 'letters';
    const fromRecord: Values = record ? Object.fromEntries(Object.entries(record).map(([k, value]) => [k, text(value)])) : {};
    const initial: Values = { ...(sourced ? SOURCED_DEFAULT : {}), ...(editing.list === 'universities' ? {} : defaults[editing.list]), ...('preset' in editing ? editing.preset : {}), ...fromRecord };
    return (
      <RecordDialog
        key={`${editing.list}:${editing.id ?? 'new'}`}
        title={t(`adm.edit.${editing.list}`)}
        specs={specs[editing.list]}
        initial={initial}
        sourced={sourced}
        isNew={!record}
        onSave={(values) => save(editing, values)}
        onDelete={record && editing.list !== 'universities' ? () => dispatch({ type: 'adm/delete', list: editing.list, id: record.id }) : undefined}
        onClose={() => setEditing(null)}
      />
    );
  };

  const addButton = (list: Exclude<AdmissionList, 'universities'>, label: Key, preset?: Values) => (
    <button type="button" className="button add" onClick={() => setEditing({ list, id: null, preset })}>
      <Icon name="plus" size={18} /> {t(label)}
    </button>
  );
  const present = new Set(admission.universities.map((u) => u.name));
  const progress = university ? progressOf(admission, university.id) : null;
  const programs = of(admission.programs);
  const requirements = of(admission.requirements);
  const deadlines = of(admission.deadlines).sort((a, b) => a.date.localeCompare(b.date));
  const items = of(admission.items);
  const letters = of(admission.letters);
  const scholarships = of(admission.scholarships);
  const taskFor = (deadlineId: string) => data.tasks.find((x) => x.id === deadlineTaskId(deadlineId) && x.deletedAt === null);
  const addTask = (deadlineId: string) => {
    const deadline = admission.deadlines.find((d) => d.id === deadlineId);
    if (!deadline || !university || taskFor(deadlineId)) return;
    const title = `${university.name}: ${deadline.title}${deadline.status === 'unconfirmed' ? ` (${t('adm.status.unconfirmed').toLowerCase()})` : ''}`;
    dispatch({
      type: 'task/add',
      task: { ...TASK_EXTRAS, id: deadlineTaskId(deadlineId), goalId: null, title, date: clampToYear(deadline.date), minutes: 30, slot: 'day', time: null, status: 'planned', doneMinutes: null, origin: 'manual', locked: false, patternDate: null, inbox: true, deadline: clampToYear(deadline.date), note: [deadline.note, deadline.source].filter(Boolean).join('\n') },
    });
  };
  const itemRows = (group: AdmissionItem['group']) => {
    const list = items.filter((x) => x.group === group);
    return list.length === 0 ? (
      <p className="muted">{t(group === 'document' ? 'adm.docsEmpty' : 'adm.stepsEmpty')}</p>
    ) : (
      <ul className="rows">
        {list.map((x) => (
          <li key={x.id} className={x.state === 'ready' || x.state === 'sent' ? 'resolved' : undefined}>
            <span className="grow">
              <strong>{x.title}</strong>
              {x.note && <span className="muted">{x.note}</span>}
              <SourceLine record={x} />
            </span>
            <select className="narrow-select" value={x.state} aria-label={t('adm.stateOf', { title: x.title })} onChange={(e) => dispatch({ type: 'adm/save', list: 'items', item: { ...x, state: e.target.value as ItemStatus } })}>
              {STATES.map((s) => (
                <option key={s} value={s}>
                  {t(`adm.state.${s}`)}
                </option>
              ))}
            </select>
            <EditButton label={t('adm.editOf', { title: x.title })} onClick={() => setEditing({ list: 'items', id: x.id })} />
          </li>
        ))}
      </ul>
    );
  };

  return (
    <>
      <div className="cal-bar">
        <Segmented label={t('adm.mode')} value={mode} onChange={setMode} options={[{ value: 'cards', label: t('adm.mode.cards') }, { value: 'compare', label: t('adm.mode.compare') }]} />
      </div>
      {mode === 'compare' ? (
        <Compare admission={admission} />
      ) : (
        <>
          <Block title={t('adm.catalog')}>
            {admission.universities.length === 0 && <p className="muted">{t('adm.empty')}</p>}
            {university && (
              <div className="quick">
                <select value={university.id} aria-label={t('adm.pick')} onChange={(e) => { setCurrentId(e.target.value); setConfirmDelete(false); setNote(null); }}>
                  {admission.universities.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
                <button type="button" className="button" onClick={() => setEditing({ list: 'universities', id: university.id })}>
                  {t('common.edit')}
                </button>
                <button type="button" className="button danger" onClick={() => setConfirmDelete(true)}>
                  {t('common.delete')}
                </button>
              </div>
            )}
            {university && confirmDelete && (
              <div className="confirm" role="alert">
                <p>{t('adm.deleteConfirm', { name: university.name })}</p>
                <div className="actions">
                  <button type="button" className="button" onClick={() => setConfirmDelete(false)}>
                    {t('common.cancel')}
                  </button>
                  <button type="button" className="button danger" onClick={() => { dispatch({ type: 'adm/delete', list: 'universities', id: university.id }); setConfirmDelete(false); setCurrentId(''); }}>
                    {t('goal.deleteYes')}
                  </button>
                </div>
              </div>
            )}
            <div className="actions">
              {SEED_KEYS.filter((key) => !present.has(seedName(key))).map((key) => (
                <button
                  key={key}
                  type="button"
                  className="button"
                  onClick={() => {
                    const records = seedUniversity(key, i18n.locale, newId);
                    dispatch({ type: 'adm/add', records });
                    setCurrentId(records.universities[0]!.id);
                  }}
                >
                  {t('adm.fromCatalog', { name: seedName(key) })}
                </button>
              ))}
              <button type="button" className="button add" onClick={() => setEditing({ list: 'universities', id: null })}>
                <Icon name="plus" size={18} /> {t('adm.new')}
              </button>
            </div>
            <p className="hint">{t('adm.catalogHint', { date: day(ADMISSION_CHECKED, true), year: ADMISSION_YEAR })}</p>
          </Block>

          {university && progress && (
            <div className="study-grid">
              <Block title={university.name} meta={[university.city, university.country].filter(Boolean).join(', ')}>
                {university.site && (
                  <p>
                    <a href={university.site} target="_blank" rel="noopener noreferrer">
                      {host(university.site)}
                    </a>
                  </p>
                )}
                <p>{progress.total > 0 ? t('adm.progress', { done: progress.done, total: progress.total }) : t('adm.progressNone')}</p>
                {progress.total > 0 && <ProgressBar percent={(progress.done / progress.total) * 100} label={t('adm.progressLabel', { name: university.name })} />}
                {progress.total > 0 && <p className="muted">{t('adm.progressParts', { d: progress.documents.done, dt: progress.documents.total, s: progress.steps.done, st: progress.steps.total })}</p>}
                <p className="hint">{t('adm.progressHint')}</p>
                <Field label={t('adm.note')}>
                  {(id) => <textarea id={id} rows={3} maxLength={4000} value={note ?? university.note} onChange={(e) => setNote(e.target.value)} />}
                </Field>
                {note !== null && note !== university.note && (
                  <button type="button" className="button" onClick={() => { dispatch({ type: 'adm/save', list: 'universities', item: { ...university, note: note.trim() } }); setNote(null); }}>
                    {t('adm.noteSave')}
                  </button>
                )}
              </Block>

              <Block title={t('adm.deadlines')}>
                {deadlines.length === 0 ? (
                  <p className="muted">{t('adm.deadlinesEmpty')}</p>
                ) : (
                  <ul className="rows">
                    {deadlines.map((d) => {
                      const left = diffDays(today, d.date);
                      return (
                        <li key={d.id} className={left < 0 ? 'past' : undefined}>
                          <span className="grow">
                            <strong>
                              {day(d.date, true)} — {d.title}
                            </strong>
                            <span className="muted">{left < 0 ? t('adm.passed') : left === 0 ? t('adm.todayIs') : t('adm.daysLeft', { n: left })}</span>
                            {d.note && <span className="muted">{d.note}</span>}
                            <SourceLine record={d} />
                            {left >= 0 &&
                              (taskFor(d.id) ? (
                                <span className="muted">{t('adm.inTasks')}</span>
                              ) : (
                                <button type="button" className="button small" aria-label={t('adm.toTasksOf', { title: d.title })} onClick={() => addTask(d.id)}>
                                  {t('adm.toTasks')}
                                </button>
                              ))}
                          </span>
                          <EditButton label={t('adm.editOf', { title: d.title })} onClick={() => setEditing({ list: 'deadlines', id: d.id })} />
                        </li>
                      );
                    })}
                  </ul>
                )}
                {addButton('deadlines', 'adm.addDeadline')}
                <p className="hint">{t('adm.deadlinesHint')}</p>
              </Block>

              <Block title={t('adm.programs')} meta={programs.length > 0 ? String(programs.length) : undefined}>
                {programs.length === 0 ? (
                  <p className="muted">{t('adm.programsEmpty')}</p>
                ) : (
                  <ul className="rows">
                    {programs.map((p) => (
                      <li key={p.id}>
                        <span className="grow">
                          <strong>{p.title}</strong>
                          <span className="muted">{[p.unit, t(`adm.field.${p.field}`), t(`adm.lang.${p.language}`), p.years ? t('adm.years', { n: p.years }) : '', p.tuition].filter(Boolean).join(' · ')}</span>
                          {p.note && <span className="muted">{p.note}</span>}
                          <SourceLine record={p} />
                        </span>
                        <EditButton label={t('adm.editOf', { title: p.title })} onClick={() => setEditing({ list: 'programs', id: p.id })} />
                      </li>
                    ))}
                  </ul>
                )}
                {addButton('programs', 'adm.addProgram')}
              </Block>

              <Block title={t('adm.requirements')}>
                {requirements.length === 0 && <p className="muted">{t('adm.requirementsEmpty')}</p>}
                {REQ_KINDS.filter((kind) => requirements.some((r) => r.kind === kind)).map((kind) => (
                  <div key={kind} className="req-group">
                    <h3>{t(`adm.req.${kind}`)}</h3>
                    <ul className="rows">
                      {requirements.filter((r) => r.kind === kind).map((r) => (
                        <li key={r.id}>
                          <span className="grow">
                            <span>{r.text}</span>
                            <SourceLine record={r} />
                          </span>
                          <EditButton label={t('adm.editReq', { kind: t(`adm.req.${kind}`) })} onClick={() => setEditing({ list: 'requirements', id: r.id })} />
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
                {addButton('requirements', 'adm.addRequirement')}
                <p className="hint">{t('adm.requirementsHint')}</p>
              </Block>

              <Block title={t('adm.tracker')} meta={progress.total > 0 ? t('adm.trackerMeta', { done: progress.done, total: progress.total }) : undefined}>
                <h3>{t('adm.group.document')}</h3>
                {itemRows('document')}
                {!items.some((x) => x.group === 'document') && (
                  <button
                    type="button"
                    className="button"
                    onClick={() => {
                      for (const kind of TRACKER_TEMPLATE) dispatch({ type: 'adm/save', list: 'items', item: { id: newId(), universityId: university.id, group: 'document', kind, title: t(`adm.doc.${kind}`), state: 'todo', note: '', source: '', checked: null, year: null, status: 'unconfirmed' } });
                    }}
                  >
                    {t('adm.template')}
                  </button>
                )}
                <h3>{t('adm.group.step')}</h3>
                {itemRows('step')}
                {addButton('items', 'adm.addItem')}
              </Block>

              <Block title={t('adm.scholarships')}>
                {scholarships.length === 0 ? (
                  <p className="muted">{t('adm.scholarshipsEmpty')}</p>
                ) : (
                  <ul className="rows">
                    {scholarships.map((s) => (
                      <li key={s.id}>
                        <span className="grow">
                          <strong>{s.title}</strong>
                          <span className="muted">{t(`adm.sch.${s.kind}`)}</span>
                          {s.text && <span>{s.text}</span>}
                          <SourceLine record={s} />
                        </span>
                        <EditButton label={t('adm.editOf', { title: s.title })} onClick={() => setEditing({ list: 'scholarships', id: s.id })} />
                      </li>
                    ))}
                  </ul>
                )}
                {addButton('scholarships', 'adm.addScholarship')}
              </Block>

              <Block title={t('adm.letters')}>
                {letters.length === 0 ? (
                  <p className="muted">{t('adm.lettersEmpty')}</p>
                ) : (
                  <ul className="rows">
                    {letters.map((x: Letter) => (
                      <li key={x.id}>
                        <span className="grow">
                          <strong>{x.title}</strong>
                          <span className="muted">
                            {[x.targetWords ? t('adm.wordsOf', { n: wordCount(x.text), target: x.targetWords }) : t('adm.words', { n: wordCount(x.text) }), t('adm.updated', { date: day(x.updatedAt) })].join(' · ')}
                          </span>
                        </span>
                        <EditButton label={t('adm.editOf', { title: x.title })} onClick={() => setEditing({ list: 'letters', id: x.id })} />
                      </li>
                    ))}
                  </ul>
                )}
                {addButton('letters', 'adm.addLetter')}
                <p className="hint">{t('adm.lettersHint')}</p>
              </Block>
            </div>
          )}
        </>
      )}
      {dialog()}
    </>
  );
}

/** The nearest deadlines and how far each application has come, for the home screen. */
export function AdmissionTile({ onOpen }: { onOpen: () => void }) {
  const { data, today, i18n } = useStore();
  const { t } = i18n;
  const { admission } = data;
  const next = upcomingAdmission(admission, today).slice(0, 3);
  return (
    <div className="tile-inner">
      <header>
        <h2 id="tile-admission">{t('widget.admission')}</h2>
        <button type="button" className="link" onClick={onOpen}>
          {t('adm.open')}
        </button>
      </header>
      {admission.universities.length === 0 ? (
        <p className="muted">{t('adm.tileEmpty')}</p>
      ) : (
        <>
          {next.length === 0 ? (
            <p className="muted">{t('adm.tileNoDeadlines')}</p>
          ) : (
            <ul className="agenda-list">
              {next.map(({ deadline, university, days }) => (
                <li key={deadline.id}>
                  <span className="agenda-time">{i18n.date(deadline.date, { day: 'numeric', month: 'short' })}</span>
                  <span>
                    {university.name}: {deadline.title}
                    <span className="muted"> · {days === 0 ? t('adm.todayIs') : t('adm.daysLeft', { n: days })}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {admission.universities.map((u: University) => {
            const p = progressOf(admission, u.id);
            return (
              <p key={u.id} className="muted">
                {u.name}: {p.total > 0 ? t('adm.progress', { done: p.done, total: p.total }) : t('adm.progressNone')}
              </p>
            );
          })}
        </>
      )}
    </div>
  );
}
