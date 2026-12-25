import { addDays } from './dates';
import type { ISODate, Mistake, Repeating, Study, StudyCard, Topic } from './types';

/** Built-in sections. School subjects are added by the person and use their own ids. */
export const SAT_SECTIONS = ['sat-math', 'sat-rw'] as const;
export const IELTS_SECTIONS = ['ielts-listening', 'ielts-reading', 'ielts-writing', 'ielts-speaking', 'ielts-vocabulary', 'ielts-grammar'] as const;
export const IELTS_MODULES = ['listening', 'reading', 'writing', 'speaking'] as const;

/**
 * Catalogues taken from the exam's owner, with where and when they were checked.
 * Nothing here is invented: a catalogue that cannot be checked is left for the person to fill in.
 */
export const OFFICIAL = {
  satDomains: {
    source: 'https://satsuite.collegeboard.org/higher-ed-professionals/test-validity/content-domains',
    checked: '2026-12-25',
    'sat-math': ['Algebra', 'Advanced Math', 'Problem-Solving and Data Analysis', 'Geometry and Trigonometry'],
    'sat-rw': ['Information and Ideas', 'Craft and Structure', 'Expression of Ideas', 'Standard English Conventions'],
  },
  /** Section scores 200–800, total 400–1600. */
  satScores: { source: 'https://satsuite.collegeboard.org/media/pdf/understanding-sat-scores.pdf', checked: '2026-12-25', min: 200, max: 800 },
  /** The overall band is the mean of the four modules rounded to the nearest half band. */
  ieltsBand: { source: 'https://ielts.org/for-test-takers/how-ielts-is-scored', checked: '2026-12-25' },
} as const;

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

export interface WeakTopic {
  topic: Topic;
  /** Mistakes on this topic that are not worked through yet. */
  open: number;
}

/** Topics with unresolved mistakes, most of them first. With no mistakes logged there is nothing to rank. */
export function weakTopics(study: Study, section?: string): WeakTopic[] {
  const counts = new Map<string, number>();
  for (const m of study.mistakes) if (!m.resolved && m.topicId) counts.set(m.topicId, (counts.get(m.topicId) ?? 0) + 1);
  return study.topics
    .filter((topic) => (!section || topic.section === section) && counts.has(topic.id))
    .map((topic) => ({ topic, open: counts.get(topic.id)! }))
    .sort((a, b) => b.open - a.open || a.topic.title.localeCompare(b.topic.title));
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
  };
}
