/**
 * Makes dist-itch/ from dist/: the game for itch.io, which shows it in a frame on its own pages.
 *   npm run build:itch      then zip what is IN dist-itch/ (index.html has to be at the top)
 * What only the website needs stays out: the pages and pictures for search engines, and offline play (not possible in a frame).
 */
import { cpSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const OUT = 'dist-itch';
/** https://itch.io/docs/creators/html5 */
const LIMITS = { files: 1000, path: 240, total: 500e6, one: 200e6 };

rmSync(OUT, { recursive: true, force: true });
cpSync('dist', OUT, { recursive: true });
for (const extra of ['about', 'media', 'robots.txt', 'sitemap.xml', 'sw.js']) rmSync(join(OUT, extra), { recursive: true, force: true });

const page = join(OUT, 'index.html');
const html = readFileSync(page, 'utf8')
  .replace(/\s*<link rel="canonical"[^>]*>/g, '')
  .replace(/\s*<meta (?:property="og:|name="twitter:)[^>]*>/g, '')
  .replace(/\s*<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '')
  .replace('href="./about/"', 'href="https://neon.ruhrbin.site/about/"');
writeFileSync(page, html);

const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
const files = walk(OUT).filter((f) => {
  if (!f.endsWith('-report.json')) return true;
  rmSync(f);
  return false;
});
const sizes = files.map((f) => statSync(f).size);
const total = sizes.reduce((a, b) => a + b, 0);
const wrong = [
  files.length > LIMITS.files && `${files.length} files`,
  total > LIMITS.total && `${total} bytes`,
  Math.max(...sizes) > LIMITS.one && 'a file is too large',
  files.some((f) => relative(OUT, f).length > LIMITS.path) && 'a path is too long',
  /(?:src|href)="\//.test(html) && 'an absolute path in index.html',
].filter(Boolean);
if (wrong.length) throw new Error(`itch.io won't take this: ${wrong.join(', ')}`);
console.log(`${OUT}: ${files.length} files, ${(total / 1e6).toFixed(0)} MB`);
