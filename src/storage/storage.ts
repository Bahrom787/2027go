import { DEFAULT_ANALYTICS, DEFAULT_LOOK, NAV_VIEWS, emptyTools, emptyAi, emptyDev, emptyKnowledge, DAILY_LIMIT_MAX, DAILY_LIMIT_MIN, DEFAULT_SETTINGS, DEFAULT_WIDGETS, emptyAdmission, emptyData, emptyKarate, emptyLife, emptySpirit, emptyStudy, SESSION_MAX, SESSION_MIN } from '../domain/defaults';
import { AI_LIMITS, AI_MODES, AI_PARTS, isHotkey } from '../domain/aiBase';
import { isInYear, isTimeZone, isValidISO, YEAR_END, YEAR_START } from '../domain/dates';
import { GRANT_STATES, isGithubUser, isRepoName, PORTFOLIO_CHECKS, PROJECT_STATES, SKILL_AREAS } from '../domain/dev';
import { KB_LIMITS, MATERIAL_KINDS, MATERIAL_STATES } from '../domain/kb';
import { periodOf, reviewId } from '../domain/review';
import { GOAL_CATEGORIES } from '../domain/templates';
import { isTime, toMinutes } from '../domain/time';
import { SEALED } from '../domain/vault';
import type {
  Accent, Admission, Ai, AiMessage, AiPart, AnalyticsWidget, AppData, ReviewSnapshot, Dev, Knowledge, Review, Attachment, HabitRhythm, Karate, KarateStyle, Level, Life, PrayerName, Spirit, DayMode, DayTemplate, EventCategory, Goal, Holiday, ISODate, MonthItem, NotifySettings, Profile, Repeat, ScheduleEvent, Settings, Slot,
  Sourced, Study, Subtask, Task, ToolArea, Tools, Unplaced, Weekday, WidgetConfig, Look, NavView, Vault,
} from '../domain/types';

export const STORAGE_KEY = '2027go:data';
const EXPORT_MARK = '2027go';

/** Current version of stored data and of backup files. */
export const DATA_VERSION = 19;

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, fallback = '') => (typeof v === 'string' ? v : fallback);
const clamp = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;
const oneOf = <T extends string>(v: unknown, options: readonly T[], fallback: T): T =>
  options.includes(v as T) ? (v as T) : fallback;
const yearDate = (v: unknown) => (isValidISO(v) && isInYear(v) ? v : null);
const weekdays = (v: unknown): Weekday[] =>
  Array.isArray(v)
    ? ([...new Set(v)].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6) as Weekday[]).sort()
    : [];
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const present = <T,>(v: T | null): v is T => v !== null;
const epoch = new Date(0).toISOString();

const SLOTS: readonly Slot[] = ['morning', 'day', 'evening'];
const ACCENTS: readonly Accent[] = ['ultramarine', 'emerald', 'plum', 'amber', 'rose', 'graphite', 'custom'];
export const EVENT_CATEGORIES: readonly EventCategory[] = [
  'study', 'commute', 'sport', 'family', 'home', 'meal', 'rest', 'spiritual', 'admission', 'personal',
];

/** What may be hidden: whole views, and tabs of the study and personal sections. The home screen and settings always stay. */
export const HIDEABLE: readonly string[] = [
  'calendar', 'tasks', 'goals', 'study', 'life',
  'study.sat', 'study.ielts', 'study.subjects', 'study.admission',
  'life.habits', 'life.feeling', 'life.sleep', 'life.load', 'life.notes', 'life.karate', 'life.spirit',
  'dev', 'dev.projects', 'dev.skills', 'dev.grants', 'dev.portfolio',
  'kb', 'kb.library', 'kb.notes', 'kb.cards', 'kb.quotes',
  'tools', 'tools.dump', 'tools.diary', 'tools.decisions', 'tools.timeline', 'tools.achievements', 'tools.capsules', 'tools.vision', 'tools.whatif', 'tools.shopping',
];

export function widgetsFrom(raw: unknown): WidgetConfig[] {
  const seen = new Set<string>();
  const known = new Map(DEFAULT_WIDGETS.map((w) => [w.id as string, w]));
  const kept = list(raw)
    .filter(isRec)
    .filter((w) => known.has(str(w.id)) && !seen.has(str(w.id)) && seen.add(str(w.id)))
    .map((w): WidgetConfig => ({ id: known.get(str(w.id))!.id, visible: w.visible !== false, size: w.size === 1 || w.size === 2 || w.size === 4 ? w.size : known.get(str(w.id))!.size }));
  // A widget added in a newer version appears at the end instead of being lost.
  return [...kept, ...DEFAULT_WIDGETS.filter((w) => !seen.has(w.id)).map((w) => ({ ...w }))];
}

function notifyFrom(raw: unknown): NotifySettings {
  const r = isRec(raw) ? raw : {};
  const d = DEFAULT_SETTINGS.notify;
  return {
    tasks: r.tasks !== false,
    events: r.events !== false,
    windDown: r.windDown !== false,
    reviews: r.reviews === true,
    deadlines: r.deadlines === true,
    system: r.system === true,
    quietFrom: isTime(r.quietFrom) ? r.quietFrom : d.quietFrom,
    quietTo: isTime(r.quietTo) ? r.quietTo : d.quietTo,
  };
}

const remindFrom = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(1440, Math.round(v)) : null);

function settingsFrom(raw: unknown): Settings {
  const r = isRec(raw) ? raw : {};
  return {
    locale: oneOf(r.locale, ['ru', 'en'] as const, DEFAULT_SETTINGS.locale),
    theme: oneOf(r.theme, ['system', 'light', 'dark', 'oled'] as const, DEFAULT_SETTINGS.theme),
    accent: oneOf(r.accent, ACCENTS, DEFAULT_SETTINGS.accent),
    density: oneOf(r.density, ['comfortable', 'compact'] as const, DEFAULT_SETTINGS.density),
    textSize: oneOf(r.textSize, ['small', 'medium', 'large'] as const, DEFAULT_SETTINGS.textSize),
    dailyLimitMinutes: clamp(r.dailyLimitMinutes, DAILY_LIMIT_MIN, DAILY_LIMIT_MAX, DEFAULT_SETTINGS.dailyLimitMinutes),
    weeklyLimitMinutes: clamp(r.weeklyLimitMinutes, 60, 5040, DEFAULT_SETTINGS.weeklyLimitMinutes),
    restWeekdays: weekdays(r.restWeekdays),
    hiddenSections: [...new Set(list(r.hiddenSections).filter((x): x is string => typeof x === 'string' && HIDEABLE.includes(x)))],
    reserveMinutes: clamp(r.reserveMinutes, 0, 600, DEFAULT_SETTINGS.reserveMinutes),
    timeZone: isTimeZone(r.timeZone) ? r.timeZone : DEFAULT_SETTINGS.timeZone,
    weekStart: oneOf(r.weekStart, ['monday', 'sunday'] as const, DEFAULT_SETTINGS.weekStart),
    timeFormat: oneOf(r.timeFormat, ['24', '12'] as const, DEFAULT_SETTINGS.timeFormat),
    reduceMotion: r.reduceMotion === true,
    look: lookFrom(r.look),
    widgets: widgetsFrom(r.widgets),
    analytics: analyticsFrom(r.analytics),
    notify: notifyFrom(r.notify),
  };
}

const NAV: readonly NavView[] = NAV_VIEWS;
/** The look of the app: unknown values fall back to the defaults; the menu always holds every section exactly once. */
export function lookFrom(raw: unknown): Look {
  const r = isRec(raw) ? raw : {};
  const d = DEFAULT_LOOK;
  const order = [...new Set(list(r.navOrder).filter((v): v is NavView => NAV.includes(v as NavView)))];
  const navOrder = [...order, ...NAV.filter((v) => !order.includes(v))];
  const primary = [...new Set(list(r.primary).filter((v): v is NavView => NAV.includes(v as NavView)))].slice(0, 4);
  const seen = new Set<string>();
  const layouts = list(r.layouts)
    .filter(isRec)
    .filter((l) => str(l.id) && str(l.name).trim() && !seen.has(str(l.id)) && seen.add(str(l.id)))
    .slice(0, 10)
    .map((l) => ({ id: str(l.id).slice(0, 80), name: str(l.name).trim().slice(0, 60), widgets: widgetsFrom(l.widgets) }));
  return {
    scheme: oneOf(r.scheme, ['neutral', 'cool', 'warm', 'forest', 'custom'] as const, d.scheme),
    tintHue: Math.round(clamp(r.tintHue, 0, 359, d.tintHue)),
    accentHue: Math.round(clamp(r.accentHue, 0, 359, d.accentHue)),
    background: oneOf(r.background, ['plain', 'soft', 'organic'] as const, d.background),
    glass: Math.round(clamp(r.glass, 0, 80, d.glass)),
    blur: Math.round(clamp(r.blur, 0, 24, d.blur)),
    radius: Math.round(clamp(r.radius, 50, 150, d.radius)),
    font: oneOf(r.font, ['onest', 'system', 'serif', 'rounded'] as const, d.font),
    heading: oneOf(r.heading, ['unbounded', 'onest', 'system', 'serif'] as const, d.heading),
    light: r.light === true,
    sidebar: oneOf(r.sidebar, ['full', 'compact'] as const, d.sidebar),
    navOrder,
    primary: primary.length >= 1 ? primary : [...d.primary],
    layouts,
  };
}

const B64 = /^[A-Za-z0-9+/]+={0,2}$/;
/** The password protection: kept only when every part is well formed; otherwise the protection is off. */
export function vaultFrom(raw: unknown): Vault | null {
  if (!isRec(raw)) return null;
  const salt = str(raw.salt);
  const check = str(raw.check);
  // The number of rounds is kept exactly as stored: any other number would make a different key and the texts unreadable.
  const iterations = raw.iterations;
  if (!B64.test(salt) || salt.length < 16 || !check.startsWith('enc1:') || !Number.isInteger(iterations) || (iterations as number) < 1000 || (iterations as number) > 10_000_000) return null;
  return { salt, check, iterations: iterations as number, lockMinutes: [1, 5, 15, 60].includes(Number(raw.lockMinutes)) ? Number(raw.lockMinutes) : 15 };
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const uniqueById = (items: Rec[]) => {
  const seen = new Set<string>();
  return items.filter((item) => !seen.has(str(item.id)) && seen.add(str(item.id)));
};

const stepsFrom = (raw: unknown) => uniqueById(list(raw).filter(isRec).filter((x) => str(x.id) && str(x.text).trim())).map((x) => ({ id: str(x.id), text: str(x.text).trim(), done: x.done === true }));

/** Projects, the learning map and grants. Only plain text and dates are kept; a repository is kept only as `owner/name`. */
export function devFrom(raw: unknown, goalIds: Set<string>): Dev {
  const r = isRec(raw) ? raw : {};
  const named = (v: unknown, key: string) => uniqueById(list(v).filter(isRec).filter((x) => str(x.id) && str(x[key]).trim()));
  const github = isRec(r.github) ? r.github : {};
  const user = str(github.user).trim();
  return {
    projects: named(r.projects, 'name').map((p) => {
      const portfolio = isRec(p.portfolio) ? p.portfolio : {};
      const checks = isRec(portfolio.checks) ? portfolio.checks : {};
      const repo = str(p.repo).trim();
      return {
        id: str(p.id), name: str(p.name).trim(), summary: str(p.summary),
        state: oneOf(p.state, PROJECT_STATES, 'active'),
        repo: isRepoName(repo) ? repo : null,
        goalId: typeof p.goalId === 'string' && goalIds.has(p.goalId) ? p.goalId : null,
        stages: named(p.stages, 'title').map((s) => {
          const state = oneOf(s.state, ['planned', 'active', 'done'] as const, 'planned');
          return { id: str(s.id), title: str(s.title).trim(), version: str(s.version).trim(), due: yearDate(s.due), state, doneAt: state === 'done' && isValidISO(s.doneAt) ? s.doneAt : null, note: str(s.note), steps: stepsFrom(s.steps) };
        }),
        notes: named(p.notes, 'title').map((n) => {
          const kind = oneOf(n.kind, ['doc', 'architecture', 'journal'] as const, 'doc');
          return { id: str(n.id), kind, title: str(n.title).trim(), text: str(n.text), date: anyDate(n.date, YEAR_START), minutes: kind === 'journal' ? clamp(n.minutes, 0, 1440, 0) : 0 };
        }),
        portfolio: { show: portfolio.show === true, pitch: str(portfolio.pitch), checks: Object.fromEntries(PORTFOLIO_CHECKS.map((key) => [key, checks[key] === true])) },
        createdAt: anyDate(p.createdAt, YEAR_START),
      };
    }),
    skills: named(r.skills, 'title').map((x) => ({ id: str(x.id), area: oneOf(x.area, SKILL_AREAS, 'frontend'), title: str(x.title).trim(), level: oneOf(x.level, ['todo', 'learning', 'confident'] as const, 'todo'), note: str(x.note), source: str(x.source).trim() })),
    grants: named(r.grants, 'name').map((g) => {
      const deadline = yearDate(g.deadline);
      return {
        id: str(g.id), name: str(g.name).trim(), organizer: str(g.organizer).trim(), link: str(g.link).trim(), deadline,
        // A date counts as confirmed only together with the day it was checked.
        deadlineConfirmed: deadline !== null && g.deadlineConfirmed === true && isValidISO(g.checked),
        checked: isValidISO(g.checked) ? g.checked : null,
        state: oneOf(g.state, GRANT_STATES, 'research'), note: str(g.note), documents: stepsFrom(g.documents),
      };
    }),
    github: { enabled: github.enabled === true && isGithubUser(user), user: isGithubUser(user) ? user : '' },
  };
}

const AI_KINDS = ['lmstudio', 'ollama', 'magnitude', 'openai', 'openrouter', 'custom'] as const;
const AI_FAILURES = ['off', 'address', 'blocked', 'consent', 'network', 'auth', 'model', 'limit', 'timeout', 'answer', 'stopped'] as const;

/**
 * The assistant's settings and conversations. An agreement to send data outside is kept only as an explicit `true`;
 * anything that looks like an access key inside a provider's record is not carried over, because keys are never part of the data.
 */
export function aiFrom(raw: unknown): Ai {
  const r = isRec(raw) ? raw : {};
  const d = emptyAi();
  const cut = (v: unknown, max: number) => str(v).slice(0, max);
  const numberOrNull = (v: unknown, min: number, max: number) => (finite(v) ? Math.min(max, Math.max(min, v)) : null);
  const partsOf = (v: unknown) => [...new Set(list(v).filter((p): p is AiPart => AI_PARTS.includes(p as AiPart)))];
  const refsOf = (v: unknown) => {
    const out: Record<string, string> = {};
    if (isRec(v)) for (const [key, id] of Object.entries(v).slice(0, 200)) if (/^[TG]\d{1,3}$/.test(key) && typeof id === 'string' && id.length <= 80) out[key] = id;
    return out;
  };
  const providers = uniqueById(list(r.providers).filter(isRec).filter((p) => str(p.id) && str(p.baseUrl).trim())).slice(0, 12).map((p) => ({
    id: str(p.id), kind: oneOf(p.kind, AI_KINDS, 'custom'), name: cut(p.name, 60).trim() || 'AI', baseUrl: cut(p.baseUrl, 300).trim(), model: cut(p.model, 200).trim(),
    temperature: numberOrNull(p.temperature, 0, 2), maxTokens: finite(p.maxTokens) ? Math.round(Math.min(32000, Math.max(16, p.maxTokens))) : null,
    timeoutSec: clamp(p.timeoutSec, 5, 600, 120), stream: p.stream !== false, consent: p.consent === true,
  }));
  const ids = new Set(providers.map((p) => p.id));
  const chats = uniqueById(list(r.chats).filter(isRec).filter((c) => str(c.id))).slice(0, AI_LIMITS.chats).map((c) => {
    const createdAt = anyDate(c.createdAt, YEAR_START);
    const messages = uniqueById(list(c.messages).filter(isRec).filter((m) => str(m.id) && (m.role === 'user' || m.role === 'assistant'))).slice(-AI_LIMITS.messages).map((m): AiMessage => {
      const stats = isRec(m.stats) ? m.stats : null;
      const refs = isRec(m.refs) ? m.refs : null;
      const error = AI_FAILURES.find((f) => f === m.error);
      return {
        id: str(m.id), role: m.role === 'user' ? 'user' : 'assistant', text: cut(m.text, AI_LIMITS.message), at: typeof m.at === 'string' && !Number.isNaN(Date.parse(m.at)) ? m.at : `${createdAt}T00:00:00.000Z`,
        ...(m.role === 'user' && Array.isArray(m.shared) ? { shared: partsOf(m.shared) } : {}),
        ...(m.role === 'user' && str(m.document) ? { document: cut(m.document, 200) } : {}),
        ...(stats && m.role === 'assistant' ? { stats: { model: cut(stats.model, 200), ttftMs: clamp(stats.ttftMs, 0, 3_600_000, 0), ms: clamp(stats.ms, 0, 3_600_000, 0), tokens: clamp(stats.tokens, 0, 10_000_000, 0), estimated: stats.estimated === true, tps: numberOrNull(stats.tps, 0, 100_000) ?? 0 } } : {}),
        ...(refs && m.role === 'assistant' ? { refs: { tasks: refsOf(refs.tasks), goals: refsOf(refs.goals) } } : {}),
        ...(Array.isArray(m.applied) && m.role === 'assistant' ? { applied: [...new Set(m.applied.filter((n): n is number => Number.isInteger(n) && n >= 0 && n < 50))] } : {}),
        ...(error ? { error } : {}),
        ...(str(m.detail) ? { detail: cut(m.detail, 300) } : {}),
      };
    });
    return {
      id: str(c.id), title: cut(c.title, AI_LIMITS.title).trim() || '…', mode: oneOf(c.mode, AI_MODES, 'planner'), providerId: typeof c.providerId === 'string' && ids.has(c.providerId) ? c.providerId : null,
      createdAt, updatedAt: anyDate(c.updatedAt, createdAt), messages,
    };
  });
  const activeId = typeof r.activeId === 'string' && ids.has(r.activeId) ? r.activeId : (providers[0]?.id ?? null);
  return {
    enabled: r.enabled === true,
    providers,
    activeId,
    mode: oneOf(r.mode, AI_MODES, d.mode),
    parts: Array.isArray(r.parts) ? partsOf(r.parts) : d.parts,
    sensitiveConsent: r.sensitiveConsent === true,
    hotkey: isHotkey(r.hotkey) ? r.hotkey : d.hotkey,
    chats,
  };
}

/** The knowledge centre. Only plain text, dates and numbers are kept; whatever points to a missing item is unlinked, not dropped. */
export function kbFrom(raw: unknown, goalIds: Set<string>): Knowledge {
  const r = isRec(raw) ? raw : {};
  const cut = (v: unknown, max: number) => str(v).slice(0, max);
  const tags = (v: unknown) => [...new Set(list(v).filter((t): t is string => typeof t === 'string' && t.trim() !== '').map((t) => t.trim().slice(0, 60)))].slice(0, KB_LIMITS.tags);
  const having = (v: unknown, key: string) => uniqueById(list(v).filter(isRec).filter((x) => str(x.id) && str(x[key]).trim()));
  const day = (v: unknown) => (isValidISO(v) ? v : null);
  const materials = having(r.materials, 'title').map((m) => {
    const kind = oneOf(m.kind, MATERIAL_KINDS, 'paper');
    const parts = clamp(m.parts, 0, 100_000, 0);
    const state = oneOf(m.state, MATERIAL_STATES, 'planned');
    return {
      id: str(m.id), kind, title: cut(m.title, KB_LIMITS.title).trim(), author: cut(m.author, KB_LIMITS.title).trim(), category: cut(m.category, 80).trim(), tags: tags(m.tags),
      source: cut(m.source, 500).trim(), note: cut(m.note, 5000), state, parts,
      position: clamp(m.position, 0, Math.max(parts, 0), 0),
      size: kind === 'paper' ? 0 : clamp(m.size, 0, KB_LIMITS.file, 0), fileName: kind === 'paper' ? '' : cut(m.fileName, 255), chars: clamp(m.chars, 0, KB_LIMITS.text, 0),
      goalId: typeof m.goalId === 'string' && goalIds.has(m.goalId) ? m.goalId : null,
      addedAt: anyDate(m.addedAt, YEAR_START), openedAt: day(m.openedAt), finishedAt: state === 'done' ? day(m.finishedAt) : null,
    };
  });
  const materialIds = new Set(materials.map((m) => m.id));
  const material = (v: unknown) => (typeof v === 'string' && materialIds.has(v) ? v : null);
  const notes = having(r.notes, 'title').map((n) => ({
    id: str(n.id), kind: oneOf(n.kind, ['note', 'summary'] as const, 'note'), title: cut(n.title, KB_LIMITS.title).trim(), body: cut(n.body, KB_LIMITS.note), category: cut(n.category, 80).trim(), tags: tags(n.tags),
    materialId: material(n.materialId), pinned: n.pinned === true, createdAt: anyDate(n.createdAt, YEAR_START), updatedAt: anyDate(n.updatedAt, anyDate(n.createdAt, YEAR_START)),
  }));
  const noteIds = new Set(notes.map((n) => n.id));
  const reviewed: Record<ISODate, number> = {};
  if (isRec(r.reviewed)) for (const [date, n] of Object.entries(r.reviewed)) if (isValidISO(date) && typeof n === 'number' && n > 0) reviewed[date] = clamp(n, 1, 100_000, 1);
  return {
    materials,
    // A bookmark has no meaning without its material; a quote, a note and a card keep their words.
    bookmarks: uniqueById(list(r.bookmarks).filter(isRec).filter((b) => str(b.id) && materialIds.has(str(b.materialId)))).map((b) => ({ id: str(b.id), materialId: str(b.materialId), part: clamp(b.part, 0, 100_000, 0), label: cut(b.label, 200).trim(), createdAt: anyDate(b.createdAt, YEAR_START) })),
    quotes: having(r.quotes, 'text').map((q) => {
      const materialId = material(q.materialId);
      return { id: str(q.id), materialId, part: materialId !== null && typeof q.part === 'number' ? clamp(q.part, 0, 100_000, 0) : null, text: cut(q.text, KB_LIMITS.quote).trim(), note: cut(q.note, 2000), tags: tags(q.tags), createdAt: anyDate(q.createdAt, YEAR_START) };
    }),
    notes,
    cards: having(r.cards, 'front').filter((c) => str(c.back).trim()).map((c) => {
      const interval = clamp(c.interval, 0, 365, 0);
      const createdAt = anyDate(c.createdAt, YEAR_START);
      return {
        id: str(c.id), front: cut(c.front, KB_LIMITS.card).trim(), back: cut(c.back, KB_LIMITS.card).trim(), deck: cut(c.deck, 80).trim(),
        noteId: typeof c.noteId === 'string' && noteIds.has(c.noteId) ? c.noteId : null, materialId: material(c.materialId),
        createdAt, due: anyDate(c.due, createdAt), interval, reviews: clamp(c.reviews, 0, 1_000_000, 0), lastAt: day(c.lastAt), paused: c.paused === true,
      };
    }),
    reviewed,
  };
}

/** The person's notes on weeks and months; a note for a period that does not exist is dropped. */
const REVIEW_KINDS = ['day', 'week', 'month', 'quarter', 'year'] as const;
const SNAPSHOT_FIELDS = ['sessions', 'sessionsDone', 'plannedMinutes', 'doneMinutes', 'moved', 'released', 'milestones', 'projectMinutes', 'mocks', 'cards', 'notes', 'finished', 'trainings', 'trainingMinutes', 'sleepNights', 'sleepAverage', 'restDays', 'freeDays'] as const;

function snapshotFrom(raw: unknown, fallback: ISODate): ReviewSnapshot | null {
  if (!isRec(raw)) return null;
  const numbers = Object.fromEntries(SNAPSHOT_FIELDS.map((field) => [field, clamp(raw[field], 0, 10_000_000, 0)])) as Omit<ReviewSnapshot, 'takenAt'>;
  return { takenAt: anyDate(raw.takenAt, fallback), ...numbers };
}

function reviewsFrom(raw: unknown): Review[] {
  const seen = new Set<string>();
  const out: Review[] = [];
  for (const r of list(raw).filter(isRec)) {
    const kind = oneOf(r.kind, REVIEW_KINDS, 'week');
    const start = isValidISO(r.start) && isInYear(r.start) ? r.start : kind === 'week' && isValidISO(r.start) ? r.start : null;
    if (!start) continue;
    // A review belongs to a real period: the first day of that period, nothing in between.
    const period = periodOf(kind, start);
    const id = reviewId(period);
    if (period.start !== start || seen.has(id)) continue;
    seen.add(id);
    const savedAt = anyDate(r.savedAt, start);
    out.push({ id, kind, start, good: str(r.good).slice(0, 4000), hard: str(r.hard).slice(0, 4000), next: str(r.next).slice(0, 4000), savedAt, snapshot: snapshotFrom(r.snapshot, savedAt) });
  }
  return out;
}

const ANALYTICS_IDS = DEFAULT_ANALYTICS.map((w) => w.id);
/** The blocks of the analytics page in the person's order; a block the list does not know yet is added at the end, shown. */
function analyticsFrom(raw: unknown): AnalyticsWidget[] {
  const seen = new Set<string>();
  const kept = list(raw).filter(isRec).filter((w) => ANALYTICS_IDS.includes(w.id as AnalyticsWidget['id']) && !seen.has(str(w.id)) && seen.add(str(w.id))).map((w) => ({ id: w.id as AnalyticsWidget['id'], visible: w.visible !== false }));
  return [...kept, ...DEFAULT_ANALYTICS.filter((w) => !seen.has(w.id)).map((w) => ({ ...w }))];
}

function goalFrom(raw: unknown): Goal | null {
  if (!isRec(raw)) return null;
  const id = str(raw.id);
  const title = str(raw.title).trim();
  const startDate = yearDate(raw.startDate);
  const endDate = yearDate(raw.endDate);
  if (!id || !title || !startDate || !endDate || startDate > endDate) return null;
  return {
    id,
    title,
    note: str(raw.note),
    category: oneOf(raw.category, GOAL_CATEGORIES, 'personal'),
    hue: clamp(raw.hue, 0, 359, 268),
    minutesPerSession: clamp(raw.minutesPerSession, SESSION_MIN, SESSION_MAX, 30),
    weekdays: weekdays(raw.weekdays),
    startDate,
    endDate,
    priority: clamp(raw.priority, 1, 3, 2) as Goal['priority'],
    slot: oneOf(raw.slot, SLOTS, 'day'),
    section: typeof raw.section === 'string' && raw.section ? raw.section : null,
    createdAt: str(raw.createdAt, epoch),
    state: oneOf(raw.state, ['active', 'paused', 'done', 'archived'] as const, 'active'),
    milestones: uniqueById(list(raw.milestones).filter(isRec).filter((m) => str(m.id) && str(m.title).trim())).map((m) => {
      const done = m.done === true;
      return {
        id: str(m.id), title: str(m.title).trim(), due: yearDate(m.due), weight: clamp(m.weight, 1, 5, 1), done, doneAt: done ? (isValidISO(m.doneAt) ? m.doneAt : null) : null,
        steps: uniqueById(list(m.steps).filter(isRec).filter((x) => str(x.id) && str(x.text).trim())).map((x) => ({ id: str(x.id), text: str(x.text).trim(), done: x.done === true })),
      };
    }),
    metrics: uniqueById(list(raw.metrics).filter(isRec).filter((m) => str(m.id) && str(m.name).trim() && finite(m.start) && finite(m.target))).map((m) => ({
      id: str(m.id), name: str(m.name).trim(), unit: str(m.unit).trim(), start: m.start as number, target: m.target as number,
      log: list(m.log).filter(isRec).filter((e) => isValidISO(e.date) && finite(e.value)).map((e) => ({ date: e.date as ISODate, value: e.value as number })).sort((a, b) => a.date.localeCompare(b.date)),
    })),
    history: list(raw.history).filter(isRec).filter((h) => isValidISO(h.at)).map((h) => ({ at: h.at as ISODate, kind: oneOf(h.kind, ['created', 'edited', 'paused', 'resumed', 'done', 'archived', 'restored', 'milestone', 'metric'] as const, 'edited'), text: str(h.text) })).slice(-200),
  };
}

function taskFrom(raw: unknown, goalIds: Set<string>): Task | null {
  if (!isRec(raw)) return null;
  const id = str(raw.id);
  const date = yearDate(raw.date);
  const goalId = typeof raw.goalId === 'string' ? raw.goalId : null;
  if (!id || !date) return null;
  if (goalId && !goalIds.has(goalId)) return null;
  const origin = oneOf(raw.origin, ['auto', 'manual'] as const, 'manual');
  if (origin === 'auto' && !goalId) return null;
  const title = str(raw.title).trim();
  if (!goalId && !title) return null;
  const status = oneOf(raw.status, ['planned', 'in_progress', 'done', 'moved', 'paused', 'skipped'] as const, 'planned');
  return {
    id,
    goalId,
    title,
    date,
    minutes: clamp(raw.minutes, SESSION_MIN, SESSION_MAX, 30),
    slot: oneOf(raw.slot, SLOTS, 'day'),
    time: isTime(raw.time) ? raw.time : null,
    status,
    doneMinutes: status === 'done' && typeof raw.doneMinutes === 'number' ? clamp(raw.doneMinutes, 0, 1440, 0) : null,
    origin,
    locked: raw.locked === true,
    patternDate: origin === 'auto' ? (yearDate(raw.patternDate) ?? date) : null,
    note: str(raw.note),
    priority: clamp(raw.priority, 1, 3, 2) as Task['priority'],
    tags: [...new Set(list(raw.tags).filter((t): t is string => typeof t === 'string' && t.trim() !== '').map((t) => t.trim()))].slice(0, 12),
    subtasks: list(raw.subtasks)
      .map((s): Subtask | null => (isRec(s) && str(s.id) && str(s.text).trim() ? { id: str(s.id), text: str(s.text).trim(), done: s.done === true } : null))
      .filter(present),
    deadline: yearDate(raw.deadline),
    remindMinutes: remindFrom(raw.remindMinutes),
    inbox: origin === 'manual' && raw.inbox === true,
    archived: raw.archived === true,
    deletedAt: origin === 'manual' && typeof raw.deletedAt === 'string' ? raw.deletedAt : null,
    attachments: list(raw.attachments)
      .map((a): Attachment | null => (isRec(a) && str(a.id) && str(a.name) ? { id: str(a.id), name: str(a.name), size: clamp(a.size, 0, 1e9, 0), type: str(a.type) } : null))
      .filter(present),
    seriesId: typeof raw.seriesId === 'string' && raw.seriesId ? raw.seriesId : null,
    projectId: typeof raw.projectId === 'string' && raw.projectId ? raw.projectId : null,
  };
}

function unplacedFrom(raw: unknown, goalIds: Set<string>): Unplaced | null {
  if (!isRec(raw)) return null;
  const goalId = str(raw.goalId);
  const date = yearDate(raw.date);
  if (!goalIds.has(goalId) || !date) return null;
  return { goalId, date, minutes: clamp(raw.minutes, SESSION_MIN, SESSION_MAX, 30), reason: oneOf(raw.reason, ['overload', 'rest'] as const, 'overload') };
}

function repeatFrom(raw: unknown): Repeat | null {
  if (!isRec(raw)) return null;
  const days = weekdays(raw.weekdays);
  const from = yearDate(raw.from) ?? YEAR_START;
  const until = yearDate(raw.until) ?? YEAR_END;
  if (days.length === 0 || from > until) return null;
  return {
    weekdays: days,
    everyWeeks: clamp(raw.everyWeeks, 1, 8, 1),
    from,
    until,
    period: oneOf(raw.period, ['always', 'school', 'holiday'] as const, 'always'),
    skip: list(raw.skip).map(yearDate).filter(present),
  };
}

function eventFrom(raw: unknown): ScheduleEvent | null {
  if (!isRec(raw)) return null;
  const id = str(raw.id);
  const title = str(raw.title).trim();
  if (!id || !title || !isTime(raw.start) || !isTime(raw.end) || toMinutes(raw.end) <= toMinutes(raw.start)) return null;
  const repeat = repeatFrom(raw.repeat);
  const date = repeat ? null : yearDate(raw.date);
  if (!repeat && !date) return null;
  return {
    id, title, category: oneOf(raw.category, EVENT_CATEGORIES, 'personal'), start: raw.start, end: raw.end, date, repeat,
    remindMinutes: remindFrom(raw.remindMinutes),
    createdAt: str(raw.createdAt, epoch), updatedAt: str(raw.updatedAt, epoch),
  };
}

function holidayFrom(raw: unknown): Holiday | null {
  if (!isRec(raw)) return null;
  const id = str(raw.id);
  const from = yearDate(raw.from);
  const to = yearDate(raw.to);
  if (!id || !from || !to || from > to) return null;
  return { id, title: str(raw.title).trim(), from, to };
}

function templateFrom(raw: unknown): DayTemplate | null {
  if (!isRec(raw)) return null;
  const id = str(raw.id);
  const title = str(raw.title).trim();
  const items = list(raw.items)
    .filter(isRec)
    .filter((i) => str(i.title).trim() && isTime(i.start) && isTime(i.end) && toMinutes(i.end as string) > toMinutes(i.start as string))
    .map((i) => ({ title: str(i.title).trim(), category: oneOf(i.category, EVENT_CATEGORIES, 'personal'), start: i.start as string, end: i.end as string }));
  return id && title && items.length > 0 ? { id, title, items } : null;
}

const band = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(9, Math.max(0, Math.round(v * 2) / 2)) : null);
const anyDate = (v: unknown, fallback: ISODate) => (isValidISO(v) ? v : fallback);

export function studyFrom(raw: unknown): Study {
  const r = isRec(raw) ? raw : {};
  const records = (v: unknown) => {
    const seen = new Set<string>();
    return list(v).filter(isRec).filter((x) => str(x.id) !== '' && !seen.has(str(x.id)) && seen.add(str(x.id)));
  };
  const repeating = (x: Rec) => ({ box: clamp(x.box, 0, 5, 0), due: anyDate(x.due, YEAR_START) });
  const rawTopics = records(r.topics).filter((x) => str(x.section) && str(x.title).trim());
  const topicSection = new Map(rawTopics.map((x) => [str(x.id), str(x.section)]));
  // A subtopic belongs to a top-level topic of the same section; anything else becomes a topic of its own.
  const parentOf = (x: Rec) => {
    const parent = str(x.parent);
    const top = rawTopics.find((t) => str(t.id) === parent);
    return parent && parent !== str(x.id) && top && !str(top.parent) && topicSection.get(parent) === str(x.section) ? parent : null;
  };
  const topicId = (x: Rec) => (typeof x.topicId === 'string' && topicSection.get(x.topicId) === str(x.section) ? x.topicId : null);
  const whole = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 100000 ? v : null);
  return {
    exams: records(r.exams)
      .filter((x) => str(x.title).trim() && isValidISO(str(x.date)))
      .map((x) => ({
        id: str(x.id),
        title: str(x.title).trim().slice(0, 200),
        kind: oneOf(x.kind, ['sat', 'ielts', 'school', 'admission', 'other'] as const, 'other'),
        date: str(x.date),
        time: isTime(x.time) ? x.time : null,
        place: str(x.place).slice(0, 200),
        confirmed: x.confirmed === true,
        note: str(x.note).slice(0, 2000),
      }))
      .sort((a, b) => a.date.localeCompare(b.date)),
    practice: records(r.practice)
      .filter((x) => str(x.section) && str(x.title).trim())
      .map((x) => {
        const total = whole(x.total);
        const correct = whole(x.correct);
        const done = total !== null && total > 0 && correct !== null && correct <= total;
        return { id: str(x.id), section: str(x.section), topicId: topicId(x), title: str(x.title).trim(), date: anyDate(x.date, YEAR_START), correct: done ? correct : null, total: done ? total : null, note: str(x.note) };
      }),
    catalog: Array.isArray(r.catalog)
      ? records(r.catalog)
          .filter((x) => str(x.title).trim())
          .map((x) => ({ id: str(x.id), title: str(x.title).trim(), topics: [...new Set(list(x.topics).filter((t): t is string => typeof t === 'string').map((t) => t.trim()).filter(Boolean))] }))
      : null,
    subjects: records(r.subjects).filter((x) => str(x.title).trim()).map((x) => ({ id: str(x.id), title: str(x.title).trim() })),
    topics: rawTopics.map((x) => ({ id: str(x.id), section: str(x.section), title: str(x.title).trim(), status: oneOf(x.status, ['new', 'learning', 'mastered'] as const, 'new'), note: str(x.note), parent: parentOf(x) })),
    mistakes: records(r.mistakes)
      .filter((x) => str(x.section) && str(x.what).trim())
      .map((x) => ({
        id: str(x.id), section: str(x.section), topicId: topicId(x), what: str(x.what).trim(), why: str(x.why), fix: str(x.fix),
        createdAt: anyDate(x.createdAt, YEAR_START), resolved: x.resolved === true, ...repeating(x),
      })),
    cards: records(r.cards)
      .filter((x) => str(x.section) && str(x.front).trim())
      .map((x) => ({ id: str(x.id), section: str(x.section), front: str(x.front).trim(), back: str(x.back), ...repeating(x) })),
    results: records(r.results)
      .filter((x) => str(x.exam) && isValidISO(x.date) && isRec(x.scores))
      .map((x) => ({
        id: str(x.id), exam: str(x.exam), date: x.date as ISODate, note: str(x.note),
        scores: Object.fromEntries(Object.entries(x.scores as Rec).filter(([, v]) => typeof v === 'number' && Number.isFinite(v))) as Record<string, number>,
        max: typeof x.max === 'number' && x.max > 0 ? x.max : null,
      })),
    essays: records(r.essays)
      .filter((x) => isValidISO(x.date))
      .map((x) => {
        const s = isRec(x.scores) ? x.scores : {};
        return { id: str(x.id), date: x.date as ISODate, prompt: str(x.prompt), text: str(x.text), review: str(x.review), scores: { task: band(s.task), coherence: band(s.coherence), lexical: band(s.lexical), grammar: band(s.grammar) } };
      }),
    materials: records(r.materials)
      .filter((x) => str(x.section) && str(x.title).trim())
      .map((x) => ({ id: str(x.id), section: str(x.section), title: str(x.title).trim(), url: /^https?:\/\//.test(str(x.url)) ? str(x.url) : '', note: str(x.note) })),
  };
}

const webAddress = (v: unknown) => (/^https?:\/\//.test(str(v)) ? str(v) : '');

/** Admission records. A fact stays "confirmed" only while it names its source, the day it was read and the year. */
export function admissionFrom(raw: unknown): Admission {
  const r = isRec(raw) ? raw : {};
  const records = (v: unknown) => {
    const seen = new Set<string>();
    return list(v).filter(isRec).filter((x) => str(x.id) !== '' && !seen.has(str(x.id)) && seen.add(str(x.id)));
  };
  const universities = records(r.universities)
    .filter((x) => str(x.name).trim())
    .map((x) => ({ id: str(x.id), name: str(x.name).trim(), site: webAddress(x.site), country: str(x.country), city: str(x.city), note: str(x.note) }));
  const known = new Set(universities.map((u) => u.id));
  const owned = (v: unknown) => records(v).filter((x) => known.has(str(x.universityId)));
  const sourced = (x: Rec): Sourced => {
    const source = webAddress(x.source);
    const checked = isValidISO(x.checked) ? x.checked : null;
    const year = typeof x.year === 'number' && Number.isInteger(x.year) && x.year >= 2000 && x.year <= 2100 ? x.year : null;
    return { source, checked, year, status: x.status === 'confirmed' && source !== '' && checked !== null && year !== null ? 'confirmed' : 'unconfirmed' };
  };
  return {
    universities,
    programs: owned(r.programs)
      .filter((x) => str(x.title).trim())
      .map((x) => ({
        id: str(x.id), universityId: str(x.universityId), title: str(x.title).trim(), unit: str(x.unit),
        field: oneOf(x.field, ['cs', 'ai', 'se', 'ce', 'robotics', 'eng', 'other'] as const, 'other'),
        language: oneOf(x.language, ['zh', 'en', 'zh-en', 'other'] as const, 'other'),
        years: typeof x.years === 'number' && x.years > 0 && x.years <= 12 ? x.years : null,
        tuition: str(x.tuition), hsk: str(x.hsk), english: str(x.english), csca: str(x.csca), sat: str(x.sat), deadline: str(x.deadline), note: str(x.note), ...sourced(x),
      })),
    requirements: owned(r.requirements)
      .filter((x) => str(x.text).trim())
      .map((x) => ({ id: str(x.id), universityId: str(x.universityId), kind: oneOf(x.kind, ['eligibility', 'exams', 'english', 'hsk', 'csca', 'sat', 'tuition', 'procedure', 'other'] as const, 'other'), text: str(x.text).trim(), ...sourced(x) })),
    deadlines: owned(r.deadlines)
      .filter((x) => str(x.title).trim() && isValidISO(x.date))
      .map((x) => ({ id: str(x.id), universityId: str(x.universityId), title: str(x.title).trim(), date: x.date as ISODate, note: str(x.note), ...sourced(x) })),
    scholarships: owned(r.scholarships)
      .filter((x) => str(x.title).trim())
      .map((x) => ({ id: str(x.id), universityId: str(x.universityId), kind: oneOf(x.kind, ['scholarship', 'grant'] as const, 'scholarship'), title: str(x.title).trim(), text: str(x.text), ...sourced(x) })),
    items: owned(r.items)
      .filter((x) => str(x.title).trim())
      .map((x) => ({
        id: str(x.id), universityId: str(x.universityId), group: oneOf(x.group, ['document', 'step'] as const, 'document'),
        kind: oneOf(x.kind, ['passport', 'diploma', 'translation', 'certificate', 'letter', 'recommendation', 'portfolio', 'application', 'other'] as const, 'other'),
        title: str(x.title).trim(), state: oneOf(x.state, ['todo', 'progress', 'ready', 'sent'] as const, 'todo'), note: str(x.note), ...sourced(x),
      })),
    letters: owned(r.letters)
      .filter((x) => str(x.title).trim())
      .map((x) => ({ id: str(x.id), universityId: str(x.universityId), title: str(x.title).trim(), text: str(x.text), targetWords: typeof x.targetWords === 'number' && x.targetWords > 0 && x.targetWords <= 100000 ? Math.round(x.targetWords) : null, updatedAt: anyDate(x.updatedAt, YEAR_START) })),
  };
}

const level = (v: unknown): Level | null => (v === 1 || v === 2 || v === 3 || v === 4 || v === 5 ? v : null);

function rhythmFrom(raw: unknown): HabitRhythm {
  const r = isRec(raw) ? raw : {};
  if (r.kind === 'weekdays') {
    const weekdays = [...new Set(list(r.weekdays).filter((d): d is Weekday => typeof d === 'number' && Number.isInteger(d) && d >= 0 && d <= 6))].sort();
    return weekdays.length > 0 ? { kind: 'weekdays', weekdays } : { kind: 'daily' };
  }
  if (r.kind === 'perWeek') return { kind: 'perWeek', times: clamp(r.times, 1, 7, 3) };
  if (r.kind === 'interval') return { kind: 'interval', every: clamp(r.every, 2, 60, 2) };
  return { kind: 'daily' };
}

/** Habits, the journal, the sleep log and notes. Private records: read as carefully as everything else, never dropped silently for being long. */
export function lifeFrom(raw: unknown): Life {
  const r = isRec(raw) ? raw : {};
  const records = (v: unknown) => {
    const seen = new Set<string>();
    return list(v).filter(isRec).filter((x) => str(x.id) !== '' && !seen.has(str(x.id)) && seen.add(str(x.id)));
  };
  const habits = records(r.habits)
    .filter((x) => str(x.title).trim())
    .map((x) => {
      const pausedFrom = isValidISO(x.pausedFrom) ? x.pausedFrom : null;
      const pausedUntil = pausedFrom && isValidISO(x.pausedUntil) && x.pausedUntil >= pausedFrom ? x.pausedUntil : null;
      return {
        id: str(x.id), title: str(x.title).trim(), note: str(x.note), rhythm: rhythmFrom(x.rhythm), time: isTime(x.time) ? x.time : null, remind: x.remind === true && isTime(x.time),
        minutes: typeof x.minutes === 'number' && x.minutes >= 1 && x.minutes <= 600 ? Math.round(x.minutes) : null,
        from: anyDate(x.from, YEAR_START), pausedFrom, pausedUntil, archived: x.archived === true,
        stages: records(x.stages).filter((s) => isValidISO(s.from) && str(s.text).trim()).map((s) => ({ id: str(s.id), from: s.from as ISODate, text: str(s.text).trim() })),
      };
    });
  const marks: Life['marks'] = {};
  if (isRec(r.marks)) for (const habit of habits) marks[habit.id] = [...new Set(list(r.marks[habit.id]).filter(isValidISO))].sort();
  const nights = new Set<string>();
  return {
    habits,
    marks: Object.fromEntries(Object.entries(marks).filter(([, days]) => days.length > 0)),
    journal: records(r.journal)
      .filter((x) => isValidISO(x.date))
      .map((x) => {
        // Encrypted marks (under the password protection) replace the two numbers; anything else in their place is dropped.
        const sealed = typeof x.marks === 'string' && x.marks.startsWith(SEALED) && x.marks.length <= 1000 ? x.marks : null;
        return { id: str(x.id), date: x.date as ISODate, mood: sealed ? null : level(x.mood), energy: sealed ? null : level(x.energy), ...(sealed ? { marks: sealed } : {}), stress: str(x.stress), good: str(x.good), gratitude: str(x.gratitude), text: str(x.text) };
      }),
    sleep: list(r.sleep)
      .filter(isRec)
      .filter((x) => isValidISO(x.date) && isTime(x.bed) && isTime(x.wake) && !nights.has(x.date as string) && nights.add(x.date as string))
      .map((x) => ({ date: x.date as ISODate, bed: x.bed as string, wake: x.wake as string, quality: level(x.quality), napMinutes: clamp(x.napMinutes, 0, 720, 0), note: str(x.note) }))
      .sort((a, b) => a.date.localeCompare(b.date)),
    notes: records(r.notes)
      .filter((x) => str(x.title).trim() || str(x.text).trim())
      .map((x) => ({ id: str(x.id), title: str(x.title).trim(), text: str(x.text), updatedAt: anyDate(x.updatedAt, YEAR_START) })),
    showStats: r.showStats !== false,
  };
}

const styleOf = (v: unknown): KarateStyle => oneOf(v, ['shotokan', 'kyokushin', 'other'] as const, 'other');

/** The person's own karate records: saved articles, notes on them, the training diary, the coach's advice, gradings, awards. */
export function karateFrom(raw: unknown): Karate {
  const r = isRec(raw) ? raw : {};
  const records = (v: unknown) => {
    const seen = new Set<string>();
    return list(v).filter(isRec).filter((x) => str(x.id) !== '' && isValidISO(x.date) && !seen.has(str(x.id)) && seen.add(str(x.id)));
  };
  const key = (v: unknown): v is string => typeof v === 'string' && /^(term:[\w-]+|[a-z]+\/[\w-]+)$/.test(v);
  return {
    favorites: [...new Set(list(r.favorites).filter(key))],
    notes: Object.fromEntries(Object.entries(isRec(r.notes) ? r.notes : {}).filter(([k, v]) => key(k) && typeof v === 'string' && v.trim() !== '')) as Record<string, string>,
    log: records(r.log).map((x) => ({ id: str(x.id), date: x.date as ISODate, style: styleOf(x.style), minutes: clamp(x.minutes, 0, 600, 60), focus: str(x.focus), feeling: level(x.feeling), note: str(x.note) })),
    advice: records(r.advice).filter((x) => str(x.text).trim()).map((x) => ({ id: str(x.id), date: x.date as ISODate, text: str(x.text).trim(), done: x.done === true })),
    gradings: records(r.gradings).filter((x) => str(x.rank).trim()).map((x) => ({ id: str(x.id), date: x.date as ISODate, style: styleOf(x.style), rank: str(x.rank).trim(), organization: str(x.organization), result: oneOf(x.result, ['planned', 'passed', 'later'] as const, 'planned'), note: str(x.note) })),
    awards: records(r.awards).filter((x) => str(x.title).trim()).map((x) => ({ id: str(x.id), date: x.date as ISODate, title: str(x.title).trim(), event: str(x.event), note: str(x.note) })),
  };
}

const PRAYER_NAMES: readonly PrayerName[] = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
const num = (v: unknown, min: number, max: number, fallback: number) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : fallback);

/** Settings of prayer times, the reading place, bookmarks and notes. Records of a private kind: kept local and read with care. */
export function spiritFrom(raw: unknown): Spirit {
  const r = isRec(raw) ? raw : {};
  const base = emptySpirit();
  const place = isRec(r.place) && typeof r.place.lat === 'number' && typeof r.place.lon === 'number' && Math.abs(r.place.lat) <= 90 && Math.abs(r.place.lon) <= 180 ? { name: str(r.place.name), lat: r.place.lat, lon: r.place.lon } : null;
  const remind = isRec(r.remind) ? r.remind : {};
  const each = <T>(of: (p: PrayerName) => T) => Object.fromEntries(PRAYER_NAMES.map((p) => [p, of(p)])) as Record<PrayerName, T>;
  const records = (v: unknown) => {
    const seen = new Set<string>();
    return list(v).filter(isRec).filter((x) => str(x.id) !== '' && !seen.has(str(x.id)) && seen.add(str(x.id)));
  };
  const inQuran = (x: Rec) => Number.isInteger(x.sura) && (x.sura as number) >= 1 && (x.sura as number) <= 114 && Number.isInteger(x.aya) && (x.aya as number) >= 1 && (x.aya as number) <= 286;
  return {
    place,
    method: oneOf(r.method, ['mwl', 'isna', 'egypt', 'makkah', 'karachi', 'custom'] as const, base.method),
    custom: { fajr: num(isRec(r.custom) ? r.custom.fajr : null, 5, 25, base.custom.fajr), isha: num(isRec(r.custom) ? r.custom.isha : null, 5, 25, base.custom.isha) },
    asr: oneOf(r.asr, ['standard', 'hanafi'] as const, base.asr),
    adjust: each((p) => Math.round(num(isRec(r.adjust) ? r.adjust[p] : null, -60, 60, 0))),
    hijriShift: Math.round(num(r.hijriShift, -2, 2, 0)),
    remind: { on: remind.on === true, before: Math.round(num(remind.before, 0, 60, base.remind.before)), prayers: each((p) => !(isRec(remind.prayers) && remind.prayers[p] === false)) },
    inCalendar: r.inCalendar !== false,
    last: isRec(r.last) && inQuran(r.last) ? { sura: r.last.sura as number, aya: r.last.aya as number, at: anyDate(r.last.at, YEAR_START) } : null,
    bookmarks: records(r.bookmarks).filter(inQuran).map((x) => ({ id: str(x.id), sura: x.sura as number, aya: x.aya as number, note: str(x.note), createdAt: anyDate(x.createdAt, YEAR_START) })),
    notes: records(r.notes).filter((x) => str(x.title).trim() || str(x.text).trim()).map((x) => ({ id: str(x.id), title: str(x.title).trim(), text: str(x.text), updatedAt: anyDate(x.updatedAt, YEAR_START) })),
    goals: records(r.goals).filter((x) => str(x.text).trim()).map((x) => ({ id: str(x.id), text: str(x.text).trim(), note: str(x.note), reached: x.reached === true })),
    materials: records(r.materials).filter((x) => str(x.title).trim()).map((x) => ({ id: str(x.id), title: str(x.title).trim(), kind: oneOf(x.kind, ['book', 'lecture', 'article', 'course', 'other'] as const, 'other'), where: str(x.where).trim(), note: str(x.note), state: oneOf(x.state, ['planned', 'current', 'done'] as const, 'planned') })),
    texts: records(r.texts).filter((x) => str(x.name).trim()).map((x) => ({ id: str(x.id), kind: oneOf(x.kind, ['arabic', 'translation'] as const, 'translation'), name: str(x.name).trim(), addedAt: anyDate(x.addedAt, YEAR_START) })),
  };
}

function profileFrom(raw: unknown): Profile | null {
  if (!isRec(raw) || !isTime(raw.wakeTime)) return null;
  const hours = typeof raw.sleepTargetHours === 'number' && Number.isFinite(raw.sleepTargetHours) ? raw.sleepTargetHours : 8;
  return {
    wakeTime: raw.wakeTime,
    sleepTargetHours: Math.min(12, Math.max(4, Math.round(hours * 2) / 2)),
    windDownMinutes: clamp(raw.windDownMinutes, 0, 180, 0),
    updatedAt: str(raw.updatedAt, epoch),
  };
}

function dayModesFrom(raw: unknown): Record<ISODate, DayMode> {
  const out: Record<ISODate, DayMode> = {};
  if (isRec(raw)) for (const [date, mode] of Object.entries(raw)) if (yearDate(date) && (mode === 'low' || mode === 'recovery')) out[date] = mode;
  return out;
}

function monthPlansFrom(raw: unknown): Record<string, MonthItem[]> {
  const out: Record<string, MonthItem[]> = {};
  if (!isRec(raw)) return out;
  for (let month = 1; month <= 12; month++) {
    const items = list(raw[String(month)])
      .map((item): MonthItem | null => {
        if (!isRec(item)) return null;
        const id = str(item.id);
        const text = str(item.text).trim();
        return id && text ? { id, text, done: item.done === true } : null;
      })
      .filter(present);
    if (items.length > 0) out[String(month)] = items;
  }
  return out;
}

/**
 * Brings data written by an older version up to the current shape, one step at a time.
 * - 1 → 2: profile, onboarding flag, goal categories, time zone (defaults come from the sanitising pass).
 * - 2 → 3: weekly commitments of the profile become repeating events; holidays, day modes,
 *   month plans and the weekly limit appear. Nothing is dropped.
 * - 3 → 4: tasks gain notes, tags, subtasks, deadlines, reminders, inbox, archive and trash;
 *   day templates, widget layout and reminder settings appear, all with defaults.
 * - 4 → 5: the study centre appears, empty; goals may be linked to a study section; tasks may belong to a series.
 * - 5 → 6: topics may have subtopics; practice assignments and the editable list of school subjects appear
 *   (defaults come from the sanitising pass).
 * - 14 → 15: reviews of a day, a quarter and the year; snapshots of a review's numbers; blocks of the analytics page.
 * - 13 → 14: the assistant appears, switched off, with no provider and no conversations.
 * - 12 → 13: the knowledge centre appears, empty.
 * - 6 → 7: the admission centre appears, empty.
 * - 7 → 8: habits, the wellbeing journal, the sleep log and personal notes appear, empty.
 * - 11 → 12: the developer centre appears, empty, with the GitHub integration off; tasks belong to no project.
 * - 10 → 11: goals gain stages, indicators, a state and a history (all goals stay active); reviews appear, empty.
 * - 9 → 10: the spiritual centre appears: no place set, reminders off, nothing imported.
 * - 8 → 9: the karate records appear, empty; a habit may have a length; sections may be hidden (defaults from the sanitising pass).
 */
export function migrate(raw: Rec): Rec {
  let data = raw;
  if (data.version === 1) {
    const hasContent = list(data.goals).length > 0 || list(data.tasks).length > 0;
    data = { ...data, version: 2, profile: null, onboarded: hasContent };
  }
  if (data.version === 2) {
    const profile = isRec(data.profile) ? data.profile : null;
    const events = list(profile?.commitments)
      .filter(isRec)
      .map((c) => ({
        id: c.id, title: c.title, category: 'personal', start: c.start, end: c.end, date: null,
        repeat: { weekdays: c.weekdays, everyWeeks: 1, from: YEAR_START, until: YEAR_END, period: 'always', skip: [] },
      }));
    data = { ...data, version: 3, events: [...list(data.events), ...events], holidays: [], dayModes: {}, monthPlans: {} };
  }
  if (data.version === 3) data = { ...data, version: 4, templates: [] };
  if (data.version === 4) data = { ...data, version: 5, study: emptyStudy() };
  if (data.version === 5) data = { ...data, version: 6 };
  if (data.version === 6) data = { ...data, version: 7, admission: emptyAdmission() };
  if (data.version === 7) data = { ...data, version: 8, life: emptyLife() };
  if (data.version === 8) data = { ...data, version: 9, karate: emptyKarate() };
  if (data.version === 9) data = { ...data, version: 10, spirit: emptySpirit() };
  if (data.version === 10) data = { ...data, version: 11, reviews: [] };
  if (data.version === 11) data = { ...data, version: 12, dev: emptyDev() };
  if (data.version === 12) data = { ...data, version: 13, kb: emptyKnowledge() };
  if (data.version === 13) data = { ...data, version: 14, ai: emptyAi() };
  // 14 → 15: reviews may be of a day, a quarter and the year and may carry a snapshot of their numbers; the
  // analytics page gets its list of blocks. Both come from the sanitising pass: saved reviews stay as they are.
  if (data.version === 14) data = { ...data, version: 15 };
  // 15 → 16: the person's tools of stage 9 appear empty.
  if (data.version === 15) data = { ...data, version: 16, tools: emptyTools() };
  // 16 → 17: the look of the app (from the sanitising pass) and an optional password protection, off.
  // A copy of version 16 that the protection has already re-encrypted carries its protection along.
  if (data.version === 16) data = { ...data, version: 17, vault: data.vault ?? null };
  // Version 18: the first day of the week and the clock format (Monday and 24 hours until the person changes them).
  if (data.version === 17) data = { ...data, version: 18 };
  // Version 19: dates of exams in the study centre (an empty list until the person adds one).
  if (data.version === 18) data = { ...data, version: 19 };
  return data;
}

/**
 * Turns anything read from disk or from an imported file into valid app data.
 * Entries that cannot be understood are dropped rather than trusted.
 */
export function sanitize(input: unknown): AppData {
  if (!isRec(input)) throw new Error('unsupported-data');
  const raw = migrate(input);
  if (raw.version !== DATA_VERSION) throw new Error('unsupported-data');
  const unique = <T extends { id: string }>(items: T[]) => {
    const seen = new Set<string>();
    return items.filter((item) => !seen.has(item.id) && seen.add(item.id));
  };
  const goals = unique(list(raw.goals).map(goalFrom).filter(present));
  const goalIds = new Set(goals.map((g) => g.id));
  const dev = devFrom(raw.dev, goalIds);
  const projectIds = new Set(dev.projects.map((p) => p.id));
  return {
    version: 19,
    ai: aiFrom(raw.ai),
    kb: kbFrom(raw.kb, goalIds),
    dev,
    reviews: reviewsFrom(raw.reviews),
    tools: toolsFrom(raw.tools, goalIds),
    vault: vaultFrom(raw.vault),
    spirit: spiritFrom(raw.spirit),
    karate: karateFrom(raw.karate),
    study: studyFrom(raw.study),
    admission: admissionFrom(raw.admission),
    life: lifeFrom(raw.life),
    profile: profileFrom(raw.profile),
    onboarded: raw.onboarded === true,
    goals,
    events: unique(list(raw.events).map(eventFrom).filter(present)),
    holidays: unique(list(raw.holidays).map(holidayFrom).filter(present)),
    dayModes: dayModesFrom(raw.dayModes),
    monthPlans: monthPlansFrom(raw.monthPlans),
    templates: unique(list(raw.templates).map(templateFrom).filter(present)),
    // A task of a project that no longer exists stays, as a task of no project.
    tasks: unique(list(raw.tasks).map((t) => taskFrom(t, goalIds)).filter(present)).map((t) => (t.projectId && !projectIds.has(t.projectId) ? { ...t, projectId: null } : t)),
    unplaced: list(raw.unplaced).map((u) => unplacedFrom(u, goalIds)).filter(present),
    settings: settingsFrom(raw.settings),
  };
}

const TOOL_AREAS: readonly ToolArea[] = [...GOAL_CATEGORIES, 'family'];
/** Limits of the stage 9 tools: generous for one person, small enough to keep a copy and a synchronised state light. */
export const TOOL_LIMITS = { items: 2000, text: 20_000, short: 300, options: 10, lists: 50, listItems: 300 } as const;

/** A date of the year, or any valid date for letters to the future (up to ten years ahead). */
const futureDate = (v: unknown) => (isValidISO(v) && v >= YEAR_START && v <= '2037-12-31' ? v : null);

export function toolsFrom(raw: unknown, goalIds: Set<string>): Tools {
  const r = isRec(raw) ? raw : {};
  const L = TOOL_LIMITS;
  const keep = <T extends { id: string }>(source: unknown, make: (x: Rec) => T | null, max: number = L.items): T[] => {
    const seen = new Set<string>();
    const out: T[] = [];
    for (const x of list(source).filter(isRec)) {
      const item = make(x);
      if (item?.id && !seen.has(item.id) && out.length < max) {
        seen.add(item.id);
        out.push(item);
      }
    }
    return out;
  };
  const id = (x: Rec) => str(x.id).slice(0, 80);
  const short = (v: unknown) => str(v).slice(0, L.short);
  const long = (v: unknown) => str(v).slice(0, L.text);
  const area = (v: unknown) => oneOf(v, TOOL_AREAS, 'personal');
  return {
    timeline: keep(r.timeline, (x) => {
      const date = futureDate(x.date) ?? (isValidISO(x.date) ? x.date : null);
      const title = short(x.title).trim();
      return date && title ? { id: id(x), date, title, note: long(x.note), area: area(x.area) } : null;
    }),
    vision: keep(r.vision, (x) => {
      const goalId = typeof x.goalId === 'string' && goalIds.has(x.goalId) ? x.goalId : null;
      const title = short(x.title).trim();
      return title || goalId ? { id: id(x), goalId, title, note: long(x.note), area: area(x.area), image: x.image === true } : null;
    }),
    decisions: keep(r.decisions, (x) => {
      const date = isValidISO(x.date) ? x.date : null;
      const title = short(x.title).trim();
      if (!date || !title) return null;
      const options = list(x.options).filter((o): o is string => typeof o === 'string' && o.trim() !== '').map((o) => o.slice(0, L.short)).slice(0, L.options);
      return { id: id(x), date, title, context: long(x.context), options, chosen: short(x.chosen), reasons: long(x.reasons), expected: long(x.expected), reviewOn: futureDate(x.reviewOn), outcome: long(x.outcome), lesson: long(x.lesson) };
    }),
    dump: keep(r.dump, (x) => {
      const text = long(x.text).trim();
      return text ? { id: id(x), text, createdAt: anyDate(x.createdAt, YEAR_START) } : null;
    }),
    capsules: keep(r.capsules, (x) => {
      const writtenAt = isValidISO(x.writtenAt) ? x.writtenAt : null;
      const openOn = futureDate(x.openOn);
      const text = long(x.text);
      if (!writtenAt || !openOn || !text.trim()) return null;
      return { id: id(x), writtenAt, openOn, title: short(x.title), text, openedAt: isValidISO(x.openedAt) ? x.openedAt : null };
    }),
    achievements: keep(r.achievements, (x) => {
      const date = isValidISO(x.date) ? x.date : null;
      const title = short(x.title).trim();
      return date && title ? { id: id(x), date, title, note: long(x.note), area: area(x.area) } : null;
    }),
    diary: keep(r.diary, (x) => {
      const date = isValidISO(x.date) ? x.date : null;
      const text = long(x.text);
      const title = short(x.title);
      return date && (text.trim() || title.trim()) ? { id: id(x), date, title, text, updatedAt: anyDate(x.updatedAt, date) } : null;
    }),
    shopping: keep(
      r.shopping,
      (x) => {
        const title = short(x.title).trim();
        if (!title) return null;
        const items = keep(list(x.items), (i) => {
          const text = short(i.text).trim();
          return text ? { id: id(i), text, amount: str(i.amount).slice(0, 40), done: i.done === true } : null;
        }, L.listItems);
        return { id: id(x), title, items };
      },
      L.lists,
    ),
  };
}

export interface LoadResult {
  data: AppData;
  /** True when stored data was unreadable and has been set aside. */
  recovered: boolean;
  /**
   * True when the stored data was written by a newer version of the app than this one. The app then
   * must not start and must not save: saving would replace data it cannot read with an empty planner.
   */
  newer?: boolean;
}

/** The version written inside stored text, or null when the text is not app data. */
export function storedVersion(text: string | null): number | null {
  if (text === null) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    return isRec(parsed) && typeof parsed.version === 'number' ? parsed.version : null;
  } catch {
    return null;
  }
}

/** Parses stored text. Unreadable text is reported, never silently replaced. */
export function parseStored(text: string | null): LoadResult & { unreadable: string | null } {
  if (text === null) return { data: emptyData(), recovered: false, unreadable: null };
  if ((storedVersion(text) ?? 0) > DATA_VERSION) return { data: emptyData(), recovered: false, unreadable: null, newer: true };
  try {
    return { data: sanitize(JSON.parse(text)), recovered: false, unreadable: null };
  } catch {
    return { data: emptyData(), recovered: true, unreadable: text };
  }
}

/**
 * A backup file. `texts` are the Quran texts the person added, by the id of their record, exactly as they
 * were added: they live outside the data on the device, so they travel in the file beside it.
 */
export function exportData(data: AppData, now: Date = new Date(), texts: Record<string, string> = {}): string {
  const extra = Object.keys(texts).length > 0 ? { texts } : {};
  return JSON.stringify({ app: EXPORT_MARK, formatVersion: DATA_VERSION, exportedAt: now.toISOString(), data, ...extra }, null, 2);
}

/** A file with the study centre alone, for moving progress between devices without the rest of the planner. */
export function exportStudy(study: Study, now: Date = new Date()): string {
  return JSON.stringify({ app: EXPORT_MARK, kind: 'study', formatVersion: DATA_VERSION, exportedAt: now.toISOString(), study }, null, 2);
}

/** Reads a study file, or the study centre out of a full backup. Throws when the file is neither. */
export function importStudy(text: string): Study {
  const parsed: unknown = JSON.parse(text);
  if (!isRec(parsed) || parsed.app !== EXPORT_MARK) throw new Error('not-a-backup');
  if (parsed.kind === 'study') {
    if (typeof parsed.formatVersion !== 'number' || parsed.formatVersion > DATA_VERSION || !isRec(parsed.study)) throw new Error('unsupported-data');
    return studyFrom(parsed.study);
  }
  return sanitize(parsed.data).study;
}

/** Reads a backup or configuration file of any supported format version. Throws when the file is not one. */
export function importData(text: string): AppData {
  return importBackup(text).data;
}

/** Reads a backup with the texts it carries. Only texts that the data lists are taken, and only as plain strings. */
export function importBackup(text: string): { data: AppData; texts: Record<string, string> } {
  const parsed: unknown = JSON.parse(text);
  if (!isRec(parsed) || parsed.app !== EXPORT_MARK) throw new Error('not-a-backup');
  const read = sanitize(parsed.data);
  // An agreement to send data to an outside service is given on a device, by the person in front of it.
  // It does not arrive inside a file: after a copy is restored, the agreement is asked for again.
  const data: AppData = { ...read, ai: { ...read.ai, sensitiveConsent: false, providers: read.ai.providers.map((p) => ({ ...p, consent: false })) } };
  const texts: Record<string, string> = {};
  if (isRec(parsed.texts)) for (const item of data.spirit.texts) if (typeof parsed.texts[item.id] === 'string') texts[item.id] = parsed.texts[item.id] as string;
  return { data, texts };
}
