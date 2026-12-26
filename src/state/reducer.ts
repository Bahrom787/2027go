import { emptyData } from '../domain/defaults';
import { applyProposal, applyRequest, type PlanRequest, type Proposal } from '../domain/adaptive';
import { planYear } from '../domain/schedule';
import { isHoliday, occursOn } from '../domain/events';
import { fromMinutes, toMinutes } from '../domain/time';
import { type AdmissionList, withoutUniversity } from '../domain/admission';
import { toggleMark, withoutHabit } from '../domain/habits';
import { withReviewTasks } from '../domain/reviewplan';
import { reviewed, type StudyList, withoutSubject, withoutTopic } from '../domain/study';
import { stateChange, withChange } from '../domain/goals';
import { AI_LIMITS } from '../domain/aiBase';
import { gradeCard, renameLinks } from '../domain/kb';
import type { Ai, AiChat, AiMessage, AiProvider, CardGrade, KbBookmark, KbCard, KbMaterial, KbNote, KbQuote, Admission, AppData, Award, ImportedText, QuranBookmark, Spirit, SpiritGoal, SpiritMaterial, CatalogSubject, CoachNote, Grading, Habit, JournalEntry, LifeNote, SleepEntry, TrainingEntry, DayTemplate, Goal, Holiday, ISODate, MonthItem, Profile, ScheduleEvent, Settings, Study, Task, TaskStatus, GoalState, Milestone, Metric, Review, Dev, DevProject, Skill, Grant, Tools, Vault } from '../domain/types';
import { protectedOf, swapTexts } from '../domain/vault';

/** Saving or deleting one record of the study centre, whichever list it lives in. */
type StudySave = { [K in StudyList]: { type: 'study/save'; list: K; item: Study[K][number] } }[StudyList];

/** Saving one record of the admission centre, whichever list it lives in. */
type AdmissionSave = { [K in AdmissionList]: { type: 'adm/save'; list: K; item: Admission[K][number] } }[AdmissionList];

/** Saving any record of the stage 9 tools: added when new, replaced when its id exists. */
type ToolSave = { [K in keyof Tools]: { type: 'tools/save'; list: K; item: Tools[K][number] } }[keyof Tools];

export type Action =
  | { type: 'goal/save'; goal: Goal }
  | { type: 'goal/delete'; id: string }
  /** Pauses, resumes, completes, archives or restores a goal. The schedule follows: only active goals have sessions. */
  | { type: 'goal/state'; id: string; state: GoalState }
  | { type: 'goal/milestone'; goalId: string; milestone: Milestone }
  | { type: 'goal/milestoneDelete'; goalId: string; id: string }
  | { type: 'goal/metric'; goalId: string; metric: Metric }
  | { type: 'goal/metricDelete'; goalId: string; id: string }
  /** Records today's value of an indicator; a second value on the same day replaces the first. */
  | { type: 'goal/measure'; goalId: string; metricId: string; value: number; date?: ISODate }
  /** Removes the value recorded on a day, so a mistake can be taken back. */
  | { type: 'goal/measureDelete'; goalId: string; metricId: string; date: ISODate }
  | { type: 'dev/save'; list: 'projects'; item: DevProject }
  | { type: 'dev/save'; list: 'skills'; item: Skill }
  | { type: 'dev/save'; list: 'grants'; item: Grant }
  | { type: 'dev/add'; list: 'skills'; items: Skill[] }
  | { type: 'dev/delete'; list: 'projects' | 'skills' | 'grants'; id: string }
  | { type: 'dev/github'; patch: Partial<Dev['github']> }
  /** Changes the assistant's own settings; conversations and providers have their own actions. */
  | { type: 'ai/settings'; patch: Partial<Pick<Ai, 'enabled' | 'activeId' | 'mode' | 'parts' | 'sensitiveConsent' | 'hotkey'>> }
  | { type: 'ai/provider'; provider: AiProvider }
  | { type: 'ai/providerDelete'; id: string }
  /** Saves a conversation as it is now; the newest conversations are kept. */
  | { type: 'ai/chat'; chat: AiChat }
  /** Adds a message to a conversation, or replaces the message with the same id. */
  | { type: 'ai/message'; chatId: string; message: AiMessage }
  | { type: 'ai/chatDelete'; id: string }
  | { type: 'ai/chatsClear' }
  | { type: 'kb/save'; list: 'materials'; item: KbMaterial }
  | { type: 'kb/save'; list: 'notes'; item: KbNote }
  | { type: 'kb/save'; list: 'cards'; item: KbCard }
  | { type: 'kb/save'; list: 'quotes'; item: KbQuote }
  | { type: 'kb/save'; list: 'bookmarks'; item: KbBookmark }
  | { type: 'kb/delete'; list: 'materials' | 'notes' | 'cards' | 'quotes' | 'bookmarks'; id: string }
  | { type: 'kb/position'; id: string; position: number }
  | { type: 'kb/grade'; id: string; grade: CardGrade }
  | ToolSave
  | { type: 'tools/delete'; list: keyof Tools; id: string }
  /** A caught thought becomes a task in the inbox; the thought itself leaves the list. */
  | { type: 'dump/toTask'; id: string; task: Task }
  | { type: 'review/save'; review: Review }
  | { type: 'review/delete'; id: string }
  /** Saves the profile (null = skipped) and ends onboarding; goals picked there are added and planned. */
  | { type: 'profile/save'; profile: Profile | null; goals?: Goal[]; events?: ScheduleEvent[] }
  | { type: 'event/save'; event: ScheduleEvent }
  | { type: 'event/delete'; id: string }
  /** Adds several events at once, for example from an imported calendar file. */
  | { type: 'events/add'; events: ScheduleEvent[] }
  | { type: 'holidays/set'; holidays: Holiday[] }
  /** Applies what the person confirmed in "Plans changed": the request itself and the proposed task changes. */
  | { type: 'plan/apply'; request: PlanRequest | null; proposal: Proposal }
  | { type: 'month/set'; month: number; items: MonthItem[] }
  | { type: 'task/add'; task: Task }
  /** Adds the occurrences of a repeating task in one step. */
  | { type: 'tasks/add'; tasks: Task[] }
  /** Puts the still open occurrences of a repeating task, from a date on, in the trash. */
  | { type: 'series/delete'; seriesId: string; from: ISODate; at: string }
  | StudySave
  /** Changes settings of the spiritual centre: the place, the method, reminders and so on. */
  | { type: 'spirit/set'; patch: Partial<Pick<Spirit, 'place' | 'method' | 'custom' | 'asr' | 'adjust' | 'hijriShift' | 'remind' | 'inCalendar' | 'last'>> }
  | { type: 'spirit/save'; list: 'bookmarks'; item: QuranBookmark }
  | { type: 'spirit/save'; list: 'notes'; item: LifeNote }
  | { type: 'spirit/save'; list: 'texts'; item: ImportedText }
  | { type: 'spirit/save'; list: 'goals'; item: SpiritGoal }
  | { type: 'spirit/save'; list: 'materials'; item: SpiritMaterial }
  | { type: 'spirit/delete'; list: 'bookmarks' | 'notes' | 'texts' | 'goals' | 'materials'; id: string }
  | { type: 'karate/save'; list: 'log'; item: TrainingEntry }
  | { type: 'karate/save'; list: 'advice'; item: CoachNote }
  | { type: 'karate/save'; list: 'gradings'; item: Grading }
  | { type: 'karate/save'; list: 'awards'; item: Award }
  | { type: 'karate/delete'; list: 'log' | 'advice' | 'gradings' | 'awards'; id: string }
  /** Saves an article or a term for later, or takes it off the list. */
  | { type: 'karate/favorite'; key: string }
  /** The person's own notes on an article; empty text removes them. */
  | { type: 'karate/note'; key: string; text: string }
  | { type: 'life/save'; list: 'habits'; item: Habit }
  | { type: 'life/save'; list: 'journal'; item: JournalEntry }
  | { type: 'life/save'; list: 'notes'; item: LifeNote }
  | { type: 'life/delete'; list: 'habits' | 'journal' | 'notes'; id: string }
  /** Marks a habit as done on a day, or takes the mark back. */
  | { type: 'habit/toggle'; id: string; date: ISODate }
  /** One entry per night: saving a night again replaces it. */
  | { type: 'sleep/save'; entry: SleepEntry }
  | { type: 'sleep/delete'; date: ISODate }
  | { type: 'life/stats'; show: boolean }
  | AdmissionSave
  | { type: 'adm/delete'; list: AdmissionList; id: string }
  /** Adds a university with everything known about it, for example from the built-in catalogue. */
  | { type: 'adm/add'; records: Admission }
  | { type: 'study/delete'; list: StudyList; id: string }
  | { type: 'study/catalog'; catalog: CatalogSubject[] | null }
  | { type: 'study/replace'; study: Study }
  | { type: 'study/plan-reviews'; tasks: Task[] }
  /** Records one review of a card or a logged mistake. */
  | { type: 'study/review'; list: 'cards' | 'mistakes'; id: string; remembered: boolean }
  | { type: 'task/update'; id: string; patch: Partial<Pick<Task, 'title' | 'date' | 'minutes' | 'slot' | 'time' | 'goalId' | 'doneMinutes' | 'note' | 'priority' | 'tags' | 'subtasks' | 'deadline' | 'remindMinutes' | 'inbox' | 'attachments'>> }
  | { type: 'task/status'; id: string; status: TaskStatus }
  /** Puts a hand-made task in the trash. Generated sessions are cancelled instead, never deleted. */
  | { type: 'task/delete'; id: string; at: string }
  | { type: 'tasks/restore'; ids: string[] }
  /** Removes tasks that are already in the trash for good. */
  | { type: 'tasks/purge'; ids: string[] }
  | { type: 'tasks/archive'; ids: string[]; archived: boolean }
  | { type: 'tasks/status'; ids: string[]; status: TaskStatus }
  | { type: 'tasks/move'; ids: string[]; date: ISODate }
  /** Moves an event to another time of its day. A repeating event keeps its rule: only this day changes. */
  | { type: 'event/move'; id: string; date: ISODate; start: string; newId: string; at: string; toDate?: ISODate }
  | { type: 'template/save'; template: DayTemplate }
  | { type: 'template/delete'; id: string }
  | { type: 'template/apply'; id: string; date: ISODate; ids: string[]; at: string }
  | { type: 'settings/update'; patch: Partial<Settings> }
  | { type: 'data/replace'; data: AppData }
  /** Puts the result of a synchronisation in place exactly as it is: nothing is planned anew. */
  | { type: 'data/merge'; data: AppData }
  | { type: 'data/erase' }
  /** Undo and redo: the data as it was before or after an earlier change, exactly. */
  | { type: 'history/restore'; data: AppData }
  /** Switching the password protection on, off or to a new password: the protected texts, re-encrypted in one go. */
  | { type: 'vault/apply'; vault: Vault | null; pairs: [string, string][] };

function replan(data: AppData, today: ISODate): AppData {
  const { tasks, unplaced } = planYear(data, today);
  return { ...data, tasks, unplaced };
}

/**
 * Undo and redo put back an earlier state of the data, but not of what is kept out of undo: the assistant's
 * conversations and where reading stopped in the library stay as they are now.
 */
export function restoreStep(current: AppData, step: AppData): AppData {
  const now = new Map(current.kb.materials.map((m) => [m.id, m]));
  const materials = step.kb.materials.map((m) => {
    const c = now.get(m.id);
    return c && (c.position !== m.position || c.openedAt !== m.openedAt) ? { ...m, position: c.position, openedAt: c.openedAt, state: c.state === 'reading' && (m.state === 'planned' || m.state === 'paused') ? 'reading' : m.state } : m;
  });
  return { ...step, ai: { ...step.ai, chats: current.ai.chats }, kb: { ...step.kb, materials } };
}

export function reduce(data: AppData, action: Action, today: ISODate): AppData {
  switch (action.type) {
    case 'goal/save': {
      const exists = data.goals.some((g) => g.id === action.goal.id);
      const saved = withChange(action.goal, { at: today, kind: exists ? 'edited' : 'created', text: '' });
      const goals = exists ? data.goals.map((g) => (g.id === saved.id ? saved : g)) : [...data.goals, saved];
      return replan({ ...data, goals }, today);
    }
    case 'goal/state': {
      const goal = data.goals.find((g) => g.id === action.id);
      if (!goal || goal.state === action.state) return data;
      const next = withChange({ ...goal, state: action.state }, { at: today, kind: stateChange(goal.state, action.state), text: '' });
      return replan({ ...data, goals: data.goals.map((g) => (g.id === next.id ? next : g)) }, today);
    }
    case 'goal/milestone':
      return {
        ...data,
        goals: data.goals.map((g) => {
          if (g.id !== action.goalId) return g;
          const old = g.milestones.find((m) => m.id === action.milestone.id);
          const reached = action.milestone.done && !old?.done;
          // The day a stage was reached is kept from the first time it was marked.
          const milestone = { ...action.milestone, doneAt: action.milestone.done ? (old?.done ? old.doneAt : (action.milestone.doneAt ?? today)) : null };
          const milestones = old ? g.milestones.map((m) => (m.id === milestone.id ? milestone : m)) : [...g.milestones, milestone];
          return reached ? withChange({ ...g, milestones }, { at: today, kind: 'milestone', text: milestone.title }) : { ...g, milestones };
        }),
      };
    case 'goal/milestoneDelete':
      return { ...data, goals: data.goals.map((g) => (g.id === action.goalId ? { ...g, milestones: g.milestones.filter((m) => m.id !== action.id) } : g)) };
    case 'goal/metric':
      return {
        ...data,
        goals: data.goals.map((g) => {
          if (g.id !== action.goalId) return g;
          const exists = g.metrics.some((m) => m.id === action.metric.id);
          return { ...g, metrics: exists ? g.metrics.map((m) => (m.id === action.metric.id ? action.metric : m)) : [...g.metrics, action.metric] };
        }),
      };
    case 'goal/metricDelete':
      return { ...data, goals: data.goals.map((g) => (g.id === action.goalId ? { ...g, metrics: g.metrics.filter((m) => m.id !== action.id) } : g)) };
    case 'goal/measure':
      if (!Number.isFinite(action.value)) return data;
      return {
        ...data,
        goals: data.goals.map((g) => {
          if (g.id !== action.goalId) return g;
          const metric = g.metrics.find((m) => m.id === action.metricId);
          if (!metric) return g;
          // A value may be entered or corrected for a past day, never for a day that has not come.
          const date = action.date && action.date <= today ? action.date : today;
          const log = [...metric.log.filter((e) => e.date !== date), { date, value: action.value }].sort((a, b) => a.date.localeCompare(b.date));
          const metrics = g.metrics.map((m) => (m.id === metric.id ? { ...m, log } : m));
          return withChange({ ...g, metrics }, { at: today, kind: 'metric', text: `${metric.name}: ${action.value}${metric.unit ? ` ${metric.unit}` : ''}${date === today ? '' : ` (${date})`}` });
        }),
      };
    case 'goal/measureDelete':
      return {
        ...data,
        goals: data.goals.map((g) => (g.id === action.goalId ? { ...g, metrics: g.metrics.map((m) => (m.id === action.metricId ? { ...m, log: m.log.filter((e) => e.date !== action.date) } : m)) } : g)),
      };
    case 'dev/save': {
      const items = data.dev[action.list] as { id: string }[];
      const exists = items.some((x) => x.id === action.item.id);
      return { ...data, dev: { ...data.dev, [action.list]: exists ? items.map((x) => (x.id === action.item.id ? action.item : x)) : [...items, action.item] } };
    }
    case 'dev/add': {
      // Starter topics are added once: a topic already on the map under the same area is left as it is.
      const have = new Set(data.dev.skills.map((s) => `${s.area}|${s.title}`));
      return { ...data, dev: { ...data.dev, skills: [...data.dev.skills, ...action.items.filter((s) => !have.has(`${s.area}|${s.title}`))] } };
    }
    case 'dev/delete': {
      const dev = { ...data.dev, [action.list]: (data.dev[action.list] as { id: string }[]).filter((x) => x.id !== action.id) };
      // Tasks of a removed project are kept as tasks of no project: nothing the person planned or did is lost.
      const tasks = action.list === 'projects' ? data.tasks.map((t) => (t.projectId === action.id ? { ...t, projectId: null } : t)) : data.tasks;
      return { ...data, dev, tasks };
    }
    case 'ai/settings':
      return { ...data, ai: { ...data.ai, ...action.patch } };
    case 'ai/provider': {
      const known = data.ai.providers.some((p) => p.id === action.provider.id);
      const providers = known ? data.ai.providers.map((p) => (p.id === action.provider.id ? action.provider : p)) : [...data.ai.providers, action.provider].slice(0, 12);
      return { ...data, ai: { ...data.ai, providers, activeId: data.ai.activeId ?? action.provider.id } };
    }
    case 'ai/providerDelete': {
      const providers = data.ai.providers.filter((p) => p.id !== action.id);
      // Conversations stay readable; they only forget which provider answered.
      const chats = data.ai.chats.map((c) => (c.providerId === action.id ? { ...c, providerId: null } : c));
      return { ...data, ai: { ...data.ai, providers, chats, activeId: data.ai.activeId === action.id ? (providers[0]?.id ?? null) : data.ai.activeId } };
    }
    case 'ai/chat': {
      const others = data.ai.chats.filter((c) => c.id !== action.chat.id);
      const chat = { ...action.chat, messages: action.chat.messages.slice(-AI_LIMITS.messages) };
      return { ...data, ai: { ...data.ai, chats: [chat, ...others].slice(0, AI_LIMITS.chats) } };
    }
    case 'ai/message': {
      const chats = data.ai.chats.map((c) => {
        if (c.id !== action.chatId) return c;
        const known = c.messages.some((m) => m.id === action.message.id);
        const messages = known ? c.messages.map((m) => (m.id === action.message.id ? action.message : m)) : [...c.messages, action.message];
        return { ...c, messages: messages.slice(-AI_LIMITS.messages) };
      });
      return { ...data, ai: { ...data.ai, chats } };
    }
    case 'ai/chatDelete':
      return { ...data, ai: { ...data.ai, chats: data.ai.chats.filter((c) => c.id !== action.id) } };
    case 'ai/chatsClear':
      return { ...data, ai: { ...data.ai, chats: [] } };
    case 'kb/save': {
      const items = data.kb[action.list] as { id: string }[];
      const old = items.find((x) => x.id === action.item.id);
      let kb = { ...data.kb, [action.list]: old ? items.map((x) => (x.id === action.item.id ? action.item : x)) : [...items, action.item] };
      // Links written as [[Title]] in other notes follow a note when it is renamed.
      if (action.list === 'notes' && old) kb = { ...kb, notes: renameLinks(kb.notes, (old as KbNote).title, action.item.title) };
      return { ...data, kb };
    }
    case 'kb/delete': {
      const kb = { ...data.kb, [action.list]: (data.kb[action.list] as { id: string }[]).filter((x) => x.id !== action.id) };
      if (action.list === 'materials') {
        // Words the person took out of a material stay; only the pointer to the material goes.
        kb.bookmarks = kb.bookmarks.filter((b) => b.materialId !== action.id);
        kb.quotes = kb.quotes.map((q) => (q.materialId === action.id ? { ...q, materialId: null, part: null } : q));
        kb.notes = kb.notes.map((n) => (n.materialId === action.id ? { ...n, materialId: null } : n));
        kb.cards = kb.cards.map((c) => (c.materialId === action.id ? { ...c, materialId: null } : c));
      }
      if (action.list === 'notes') kb.cards = kb.cards.map((c) => (c.noteId === action.id ? { ...c, noteId: null } : c));
      return { ...data, kb };
    }
    case 'kb/position': {
      const materials = data.kb.materials.map((m) => {
        if (m.id !== action.id) return m;
        const position = Math.max(0, Math.min(action.position, Math.max(m.parts, 0)));
        // Opening a material that was only planned or set aside starts the reading; a finished one stays finished.
        const state = m.state === 'planned' || m.state === 'paused' ? 'reading' : m.state;
        return m.position === position && m.openedAt === today && m.state === state ? m : { ...m, position, openedAt: today, state };
      });
      return materials.every((m, i) => m === data.kb.materials[i]) ? data : { ...data, kb: { ...data.kb, materials } };
    }
    case 'kb/grade': {
      const card = data.kb.cards.find((c) => c.id === action.id);
      if (!card) return data;
      return { ...data, kb: { ...data.kb, cards: data.kb.cards.map((c) => (c.id === action.id ? gradeCard(c, action.grade, today) : c)), reviewed: { ...data.kb.reviewed, [today]: (data.kb.reviewed[today] ?? 0) + 1 } } };
    }
    case 'dev/github':
      return { ...data, dev: { ...data.dev, github: { ...data.dev.github, ...action.patch } } };
    case 'tools/save': {
      const items = data.tools[action.list] as { id: string }[];
      const exists = items.some((x) => x.id === action.item.id);
      return { ...data, tools: { ...data.tools, [action.list]: exists ? items.map((x) => (x.id === action.item.id ? action.item : x)) : [...items, action.item] } };
    }
    case 'tools/delete':
      return { ...data, tools: { ...data.tools, [action.list]: (data.tools[action.list] as { id: string }[]).filter((x) => x.id !== action.id) } };
    case 'dump/toTask':
      return { ...data, tools: { ...data.tools, dump: data.tools.dump.filter((n) => n.id !== action.id) }, tasks: [...data.tasks, action.task] };
    case 'review/save': {
      const exists = data.reviews.some((r) => r.id === action.review.id);
      return { ...data, reviews: exists ? data.reviews.map((r) => (r.id === action.review.id ? action.review : r)) : [...data.reviews, action.review] };
    }
    case 'review/delete':
      return { ...data, reviews: data.reviews.filter((r) => r.id !== action.id) };
    case 'goal/delete': {
      const goals = data.goals.filter((g) => g.id !== action.id);
      const tasks = data.tasks.filter((t) => t.goalId !== action.id);
      const unplaced = data.unplaced.filter((u) => u.goalId !== action.id);
      return replan({ ...data, goals, tasks, unplaced }, today);
    }
    case 'profile/save':
      return replan(
        { ...data, profile: action.profile, onboarded: true, goals: [...data.goals, ...(action.goals ?? [])], events: [...data.events, ...(action.events ?? [])] },
        today,
      );
    case 'event/save': {
      const exists = data.events.some((e) => e.id === action.event.id);
      const events = exists ? data.events.map((e) => (e.id === action.event.id ? action.event : e)) : [...data.events, action.event];
      return replan({ ...data, events }, today);
    }
    case 'events/add':
      return replan({ ...data, events: [...data.events, ...action.events.filter((e) => !data.events.some((x) => x.id === e.id))] }, today);
    case 'event/delete':
      return replan({ ...data, events: data.events.filter((e) => e.id !== action.id) }, today);
    case 'holidays/set':
      return replan({ ...data, holidays: action.holidays }, today);
    case 'plan/apply': {
      // Only what was shown and confirmed is applied; the rest of the year is left alone.
      const base = action.request ? applyRequest(data, action.request) : data;
      return applyProposal(base, action.proposal);
    }
    case 'month/set': {
      const monthPlans = { ...data.monthPlans, [String(action.month)]: action.items };
      if (action.items.length === 0) delete monthPlans[String(action.month)];
      return { ...data, monthPlans };
    }
    case 'task/add':
      return { ...data, tasks: [...data.tasks, action.task] };
    case 'tasks/add':
      return { ...data, tasks: [...data.tasks, ...action.tasks] };
    case 'series/delete':
      return {
        ...data,
        tasks: data.tasks.map((t) =>
          t.seriesId === action.seriesId && t.date >= action.from && t.deletedAt === null && t.status !== 'done' ? { ...t, deletedAt: action.at } : t,
        ),
      };
    case 'spirit/set':
      return { ...data, spirit: { ...data.spirit, ...action.patch } };
    case 'spirit/save': {
      const items = data.spirit[action.list] as { id: string }[];
      const exists = items.some((x) => x.id === action.item.id);
      // Only one Arabic text is kept: a new one takes the place of the old.
      const kept = action.list === 'texts' && action.item.kind === 'arabic' ? items.filter((x) => (x as ImportedText).kind !== 'arabic' || x.id === action.item.id) : items;
      const next = exists ? kept.map((x) => (x.id === action.item.id ? action.item : x)) : [...kept, action.item];
      return { ...data, spirit: { ...data.spirit, [action.list]: next } };
    }
    case 'spirit/delete':
      return { ...data, spirit: { ...data.spirit, [action.list]: (data.spirit[action.list] as { id: string }[]).filter((x) => x.id !== action.id) } };
    case 'karate/save': {
      const items = data.karate[action.list] as { id: string }[];
      const exists = items.some((x) => x.id === action.item.id);
      const next = exists ? items.map((x) => (x.id === action.item.id ? action.item : x)) : [...items, action.item];
      return { ...data, karate: { ...data.karate, [action.list]: next } };
    }
    case 'karate/delete':
      return { ...data, karate: { ...data.karate, [action.list]: (data.karate[action.list] as { id: string }[]).filter((x) => x.id !== action.id) } };
    case 'karate/favorite': {
      const has = data.karate.favorites.includes(action.key);
      return { ...data, karate: { ...data.karate, favorites: has ? data.karate.favorites.filter((k) => k !== action.key) : [...data.karate.favorites, action.key] } };
    }
    case 'karate/note': {
      const { [action.key]: _old, ...rest } = data.karate.notes;
      return { ...data, karate: { ...data.karate, notes: action.text.trim() ? { ...rest, [action.key]: action.text.trim() } : rest } };
    }
    case 'life/save': {
      const items = data.life[action.list] as { id: string }[];
      const exists = items.some((x) => x.id === action.item.id);
      const next = exists ? items.map((x) => (x.id === action.item.id ? action.item : x)) : [...items, action.item];
      return { ...data, life: { ...data.life, [action.list]: next } };
    }
    case 'life/delete': {
      if (action.list === 'habits') return { ...data, life: withoutHabit(data.life, action.id) };
      const kept = (data.life[action.list] as { id: string }[]).filter((x) => x.id !== action.id);
      return { ...data, life: { ...data.life, [action.list]: kept } };
    }
    case 'habit/toggle':
      return data.life.habits.some((h) => h.id === action.id) ? { ...data, life: { ...data.life, marks: toggleMark(data.life.marks, action.id, action.date) } } : data;
    case 'sleep/save':
      return { ...data, life: { ...data.life, sleep: [...data.life.sleep.filter((e) => e.date !== action.entry.date), action.entry].sort((a, b) => a.date.localeCompare(b.date)) } };
    case 'sleep/delete':
      return { ...data, life: { ...data.life, sleep: data.life.sleep.filter((e) => e.date !== action.date) } };
    case 'life/stats':
      return { ...data, life: { ...data.life, showStats: action.show } };
    case 'adm/save': {
      const items = data.admission[action.list] as { id: string }[];
      const exists = items.some((x) => x.id === action.item.id);
      const next = exists ? items.map((x) => (x.id === action.item.id ? action.item : x)) : [...items, action.item];
      return { ...data, admission: { ...data.admission, [action.list]: next } };
    }
    case 'adm/delete': {
      if (action.list === 'universities') return { ...data, admission: withoutUniversity(data.admission, action.id) };
      const kept = (data.admission[action.list] as { id: string }[]).filter((x) => x.id !== action.id);
      return { ...data, admission: { ...data.admission, [action.list]: kept } };
    }
    case 'adm/add': {
      const a = data.admission;
      const r = action.records;
      return {
        ...data,
        admission: {
          universities: [...a.universities, ...r.universities], programs: [...a.programs, ...r.programs], requirements: [...a.requirements, ...r.requirements],
          deadlines: [...a.deadlines, ...r.deadlines], scholarships: [...a.scholarships, ...r.scholarships], items: [...a.items, ...r.items], letters: [...a.letters, ...r.letters],
        },
      };
    }
    case 'study/save': {
      const items = data.study[action.list] as { id: string }[];
      const exists = items.some((x) => x.id === action.item.id);
      const next = exists ? items.map((x) => (x.id === action.item.id ? action.item : x)) : [...items, action.item];
      return { ...data, study: { ...data.study, [action.list]: next } };
    }
    case 'study/delete': {
      if (action.list === 'subjects') return { ...data, study: withoutSubject(data.study, action.id), goals: data.goals.map((g) => (g.section === action.id ? { ...g, section: null } : g)) };
      if (action.list === 'topics') return { ...data, study: withoutTopic(data.study, action.id) };
      const kept = (data.study[action.list] as { id: string }[]).filter((x) => x.id !== action.id);
      return { ...data, study: { ...data.study, [action.list]: kept } };
    }
    case 'study/catalog':
      return { ...data, study: { ...data.study, catalog: action.catalog } };
    case 'study/replace': {
      // A plan stays a goal; it only loses the link to a subject that is no longer there.
      const built = /^(sat|ielts)-/;
      const known = new Set(action.study.subjects.map((s) => s.id));
      return { ...data, study: action.study, goals: data.goals.map((g) => (g.section && !built.test(g.section) && !known.has(g.section) ? { ...g, section: null } : g)) };
    }
    case 'study/plan-reviews':
      return { ...data, tasks: withReviewTasks(data.tasks, action.tasks, today) };
    case 'study/review': {
      const study = { ...data.study };
      if (action.list === 'cards') study.cards = study.cards.map((c) => (c.id === action.id ? reviewed(c, action.remembered, today) : c));
      else study.mistakes = study.mistakes.map((m) => (m.id === action.id ? reviewed(m, action.remembered, today) : m));
      return { ...data, study };
    }
    case 'task/update': {
      const tasks = data.tasks.map((t) => {
        if (t.id !== action.id) return t;
        // An edited generated task is locked so the generator keeps the person's version.
        const rescheduled = action.patch.date !== undefined && action.patch.date !== t.date && t.status === 'planned' && !t.inbox;
        return { ...t, ...action.patch, status: rescheduled ? 'moved' : t.status, locked: t.origin === 'auto' ? true : t.locked };
      });
      return { ...data, tasks };
    }
    case 'task/status':
    case 'tasks/status': {
      const ids = new Set(action.type === 'task/status' ? [action.id] : action.ids);
      const tasks = data.tasks.map((t) => {
        if (!ids.has(t.id)) return t;
        return {
          ...t,
          status: action.status,
          doneMinutes: action.status === 'done' ? (t.doneMinutes ?? t.minutes) : null,
          locked: t.origin === 'auto' && action.status === 'skipped' ? true : t.locked,
        };
      });
      return { ...data, tasks };
    }
    case 'task/delete':
      return { ...data, tasks: data.tasks.map((t) => (t.id === action.id && t.origin === 'manual' ? { ...t, deletedAt: action.at } : t)) };
    case 'tasks/restore':
      return { ...data, tasks: data.tasks.map((t) => (action.ids.includes(t.id) ? { ...t, deletedAt: null } : t)) };
    case 'tasks/purge':
      return { ...data, tasks: data.tasks.filter((t) => !(action.ids.includes(t.id) && t.deletedAt !== null)) };
    case 'tasks/archive':
      return { ...data, tasks: data.tasks.map((t) => (action.ids.includes(t.id) && (t.status === 'done' || t.status === 'skipped') ? { ...t, archived: action.archived } : t)) };
    case 'tasks/move': {
      const tasks = data.tasks.map((t): Task => {
        if (!action.ids.includes(t.id)) return t;
        const status = t.status === 'planned' && !t.inbox && t.date !== action.date ? 'moved' : t.status;
        return { ...t, date: action.date, inbox: false, status, locked: t.origin === 'auto' ? true : t.locked };
      });
      return { ...data, tasks };
    }
    case 'event/move': {
      const event = data.events.find((e) => e.id === action.id);
      if (!event) return data;
      const end = toMinutes(action.start) + toMinutes(event.end) - toMinutes(event.start);
      if (end > 1440) return data;
      const moved = { ...event, start: action.start, end: fromMinutes(end), updatedAt: action.at };
      const events = event.repeat
        ? [
            ...data.events.map((e) => (e.id === event.id && e.repeat ? { ...e, repeat: { ...e.repeat, skip: [...e.repeat.skip, action.date] } } : e)),
            { ...moved, id: action.newId, date: action.toDate ?? action.date, repeat: null, createdAt: action.at },
          ]
        : data.events.map((e) => (e.id === event.id ? { ...moved, date: action.toDate ?? e.date } : e));
      return replan({ ...data, events }, today);
    }
    case 'template/save': {
      const exists = data.templates.some((x) => x.id === action.template.id);
      return { ...data, templates: exists ? data.templates.map((x) => (x.id === action.template.id ? action.template : x)) : [...data.templates, action.template] };
    }
    case 'template/delete':
      return { ...data, templates: data.templates.filter((x) => x.id !== action.id) };
    case 'template/apply': {
      const template = data.templates.find((x) => x.id === action.id);
      if (!template) return data;
      const holiday = isHoliday(data.holidays, action.date);
      const onDay = data.events.filter((e) => occursOn(e, action.date, holiday));
      const added = template.items
        .filter((item) => !onDay.some((e) => e.title === item.title && e.start === item.start && e.end === item.end))
        .map((item, index): ScheduleEvent => ({ ...item, id: action.ids[index] ?? `${action.id}-${action.date}-${index}`, date: action.date, repeat: null, remindMinutes: null, createdAt: action.at, updatedAt: action.at }));
      return replan({ ...data, events: [...data.events, ...added] }, today);
    }
    case 'settings/update': {
      const settings = { ...data.settings, ...action.patch };
      const next = { ...data, settings };
      const affectsPlan = ['dailyLimitMinutes', 'weeklyLimitMinutes', 'restWeekdays', 'reserveMinutes'].some((key) => key in action.patch);
      return affectsPlan ? replan(next, today) : next;
    }
    case 'data/replace':
      // A configuration file may carry goals without a schedule: plan them. Existing history is kept as is.
      return replan(action.data, today);
    case 'data/merge':
      return action.data;
    case 'history/restore':
      return restoreStep(data, action.data);
    case 'vault/apply': {
      const texts = swapTexts(protectedOf(data), action.pairs);
      return { ...data, vault: action.vault, tools: { ...data.tools, diary: texts.diary, capsules: texts.capsules }, life: { ...data.life, journal: texts.journal, notes: texts.notes } };
    }
    case 'data/erase':
      return emptyData();
  }
}
