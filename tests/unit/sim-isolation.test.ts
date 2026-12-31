/**
 * Safety rule from the technical plan: NeonOS (src/sim) must never reach the real
 * operating system, the browser, the network or other game layers.
 * This test scans the source text, so it also catches what a linter might miss.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SIM = join(dirname(fileURLToPath(import.meta.url)), '../../src/sim');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f: string) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });
}

const FORBIDDEN: [RegExp, string][] = [
  [/from\s+['"](node:|fs|child_process|os|net|http|https|path)['"/]/, 'Node / OS module import'],
  [/from\s+['"]three/, 'three.js import'],
  [/from\s+['"]\.\.\/(engine|ui|world|game|app)\b/, 'import from another layer'],
  [/\b(window|document|localStorage|sessionStorage|navigator|XMLHttpRequest|WebSocket)\b/, 'browser global'],
  [/\bfetch\s*\(/, 'network request'],
  [/\beval\s*\(|new\s+Function\s*\(/, 'dynamic code execution'],
  [/\brequire\s*\(/, 'CommonJS require'],
];

describe('NeonOS isolation', () => {
  const all = files(SIM);

  it('has source files to check', () => {
    expect(all.length).toBeGreaterThan(0);
  });

  for (const file of all) {
    it(`${file.slice(file.indexOf('src/'))} uses nothing outside the simulation`, () => {
      // Strip comments so documentation may mention forbidden words.
      const code = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '').replace(/here-document/g, '');
      for (const [re, what] of FORBIDDEN) expect(re.test(code), what).toBe(false);
    });
  }
});
