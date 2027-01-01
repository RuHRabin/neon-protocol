/** What the build adds to Vite's: the list of files for offline play, and the Content Security Policy. */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Plugin } from 'vite';

const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
const short = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 10);

/** The baked places: path → [version, bytes]. Reports of the bake are not part of the game. */
export function modelFiles(root = 'public'): Record<string, [string, number]> {
  return Object.fromEntries(
    walk(join(root, 'models'))
      .filter((f) => !f.endsWith('-report.json'))
      .sort()
      .map((f) => [relative(root, f).split('\\').join('/'), [short(f), statSync(f).size]]),
  );
}

/**
 * The page may load its own files and nothing else, and no script or style that isn't in the build. Hashes stand for the
 * few lines that are written into the page itself. Hosting on GitHub Pages can't send headers, so it is a meta element.
 */
export function policy(html: string): string {
  const hash = (text: string) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
  const inline = (tag: string) => [...html.matchAll(new RegExp(`<${tag}(?![^>]*(?:src=|ld\\+json))[^>]*>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => hash(m[1]!));
  return [
    "default-src 'none'",
    ["script-src 'self'", ...inline('script')].join(' '),
    ["style-src 'self'", ...inline('style')].join(' '),
    "img-src 'self' blob: data:",
    "font-src 'self'",
    "connect-src 'self' blob:", // blob: the textures inside a .glb
    "worker-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
}

const withPolicy = (html: string) => html.replace(/<meta charset="UTF-8"\s*\/?>/i, (m) => `${m}\n    <meta http-equiv="Content-Security-Policy" content="${policy(html)}" />`);

export function gameBuild(): Plugin {
  let out = 'dist';
  return {
    name: 'neon-build',
    apply: 'build',
    configResolved(c) {
      out = c.build.outDir;
    },
    closeBundle() {
      const files: Record<string, string> = Object.fromEntries(Object.entries(modelFiles(out)).map(([path, [v]]) => [path, v]));
      for (const f of walk(join(out, 'assets'))) files[relative(out, f).split('\\').join('/')] = '';
      writeFileSync(join(out, 'sw.js'), readFileSync('tools/build/service-worker.js', 'utf8').replace('__FILES__', JSON.stringify(files)));
      for (const page of ['index.html', 'about/index.html']) {
        const at = join(out, page);
        if (existsSync(at)) writeFileSync(at, withPolicy(readFileSync(at, 'utf8')));
      }
    },
  };
}
