// This section loads on demand and brings the Russian texts of such sections with it.
import '../i18n/ru.more';
import { AskAi } from './AskAi';
import { lazy, Suspense, useDeferredValue, useEffect, useState, type FormEvent } from 'react';
import { addDays, clampToYear, isInYear, isValidISO, weekStart, YEAR_END, YEAR_START } from '../domain/dates';
import { newId } from '../domain/defaults';
import { currentStage, isRepoName, PROJECT_STATES, projectMinutes, projectTasks, stageProgress } from '../domain/dev';
import type { DevNote, DevProject, DevStage, Task, TaskStatus } from '../domain/types';
import { listRepos, type GhRepo } from '../integrations/github';
import { loadRepos, loadToken, saveRepos } from '../integrations/githubStore';
import type { Key } from '../i18n';
import { useStore, type DevTab } from '../state/store';
import { Field, ProgressBar, Segmented } from './controls';
import { ghErrorKey, GhLink, GithubPanel } from './GithubPanel';
import { Icon } from './Icon';
import { Block } from './StudyBits';
import { TaskForm } from './TaskForm';

const DevMore = lazy(() => import('./DevMore'));

const TABS: readonly DevTab[] = ['projects', 'skills', 'grants', 'portfolio'];
type Page = 'overview' | 'stages' | 'tasks' | 'notes' | 'github';
const PAGES: readonly Page[] = ['overview', 'stages', 'tasks', 'notes', 'github'];
const NOTE_KINDS: readonly DevNote['kind'][] = ['journal', 'doc', 'architecture'];
const STAGE_STATES: readonly DevStage['state'][] = ['planned', 'active', 'done'];
const emptyPortfolio = () => ({ show: false, pitch: '', checks: {} });

function ProjectForm({ project, repo, onDone }: { project: DevProject | null; repo?: GhRepo; onDone: () => void }) {
  const { data, dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const [name, setName] = useState(project?.name ?? repo?.fullName.split('/')[1] ?? '');
  const [summary, setSummary] = useState(project?.summary ?? repo?.description ?? '');
  const [repoName, setRepoName] = useState(project?.repo ?? repo?.fullName ?? '');
  const [state, setState] = useState<DevProject['state']>(project?.state ?? 'active');
  const [goalId, setGoalId] = useState(project?.goalId ?? '');
  const [error, setError] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const cleanRepo = repoName.trim().replace(/^https:\/\/github\.com\//, '').replace(/\/$/, '');
    if (!name.trim()) return setError(t('dev.errName'));
    if (cleanRepo !== '' && !isRepoName(cleanRepo)) return setError(t('dev.errRepo'));
    dispatch({
      type: 'dev/save',
      list: 'projects',
      item: { id: project?.id ?? newId(), name: name.trim(), summary: summary.trim(), state, repo: cleanRepo || null, goalId: goalId || null, stages: project?.stages ?? [], notes: project?.notes ?? [], portfolio: project?.portfolio ?? emptyPortfolio(), createdAt: project?.createdAt ?? clampToYear(today) },
    });
    onDone();
  };
  return (
    <form className="stack sub-form" onSubmit={submit} noValidate>
      <Field label={t('dev.name')}>{(id) => <input id={id} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />}</Field>
      <Field label={t('dev.summary')}>{(id) => <textarea id={id} rows={2} maxLength={600} value={summary} onChange={(e) => setSummary(e.target.value)} />}</Field>
      <div className="row">
        <Field label={t('dev.repo')} hint={t('dev.repoHint')}>{(id) => <input id={id} value={repoName} maxLength={160} placeholder="owner/name" onChange={(e) => setRepoName(e.target.value)} />}</Field>
        <Field label={t('dev.state')}>
          {(id) => (
            <select id={id} value={state} onChange={(e) => setState(e.target.value as DevProject['state'])}>
              {PROJECT_STATES.map((s) => <option key={s} value={s}>{t(`dev.state.${s}`)}</option>)}
            </select>
          )}
        </Field>
      </div>
      {data.goals.length > 0 && (
        <Field label={t('dev.goal')} hint={t('dev.goalHint')}>
          {(id) => (
            <select id={id} value={goalId} onChange={(e) => setGoalId(e.target.value)}>
              <option value="">{t('dev.noGoal')}</option>
              {data.goals.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}
            </select>
          )}
        </Field>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button type="submit" className="button primary">{t(project ? 'dev.save' : 'dev.add')}</button>
        <button type="button" className="button" onClick={onDone}>{t('common.cancel')}</button>
      </div>
    </form>
  );
}

function StageForm({ project, stage, onDone }: { project: DevProject; stage: DevStage | null; onDone: () => void }) {
  const { dispatch, i18n } = useStore();
  const { t } = i18n;
  const [title, setTitle] = useState(stage?.title ?? '');
  const [version, setVersion] = useState(stage?.version ?? '');
  const [due, setDue] = useState(stage?.due ?? '');
  const [note, setNote] = useState(stage?.note ?? '');
  const [error, setError] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) return setError(t('ms.errTitle'));
    if (due !== '' && !(isValidISO(due) && isInYear(due))) return setError(t('ms.errDue'));
    const next: DevStage = { id: stage?.id ?? newId(), title: title.trim(), version: version.trim(), due: due === '' ? null : due, state: stage?.state ?? 'planned', doneAt: stage?.doneAt ?? null, note: note.trim(), steps: stage?.steps ?? [] };
    dispatch({ type: 'dev/save', list: 'projects', item: { ...project, stages: stage ? project.stages.map((s) => (s.id === stage.id ? next : s)) : [...project.stages, next] } });
    onDone();
  };
  return (
    <form className="stack sub-form" onSubmit={submit} noValidate>
      <Field label={t('stg.title')}>{(id) => <input id={id} value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} />}</Field>
      <div className="row">
        <Field label={t('stg.version')}>{(id) => <input id={id} value={version} maxLength={30} onChange={(e) => setVersion(e.target.value)} />}</Field>
        <Field label={t('ms.due')} hint={t('ms.dueHint')}>{(id) => <input id={id} type="date" min={YEAR_START} max={YEAR_END} value={due} onChange={(e) => setDue(e.target.value)} />}</Field>
      </div>
      <Field label={t('stg.note')}>{(id) => <textarea id={id} rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button type="submit" className="button primary">{t(stage ? 'ms.save' : 'ms.add')}</button>
        <button type="button" className="button" onClick={onDone}>{t('common.cancel')}</button>
      </div>
    </form>
  );
}

function Stages({ project }: { project: DevProject }) {
  const { dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const [form, setForm] = useState<{ item: DevStage | null } | null>(null);
  const [steps, setSteps] = useState<Record<string, string>>({});
  const save = (stage: DevStage) => dispatch({ type: 'dev/save', list: 'projects', item: { ...project, stages: project.stages.map((s) => (s.id === stage.id ? stage : s)) } });
  const day = (date: string) => i18n.date(date, { day: 'numeric', month: 'long' });
  const progress = stageProgress(project);
  return (
    <Block title={t('stg.heading')} meta={progress.total > 0 ? t('stg.count', { done: progress.done, n: progress.total }) : undefined}>
      {progress.percent !== null && <ProgressBar percent={progress.percent} label={t('stg.progressOf', { name: project.name })} />}
      {project.stages.length === 0 && !form && <p className="muted">{t('stg.empty')}</p>}
      <ul className="milestones">
        {project.stages.map((stage) => (
          <li key={stage.id} className={stage.state === 'done' ? 'done' : undefined}>
            <div className="milestone-head">
              <strong>{stage.title}{stage.version ? ` · ${stage.version}` : ''}</strong>
              <span className="muted">{[stage.state === 'done' && stage.doneAt ? t('ms.reachedOn', { date: day(stage.doneAt) }) : stage.due ? t('ms.dueOn', { date: day(stage.due) }) : '', stage.note].filter(Boolean).join(' · ')}</span>
              <button type="button" className="icon-button" aria-label={t('ms.editOf', { title: stage.title })} onClick={() => setForm({ item: stage })}><Icon name="edit" size={16} /></button>
              <button type="button" className="icon-button" aria-label={t('month.remove', { text: stage.title })} onClick={() => dispatch({ type: 'dev/save', list: 'projects', item: { ...project, stages: project.stages.filter((s) => s.id !== stage.id) } })}><Icon name="close" size={16} /></button>
            </div>
            <select value={stage.state} aria-label={t('stg.stateOf', { title: stage.title })} onChange={(e) => { const state = e.target.value as DevStage['state']; save({ ...stage, state, doneAt: state === 'done' ? (stage.doneAt ?? clampToYear(today)) : null }); }}>
              {STAGE_STATES.map((s) => <option key={s} value={s}>{t(`stg.state.${s}`)}</option>)}
            </select>
            {stage.steps.length > 0 && (
              <ul className="checklist">
                {stage.steps.map((s) => (
                  <li key={s.id}>
                    <label className={s.done ? 'done' : undefined}>
                      <input type="checkbox" checked={s.done} onChange={(e) => save({ ...stage, steps: stage.steps.map((x) => (x.id === s.id ? { ...x, done: e.target.checked } : x)) })} />
                      <span>{s.text}</span>
                    </label>
                    <button type="button" className="icon-button" aria-label={t('month.remove', { text: s.text })} onClick={() => save({ ...stage, steps: stage.steps.filter((x) => x.id !== s.id) })}><Icon name="close" size={14} /></button>
                  </li>
                ))}
              </ul>
            )}
            <form className="quick" onSubmit={(event) => { event.preventDefault(); const text = (steps[stage.id] ?? '').trim(); if (!text) return; save({ ...stage, steps: [...stage.steps, { id: newId(), text, done: false }] }); setSteps({ ...steps, [stage.id]: '' }); }}>
              <input value={steps[stage.id] ?? ''} maxLength={160} placeholder={t('ms.stepNew')} aria-label={t('ms.stepNewOf', { title: stage.title })} onChange={(e) => setSteps({ ...steps, [stage.id]: e.target.value })} />
              <button type="submit" className="button small">{t('ms.stepAdd')}</button>
            </form>
          </li>
        ))}
      </ul>
      {form ? <StageForm key={form.item?.id ?? 'new'} project={project} stage={form.item} onDone={() => setForm(null)} /> : <button type="button" className="button small" onClick={() => setForm({ item: null })}><Icon name="plus" size={16} /> {t('stg.new')}</button>}
    </Block>
  );
}

/** The tasks of a project as a board. They are ordinary tasks of the planner: the calendar and the limits apply to them. */
function Board({ project }: { project: DevProject }) {
  const { data, dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const [form, setForm] = useState<{ task: Task | null } | null>(null);
  const tasks = projectTasks(data.tasks, project.id);
  const columns: { id: TaskStatus; items: Task[] }[] = [
    { id: 'planned', items: tasks.filter((x) => x.status === 'planned' || x.status === 'moved') },
    { id: 'in_progress', items: tasks.filter((x) => x.status === 'in_progress') },
    { id: 'done', items: tasks.filter((x) => x.status === 'done') },
  ];
  const resting = tasks.filter((x) => x.status === 'paused' || x.status === 'skipped').length;
  const byDay = (a: Task, b: Task) => Number(b.inbox) - Number(a.inbox) || a.date.localeCompare(b.date);
  return (
    <div className="stack">
      <div className="actions">
        <button type="button" className="button primary small" onClick={() => setForm({ task: null })}><Icon name="plus" size={16} /> {t('brd.new')}</button>
        {resting > 0 && <span className="muted">{t('brd.resting', { n: resting })}</span>}
      </div>
      <div className="board">
        {columns.map((column) => (
          <section key={column.id} className="board-column" aria-label={t(`status.${column.id}`)}>
            <h3>{t(`status.${column.id}`)} <span className="muted">{column.items.length}</span></h3>
            {column.items.length === 0 ? <p className="muted">{t('brd.empty')}</p> : (
              <ul>
                {[...column.items].sort(byDay).map((task) => (
                  <li key={task.id}>
                    <button type="button" className="row-open" onClick={() => setForm({ task })}>
                      <strong>{task.title}</strong>
                      <span className="muted">{task.inbox ? t('brd.noDay') : i18n.date(task.date, { day: 'numeric', month: 'short' })} · {i18n.duration(task.status === 'done' ? (task.doneMinutes ?? task.minutes) : task.minutes)}</span>
                    </button>
                    <select value={column.id} aria-label={t('brd.statusOf', { title: task.title })} onChange={(e) => dispatch({ type: 'task/status', id: task.id, status: e.target.value as TaskStatus })}>
                      {columns.map((c) => <option key={c.id} value={c.id}>{t(`status.${c.id}`)}</option>)}
                    </select>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
      <p className="hint">{t('brd.hint')}</p>
      {form && <TaskForm task={form.task} date={clampToYear(today)} inbox projectId={project.id} onClose={() => setForm(null)} />}
    </div>
  );
}

function Notes({ project }: { project: DevProject }) {
  const { dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const [kind, setKind] = useState<DevNote['kind']>('journal');
  const blank = (): DevNote => ({ id: newId(), kind, title: '', text: '', date: clampToYear(today), minutes: 0 });
  const [note, setNote] = useState<DevNote>(blank);
  const [minutes, setMinutes] = useState('');
  const [error, setError] = useState('');
  const editing = project.notes.some((n) => n.id === note.id);
  const reset = (next: DevNote['kind'] = kind) => { setNote({ ...blank(), kind: next }); setMinutes(''); setError(''); };
  const list = project.notes.filter((n) => n.kind === kind).sort((a, b) => b.date.localeCompare(a.date));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const spent = minutes.trim() === '' ? 0 : Math.round(Number(minutes));
    if (!note.title.trim() && !note.text.trim()) return setError(t('nt.errEmpty'));
    if (kind === 'journal' && !(spent >= 0 && spent <= 1440)) return setError(t('nt.errMinutes'));
    if (!isValidISO(note.date) || !isInYear(note.date)) return setError(t('ms.errDue'));
    const next = { ...note, kind, title: note.title.trim() || t('note.untitled'), minutes: kind === 'journal' ? spent : 0 };
    dispatch({ type: 'dev/save', list: 'projects', item: { ...project, notes: editing ? project.notes.map((n) => (n.id === next.id ? next : n)) : [...project.notes, next] } });
    reset();
  };
  return (
    <div className="stack">
      <div className="cal-bar">
        <Segmented label={t('nt.kind')} value={kind} onChange={(next) => { setKind(next); reset(next); }} options={NOTE_KINDS.map((k) => ({ value: k, label: t(`nt.kind.${k}`) }))} />
      </div>
      <div className="study-grid">
        <Block title={t(editing ? 'nt.edit' : `nt.new.${kind}`)}>
          <form className="stack" onSubmit={submit} noValidate>
            <Field label={t('note.title')}>{(id) => <input id={id} value={note.title} maxLength={160} onChange={(e) => setNote({ ...note, title: e.target.value })} />}</Field>
            <Field label={t('note.text')}>{(id) => <textarea id={id} rows={kind === 'journal' ? 4 : 10} maxLength={40000} value={note.text} onChange={(e) => setNote({ ...note, text: e.target.value })} />}</Field>
            {kind === 'journal' && (
              <div className="row">
                <Field label={t('nt.date')}>{(id) => <input id={id} type="date" min={YEAR_START} max={YEAR_END} value={note.date} onChange={(e) => setNote({ ...note, date: e.target.value })} />}</Field>
                <Field label={t('nt.minutes')} hint={t('nt.minutesHint')}>{(id) => <input id={id} type="number" min={0} max={1440} step={5} value={minutes} onChange={(e) => setMinutes(e.target.value)} />}</Field>
              </div>
            )}
            {error && <p className="error" role="alert">{error}</p>}
            <div className="actions">
              <button type="submit" className="button primary">{t('note.save')}</button>
              {editing && <button type="button" className="button" onClick={() => reset()}>{t('common.cancel')}</button>}
            </div>
          </form>
        </Block>
        <Block title={t(`nt.list.${kind}`)} meta={list.length > 0 ? String(list.length) : undefined}>
          {list.length === 0 ? <p className="muted">{t('note.none')}</p> : (
            <ul className="rows">
              {list.map((n) => (
                <li key={n.id}>
                  <span className="grow">
                    <strong>{n.title}</strong>
                    <span className="muted">{[kind === 'journal' ? i18n.date(n.date, { day: 'numeric', month: 'long' }) : '', n.minutes > 0 ? i18n.duration(n.minutes) : ''].filter(Boolean).join(' · ')}</span>
                    {n.text && <span className="clip">{n.text}</span>}
                  </span>
                  <button type="button" className="icon-button" aria-label={t('note.open', { title: n.title })} onClick={() => { setNote(n); setMinutes(n.minutes > 0 ? String(n.minutes) : ''); setError(''); }}><Icon name="edit" size={16} /></button>
                  <button type="button" className="icon-button" aria-label={t('month.remove', { text: n.title })} onClick={() => dispatch({ type: 'dev/save', list: 'projects', item: { ...project, notes: project.notes.filter((x) => x.id !== n.id) } })}><Icon name="close" size={16} /></button>
                </li>
              ))}
            </ul>
          )}
        </Block>
      </div>
    </div>
  );
}

function ProjectPage({ project }: { project: DevProject }) {
  const { data, dispatch, today, i18n, openProject } = useStore();
  const { t } = i18n;
  const [page, setPage] = useState<Page>('overview');
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const tasks = projectTasks(data.tasks, project.id);
  const progress = stageProgress(project);
  const stage = currentStage(project);
  const week = weekStart(clampToYear(today));
  const goal = data.goals.find((g) => g.id === project.goalId);
  const total = projectMinutes(project, data.tasks);
  return (
    <div className="stack">
      <div className="actions">
        <button type="button" className="button small" onClick={() => openProject(null)}><Icon name="left" size={16} /> {t('dev.toList')}</button>
        <AskAi label="ai.ask.project" draft={() => ({ mode: 'coder', prompt: t('ai.prompt.project', { title: project.name }) })} />
      </div>
      <div className="article-head">
        <h2>{project.name}</h2>
        <p className="muted">{[t(`dev.state.${project.state}`), project.repo ?? t('dev.noRepo')].join(' · ')}</p>
      </div>
      <div className="cal-bar">
        <Segmented label={t('dev.page')} value={page} onChange={setPage} options={PAGES.map((p) => ({ value: p, label: p === 'github' ? 'GitHub' : t(`dev.page.${p}`) }))} />
      </div>
      {page === 'overview' && (
        <div className="study-grid">
          <Block title={t('dev.page.overview')}>
            {editing ? <ProjectForm project={project} onDone={() => setEditing(false)} /> : (
              <>
                {project.summary ? <p>{project.summary}</p> : <p className="muted">{t('dev.noSummary')}</p>}
                <ul className="facts">
                  <li><span className="muted">{t('stg.heading')}</span><span>{progress.total > 0 ? t('stg.count', { done: progress.done, n: progress.total }) : t('month.noData')}</span></li>
                  <li><span className="muted">{t('dev.current')}</span><span>{stage ? `${stage.title}${stage.due ? ` · ${t('ms.dueOn', { date: i18n.date(stage.due, { day: 'numeric', month: 'long' }) })}` : ''}` : t('month.noData')}</span></li>
                  <li><span className="muted">{t('dev.tasks')}</span><span>{tasks.length > 0 ? t('dev.tasksN', { done: tasks.filter((x) => x.status === 'done').length, n: tasks.length }) : t('month.noData')}</span></li>
                  <li><span className="muted">{t('dev.time')}</span><span>{total > 0 ? t('dev.timeN', { total: i18n.duration(total), week: i18n.duration(projectMinutes(project, data.tasks, week, addDays(week, 6))) }) : t('month.noData')}</span></li>
                  {goal && <li><span className="muted">{t('dev.goal')}</span><span>{goal.title}</span></li>}
                </ul>
                {progress.percent !== null && <ProgressBar percent={progress.percent} label={t('stg.progressOf', { name: project.name })} />}
                <div className="actions">
                  <button type="button" className="button small" onClick={() => setEditing(true)}>{t('common.edit')}</button>
                  <button type="button" className="button small danger" onClick={() => setRemoving(true)}>{t('dev.remove')}</button>
                </div>
                {removing && (
                  <section className="confirm" aria-label={t('dev.remove')}>
                    <p>{t('dev.removeAsk', { n: tasks.length })}</p>
                    <div className="actions">
                      <button type="button" className="button" onClick={() => setRemoving(false)}>{t('common.cancel')}</button>
                      <button type="button" className="button danger" onClick={() => { dispatch({ type: 'dev/delete', list: 'projects', id: project.id }); openProject(null); }}>{t('dev.removeYes')}</button>
                    </div>
                  </section>
                )}
                <p className="hint">{t('dev.calm')}</p>
              </>
            )}
          </Block>
        </div>
      )}
      {page === 'stages' && <Stages project={project} />}
      {page === 'tasks' && <Board project={project} />}
      {page === 'notes' && <Notes project={project} />}
      {page === 'github' && (project.repo ? <GithubPanel repo={project.repo} /> : <Block title="GitHub"><p className="muted">{t('gh.noRepo')}</p></Block>)}
    </div>
  );
}

/** Repositories of the connected GitHub user, to turn into projects with one press. */
function Repos({ onAdd }: { onAdd: (repo: GhRepo) => void }) {
  const { data, i18n, go } = useStore();
  const { t } = i18n;
  const { enabled, user } = data.dev.github;
  const [repos, setRepos] = useState<{ repos: GhRepo[]; fetchedAt: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Key | null>(null);
  useEffect(() => {
    let live = true;
    void loadRepos().then((cached) => live && setRepos(cached));
    return () => {
      live = false;
    };
  }, []);
  const linked = new Set(data.dev.projects.map((p) => p.repo?.toLowerCase()));
  const refresh = async () => {
    setBusy(true);
    setError(null);
    try {
      const list = await listRepos(user, { enabled, token: await loadToken() });
      const fetchedAt = new Date().toISOString();
      await saveRepos(list, fetchedAt);
      setRepos({ repos: list, fetchedAt });
    } catch (problem) {
      setError(ghErrorKey(problem));
    } finally {
      setBusy(false);
    }
  };
  if (!enabled) {
    return (
      <Block title={t('gh.reposTitle')}>
        <p className="muted">{t('gh.off')}</p>
        <div className="actions"><button type="button" className="button small" onClick={() => go('settings')}>{t('gh.toSettings')}</button></div>
      </Block>
    );
  }
  return (
    <Block title={t('gh.reposTitle')} meta={user}>
      <div className="actions">
        <button type="button" className="button small" disabled={busy} onClick={() => void refresh()}>{t(busy ? 'gh.loading' : repos ? 'gh.refresh' : 'gh.loadRepos')}</button>
      </div>
      {error && <p className="notice error" role="alert">{t(error)}</p>}
      {repos && repos.repos.length === 0 && <p className="muted">{t('gh.none')}</p>}
      {repos && repos.repos.length > 0 && (
        <ul className="rows">
          {repos.repos.map((repo) => (
            <li key={repo.fullName}>
              <span className="grow">
                <GhLink url={repo.url}>{repo.fullName}</GhLink>
                <span className="muted">{[repo.private ? t('gh.private') : t('gh.public'), repo.language, repo.description].filter(Boolean).join(' · ')}</span>
              </span>
              {linked.has(repo.fullName.toLowerCase()) ? <span className="muted">{t('gh.linked')}</span> : <button type="button" className="button small" aria-label={t('gh.addOf', { name: repo.fullName })} onClick={() => onAdd(repo)}>{t('gh.add')}</button>}
            </li>
          ))}
        </ul>
      )}
      <p className="hint">{t('gh.readOnly')}</p>
    </Block>
  );
}

/** Several projects at once: one name on a line. Names already on the list are left as they are. */
function ProjectsBulk({ onDone }: { onDone: (added: number, skipped: number) => void }) {
  const { data, dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const have = new Set(data.dev.projects.map((p) => p.name.toLowerCase()));
    const names: string[] = [];
    let skipped = 0;
    for (const line of text.split('\n')) {
      const name = line.trim().slice(0, 80);
      if (name === '') continue;
      if (have.has(name.toLowerCase())) skipped += 1;
      else {
        have.add(name.toLowerCase());
        names.push(name);
      }
    }
    if (names.length === 0 && skipped === 0) return setError(t('dev.bulkErr'));
    if (names.length > 30) return setError(t('dev.bulkMany'));
    for (const name of names) {
      dispatch({ type: 'dev/save', list: 'projects', item: { id: newId(), name, summary: '', state: 'idea', repo: null, goalId: null, stages: [], notes: [], portfolio: emptyPortfolio(), createdAt: clampToYear(today) } });
    }
    onDone(names.length, skipped);
  };
  return (
    <form className="stack sub-form" onSubmit={submit} noValidate>
      <Field label={t('dev.bulkNames')} hint={t('dev.bulkHint')}>{(id) => <textarea id={id} rows={6} maxLength={3000} value={text} onChange={(e) => setText(e.target.value)} />}</Field>
      {error && <p className="notice error" role="alert">{error}</p>}
      <div className="actions">
        <button type="submit" className="button primary">{t('dev.bulkSave')}</button>
        <button type="button" className="button" onClick={() => onDone(0, 0)}>{t('common.cancel')}</button>
      </div>
    </form>
  );
}

function Projects() {
  const { data, i18n, openProject, devProject } = useStore();
  const { t } = i18n;
  const [form, setForm] = useState<{ repo?: GhRepo } | null>(null);
  const [bulk, setBulk] = useState(false);
  const [said, setSaid] = useState('');
  const open = data.dev.projects.find((p) => p.id === devProject);
  if (open) return <ProjectPage key={open.id} project={open} />;
  const order = (p: DevProject) => ['active', 'idea', 'paused', 'done', 'archived'].indexOf(p.state);
  return (
    <div className="stack">
      <div className="actions">
        <button type="button" className="button primary" onClick={() => { setBulk(false); setForm({}); }}><Icon name="plus" size={18} /> {t('dev.new')}</button>
        <button type="button" className="button" onClick={() => { setForm(null); setSaid(''); setBulk(true); }}>{t('dev.bulk')}</button>
      </div>
      {bulk && (
        <Block title={t('dev.bulk')}>
          <ProjectsBulk onDone={(added, skipped) => { setBulk(false); setSaid(added + skipped === 0 ? '' : t('dev.bulkDone', { added, skipped })); }} />
        </Block>
      )}
      {said && <p className="notice" role="status">{said}</p>}
      {form && <Block title={t('dev.new')}><ProjectForm key={form.repo?.fullName ?? 'new'} project={null} repo={form.repo} onDone={() => setForm(null)} /></Block>}
      {data.dev.projects.length === 0 && !form && !bulk && (
        <div className="empty">
          <h2>{t('dev.empty.title')}</h2>
          <p>{t('dev.empty.text')}</p>
        </div>
      )}
      <ul className="goals">
        {[...data.dev.projects].sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name)).map((project) => {
          const progress = stageProgress(project);
          const stage = currentStage(project);
          const minutes = projectMinutes(project, data.tasks);
          return (
            <li key={project.id} className={project.state === 'active' || project.state === 'idea' ? 'goal' : 'goal resting'}>
              <div className="goal-head">
                <div>
                  <h2>{project.name}</h2>
                  <p className="muted">{[t(`dev.state.${project.state}`), project.repo].filter(Boolean).join(' · ')}</p>
                </div>
                <button type="button" className="button small" aria-label={t('dev.openOf', { name: project.name })} onClick={() => openProject(project.id)}>{t('dev.open')}</button>
              </div>
              {project.summary && <p className="goal-note">{project.summary}</p>}
              <div className="goal-measure">
                <span className="muted">{t('stg.heading')}</span>
                {progress.percent === null ? <p className="muted">{t('stg.none')}</p> : (
                  <>
                    <ProgressBar percent={progress.percent} label={t('stg.progressOf', { name: project.name })} />
                    <p className="goal-facts"><span>{t('stg.count', { done: progress.done, n: progress.total })}</span>{stage && <span>{t('dev.currentIs', { title: stage.title })}</span>}</p>
                  </>
                )}
              </div>
              {minutes > 0 && <p className="goal-facts"><span>{t('dev.spent', { time: i18n.duration(minutes) })}</span></p>}
            </li>
          );
        })}
      </ul>
      <Repos onAdd={(repo) => { setForm({ repo }); window.scrollTo(0, 0); }} />
    </div>
  );
}

export function DevView() {
  const { data, i18n, devTab, setDevTab } = useStore();
  const { t } = i18n;
  const tabs = TABS.filter((tab) => !data.settings.hiddenSections.includes(`dev.${tab}`));
  const tab = tabs.includes(devTab) ? devTab : tabs[0];
  const content = useDeferredValue(tab);
  return (
    <section className="view study-view dev-view">
      <header className="view-head">
        <h1>{t('dev.title')}</h1>
      </header>
      {tabs.length > 1 && (
        <div className="cal-bar">
          <Segmented label={t('dev.tab')} value={tab ?? 'projects'} onChange={setDevTab} options={tabs.map((x) => ({ value: x, label: t(`dev.tab.${x}`) }))} />
        </div>
      )}
      {tabs.length === 0 && <p className="empty">{t('sec.allHidden')}</p>}
      <Suspense fallback={<p className="muted">{t('app.loading')}</p>}>
        {content === 'projects' && <Projects />}
        {content && content !== 'projects' && <DevMore tab={content} />}
      </Suspense>
    </section>
  );
}
