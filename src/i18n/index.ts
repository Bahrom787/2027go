import { toLocalDate } from '../domain/dates';
import type { ISODate, Locale } from '../domain/types';
import { ru } from './ru';
import type { ruMore } from './ru.more';

export type PluralForms = { one: string; other: string; few?: string; many?: string };
type Texts = typeof ru & typeof ruMore;
export type Key = keyof Texts;
export type Dictionary = { [K in Key]: Texts[K] extends string ? string : PluralForms };
type Params = Record<string, string | number>;
type Loose = Record<string, string | PluralForms>;

// Russian texts of the start screen are part of the app's main file; texts of the other sections arrive with the
// first of those sections (ru.more.ts). English is one separate file, loaded when it is first needed.
const ruAll: Loose = { ...ru };
const dictionaries: Partial<Record<Locale, Loose>> = { ru: ruAll };

/** Adds texts that arrive with a section loaded on demand. */
export function addTexts(part: Loose): void {
  Object.assign(ruAll, part);
}

/** Makes the texts of a language ready. Resolves at once for a language that is already loaded. */
export async function loadLocale(locale: Locale): Promise<void> {
  if (dictionaries[locale]) return;
  if (locale === 'en') dictionaries.en = (await import('./en')).en as Loose;
}
const pluralRules: Record<Locale, Intl.PluralRules> = {
  ru: new Intl.PluralRules('ru'),
  en: new Intl.PluralRules('en'),
};

export interface I18n {
  locale: Locale;
  /** Translates a key. Plural keys choose their form by the `n` parameter. */
  t: (key: Key, params?: Params) => string;
  /** "1 ч 30 мин" / "1 h 30 min". */
  duration: (minutes: number) => string;
  date: (date: ISODate, options: Intl.DateTimeFormatOptions) => string;
  /** Short weekday names, Monday first. */
  weekdaysShort: string[];
  /** Month names in the nominative case, January first. */
  months: string[];
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function createI18n(locale: Locale): I18n {
  // Until `loadLocale` has finished the texts are shown in Russian; the store waits for it before switching.
  const dict: Loose = dictionaries[locale] ?? ruAll;
  const t = (key: Key, params: Params = {}) => {
    const entry: string | PluralForms | undefined = dict[key];
    if (entry === undefined) {
      // A text of a section that has not arrived: a mistake in the split of the texts. Every scenario fails on it.
      console.error(`Missing text: ${key}`);
      return key;
    }
    let text: string;
    if (typeof entry === 'string') text = entry;
    else {
      const form = pluralRules[locale].select(Number(params.n ?? 0)) as keyof PluralForms;
      text = entry[form] ?? entry.other;
    }
    return text.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? ''));
  };
  const duration = (minutes: number) => {
    const total = Math.max(0, Math.round(minutes));
    const h = Math.floor(total / 60);
    const m = total % 60;
    if (h === 0) return `${m} ${t('dur.min')}`;
    if (m === 0) return `${h} ${t('dur.h')}`;
    return `${h} ${t('dur.h')} ${m} ${t('dur.min')}`;
  };
  const date = (iso: ISODate, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, options).format(toLocalDate(iso));
  // 4 January 2027 is a Monday.
  const weekdaysShort = Array.from({ length: 7 }, (_, i) =>
    capitalize(date(`2027-01-0${4 + i}`, { weekday: 'short' })),
  );
  const months = Array.from({ length: 12 }, (_, i) =>
    capitalize(new Intl.DateTimeFormat(locale, { month: 'long' }).format(new Date(2027, i, 15))),
  );
  return { locale, t, duration, date, weekdaysShort, months };
}
