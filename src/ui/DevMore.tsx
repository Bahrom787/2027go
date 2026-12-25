import { useEffect, useState, type FormEvent } from 'react';
import { clampToYear, isInYear, isValidISO, YEAR_END, YEAR_START } from '../domain/dates';
import { newId } from '../domain/defaults';
import { GRANT_STATES, PORTFOLIO_CHECKS, SKILL_AREAS, STARTER_SKILLS } from '../domain/dev';
import type { DevProject, Grant, Skill, SkillArea } from '../domain/types';
import type { GhSnapshot } from '../integrations/github';
import { loadSnapshots } from '../integrations/githubStore';
import type { Key } from '../i18n';
import { useStore, type DevTab } from '../state/store';
import { Field } from './controls';
import { Icon } from './Icon';
import { PlanSession } from './PlanSession';
import { Block } from './StudyBits';

const LEVELS: readonly Skill['level'][] = ['todo', 'learning', 'confident'];
/** A web address is shown as a link only when it is a plain https one; anything else stays text. */
const isLink = (text: string) => /^https:\/\/\S+$/.test(text);
const Where = ({ text }: { text: string }) => (isLink(text) ? <a href={text} target="_blank" rel="noopener noreferrer">{text}</a> : <span>{text}</span>);

function Skills() {
  const { data, dispatch, i18n } = useStore();
  const { t } = i18n;
  const [area, setArea] = useState<SkillArea>('frontend');
  const blank = (): Skill => ({ id: newId(), area, title: '', level: 'todo', note: '', source: '' });
  const [skill, setSkill] = useState<Skill>(blank);
  const editing = data.dev.skills.some((s) => s.id === skill.id);
  const list = data.dev.skills.filter((s) => s.area === area);
  const count = (a: SkillArea, level?: Skill['level']) => data.dev.skills.filter((s) => s.area === a && (!level || s.level === level)).length;
  const starters = STARTER_SKILLS[area].filter((title) => !list.some((s) => s.title === title));
  const choose = (next: SkillArea) => { setArea(next); setSkill({ ...blank(), area: next }); };
  return (
    <div className="stack">
      <Block title={t('sk.map')}>
        <ul className="skill-areas">
          {SKILL_AREAS.map((a) => (
            <li key={a}>
              <button type="button" className={a === area ? 'skill-area on' : 'skill-area'} aria-pressed={a === area} onClick={() => choose(a)}>
                <strong>{t(`sk.area.${a}`)}</strong>
                <span className="muted">{count(a) === 0 ? t('sk.noTopics') : t('sk.areaN', { confident: count(a, 'confident'), learning: count(a, 'learning'), n: count(a) })}</span>
              </button>
            </li>
          ))}
        </ul>
        <p className="hint">{t('sk.calm')}</p>
      </Block>
      <div className="study-grid">
        <Block title={t(editing ? 'sk.edit' : 'sk.new', { area: t(`sk.area.${area}`) })}>
          <form
            className="stack"
            onSubmit={(event: FormEvent) => {
              event.preventDefault();
              if (!skill.title.trim()) return;
              dispatch({ type: 'dev/save', list: 'skills', item: { ...skill, area, title: skill.title.trim(), source: skill.source.trim() } });
              setSkill(blank());
            }}
          >
            <Field label={t('sk.title')}>{(id) => <input id={id} value={skill.title} maxLength={160} onChange={(e) => setSkill({ ...skill, title: e.target.value })} />}</Field>
            <Field label={t('sk.level')}>
              {(id) => (
                <select id={id} value={skill.level} onChange={(e) => setSkill({ ...skill, level: e.target.value as Skill['level'] })}>
                  {LEVELS.map((l) => <option key={l} value={l}>{t(`sk.level.${l}`)}</option>)}
                </select>
              )}
            </Field>
            <Field label={t('sk.source')} hint={t('sk.sourceHint')}>{(id) => <input id={id} value={skill.source} maxLength={300} onChange={(e) => setSkill({ ...skill, source: e.target.value })} />}</Field>
            <Field label={t('spi.matNote')}>{(id) => <textarea id={id} rows={2} maxLength={2000} value={skill.note} onChange={(e) => setSkill({ ...skill, note: e.target.value })} />}</Field>
            <div className="actions">
              <button type="submit" className="button primary">{t('sk.save')}</button>
              {editing && <button type="button" className="button" onClick={() => setSkill(blank())}>{t('common.cancel')}</button>}
            </div>
          </form>
          {starters.length > 0 && (
            <div className="actions">
              <button type="button" className="button small" onClick={() => dispatch({ type: 'dev/add', list: 'skills', items: starters.map((title) => ({ id: newId(), area, title, level: 'todo' as const, note: '', source: '' })) })}>
                {t('sk.starters', { n: starters.length })}
              </button>
            </div>
          )}
          <p className="hint">{t('sk.startersHint')}</p>
        </Block>
        <Block title={t(`sk.area.${area}`)} meta={list.length > 0 ? String(list.length) : undefined}>
          {list.length === 0 ? <p className="muted">{t('sk.empty')}</p> : (
            <ul className="rows">
              {list.map((s) => (
                <li key={s.id} className="material">
                  <div className="grow">
                    <strong>{s.title}</strong>
                    {s.source && <Where text={s.source} />}
                    {s.note && <span className="clip">{s.note}</span>}
                    <select value={s.level} aria-label={t('sk.levelOf', { title: s.title })} onChange={(e) => dispatch({ type: 'dev/save', list: 'skills', item: { ...s, level: e.target.value as Skill['level'] } })}>
                      {LEVELS.map((l) => <option key={l} value={l}>{t(`sk.level.${l}`)}</option>)}
                    </select>
                    <PlanSession title={t('sk.session', { title: s.title })} label={t('sk.planOf', { title: s.title })} />
                  </div>
                  <button type="button" className="icon-button" aria-label={t('ms.editOf', { title: s.title })} onClick={() => setSkill(s)}><Icon name="edit" size={16} /></button>
                  <button type="button" className="icon-button" aria-label={t('month.remove', { text: s.title })} onClick={() => dispatch({ type: 'dev/delete', list: 'skills', id: s.id })}><Icon name="close" size={16} /></button>
                </li>
              ))}
            </ul>
          )}
        </Block>
      </div>
    </div>
  );
}

function Grants() {
  const { data, dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const day = clampToYear(today);
  const blank = (): Grant => ({ id: newId(), name: '', organizer: '', link: '', deadline: null, deadlineConfirmed: false, checked: null, state: 'research', note: '', documents: [] });
  const [grant, setGrant] = useState<Grant>(blank);
  const [error, setError] = useState('');
  const [docs, setDocs] = useState<Record<string, string>>({});
  const editing = data.dev.grants.some((g) => g.id === grant.id);
  const save = (g: Grant) => dispatch({ type: 'dev/save', list: 'grants', item: g });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const link = grant.link.trim();
    if (!grant.name.trim()) return setError(t('gr.errName'));
    if (link !== '' && !isLink(link)) return setError(t('gr.errLink'));
    if (grant.deadline !== null && !(isValidISO(grant.deadline) && isInYear(grant.deadline))) return setError(t('ms.errDue'));
    if (grant.deadlineConfirmed && (grant.deadline === null || link === '')) return setError(t('gr.errConfirm'));
    save({ ...grant, name: grant.name.trim(), organizer: grant.organizer.trim(), link, checked: grant.deadlineConfirmed ? (grant.checked ?? day) : grant.checked });
    setGrant(blank());
    setError('');
  };
  return (
    <div className="study-grid">
      <Block title={t(editing ? 'gr.edit' : 'gr.new')}>
        <form className="stack" onSubmit={submit} noValidate>
          <Field label={t('gr.name')}>{(id) => <input id={id} value={grant.name} maxLength={200} onChange={(e) => setGrant({ ...grant, name: e.target.value })} />}</Field>
          <Field label={t('gr.organizer')}>{(id) => <input id={id} value={grant.organizer} maxLength={200} onChange={(e) => setGrant({ ...grant, organizer: e.target.value })} />}</Field>
          <Field label={t('gr.link')} hint={t('gr.linkHint')}>{(id) => <input id={id} inputMode="url" value={grant.link} maxLength={500} onChange={(e) => setGrant({ ...grant, link: e.target.value })} />}</Field>
          <div className="row">
            <Field label={t('gr.deadline')}>{(id) => <input id={id} type="date" min={YEAR_START} max={YEAR_END} value={grant.deadline ?? ''} onChange={(e) => setGrant({ ...grant, deadline: e.target.value || null, deadlineConfirmed: e.target.value ? grant.deadlineConfirmed : false })} />}</Field>
            <Field label={t('gr.state')}>
              {(id) => (
                <select id={id} value={grant.state} onChange={(e) => setGrant({ ...grant, state: e.target.value as Grant['state'] })}>
                  {GRANT_STATES.map((s) => <option key={s} value={s}>{t(`gr.state.${s}`)}</option>)}
                </select>
              )}
            </Field>
          </div>
          <label className="inline-check">
            <input type="checkbox" checked={grant.deadlineConfirmed} onChange={(e) => setGrant({ ...grant, deadlineConfirmed: e.target.checked, checked: e.target.checked ? day : grant.checked })} />
            <span>{t('gr.confirmed')}</span>
          </label>
          <Field label={t('spi.matNote')}>{(id) => <textarea id={id} rows={3} maxLength={4000} value={grant.note} onChange={(e) => setGrant({ ...grant, note: e.target.value })} />}</Field>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="actions">
            <button type="submit" className="button primary">{t('gr.save')}</button>
            {editing && <button type="button" className="button" onClick={() => { setGrant(blank()); setError(''); }}>{t('common.cancel')}</button>}
          </div>
        </form>
        <p className="hint">{t('gr.honest')}</p>
      </Block>
      <Block title={t('gr.list')} meta={data.dev.grants.length > 0 ? String(data.dev.grants.length) : undefined}>
        {data.dev.grants.length === 0 ? <p className="muted">{t('gr.empty')}</p> : (
          <ul className="rows">
            {[...data.dev.grants].sort((a, b) => (a.deadline ?? '9999').localeCompare(b.deadline ?? '9999')).map((g) => (
              <li key={g.id} className="material">
                <div className="grow">
                  <strong>{g.name}</strong>
                  <span className="muted">{[g.organizer, t(`gr.state.${g.state}`)].filter(Boolean).join(' · ')}</span>
                  {g.deadline && (
                    <span>
                      {t('gr.deadlineOn', { date: i18n.date(g.deadline, { day: 'numeric', month: 'long' }) })}{' '}
                      <span className={g.deadlineConfirmed ? 'mark ok' : 'mark'}>{g.deadlineConfirmed && g.checked ? t('gr.checkedOn', { date: i18n.date(g.checked, { day: 'numeric', month: 'long' }) }) : t('gr.unconfirmed')}</span>
                    </span>
                  )}
                  {g.link && <Where text={g.link} />}
                  {g.note && <span className="clip">{g.note}</span>}
                  {g.documents.length > 0 && (
                    <ul className="checklist">
                      {g.documents.map((d) => (
                        <li key={d.id}>
                          <label className={d.done ? 'done' : undefined}>
                            <input type="checkbox" checked={d.done} onChange={(e) => save({ ...g, documents: g.documents.map((x) => (x.id === d.id ? { ...x, done: e.target.checked } : x)) })} />
                            <span>{d.text}</span>
                          </label>
                          <button type="button" className="icon-button" aria-label={t('month.remove', { text: d.text })} onClick={() => save({ ...g, documents: g.documents.filter((x) => x.id !== d.id) })}><Icon name="close" size={14} /></button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <form className="quick" onSubmit={(event) => { event.preventDefault(); const text = (docs[g.id] ?? '').trim(); if (!text) return; save({ ...g, documents: [...g.documents, { id: newId(), text, done: false }] }); setDocs({ ...docs, [g.id]: '' }); }}>
                    <input value={docs[g.id] ?? ''} maxLength={160} placeholder={t('gr.docNew')} aria-label={t('gr.docNewOf', { name: g.name })} onChange={(e) => setDocs({ ...docs, [g.id]: e.target.value })} />
                    <button type="submit" className="button small">{t('gr.docAdd')}</button>
                  </form>
                  <PlanSession title={t('gr.session', { name: g.name })} label={t('gr.planOf', { name: g.name })} />
                </div>
                <button type="button" className="icon-button" aria-label={t('ms.editOf', { title: g.name })} onClick={() => { setGrant(g); setError(''); }}><Icon name="edit" size={16} /></button>
                <button type="button" className="icon-button" aria-label={t('month.remove', { text: g.name })} onClick={() => dispatch({ type: 'dev/delete', list: 'grants', id: g.id })}><Icon name="close" size={16} /></button>
              </li>
            ))}
          </ul>
        )}
      </Block>
    </div>
  );
}

function Portfolio() {
  const { data, dispatch, i18n, openProject, setDevTab } = useStore();
  const { t } = i18n;
  const [snapshots, setSnapshots] = useState<Record<string, GhSnapshot>>({});
  useEffect(() => {
    let live = true;
    void loadSnapshots().then((cache) => live && setSnapshots(cache));
    return () => {
      live = false;
    };
  }, []);
  const save = (project: DevProject, patch: Partial<DevProject['portfolio']>) => dispatch({ type: 'dev/save', list: 'projects', item: { ...project, portfolio: { ...project.portfolio, ...patch } } });
  const shown = data.dev.projects.filter((p) => p.portfolio.show);
  const yes = (value: boolean) => t(value ? 'pf.yes' : 'pf.no');
  return (
    <div className="stack">
      <Block title={t('pf.choose')}>
        {data.dev.projects.length === 0 ? <p className="muted">{t('pf.noProjects')}</p> : (
          <div className="sections-list">
            {data.dev.projects.map((p) => (
              <label key={p.id} className="inline-check">
                <input type="checkbox" checked={p.portfolio.show} onChange={(e) => save(p, { show: e.target.checked })} />
                <span>{p.name}</span>
              </label>
            ))}
          </div>
        )}
        <p className="hint">{t('pf.hint')}</p>
      </Block>
      <div className="study-grid">
        {shown.map((p) => {
          const done = PORTFOLIO_CHECKS.filter((key) => p.portfolio.checks[key]).length;
          const snapshot = p.repo ? snapshots[p.repo.toLowerCase()] : undefined;
          return (
            <Block key={p.id} title={p.name} meta={t('pf.ready', { done, n: PORTFOLIO_CHECKS.length })}>
              <Field label={t('pf.pitch')} hint={t('pf.pitchHint')}>{(id) => <textarea id={id} rows={3} maxLength={1000} value={p.portfolio.pitch} onChange={(e) => save(p, { pitch: e.target.value })} />}</Field>
              <div className="sections-list">
                {PORTFOLIO_CHECKS.map((key) => (
                  <label key={key} className="inline-check">
                    <input type="checkbox" checked={p.portfolio.checks[key] === true} aria-label={`${p.name}: ${t(`pf.check.${key}` as Key)}`} onChange={(e) => save(p, { checks: { ...p.portfolio.checks, [key]: e.target.checked } })} />
                    <span>{t(`pf.check.${key}` as Key)}</span>
                  </label>
                ))}
              </div>
              {snapshot ? (
                <>
                  <h3>{t('pf.github', { date: i18n.date(snapshot.fetchedAt.slice(0, 10), { day: 'numeric', month: 'long' }) })}</h3>
                  <ul className="facts">
                    <li><span className="muted">{t('gh.description')}</span><span>{yes(snapshot.repo.description !== '')}</span></li>
                    <li><span className="muted">{t('pf.topics')}</span><span>{snapshot.repo.topics.length > 0 ? snapshot.repo.topics.join(', ') : yes(false)}</span></li>
                    <li><span className="muted">{t('pf.license')}</span><span>{snapshot.repo.license || yes(false)}</span></li>
                    <li><span className="muted">{t('pf.homepage')}</span><span>{yes(snapshot.repo.homepage !== '')}</span></li>
                    <li><span className="muted">{t('gh.releases')}</span><span>{snapshot.releases.length}</span></li>
                  </ul>
                </>
              ) : (
                <p className="muted">{t(p.repo ? 'pf.noSnapshot' : 'gh.noRepo')}</p>
              )}
              <div className="actions">
                <button type="button" className="button small" aria-label={t('dev.openOf', { name: p.name })} onClick={() => { setDevTab('projects'); openProject(p.id); }}>{t('dev.open')}</button>
              </div>
            </Block>
          );
        })}
      </div>
    </div>
  );
}

export default function DevMore({ tab }: { tab: DevTab }) {
  if (tab === 'skills') return <Skills />;
  if (tab === 'grants') return <Grants />;
  return <Portfolio />;
}
