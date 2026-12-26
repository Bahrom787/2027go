import { describe, expect, it } from 'vitest';
import { trackSave, whenSaved } from './db';

describe('switching to a new version waits for saving', () => {
  it('waits until the save under way has landed', async () => {
    let landed = false;
    trackSave(new Promise((resolve) => setTimeout(() => { landed = true; resolve(true); }, 50)));
    await whenSaved();
    expect(landed).toBe(true);
  });

  it('does not wait forever for a save that never ends, and does not fail on a failed save', async () => {
    trackSave(new Promise(() => undefined));
    const start = Date.now();
    await whenSaved(100);
    expect(Date.now() - start).toBeLessThan(1000);
    trackSave(Promise.reject(new Error('disk full')));
    await expect(whenSaved()).resolves.toBeUndefined();
  });
});
