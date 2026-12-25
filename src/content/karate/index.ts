import type { ArticleBody, KarateIndex, Term, TimelineEvent } from '../../domain/karate';
import index from './index.json';

/** Titles and summaries of every article: small enough to load with the section. Texts load on demand. */
export const KARATE_INDEX = index as unknown as KarateIndex;

type Bodies = Record<string, ArticleBody>;
const sections: Record<string, () => Promise<{ default: unknown }>> = {
  history: () => import('./history.json'),
  shotokan: () => import('./shotokan.json'),
  kyokushinkai: () => import('./kyokushinkai.json'),
  masters: () => import('./masters.json'),
  kata: () => import('./kata.json'),
  philosophy: () => import('./philosophy.json'),
  belts: () => import('./belts.json'),
  rules: () => import('./rules.json'),
  organizations: () => import('./organizations.json'),
  comparison: () => import('./comparison.json'),
  uzbekistan: () => import('./uzbekistan.json'),
  library: () => import('./library.json'),
};
export const KARATE_SECTIONS = Object.keys(sections);

const cache = new Map<string, Promise<Bodies>>();
/** Texts of one section. They are files of the app itself: nothing is fetched from outside. */
export function loadSection(section: string): Promise<Bodies> {
  const known = cache.get(section);
  if (known) return known;
  const loader = sections[section];
  const loading = loader ? loader().then((m) => m.default as Bodies) : Promise.resolve({});
  cache.set(section, loading);
  return loading;
}

let terms: Promise<Term[]> | null = null;
export const loadTerms = () => (terms ??= import('./terms.json').then((m) => m.default as unknown as Term[]));
let timeline: Promise<TimelineEvent[]> | null = null;
export const loadTimeline = () => (timeline ??= import('./timeline.json').then((m) => m.default as unknown as TimelineEvent[]));
