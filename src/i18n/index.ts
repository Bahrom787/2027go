import { toLocalDate } from '../domain/dates';
import type { ISODate, Locale } from '../domain/types';
import { en } from './en';
import { ru } from './ru';

export type PluralForms = { one: string; other: string; few?: string; many?: string };
export type Key = keyof typeof ru;
export type Dictionary = { [K in Key]: (typeof ru)[K] extends string ? string : PluralForms };
type Params = Record<string, string | number>;

const dictionaries: Record<Locale, Dictionary> = { ru, en };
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
  const dict = dictionaries[locale];
  const t = (key: Key, params: Params = {}) => {
    const entry: string | PluralForms = dict[key];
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
