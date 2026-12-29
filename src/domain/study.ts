import { addDays } from './dates';
import type { CatalogSubject, ISODate, Mistake, Repeating, Study, StudyCard, Topic } from './types';

/** Built-in sections. School subjects are added by the person and use their own ids. */
export const SAT_SECTIONS = ['sat-math', 'sat-rw'] as const;
export const IELTS_SECTIONS = ['ielts-listening', 'ielts-reading', 'ielts-writing', 'ielts-speaking', 'ielts-vocabulary', 'ielts-grammar'] as const;
export const IELTS_MODULES = ['listening', 'reading', 'writing', 'speaking'] as const;

/**
 * Catalogues taken from the exam's owner, with where and when they were checked.
 * Nothing here is invented: a catalogue that cannot be checked is left for the person to fill in.
 */
const CHECKED = '2026-12-25';

/** Facts about the exams taken from the official descriptions, each with its source and the day it was checked. */
export const OFFICIAL = {
  /** Section scores 200–800, total 400–1600. */
  satScores: { source: 'https://satsuite.collegeboard.org/media/pdf/understanding-sat-scores.pdf', checked: CHECKED, min: 200, max: 800 },
  /** The overall band is the mean of the four modules rounded to the nearest half band. */
  ieltsBand: { source: 'https://ielts.org/for-test-takers/how-ielts-is-scored', checked: CHECKED },
} as const;

export interface CatalogGroup {
  /** Name of the part as the source gives it, or a plain heading for a list the source gives without one. */
  title: string;
  items: readonly string[];
}

export interface Catalog {
  sources: readonly string[];
  checked: ISODate;
  groups: readonly CatalogGroup[];
}

const SAT_SOURCE = 'https://satsuite.collegeboard.org/higher-ed-professionals/test-validity/content-domains';
const IELTS_FORMAT = 'https://ielts.org/organisations/ielts-for-organisations/test-types/ielts-academic-test';
const IELTS_SCORING = 'https://ielts.org/for-test-takers/how-ielts-is-scored';
const IELTS_CRITERIA = ['Coherence and cohesion', 'Lexical resource', 'Grammatical range and accuracy'] as const;

/**
 * Ready lists of topics. SAT: content domains and the skills tested in each, as College Board names them.
 * IELTS Academic: question types, tasks, parts and assessment criteria, as IELTS names them.
 * Vocabulary and grammar have no official list, so there is none here: the person adds their own topics.
 */
export const CATALOGS: Partial<Record<string, Catalog>> = {
  'sat-rw': {
    sources: [SAT_SOURCE], checked: CHECKED,
    groups: [
      { title: 'Information and Ideas', items: ['Central Ideas and Details', 'Command of Evidence (Textual, Quantitative)', 'Inferences'] },
      { title: 'Craft and Structure', items: ['Words in Context', 'Text Structure and Purpose', 'Cross-Text Connections'] },
      { title: 'Expression of Ideas', items: ['Rhetorical Synthesis', 'Transitions'] },
      { title: 'Standard English Conventions', items: ['Boundaries', 'Form, Structure, and Sense'] },
    ],
  },
  'sat-math': {
    sources: [SAT_SOURCE], checked: CHECKED,
    groups: [
      { title: 'Algebra', items: ['Linear equations in one variable', 'Linear equations in two variables', 'Linear functions', 'Systems of two linear equations in two variables', 'Linear inequalities in one or two variables'] },
      { title: 'Advanced Math', items: ['Equivalent expressions', 'Nonlinear equations in one variable and systems of equations in two variables', 'Nonlinear functions'] },
      {
        title: 'Problem-Solving and Data Analysis',
        items: [
          'Ratios, rates, proportional relationships, and units', 'Percentages', 'One-variable data: Distributions and measures of center and spread', 'Two-variable data: Models and scatterplots',
          'Probability and conditional probability', 'Inference from sample statistics and margin of error', 'Evaluating statistical claims: Observational studies and experiments',
        ],
      },
      { title: 'Geometry and Trigonometry', items: ['Area and volume', 'Lines, angles, and triangles', 'Right triangles and trigonometry', 'Circles'] },
    ],
  },
  'ielts-listening': {
    sources: [IELTS_FORMAT], checked: CHECKED,
    groups: [{ title: 'Question types', items: ['Multiple choice', 'Matching', 'Plan/map/diagram labelling', 'Form/note/table/flow chart completion', 'Sentence completion', 'Short-answer questions'] }],
  },
  'ielts-reading': {
    sources: [IELTS_FORMAT], checked: CHECKED,
    groups: [
      {
        title: 'Question types',
        items: [
          'Multiple choice', 'Identifying information (True/False/Not given)', "Identifying writer's views/claims (Yes/No/Not given)", 'Matching information', 'Matching headings', 'Matching features',
          'Matching sentence endings', 'Sentence completion', 'Summary/note/table/flow chart completion', 'Diagram label completion', 'Short-answer questions',
        ],
      },
    ],
  },
  'ielts-writing': {
    sources: [IELTS_FORMAT], checked: CHECKED,
    groups: [
      { title: 'Tasks', items: ['Task 1: describing visual information', 'Task 2: discussing a point of view, argument or problem'] },
      { title: 'Assessment criteria', items: ['Task achievement (Task 1) and Task response (Task 2)', ...IELTS_CRITERIA] },
    ],
  },
  'ielts-speaking': {
    sources: [IELTS_FORMAT, IELTS_SCORING], checked: CHECKED,
    groups: [
      { title: 'Test parts', items: ['Part 1: Introduction and interview', 'Part 2: Long turn', 'Part 3: Discussion'] },
      { title: 'Assessment criteria', items: ['Fluency and coherence', 'Lexical resource', 'Grammatical range and accuracy', 'Pronunciation'] },
    ],
  },
};

/** School subjects offered until the person makes the list their own. Topics are the ones the owner listed. */
export const SCHOOL_DEFAULTS: readonly { id: string; topics: { ru: string[]; en: string[] } }[] = [
  { id: 'school', topics: { ru: [], en: [] } },
  {
    id: 'math',
    topics: {
      ru: ['Алгебра', 'Уравнения', 'Неравенства', 'Системы уравнений', 'Функции', 'Геометрия', 'Тригонометрия', 'Вероятность', 'Статистика'],
      en: ['Algebra', 'Equations', 'Inequalities', 'Systems of equations', 'Functions', 'Geometry', 'Trigonometry', 'Probability', 'Statistics'],
    },
  },
  { id: 'physics', topics: { ru: ['Механика', 'Термодинамика', 'Электричество', 'Оптика'], en: ['Mechanics', 'Thermodynamics', 'Electricity', 'Optics'] } },
  { id: 'chinese', topics: { ru: [], en: [] } },
  { id: 'cs', topics: { ru: [], en: [] } },
  { id: 'csca', topics: { ru: [], en: [] } },
];

/** Days until the next review after each successful one. */
export const LADDER = [1, 2, 4, 7, 14, 30] as const;

/**
 * Spaced repetition without penalties: remembering moves the item one step up the ladder,
 * not remembering simply brings it back tomorrow. An item that was not reviewed on its day just waits.
 */
export function reviewed<T extends Repeating>(item: T, remembered: boolean, today: ISODate): T {
  if (!remembered) return { ...item, box: 0, due: addDays(today, 1) };
  const step = Math.min(item.box, LADDER.length - 1);
  return { ...item, box: Math.min(item.box + 1, LADDER.length - 1), due: addDays(today, LADDER[step]!) };
}

export function dueToday(study: Study, today: ISODate): { cards: StudyCard[]; mistakes: Mistake[] } {
  return {
    cards: study.cards.filter((c) => c.due <= today),
    mistakes: study.mistakes.filter((m) => !m.resolved && m.due <= today),
  };
}

/**
 * Overall IELTS band from the four module scores: their mean, rounded to the nearest half band,
 * where a mean ending in .25 goes up to the half band and one ending in .75 up to the whole band.
 */
export function ieltsOverall(scores: Record<string, number>): number | null {
  const values = IELTS_MODULES.map((m) => scores[m]);
  if (values.some((v) => typeof v !== 'number' || Number.isNaN(v))) return null;
  const mean = (values as number[]).reduce((a, b) => a + b, 0) / 4;
  return Math.floor(mean * 2 + 0.5) / 2;
}

export function satTotal(scores: Record<string, number>): number | null {
  return typeof scores.math === 'number' && typeof scores.rw === 'number' ? scores.math + scores.rw : null;
}

/** How practice results are read when looking for weak topics. */
export const WEAK = { days: 30, minAnswers: 10, belowPercent: 70 } as const;

export interface WeakTopic {
  topic: Topic;
  /** Mistakes on this topic that are not worked through yet. */
  open: number;
  /** Answers given in practice on this topic within the window, and how many of them were right. */
  answered: number;
  correct: number;
  /** Share of right answers; null when there are too few answers to judge by. */
  percent: number | null;
}

/**
 * Topics that need attention, the most pressing first. A topic is weak when it has mistakes that are not
 * worked through, or when practice of the last `WEAK.days` days gave at least `WEAK.minAnswers` answers
 * and fewer than `WEAK.belowPercent` percent of them were right. With nothing logged there is nothing to rank.
 */
export function weakTopics(study: Study, section: string | undefined, today: ISODate): WeakTopic[] {
  const open = new Map<string, number>();
  for (const m of study.mistakes) if (!m.resolved && m.topicId) open.set(m.topicId, (open.get(m.topicId) ?? 0) + 1);
  const since = addDays(today, -WEAK.days);
  const answers = new Map<string, { answered: number; correct: number }>();
  for (const p of study.practice) {
    if (!p.topicId || p.total === null || p.correct === null || p.date < since || p.date > today) continue;
    const sum = answers.get(p.topicId) ?? { answered: 0, correct: 0 };
    answers.set(p.topicId, { answered: sum.answered + p.total, correct: sum.correct + p.correct });
  }
  return study.topics
    .filter((topic) => !section || topic.section === section)
    .map((topic): WeakTopic => {
      const { answered, correct } = answers.get(topic.id) ?? { answered: 0, correct: 0 };
      return { topic, open: open.get(topic.id) ?? 0, answered, correct, percent: answered >= WEAK.minAnswers ? Math.round((correct / answered) * 100) : null };
    })
    .filter((w) => w.open > 0 || (w.percent !== null && w.percent < WEAK.belowPercent))
    .sort((a, b) => b.open - a.open || (a.percent ?? 100) - (b.percent ?? 100) || a.topic.title.localeCompare(b.topic.title));
}

export function sectionStats(study: Study, section: string, today: ISODate) {
  const topics = study.topics.filter((t) => t.section === section);
  return {
    topics: topics.length,
    mastered: topics.filter((t) => t.status === 'mastered').length,
    openMistakes: study.mistakes.filter((m) => m.section === section && !m.resolved).length,
    cards: study.cards.filter((c) => c.section === section).length,
    due: study.cards.filter((c) => c.section === section && c.due <= today).length + study.mistakes.filter((m) => m.section === section && !m.resolved && m.due <= today).length,
  };
}

/** Removes a school subject together with everything logged under it. */
export function withoutSubject(study: Study, id: string): Study {
  return {
    subjects: study.subjects.filter((s) => s.id !== id),
    topics: study.topics.filter((t) => t.section !== id),
    mistakes: study.mistakes.filter((m) => m.section !== id),
    cards: study.cards.filter((c) => c.section !== id),
    results: study.results.filter((r) => r.exam !== id),
    essays: study.essays,
    materials: study.materials.filter((m) => m.section !== id),
    practice: study.practice.filter((p) => p.section !== id),
    exams: study.exams,
    catalog: study.catalog,
  };
}

/** Removes a topic with its subtopics. Mistakes and assignments stay and simply lose the link. */
export function withoutTopic(study: Study, id: string): Study {
  const gone = new Set([id, ...study.topics.filter((t) => t.parent === id).map((t) => t.id)]);
  const unlink = <T extends { topicId: string | null }>(x: T): T => (x.topicId && gone.has(x.topicId) ? { ...x, topicId: null } : x);
  return { ...study, topics: study.topics.filter((t) => !gone.has(t.id)), mistakes: study.mistakes.map(unlink), practice: study.practice.map(unlink) };
}

/** Topics of a section in reading order: each top-level topic followed by its subtopics. */
export function topicTree(study: Study, section: string): Topic[] {
  const all = study.topics.filter((t) => t.section === section);
  return all.filter((t) => !t.parent || !all.some((x) => x.id === t.parent)).flatMap((t) => [t, ...all.filter((x) => x.parent === t.id)]);
}

/** The lists of records kept by the study centre. */
export const STUDY_LISTS = ['subjects', 'topics', 'mistakes', 'cards', 'results', 'essays', 'materials', 'practice', 'exams'] as const;
export type StudyList = (typeof STUDY_LISTS)[number];

/** Adds the records of an imported file that are not here yet. Records that are here stay as they are. */
export function mergeStudy(current: Study, incoming: Study): Study {
  const add = <T extends { id: string }>(mine: T[], theirs: T[]) => [...mine, ...theirs.filter((x) => !mine.some((m) => m.id === x.id))];
  return {
    subjects: add(current.subjects, incoming.subjects),
    topics: add(current.topics, incoming.topics),
    mistakes: add(current.mistakes, incoming.mistakes),
    cards: add(current.cards, incoming.cards),
    results: add(current.results, incoming.results),
    essays: add(current.essays, incoming.essays),
    materials: add(current.materials, incoming.materials),
    practice: add(current.practice, incoming.practice),
    exams: add(current.exams, incoming.exams),
    catalog: current.catalog ?? incoming.catalog,
  };
}

export const studyCount = (study: Study) => STUDY_LISTS.reduce((sum, key) => sum + study[key].length, 0);


/** The list of school subjects to pick from: the person's own once they have edited it, the built-in one until then. */
export function schoolCatalog(study: Study, locale: 'ru' | 'en', name: (id: string) => string): CatalogSubject[] {
  return study.catalog ?? SCHOOL_DEFAULTS.map((s) => ({ id: s.id, title: name(s.id), topics: [...s.topics[locale]] }));
}
