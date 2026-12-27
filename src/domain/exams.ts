import { addDays } from './dates';
import type { Exam, ISODate } from './types';

/** Exams on a day, earliest first (an exam without a time comes first). */
export function examsOn(exams: readonly Exam[], date: ISODate): Exam[] {
  return exams.filter((e) => e.date === date).sort((a, b) => (a.time ?? '').localeCompare(b.time ?? ''));
}

/** Exams from `from` to `to` inclusive, in date order. */
export function examsBetween(exams: readonly Exam[], from: ISODate, to: ISODate): Exam[] {
  return exams.filter((e) => e.date >= from && e.date <= to).sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''));
}

/** Exams of the next `days` days, today included. */
export const upcomingExams = (exams: readonly Exam[], today: ISODate, days: number) => examsBetween(exams, today, addDays(today, days - 1));

/** The name of the kind of exam for a short label. */
export const examKindName = (exam: Exam) => (exam.kind === 'sat' ? 'SAT' : exam.kind === 'ielts' ? 'IELTS' : '');
