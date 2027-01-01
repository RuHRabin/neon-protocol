/** M10d: everything that ships has its licence, and the credits name what is really in the build. */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUILD_LABEL, VERSION } from '../../src/app/version';

const read = (f: string) => readFileSync(f, 'utf8');
const json = (f: string) => JSON.parse(read(f));
const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));

describe('the version', () => {
  it('is the same everywhere', () => {
    expect(json('package.json').version).toBe(VERSION);
    expect(json('package-lock.json').version).toBe(VERSION);
    expect(json('package-lock.json').packages[''].version).toBe(VERSION);
    expect(BUILD_LABEL).toBe(`v${VERSION}`);
    expect(read('docs/CHANGELOG.md')).toMatch(new RegExp(`^# Changelog\\n\\n## v?${VERSION.replace(/\./g, '\\.')}\\b`));
  });
});

describe('licences', () => {
  const shipped: Record<string, { file: string; licence: string; name: string }> = {
    three: { file: 'MIT-three.js.txt', licence: 'MIT', name: 'three.js' },
    '@fontsource/chakra-petch': { file: 'OFL-ChakraPetch.txt', licence: 'OFL-1.1', name: 'Chakra Petch' },
    '@fontsource/jetbrains-mono': { file: 'OFL-JetBrainsMono.txt', licence: 'OFL-1.1', name: 'JetBrains Mono' },
  };
  const credits = read('docs/CREDITS.md');

  it('every package in the game is known here, allowed, and comes with its own licence text', () => {
    expect(Object.keys(json('package.json').dependencies).sort()).toEqual(Object.keys(shipped).sort());
    for (const [name, s] of Object.entries(shipped)) {
      const pkg = json(`node_modules/${name}/package.json`);
      expect(pkg.license, name).toBe(s.licence);
      expect(read(`public/licenses/${s.file}`).trim(), name).toBe(read(`node_modules/${name}/LICENSE`).trim());
      expect(credits, name).toMatch(new RegExp(`${s.name.replace('.', '\\.')}.*${pkg.version.replace(/\./g, '\\.')}`));
      expect(read('src/ui/credits.ts'), name).toContain(s.name);
    }
    expect(read('src/ui/credits.ts')).toContain(`three.js r${json('node_modules/three/package.json').version.split('.')[1]}`);
  });

  it('the game’s own licence is the one in the build', () => expect(read('public/licenses/MIT-neon-protocol.txt').trim()).toBe(read('LICENSE').trim()));

  it('no source file imports a package that isn’t listed', () => {
    for (const f of walk('src').filter((x) => x.endsWith('.ts'))) {
      for (const [, from] of read(f).matchAll(/^(?:import|(?:import|export|\}) .*from) '([^'.][^']*)'/gm)) {
        expect(Object.keys(shipped).some((p) => from === p || from!.startsWith(`${p}/`)), `${f}: ${from}`).toBe(true);
      }
    }
  });

  it('nothing ships that nobody made: only baked places, pictures of the game, the icon, licences and pages', () => {
    const known = [/^models\/[a-z]+\/[\w-]+\.(?:glb|json|png)$/, /^media\/neon-protocol-[\w-]+\.(?:webp|png)$/, /^icons\/favicon\.ico$/, /^licenses\//, /^about\/index\.html$/, /^(?:robots\.txt|sitemap\.xml)$/];
    const odd = walk('public').map((f) => f.slice('public/'.length)).filter((f) => !known.some((k) => k.test(f)));
    expect(odd).toEqual([]);
    expect(existsSync('src/assets')).toBe(false);
  });
});
