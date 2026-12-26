import type { AiMode, AiPart } from './types';

/**
 * The small, always-loaded part of the assistant: names, limits and the key combination. Everything that
 * reads the person's data or talks about it lives in `ai.ts`, which is loaded only when the assistant is opened.
 */

export const AI_MODES: readonly AiMode[] = ['planner', 'teacher', 'analyst', 'coder', 'admission', 'calm'];
/** What may be shown to a model. The last two are private records and go to an outside service only with a separate consent. */
export const AI_PARTS: readonly AiPart[] = ['schedule', 'tasks', 'goals', 'study', 'admission', 'projects', 'knowledge', 'reviews', 'wellbeing', 'notes'];
export const SENSITIVE_PARTS: readonly AiPart[] = ['wellbeing', 'notes'];
export const DEFAULT_PARTS: readonly AiPart[] = ['schedule', 'tasks', 'goals'];
export const MODE_PARTS: Record<AiMode, readonly AiPart[]> = {
  planner: ['schedule', 'tasks', 'goals'],
  teacher: ['study', 'knowledge'],
  analyst: ['goals', 'tasks', 'reviews'],
  coder: ['projects'],
  admission: ['admission', 'study'],
  calm: ['schedule'],
};
export const AI_LIMITS = { chats: 30, messages: 120, message: 24_000, context: 14_000, document: 12_000, history: 24_000, title: 80 } as const;

/**
 * A key combination as text, e.g. "Ctrl+Shift+K". The physical key is used, so the combination works the same
 * in the Russian and the English keyboard layout. Only combinations with Ctrl, Alt or Meta are taken, so typing is never hijacked.
 */
export function hotkeyOf(event: { code: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean }): string | null {
  const key = /^Key[A-Z]$/.test(event.code) ? event.code.slice(3) : /^Digit\d$/.test(event.code) ? event.code.slice(5) : /^F([1-9]|1[0-2])$/.test(event.code) ? event.code : '';
  if (!key || (!event.ctrlKey && !event.altKey && !event.metaKey)) return null;
  return [event.ctrlKey ? 'Ctrl' : '', event.metaKey ? 'Meta' : '', event.altKey ? 'Alt' : '', event.shiftKey ? 'Shift' : '', key].filter(Boolean).join('+');
}
export const isHotkey = (v: unknown): v is string => typeof v === 'string' && /^(Ctrl\+)?(Meta\+)?(Alt\+)?(Shift\+)?([A-Z0-9]|F[1-9]|F1[0-2])$/.test(v) && /Ctrl|Meta|Alt/.test(v);
export const DEFAULT_HOTKEY = 'Alt+I';
