import { describe, expect, it } from 'vitest';
import { makeTestData } from '../domain/testdata';
import { importData, parseStored, sanitize } from './storage';

/** A small repeatable random source, so a failure can be replayed. */
function random(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const ODD: unknown[] = [null, undefined, 0, -1, 1e12, Number.NaN, '', 'x'.repeat(5000), '2027-13-45', '25:99', true, [], {}, [null], { id: 1 }, '__proto__'];

/** Breaks a copy of the data in `count` random places: removed fields, wrong types, odd values. */
function damage(value: unknown, next: () => number, count: number): unknown {
  const copy = JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
  for (let i = 0; i < count; i++) {
    let node: unknown = copy;
    for (let depth = 0; depth < 6 && node && typeof node === 'object'; depth++) {
      const keys = Object.keys(node as object);
      if (keys.length === 0) break;
      const key = keys[Math.floor(next() * keys.length)]!;
      const child = (node as Record<string, unknown>)[key];
      if (next() < 0.35 || !child || typeof child !== 'object') {
        if (next() < 0.3) delete (node as Record<string, unknown>)[key];
        else (node as Record<string, unknown>)[key] = ODD[Math.floor(next() * ODD.length)];
        break;
      }
      node = child;
    }
  }
  return copy;
}

describe('damaged stored data never crashes the app or produces invalid data', () => {
  it('checks 300 randomly damaged copies: a valid state of version 18, stable on a second check, or set aside when the version mark is broken', () => {
    const base = makeTestData();
    const next = random(2027);
    for (let round = 0; round < 300; round++) {
      const broken = damage(base, next, 1 + Math.floor(next() * 8)) as Record<string, unknown>;
      // Data whose version mark itself is broken is not trusted at all: it is set aside, never guessed at.
      if (broken.version !== 18) {
        expect(() => sanitize(broken)).toThrow('unsupported-data');
        continue;
      }
      const once = sanitize(broken);
      expect(once.version).toBe(18);
      expect(Array.isArray(once.tasks) && Array.isArray(once.goals) && Array.isArray(once.events)).toBe(true);
      expect(sanitize(JSON.parse(JSON.stringify(once)))).toEqual(once);
    }
  });

  it('sets aside text that is not data instead of replacing it, and refuses a damaged backup file with a reason', () => {
    for (const text of ['', 'not json', '{"version": 18', '[]', 'null']) {
      const result = parseStored(text);
      expect(result.data.version).toBe(18);
    }
    expect(parseStored('not json').unreadable).toBe('not json');
    expect(() => importData('{"app":"other"}')).toThrow();
    expect(() => importData('not json')).toThrow();
  });
});
