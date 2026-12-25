import type { DevProject, DevStage, Grant, ISODate, SkillArea, Task } from './types';

export const SKILL_AREAS: readonly SkillArea[] = ['frontend', 'react', 'backend', 'python', 'ai', 'ml', 'algorithms', 'databases', 'git', 'architecture'];
export const PROJECT_STATES: readonly DevProject['state'][] = ['idea', 'active', 'paused', 'done', 'archived'];
export const GRANT_STATES: readonly Grant['state'][] = ['research', 'preparing', 'submitted', 'result', 'dropped'];
/** What makes a project ready to be shown to others. The person ticks what is true; nothing is checked for them. */
export const PORTFOLIO_CHECKS: readonly string[] = ['readme', 'description', 'demo', 'screens', 'install', 'license', 'release'];

/** `owner/name` as GitHub writes it: letters, digits, dots, dashes and underscores. */
export const isRepoName = (text: string) => /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/.test(text);
export const isGithubUser = (text: string) => /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(text);

const live = (task: Task) => task.deletedAt === null && !task.archived;
export const projectTasks = (tasks: Task[], projectId: string) => tasks.filter((t) => t.projectId === projectId && live(t));

/** Minutes of work on a project: tasks marked done and journal entries. Between two dates when they are given. */
export function projectMinutes(project: DevProject, tasks: Task[], from?: ISODate, to?: ISODate): number {
  const inside = (date: ISODate) => (!from || date >= from) && (!to || date <= to);
  const done = projectTasks(tasks, project.id).filter((t) => t.status === 'done' && !t.inbox && inside(t.date));
  const journal = project.notes.filter((n) => n.kind === 'journal' && inside(n.date));
  return done.reduce((sum, t) => sum + (t.doneMinutes ?? t.minutes), 0) + journal.reduce((sum, n) => sum + n.minutes, 0);
}

/** Stages finished out of all stages; `percent` is null for a project without a roadmap. */
export function stageProgress(project: DevProject): { done: number; total: number; percent: number | null } {
  const total = project.stages.length;
  const done = project.stages.filter((s) => s.state === 'done').length;
  return { done, total, percent: total > 0 ? (done / total) * 100 : null };
}

/** The stage being worked on, or the first one still ahead. */
export const currentStage = (project: DevProject): DevStage | null => project.stages.find((s) => s.state === 'active') ?? project.stages.find((s) => s.state === 'planned') ?? null;

export interface DevDate {
  date: ISODate;
  kind: 'stage' | 'grant';
  title: string;
  /** The project or the organizer it belongs to. */
  of: string;
  /** False for a grant date the person has not checked on the official page. */
  confirmed: boolean;
}

const open = (project: DevProject) => project.state === 'active' || project.state === 'idea';

/** Days that matter in the developer centre: stages with a day and grant deadlines, nearest first. */
export function devDates(projects: DevProject[], grants: Grant[], from: ISODate, to: ISODate): DevDate[] {
  const stages = projects.filter(open).flatMap((p) => p.stages.filter((s) => s.state !== 'done' && s.due !== null && s.due >= from && s.due <= to).map((s): DevDate => ({ date: s.due!, kind: 'stage', title: s.title, of: p.name, confirmed: true })));
  const deadlines = grants.filter((g) => (g.state === 'research' || g.state === 'preparing') && g.deadline !== null && g.deadline >= from && g.deadline <= to).map((g): DevDate => ({ date: g.deadline!, kind: 'grant', title: g.name, of: g.organizer, confirmed: g.deadlineConfirmed }));
  return [...stages, ...deadlines].sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}

/**
 * Starter topics of the learning map, by area. They are a common outline to begin from;
 * the person adds, renames and removes topics freely.
 */
export const STARTER_SKILLS: Record<SkillArea, readonly string[]> = {
  frontend: ['HTML: structure and semantics', 'CSS: layout, Grid and Flexbox', 'JavaScript: language and the DOM', 'Accessibility', 'Responsive design', 'Web performance'],
  react: ['Components and props', 'State and effects', 'Hooks', 'TypeScript: types and generics', 'Forms and validation', 'Testing components'],
  backend: ['HTTP and REST', 'Authentication and sessions', 'Designing an API', 'Background jobs', 'Logging and errors', 'Deployment'],
  python: ['Syntax and data types', 'Functions and modules', 'Classes', 'Files and exceptions', 'Virtual environments and packages', 'Testing with pytest'],
  ai: ['How language models work', 'Prompts and evaluation', 'Embeddings and search', 'Calling a model from code', 'Safety and limits of models'],
  ml: ['Linear algebra and probability basics', 'Regression and classification', 'Training, validation and overfitting', 'Neural networks', 'Working with data sets'],
  algorithms: ['Complexity of algorithms', 'Arrays, strings and hashing', 'Stacks, queues and linked lists', 'Trees and graphs', 'Sorting and searching', 'Dynamic programming'],
  databases: ['Relational model and SQL', 'Indexes and query plans', 'Transactions', 'Schema design and migrations', 'Key-value and document stores'],
  git: ['Commits, branches and merges', 'Pull requests and review', 'Resolving conflicts', 'Rebase and history', 'Continuous integration'],
  architecture: ['Modules and boundaries', 'Data flow and state', 'Design patterns', 'Writing architecture notes', 'Trade-offs and constraints'],
};
