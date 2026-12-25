import { describe, expect, it } from 'vitest';
import { reduce } from '../state/reducer';
import { TASK_EXTRAS } from './defaults';
import { currentStage, devDates, isGithubUser, isRepoName, projectMinutes, projectTasks, SKILL_AREAS, stageProgress, STARTER_SKILLS } from './dev';
import { periodOf, reviewFacts } from './review';
import { dataWith, goal } from './testkit';
import type { DevProject, DevStage, Grant, Task } from './types';

const TODAY = '2027-01-04';
const stage = (over: Partial<DevStage> = {}): DevStage => ({ id: 's1', title: 'Первая версия', version: '0.1.0', due: null, state: 'planned', doneAt: null, note: '', steps: [], ...over });
const project = (over: Partial<DevProject> = {}): DevProject => ({ id: 'p1', name: 'Сайт', summary: '', state: 'active', repo: null, goalId: null, stages: [], notes: [], portfolio: { show: false, pitch: '', checks: {} }, createdAt: TODAY, ...over });
const task = (over: Partial<Task> = {}): Task => ({ ...TASK_EXTRAS, id: 't1', goalId: null, title: 'Вёрстка', date: '2027-01-05', minutes: 60, slot: 'day', time: null, status: 'planned', doneMinutes: null, origin: 'manual', locked: false, patternDate: null, projectId: 'p1', ...over });
const grant = (over: Partial<Grant> = {}): Grant => ({ id: 'g1', name: 'Грант', organizer: 'Фонд', link: '', deadline: null, deadlineConfirmed: false, checked: null, state: 'research', note: '', documents: [], ...over });

describe('projects of the developer centre', () => {
  it('accepts only real repository and user names', () => {
    expect(['octo-dev/site', 'A/b.c_d-e'].every(isRepoName)).toBe(true);
    expect(['site', 'a/b/c', 'https://github.com/a/b', '-a/b', 'a b/c', ''].some(isRepoName)).toBe(false);
    expect(isGithubUser('octo-dev')).toBe(true);
    expect(['', 'a b', '-a', 'a/b', 'x'.repeat(40)].some(isGithubUser)).toBe(false);
  });

  it('measures the roadmap by finished stages and says nothing without one', () => {
    expect(stageProgress(project())).toEqual({ done: 0, total: 0, percent: null });
    const p = project({ stages: [stage({ id: 'a', state: 'done' }), stage({ id: 'b', state: 'active' }), stage({ id: 'c' }), stage({ id: 'd' })] });
    expect(stageProgress(p)).toEqual({ done: 1, total: 4, percent: 25 });
    expect(currentStage(p)?.id).toBe('b');
    expect(currentStage(project({ stages: [stage({ state: 'done' })] }))).toBeNull();
  });

  it('counts time from done tasks and journal entries only, within a period when asked', () => {
    const p = project({ notes: [{ id: 'n', kind: 'journal', title: 'Вечер', text: '', date: '2027-01-06', minutes: 45 }, { id: 'd', kind: 'doc', title: 'README', text: '', date: '2027-01-06', minutes: 0 }] });
    const tasks = [task({ id: 'a', status: 'done', doneMinutes: 50 }), task({ id: 'b', status: 'done', date: '2027-02-01' }), task({ id: 'c' }), task({ id: 'd', status: 'done', projectId: null }), task({ id: 'e', status: 'done', deletedAt: '2027-01-05T00:00:00Z' })];
    expect(projectTasks(tasks, 'p1').map((t) => t.id)).toEqual(['a', 'b', 'c']);
    expect(projectMinutes(p, tasks)).toBe(50 + 60 + 45);
    expect(projectMinutes(p, tasks, '2027-01-04', '2027-01-10')).toBe(95);
    expect(projectMinutes(project(), [task()])).toBe(0);
  });

  it('lists the days that matter: open stages of active projects and grant deadlines, marking unconfirmed ones', () => {
    const projects = [project({ stages: [stage({ due: '2027-01-08' }), stage({ id: 's2', due: '2027-01-09', state: 'done' })] }), project({ id: 'p2', name: 'Старый', state: 'paused', stages: [stage({ due: '2027-01-08' })] })];
    const grants = [grant({ deadline: '2027-01-07' }), grant({ id: 'g2', name: 'Б', deadline: '2027-01-10', deadlineConfirmed: true }), grant({ id: 'g3', deadline: '2027-01-07', state: 'submitted' })];
    expect(devDates(projects, grants, TODAY, '2027-01-18').map((d) => [d.date, d.kind, d.confirmed])).toEqual([['2027-01-07', 'grant', false], ['2027-01-08', 'stage', true], ['2027-01-10', 'grant', true]]);
    expect(devDates(projects, grants, '2027-01-08', '2027-01-08')).toHaveLength(1);
  });

  it('offers starter topics for every area of the learning map', () => {
    expect(SKILL_AREAS).toHaveLength(10);
    for (const area of SKILL_AREAS) expect(STARTER_SKILLS[area].length).toBeGreaterThanOrEqual(5);
  });
});

describe('changes to the developer centre', () => {
  const start = () => ({ ...dataWith([goal({ id: 'g1' })]), tasks: [task(), task({ id: 't2', title: 'Тесты', status: 'done' })] });

  it('saves and removes projects; tasks of a removed project stay in the planner', () => {
    let data = reduce(start(), { type: 'dev/save', list: 'projects', item: project() }, TODAY);
    data = reduce(data, { type: 'dev/save', list: 'projects', item: project({ summary: 'Портфолио', stages: [stage()] }) }, TODAY);
    expect(data.dev.projects).toHaveLength(1);
    expect(data.dev.projects[0]).toMatchObject({ summary: 'Портфолио', stages: [{ id: 's1' }] });
    data = reduce(data, { type: 'dev/delete', list: 'projects', id: 'p1' }, TODAY);
    expect(data.dev.projects).toEqual([]);
    expect(data.tasks.map((t) => [t.id, t.projectId, t.status])).toEqual([['t1', null, 'planned'], ['t2', null, 'done']]);
  });

  it('adds starter topics once and keeps what the person changed', () => {
    const topic = (title: string, id: string) => ({ id, area: 'git' as const, title, level: 'todo' as const, note: '', source: '' });
    let data = reduce(start(), { type: 'dev/add', list: 'skills', items: [topic('Commits', 'a'), topic('Rebase', 'b')] }, TODAY);
    data = reduce(data, { type: 'dev/save', list: 'skills', item: { ...topic('Commits', 'a'), level: 'confident' } }, TODAY);
    data = reduce(data, { type: 'dev/add', list: 'skills', items: [topic('Commits', 'c'), topic('Conflicts', 'd')] }, TODAY);
    expect(data.dev.skills.map((s) => [s.title, s.level])).toEqual([['Commits', 'confident'], ['Rebase', 'todo'], ['Conflicts', 'todo']]);
    expect(reduce(data, { type: 'dev/delete', list: 'skills', id: 'b' }, TODAY).dev.skills).toHaveLength(2);
  });

  it('keeps the GitHub switch apart from everything else', () => {
    const data = reduce(start(), { type: 'dev/github', patch: { enabled: true, user: 'octo-dev' } }, TODAY);
    expect(data.dev.github).toEqual({ enabled: true, user: 'octo-dev' });
    expect(reduce(data, { type: 'dev/github', patch: { enabled: false } }, TODAY).dev.github).toEqual({ enabled: false, user: 'octo-dev' });
  });

  it('shows project work in the review of the period it was done in', () => {
    let data = reduce(start(), { type: 'dev/save', list: 'projects', item: project({ stages: [stage({ state: 'done', doneAt: '2027-01-06' })], notes: [{ id: 'n', kind: 'journal', title: 'Вечер', text: '', date: '2027-01-07', minutes: 30 }] }) }, TODAY);
    data = { ...data, tasks: data.tasks.map((t) => (t.id === 't2' ? { ...t, date: '2027-01-05', doneMinutes: 40 } : t)) };
    const week = reviewFacts(data, periodOf('week', TODAY), '2027-01-11');
    expect(week.projects).toMatchObject([{ minutes: 70, stages: ['Первая версия'] }]);
    expect(reviewFacts(data, periodOf('week', '2027-01-11'), '2027-01-18').projects).toEqual([]);
  });

  it('records an indicator value for a past day, corrects it, and refuses a day that has not come', () => {
    let data = { ...start(), goals: [goal({ id: 'g1', metrics: [{ id: 'k', name: 'Балл', unit: '', start: 5, target: 7, log: [] }] })] };
    data = reduce(data, { type: 'goal/measure', goalId: 'g1', metricId: 'k', value: 6 }, '2027-01-10');
    data = reduce(data, { type: 'goal/measure', goalId: 'g1', metricId: 'k', value: 5.5, date: '2027-01-06' }, '2027-01-10');
    data = reduce(data, { type: 'goal/measure', goalId: 'g1', metricId: 'k', value: 5.6, date: '2027-01-06' }, '2027-01-10');
    // A future date is not accepted: the value goes to today instead of inventing the future.
    data = reduce(data, { type: 'goal/measure', goalId: 'g1', metricId: 'k', value: 6.2, date: '2027-03-01' }, '2027-01-10');
    expect(data.goals[0]!.metrics[0]!.log).toEqual([{ date: '2027-01-06', value: 5.6 }, { date: '2027-01-10', value: 6.2 }]);
    expect(data.goals[0]!.history.at(-2)?.text).toBe('Балл: 5.6 (2027-01-06)');
    data = reduce(data, { type: 'goal/measureDelete', goalId: 'g1', metricId: 'k', date: '2027-01-06' }, '2027-01-10');
    expect(data.goals[0]!.metrics[0]!.log).toEqual([{ date: '2027-01-10', value: 6.2 }]);
  });
});
