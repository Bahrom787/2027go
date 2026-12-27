import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { exportData, importData, sanitize } from '../storage/storage';
import { makeTestData } from './testdata';

describe('synthetic test data', () => {
  it('is valid data of this version that survives the check of stored data and a backup round trip', () => {
    const data = makeTestData();
    const checked = sanitize(JSON.parse(JSON.stringify(data)));
    expect(checked.version).toBe(19);
    expect(checked.tasks).toHaveLength(data.tasks.length);
    expect(checked.tools.diary).toHaveLength(30);
    expect(checked.life.habits).toHaveLength(2);
    expect(checked.kb.materials).toHaveLength(25);
    expect(checked.events).toHaveLength(3);
    expect(checked.study.exams).toHaveLength(2);
    expect(importData(exportData(checked)).tasks).toHaveLength(checked.tasks.length);
    // Nothing personal: no profile, and every record is one of the invented ones above.
    expect(checked.profile).toBeNull();
    // Written to the repository only when asked: WRITE_TEST_DATA=docs/test-data/2027-test-data.json
    const out = process.env.WRITE_TEST_DATA;
    if (out) writeFileSync(out, `${exportData(checked, new Date('2026-12-26T12:00:00Z'))}\n`);
  });

  it('scales the long lists for measuring large volumes', () => {
    const big = sanitize(JSON.parse(JSON.stringify(makeTestData(40))));
    expect(big.tasks).toHaveLength(4800);
    expect(big.tools.diary).toHaveLength(1200);
    expect(big.kb.materials).toHaveLength(1000);
  });
});
