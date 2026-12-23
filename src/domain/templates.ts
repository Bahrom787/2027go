import type { GoalCategory, Slot, Weekday } from './types';

/**
 * Universal starting points offered during onboarding. They hold no personal values:
 * the person picks what applies and edits everything afterwards.
 */
export interface GoalTemplate {
  id: 'english' | 'math' | 'physics' | 'coding' | 'reading' | 'reflection';
  category: GoalCategory;
  weekdays: Weekday[];
  minutes: number;
  slot: Slot;
  hue: number;
}

export const GOAL_TEMPLATES: readonly GoalTemplate[] = [
  { id: 'english', category: 'education', weekdays: [1], minutes: 45, slot: 'evening', hue: 268 },
  { id: 'math', category: 'education', weekdays: [3], minutes: 45, slot: 'evening', hue: 215 },
  { id: 'physics', category: 'education', weekdays: [5], minutes: 45, slot: 'day', hue: 170 },
  { id: 'coding', category: 'programming', weekdays: [5], minutes: 90, slot: 'day', hue: 130 },
  { id: 'reading', category: 'personal', weekdays: [6], minutes: 30, slot: 'evening', hue: 40 },
  { id: 'reflection', category: 'spiritual', weekdays: [5], minutes: 15, slot: 'morning', hue: 320 },
];

export const GOAL_CATEGORIES: readonly GoalCategory[] = [
  'education', 'university', 'programming', 'sport', 'spiritual', 'health', 'personal',
];
