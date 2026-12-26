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
const offenders = (pattern: RegExp, among = sources) => among.filter((file) => pattern.test(readFileSync(file, 'utf8')));
// Integrations the person switches on themselves may reach the network, and only from this folder.
const outsideIntegrations = sources.filter((file) => !file.includes(`${join('src', 'integrations')}`));

describe('silence and privacy guard', () => {
  it('scans the real source tree', () => {
    expect(sources.length).toBeGreaterThan(15);
  });

  it('has no way to play a sound', () => {
    const sound = /new Audio\b|AudioContext|<audio\b|<video\b|speechSynthesis|SpeechSynthesisUtterance|\.play\(|navigator\.vibrate|\.(mp3|wav|ogg|m4a)\b/;
    expect(offenders(sound)).toEqual([]);
  });

  it('shows system notifications only as silent ones', () => {
    for (const file of sources) {
      const text = readFileSync(file, 'utf8');
      const made = text.match(/new Notification\(/g)?.length ?? 0;
      const silent = text.match(/new Notification\([^;]*silent: true/g)?.length ?? 0;
      expect([file, silent]).toEqual([file, made]);
    }
  });

  it('makes no network requests outside user-enabled integrations', () => {
    const calls = /\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource/;
    expect(offenders(calls, outsideIntegrations)).toEqual([]);
  });

  it('holds web addresses only as source references the person may open with a click', () => {
    // Official sources of exam rules are kept with the data they back. Nothing loads them automatically.
    const references = [join('src', 'domain', 'study.ts'), join('src', 'domain', 'admissionData.ts')];
    const address = /https?:\/\/(?!www\.w3\.org)/;
    expect(offenders(address, outsideIntegrations).filter((file) => !references.some((ref) => file.endsWith(ref)))).toEqual([]);
  });

  it('depends on no audio or tracking package', () => {
    const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as { dependencies: Record<string, string> };
    expect(Object.keys(pkg.dependencies).sort()).toEqual([
      '@fontsource-variable/onest',
      '@fontsource-variable/unbounded',
      // Reads PDF files the person adds, on the device. Loaded only when a PDF is opened; it is given no address to fetch from.
      'pdfjs-dist',
      'react',
      'react-dom',
    ]);
  });
});
