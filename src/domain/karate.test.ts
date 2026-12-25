import { describe, expect, it } from 'vitest';
import { KARATE_INDEX, KARATE_SECTIONS, loadSection, loadTerms, loadTimeline } from '../content/karate';
import { capacityOn } from './day';
import { emptyLife } from './defaults';
import { habitMinutesInWeek, habitMinutesOn } from './habits';
import { articleKey, type Block, findArticles, findInBodies, findTerms, fold, parseInline, trainingInMonth } from './karate';
import { dataWith } from './testkit';
import type { Habit } from './types';

const all = { query: '', section: 'all', style: 'all', verifiedOnly: false } as const;

describe('karate encyclopedia content', () => {
  it('carries both styles with history, masters, kata, philosophy, belts, rules and organisations', () => {
    expect(KARATE_INDEX.sections.map((s) => s.id)).toEqual(KARATE_SECTIONS);
    expect(KARATE_SECTIONS).toEqual(['history', 'shotokan', 'kyokushinkai', 'masters', 'kata', 'philosophy', 'belts', 'rules', 'organizations', 'comparison', 'uzbekistan', 'library']);
    const articles = findArticles(KARATE_INDEX, all);
    expect(articles.length).toBeGreaterThan(200);
    for (const style of ['shotokan', 'kyokushin'] as const) expect(findArticles(KARATE_INDEX, { ...all, section: 'kata', style }).length).toBeGreaterThan(15);
    expect(KARATE_INDEX.commit).toMatch(/^[0-9a-f]{7,}$/);
    // Sections that teach technique step by step are left to the coach and are not imported.
    for (const left of ['kihon', 'bunkai', 'stances', 'kumite']) expect(KARATE_INDEX.articles.some((a) => a.section === left)).toBe(false);
  });

  it('gives every article a text, a status and sources; nothing is left of the original markup', async () => {
    const walk = (blocks: Block[]): string[] => blocks.flatMap((b) => (b[0] === 'c' ? [b[2], ...walk(b[3])] : b[0] === 'h' ? [b[2]] : b[0] === 'p' ? [b[1]] : b[0] === 't' ? [...b[1], ...b[2].flat()] : b[1]));
    let withSources = 0;
    for (const section of KARATE_SECTIONS) {
      const bodies = await loadSection(section);
      for (const meta of KARATE_INDEX.articles.filter((a) => a.section === section)) {
        const body = bodies[meta.slug];
        expect(body, articleKey(meta)).toBeDefined();
        expect(body!.body.length, articleKey(meta)).toBeGreaterThan(0);
        expect(['verified', 'partial']).toContain(meta.status);
        if (body!.sources.length > 0) withSources++;
        for (const text of walk(body!.body)) expect(text).not.toMatch(/<\/?[A-Za-z][^>]*>/);
        for (const s of body!.sources) if (s.url) expect(s.url).toMatch(/^https?:\/\//);
      }
    }
    expect(withSources).toBeGreaterThan(260);
  });

  it('has a glossary and a timeline with sources and honest marks of certainty', async () => {
    const terms = await loadTerms();
    expect(terms.length).toBeGreaterThan(400);
    expect(terms.every((t) => t.ru && t.romaji && t.meaning && t.sources.length > 0)).toBe(true);
    const timeline = await loadTimeline();
    expect(timeline.length).toBeGreaterThan(100);
    expect(new Set(timeline.map((e) => e.certainty))).toEqual(new Set(['fact', 'disputed', 'legend']));
  });
});

describe('looking things up', () => {
  it('finds an article however the name is typed and filters by section, style and status', () => {
    expect(fold('Сётокан')).toBe('сетокан');
    expect(fold('Shōtōkan')).toBe('shotokan');
    const heian = findArticles(KARATE_INDEX, { ...all, query: 'хейан шодан' });
    expect(heian[0]).toMatchObject({ section: 'kata', slug: 'heian-shodan' });
    expect(findArticles(KARATE_INDEX, { ...all, query: 'Funakoshi', section: 'masters' }).map((a) => a.slug)).toContain('gichin-funakoshi');
    expect(findArticles(KARATE_INDEX, { ...all, section: 'kata', style: 'kyokushin' }).every((a) => a.style?.includes('kyokushin'))).toBe(true);
    expect(findArticles(KARATE_INDEX, { ...all, verifiedOnly: true }).every((a) => a.status === 'verified')).toBe(true);
    expect(findArticles(KARATE_INDEX, { ...all, query: 'zzzz нет такого' })).toEqual([]);
  });

  it('searches inside the texts and the glossary', async () => {
    const kata = await loadSection('kata');
    expect(findInBodies('kata', kata, 'гэдан-барай')).toContain('kata/heian-shodan');
    expect(findInBodies('kata', kata, 'г')).toEqual([]);
    const terms = await loadTerms();
    expect(findTerms(terms, 'yoi', 'all').map((t) => t.id)).toContain('yoi');
    expect(findTerms(terms, '', 'commands').every((t) => t.category === 'commands')).toBe(true);
  });

  it('reads emphasis, references and links of an article line', () => {
    expect(parseInline('**Важно**: *ката*[^3] — см. [Итосу](/masters/anko-itosu) и [JKA](https://jka.or.jp/en/), а также [кихон](/kihon/oi-zuki#x).')).toEqual([
      { kind: 'bold', text: 'Важно' }, { kind: 'text', text: ': ' }, { kind: 'italic', text: 'ката' }, { kind: 'ref', n: 3 }, { kind: 'text', text: ' — см. ' },
      { kind: 'link', text: 'Итосу', to: 'masters/anko-itosu' }, { kind: 'text', text: ' и ' }, { kind: 'link', text: 'JKA', href: 'https://jka.or.jp/en/' },
      { kind: 'text', text: ', а также ' }, { kind: 'link', text: 'кихон', to: 'kihon/oi-zuki' }, { kind: 'text', text: '.' },
    ]);
    expect(parseInline('2 * 3 = 6')).toEqual([{ kind: 'text', text: '2 * 3 = 6' }]);
  });

  it('sums a month of training plainly', () => {
    const log = [{ date: '2027-01-04', minutes: 90 }, { date: '2027-01-20', minutes: 60 }, { date: '2027-02-01', minutes: 90 }];
    expect(trainingInMonth(log, '2027-01')).toEqual({ sessions: 2, minutes: 150 });
    expect(trainingInMonth(log, '2027-03')).toEqual({ sessions: 0, minutes: 0 });
  });
});

describe('habits with a stated length', () => {
  const habit = (overrides: Partial<Habit>): Habit => ({ id: 'h', title: 'Чтение', note: '', rhythm: { kind: 'daily' }, time: null, remind: false, minutes: null, from: '2027-01-04', pausedFrom: null, pausedUntil: null, archived: false, stages: [], ...overrides });

  it('take their time out of what a day can hold, so tasks are not planned on top of them', () => {
    const base = dataWith([], { dailyLimitMinutes: 120 });
    const before = capacityOn(base, '2027-01-05');
    expect(before).toBe(120);
    const life = { ...emptyLife(), habits: [habit({ minutes: 30 }), habit({ id: 'w', minutes: 20, rhythm: { kind: 'weekdays', weekdays: [1] } }), habit({ id: 'n' })] };
    expect(habitMinutesOn(life, '2027-01-05')).toBe(50);
    expect(habitMinutesOn(life, '2027-01-06')).toBe(30);
    expect(capacityOn({ ...base, life }, '2027-01-05')).toBe(70);
    // Paused, archived and not yet started habits take nothing.
    const off = { ...emptyLife(), habits: [habit({ minutes: 30, pausedFrom: '2027-01-05' }), habit({ id: 'a', minutes: 30, archived: true }), habit({ id: 'f', minutes: 30, from: '2027-02-01' })] };
    expect(capacityOn({ ...base, life: off }, '2027-01-05')).toBe(120);
  });

  it('count a "few times a week" habit for the week as a whole', () => {
    const life = { ...emptyLife(), habits: [habit({ minutes: 30 }), habit({ id: 'p', minutes: 40, rhythm: { kind: 'perWeek', times: 3 } })] };
    expect(habitMinutesOn(life, '2027-01-05')).toBe(30);
    expect(habitMinutesInWeek(life, '2027-01-05')).toBe(7 * 30 + 3 * 40);
  });
});
