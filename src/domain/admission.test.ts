import { describe, expect, it } from 'vitest';
import { canConfirm, deadlineTaskId, isStale, programsOf, progressOf, upcomingAdmission, withoutUniversity, wordCount } from './admission';
import { ADMISSION_CHECKED, ADMISSION_SEEDS, ADMISSION_YEAR, SEED_KEYS, seedUniversity } from './admissionData';
import { emptyAdmission } from './defaults';
import type { Admission } from './types';

const ids = () => {
  let n = 0;
  return () => `id${++n}`;
};
const merge = (a: Admission, b: Admission): Admission => ({
  universities: [...a.universities, ...b.universities], programs: [...a.programs, ...b.programs], requirements: [...a.requirements, ...b.requirements],
  deadlines: [...a.deadlines, ...b.deadlines], scholarships: [...a.scholarships, ...b.scholarships], items: [...a.items, ...b.items], letters: [...a.letters, ...b.letters],
});
const OFFICIAL = /^https:\/\/(iczu\.zju\.edu\.cn|international\.join-tsinghua\.edu\.cn|www\.csca\.cn)(\/|$)/;

describe('built-in admission catalogue', () => {
  it('covers Zhejiang and Tsinghua and ties every fact to an official page, a check date and the year of entry', () => {
    expect(SEED_KEYS).toEqual(['zju', 'tsinghua']);
    for (const key of SEED_KEYS) {
      for (const locale of ['ru', 'en'] as const) {
        const seeded = seedUniversity(key, locale, ids());
        const records = [...seeded.programs, ...seeded.requirements, ...seeded.deadlines, ...seeded.scholarships, ...seeded.items];
        expect(records.length).toBeGreaterThan(20);
        for (const record of records) {
          expect(record.source).toMatch(OFFICIAL);
          expect(record.checked).toBe(ADMISSION_CHECKED);
          // A fact is called confirmed only with a source, a check date and a year; the rest say so openly.
          if (record.status === 'confirmed') expect(canConfirm(record)).toBe(true);
          if (record.year !== null) expect(record.year).toBe(ADMISSION_YEAR);
        }
        expect(seeded.universities[0]!.site).toMatch(OFFICIAL);
        for (const d of seeded.deadlines) expect(d.date).toMatch(/^2027-\d{2}-\d{2}$/);
      }
    }
  });

  it('has every text in both languages and no empty requirement', () => {
    for (const seed of Object.values(ADMISSION_SEEDS)) {
      for (const r of seed.requirements) expect(r.text.ru.length > 20 && r.text.en.length > 20).toBe(true);
      for (const d of seed.deadlines) expect(Boolean(d.title.ru && d.title.en)).toBe(true);
      for (const i of seed.items) expect(Boolean(i.title.ru && i.title.en)).toBe(true);
    }
  });

  it('covers the fields the specification names, in both universities, without cut-off scores or chances', () => {
    for (const key of SEED_KEYS) {
      const seeded = seedUniversity(key, 'en', ids());
      const fields = new Set(seeded.programs.map((p) => p.field));
      for (const field of ['cs', 'ai', 'se', 'ce', 'robotics', 'eng'] as const) expect(fields.has(field)).toBe(true);
      const kinds = new Set(seeded.requirements.map((r) => r.kind));
      for (const kind of ['eligibility', 'exams', 'english', 'hsk', 'csca', 'sat', 'tuition', 'procedure'] as const) expect(kinds.has(kind)).toBe(true);
      const text = JSON.stringify(seeded).toLowerCase();
      expect(text).not.toMatch(/cut-?off|acceptance rate|chance of admission|probability/);
    }
  });

  it('marks what could not be read with certainty as not confirmed', () => {
    const zju = seedUniversity('zju', 'en', ids());
    expect(zju.programs.find((p) => p.title === 'Computer Science and Technology')!.status).toBe('confirmed');
    expect(zju.programs.find((p) => p.title === 'Artificial Intelligence')).toMatchObject({ status: 'unconfirmed', hsk: '', csca: '' });
    const tsinghua = seedUniversity('tsinghua', 'en', ids());
    // The fees page names no academic year, so its amounts are not presented as confirmed for 2027.
    expect(tsinghua.requirements.filter((r) => r.kind === 'tuition').map((r) => [r.year, r.status])).toEqual([[null, 'unconfirmed'], [2027, 'confirmed']]);
    expect(tsinghua.items.find((i) => i.kind === 'letter')!.status).toBe('unconfirmed');
  });
});

describe('admission logic', () => {
  const next = ids();
  const both = merge(seedUniversity('zju', 'ru', next), seedUniversity('tsinghua', 'ru', next));
  const [zju, tsinghua] = both.universities as [Admission['universities'][number], Admission['universities'][number]];

  it('counts prepared documents and finished steps, and nothing else', () => {
    const before = progressOf(both, zju.id);
    expect(before).toMatchObject({ done: 0, total: 17, documents: { done: 0, total: 12 }, steps: { done: 0, total: 5 } });
    const states = ['ready', 'sent', 'progress'] as const;
    const mine = both.items.filter((i) => i.universityId === zju.id);
    const changed = { ...both, items: both.items.map((i) => { const at = mine.indexOf(i); return at >= 0 && at < 3 ? { ...i, state: states[at]! } : i; }) };
    expect(progressOf(changed, zju.id)).toMatchObject({ done: 2, total: 17 });
    expect(progressOf(changed, tsinghua.id).done).toBe(0);
    expect(progressOf(emptyAdmission(), 'x')).toMatchObject({ done: 0, total: 0 });
  });

  it('lists deadlines that have not passed, the nearest first', () => {
    const list = upcomingAdmission(both, '2027-01-04');
    expect(list[0]).toMatchObject({ days: 2, deadline: { date: '2027-01-06' } });
    expect(list.filter((x) => x.deadline.date === '2027-02-28').map((x) => x.university.name).sort()).toEqual(['Tsinghua University', 'Zhejiang University']);
    expect(upcomingAdmission(both, '2027-03-01').some((x) => x.deadline.date < '2027-03-01')).toBe(false);
    expect(upcomingAdmission(both, '2027-07-01')).toEqual([]);
  });

  it('filters programmes by field and removes a university with everything kept for it', () => {
    expect(programsOf(both, 'ai').map((p) => p.title)).toEqual(['Artificial Intelligence', 'Intelligent Engineering and Creative Design', 'Artificial Intelligence']);
    expect(programsOf(both, 'all')).toHaveLength(both.programs.length);
    const left = withoutUniversity(both, zju.id);
    expect(left.universities.map((u) => u.name)).toEqual(['Tsinghua University']);
    for (const list of [left.programs, left.requirements, left.deadlines, left.scholarships, left.items]) expect(list.every((x) => x.universityId === tsinghua.id)).toBe(true);
  });

  it('asks for a source, a check date and a year before a fact can be confirmed, and notices an old check', () => {
    const fact = { source: 'https://example.edu/admission', checked: '2027-01-04', year: 2027, status: 'unconfirmed' as const };
    expect(canConfirm(fact)).toBe(true);
    expect(canConfirm({ ...fact, source: '' })).toBe(false);
    expect(canConfirm({ ...fact, source: 'example.edu' })).toBe(false);
    expect(canConfirm({ ...fact, checked: null })).toBe(false);
    expect(canConfirm({ ...fact, year: null })).toBe(false);
    expect(isStale(fact, '2027-04-04')).toBe(false);
    expect(isStale(fact, '2027-04-05')).toBe(true);
    expect(isStale({ checked: null }, '2027-04-05')).toBe(false);
  });

  it('counts words of a draft and gives a deadline one task id', () => {
    expect(wordCount('')).toBe(0);
    expect(wordCount('  I want   to study\ncomputer science. ')).toBe(6);
    expect(deadlineTaskId('d1')).toBe('adm:d1');
  });
});
