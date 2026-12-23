import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The app must stay completely silent. This test fails the build if any way of
 * producing sound, or any network call that could carry personal data away, appears in the source.
 */
const root = join(process.cwd(), 'src');
const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)],
  );
const sources = files(root).filter((file) => /\.(tsx?|css)$/.test(file) && !file.endsWith('.test.ts') && !file.endsWith('.test.tsx'));
const offenders = (pattern: RegExp) => sources.filter((file) => pattern.test(readFileSync(file, 'utf8')));

describe('silence and privacy guard', () => {
  it('scans the real source tree', () => {
    expect(sources.length).toBeGreaterThan(15);
  });

  it('has no way to play a sound', () => {
    const sound = /new Audio\b|AudioContext|<audio\b|<video\b|speechSynthesis|SpeechSynthesisUtterance|\.play\(|navigator\.vibrate|\.(mp3|wav|ogg|m4a)\b/;
    expect(offenders(sound)).toEqual([]);
  });

  it('makes no network requests', () => {
    const network = /\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource|https?:\/\/(?!www\.w3\.org)/;
    expect(offenders(network)).toEqual([]);
  });

  it('depends on no audio or tracking package', () => {
    const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as { dependencies: Record<string, string> };
    expect(Object.keys(pkg.dependencies).sort()).toEqual([
      '@fontsource-variable/onest',
      '@fontsource-variable/unbounded',
      'react',
      'react-dom',
    ]);
  });
});
