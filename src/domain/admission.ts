import { diffDays } from './dates';
import type { Admission, AdmissionDeadline, AdmissionItem, DocKind, ISODate, Program, ProgramField, Sourced, University } from './types';

export const ADMISSION_LISTS = ['universities', 'programs', 'requirements', 'deadlines', 'scholarships', 'items', 'letters'] as const;
export type AdmissionList = (typeof ADMISSION_LISTS)[number];

export const PROGRAM_FIELDS: readonly ProgramField[] = ['cs', 'ai', 'se', 'ce', 'robotics', 'eng', 'other'];
export const DOC_KINDS: readonly DocKind[] = ['passport', 'diploma', 'translation', 'certificate', 'letter', 'recommendation', 'portfolio', 'application', 'other'];

/** A source read longer ago than this is worth reading again: admission rules change between cycles. */
export const STALE_DAYS = 90;
export const isStale = (record: Pick<Sourced, 'checked'>, today: ISODate) => record.checked !== null && diffDays(record.checked, today) > STALE_DAYS;

/** A fact can be called confirmed only when it names its source, the day it was read and the year it is about. */
export const canConfirm = (record: Sourced) => /^https?:\/\//.test(record.source) && record.checked !== null && record.year !== null;

/** Removes a university together with everything kept for it. */
export function withoutUniversity(admission: Admission, id: string): Admission {
  const keep = <T extends { universityId: string }>(list: T[]) => list.filter((x) => x.universityId !== id);
  return {
    universities: admission.universities.filter((u) => u.id !== id),
    programs: keep(admission.programs),
    requirements: keep(admission.requirements),
    deadlines: keep(admission.deadlines),
    scholarships: keep(admission.scholarships),
    items: keep(admission.items),
    letters: keep(admission.letters),
  };
}

export interface AdmissionProgress {
  done: number;
  total: number;
  documents: { done: number; total: number };
  steps: { done: number; total: number };
}

const isDone = (item: AdmissionItem) => item.state === 'ready' || item.state === 'sent';

/**
 * How far the application to one university has come: prepared documents and finished steps out of all listed.
 * It counts what the person has done and says nothing about the chance of being admitted.
 */
export function progressOf(admission: Admission, universityId: string): AdmissionProgress {
  const items = admission.items.filter((x) => x.universityId === universityId);
  const part = (group: AdmissionItem['group']) => {
    const of = items.filter((x) => x.group === group);
    return { done: of.filter(isDone).length, total: of.length };
  };
  const documents = part('document');
  const steps = part('step');
  return { done: documents.done + steps.done, total: documents.total + steps.total, documents, steps };
}

/** Deadlines that have not passed, the nearest first. */
export function upcomingAdmission(admission: Admission, today: ISODate): { deadline: AdmissionDeadline; university: University; days: number }[] {
  return admission.deadlines
    .filter((d) => d.date >= today)
    .map((deadline) => ({ deadline, university: admission.universities.find((u) => u.id === deadline.universityId), days: diffDays(today, deadline.date) }))
    .filter((x): x is { deadline: AdmissionDeadline; university: University; days: number } => x.university !== undefined)
    .sort((a, b) => a.deadline.date.localeCompare(b.deadline.date) || a.deadline.title.localeCompare(b.deadline.title));
}

/** Rows of the comparison table, in the order they are shown. */
export const COMPARE_ROWS = ['university', 'unit', 'field', 'language', 'years', 'tuition', 'hsk', 'english', 'csca', 'sat', 'deadline', 'note', 'status'] as const;
export type CompareRow = (typeof COMPARE_ROWS)[number];
export const COMPARE_MAX = 4;

export function programsOf(admission: Admission, field: ProgramField | 'all'): Program[] {
  return admission.programs.filter((p) => field === 'all' || p.field === field);
}

/** Id of the task that reminds of a deadline, so one deadline makes one task. */
export const deadlineTaskId = (deadlineId: string) => `adm:${deadlineId}`;

export const wordCount = (text: string) => (text.trim() ? text.trim().split(/\s+/).length : 0);

/** The documents every application tracker starts from when the university's own list is not known yet. */
export const TRACKER_TEMPLATE: readonly DocKind[] = ['passport', 'diploma', 'translation', 'certificate', 'letter', 'recommendation', 'portfolio', 'application'];
