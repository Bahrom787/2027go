import { describe, expect, it } from 'vitest';
import { sanitize } from '../storage/storage';
import { DEFAULT_SETTINGS } from './defaults';
import { examsBetween, examsOn, upcomingExams } from './exams';
import { toICS } from './ics';
import { mergeData } from './merge';
import { remindersOn } from './reminders';
import { dataWith } from './testkit';
import type { AppData, Exam } from './types';

const exam = (over: Partial<Exam>): Exam => ({ id: 'x', title: 'SAT', kind: 'sat', date: '2027-03-13', time: '08:00', place: '', confirmed: false, note: '', ...over });
const withExams = (exams: Exam[]): AppData => {
  const data = dataWith([]);
  return { ...data, study: { ...data.study, exams } };
};

describe('exam dates', () => {
  it('are kept checked: a broken record is dropped, an unknown kind becomes "other", a wrong time is cleared', () => {
    const data = withExams([]);
    const raw = { ...data, study: { ...data.study, exams: [exam({ id: 'a' }), { id: 'b', title: '', date: '2027-01-01' }, { id: 'c', title: 'Физика', date: '2027-13-40' }, { ...exam({ id: 'd', title: 'Школьный' }), kind: 'quiz', time: '25:00' }, exam({ id: 'a', title: 'дубль' })] } };
    const exams = sanitize(JSON.parse(JSON.stringify(raw))).study.exams;
    expect(exams.map((e) => [e.id, e.kind, e.time])).toEqual([['a', 'sat', '08:00'], ['d', 'other', null]]);
    expect(sanitize({ ...data, version: 18, study: { ...data.study, exams: undefined } }).study.exams).toEqual([]);
  });

  it('are found by day and by range, in order', () => {
    const list = [exam({ id: 'b', date: '2027-05-01', time: null }), exam({ id: 'a', date: '2027-03-13', time: '09:00' }), exam({ id: 'c', date: '2027-03-13', time: null })];
    expect(examsOn(list, '2027-03-13').map((e) => e.id)).toEqual(['c', 'a']);
    expect(examsBetween(list, '2027-03-01', '2027-04-30').map((e) => e.id)).toEqual(['c', 'a']);
    expect(upcomingExams(list, '2027-04-05', 30).map((e) => e.id)).toEqual(['b']);
  });

  it('remind on the morning of the day and the day before, only with "About exams and deadlines"', () => {
    const data = withExams([exam({ title: 'IELTS', date: '2027-04-10', time: '09:00' })]);
    const on = { ...DEFAULT_SETTINGS.notify, deadlines: true };
    expect(remindersOn(data, '2027-04-10', [], (t) => t.title, on).filter((r) => r.kind === 'exam').map((r) => [r.title, r.at])).toEqual([['IELTS, 09:00', 9 * 60]]);
    expect(remindersOn(data, '2027-04-09', [], (t) => t.title, on).filter((r) => r.kind === 'examTomorrow').map((r) => r.title)).toEqual(['IELTS']);
    expect(remindersOn(data, '2027-04-10', [], (t) => t.title, DEFAULT_SETTINGS.notify).filter((r) => r.kind === 'exam' || r.kind === 'examTomorrow')).toEqual([]);
  });

  it('go into the calendar file as a whole day or a start time, with a reminder the day before', () => {
    const data = withExams([exam({ id: 'a', title: 'SAT', time: '08:00', place: 'Центр' }), exam({ id: 'b', title: 'Школьный', date: '2027-05-20', time: null })]);
    const text = toICS(data, 'Asia/Tashkent', new Date('2026-12-27T00:00:00Z'));
    expect(text).toContain('UID:exam-a@2027go\r\nDTSTAMP:20261227T000000Z\r\nSUMMARY:SAT\r\nDTSTART;TZID=Asia/Tashkent:20270313T080000\r\nLOCATION:Центр\r\nCATEGORIES:EXAM\r\nBEGIN:VALARM');
    expect(text).toContain('DTSTART;VALUE=DATE:20270520\r\nDTEND;VALUE=DATE:20270521');
    expect(text.match(/TRIGGER:-P1D/g)).toHaveLength(2);
  });

  it('travel between devices record by record', () => {
    const base = withExams([exam({ id: 'a' })]);
    const mine = withExams([exam({ id: 'a', confirmed: true })]);
    const theirs = withExams([exam({ id: 'a' }), exam({ id: 'b', title: 'IELTS', kind: 'ielts' })]);
    const merged = mergeData(base, mine, theirs);
    expect(merged.conflicts).toEqual([]);
    expect(merged.data.study.exams.map((e) => [e.id, e.confirmed])).toEqual([['a', true], ['b', false]]);
  });
});
