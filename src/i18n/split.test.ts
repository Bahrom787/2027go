// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { describe, expect, it } from 'vitest';
import { en } from './en';
import { ru } from './ru';
import { ruMore } from './ru.more';

const SRC = join(__dirname, '..');
const IMPORT = /^\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\s+from\s+)?['"](\.[^'"]+)['"]/gm;

function resolve(from: string, spec: string): string | null {
  const base = normalize(join(dirname(from), spec));
  for (const file of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]) if (existsSync(file) && /\.tsx?$/.test(file)) return file;
  return null;
}

/** Every module the app's main file holds: what main.tsx reaches through static imports (dynamic ones load later). */
function mainModules(): string[] {
  const seen = new Set<string>();
  const stack = [join(SRC, 'main.tsx')];
  while (stack.length > 0) {
    const file = stack.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const match of readFileSync(file, 'utf8').matchAll(IMPORT)) {
      const next = resolve(file, match[1]!);
      if (next && !/i18n\/(ru|ru\.more|en)\.ts$/.test(next)) stack.push(next);
    }
  }
  return [...seen];
}

describe('the split of the Russian texts', () => {
  it('keeps in the main file every text the main file can show', () => {
    const files = mainModules();
    expect(files.some((f) => f.endsWith('HomeView.tsx'))).toBe(true);
    expect(files.some((f) => f.endsWith('SettingsView.tsx'))).toBe(false);
    const source = files.map((f) => readFileSync(f, 'utf8')).join('\n');
    const literals = new Set([...source.matchAll(/['"`]([A-Za-z0-9_.]+)['"`]/g)].map((m) => m[1]!));
    const prefixes = [...source.matchAll(/`([A-Za-z0-9_.]+\.)\$\{/g)].map((m) => m[1]!);
    const needed = Object.keys({ ...ru, ...ruMore }).filter((key) => literals.has(key) || prefixes.some((p) => key.startsWith(p)));
    expect(needed.filter((key) => !(key in ru))).toEqual([]);
  });

  it('has every text exactly once, and English has all of them', () => {
    const core = Object.keys(ru);
    const more = Object.keys(ruMore);
    expect(core.filter((key) => more.includes(key))).toEqual([]);
    expect(Object.keys(en).sort()).toEqual([...core, ...more].sort());
  });

  it('a section that loads on demand brings the rest of the texts', () => {
    for (const section of ['CalendarView', 'TasksView', 'ProfileForm', 'GoalsView', 'StudyView', 'LifeView', 'DevView', 'KnowledgeView', 'SettingsView', 'ToolsView', 'CommandPalette', 'AiPanel', 'PlansChanged']) {
      expect(readFileSync(join(SRC, 'ui', `${section}.tsx`), 'utf8')).toContain("import '../i18n/ru.more';");
    }
  });
});
