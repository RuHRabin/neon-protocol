/**
 * Review tool (development only): before/after screenshots of the Hideout's world reactions.
 * Serves dist/, opens a new game in Chrome with ?debug, shoots four views, shows every reaction
 * with the debug hook (no game state changes), shoots them again.
 *
 *   npm run build && node tools/review/reactions.mjs [low|medium|high] [outDir]
 *
 * Output: <outDir>/<quality>-<view>-before.png / -after.png (default tests/review-output).
 */
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const quality = process.argv[2] ?? 'medium';
const OUT = process.argv[3] ?? join(ROOT, 'tests/review-output');
mkdirSync(OUT, { recursive: true });
const PORT = 8766;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '-d', join(ROOT, 'dist')], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 800));
const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
});
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://localhost:${PORT}/?scene=hideout&new&debug&quality=${quality}`);
  await page.waitForFunction(() => window.__NEON__?.explore?.zone && window.__NEON_DEBUG__?.react, null, { timeout: 120000 });
  // hide the HUD so the pictures show only the world
  await page.addStyleTag({ content: '.hud-controls,.hud-hint,.hud-zone,.hud-toast,.hud-note,.hud-prompt,.hud-objective{display:none!important}' });
  const look = async (x, z, [tx, ty, tz]) => {
    await page.evaluate((a) => window.__NEON_DEBUG__.teleport(...a), [x, z, Math.atan2(-(tx - x), -(tz - z)), Math.atan2(ty - 1.62, Math.hypot(tx - x, tz - z))]);
    await page.waitForTimeout(500);
  };
  const views = {
    'generator-bay': [1.9, 5.9, [3.4, 2.2, 10.5]],
    'workshop-shutter': [-1.5, -1.0, [-7.2, 1.4, -2.1]],
    'blast-hatch': [-5.9, -4.9, [-5.9, 1.4, -10]],
    'crew-board-and-mast': [0.2, 1.8, [4.25, 2.4, 4.25]],
  };
  await page.evaluate(() => window.__NEON_DEBUG__.react('echo-awake'));
  // stand inside the generator bay without forcing its door (teleport ignores doors)
  for (const [name, v] of Object.entries(views)) {
    await look(...v);
    await page.screenshot({ path: join(OUT, `${quality}-${name}-before.png`) });
  }
  await page.evaluate(() => ['power-on', 'crew-live', 'relay-online', 'hatch-open'].forEach((f) => window.__NEON_DEBUG__.react(f)));
  await page.waitForTimeout(600);
  for (const [name, v] of Object.entries(views)) {
    await look(...v);
    await page.screenshot({ path: join(OUT, `${quality}-${name}-after.png`) });
  }
  console.log(errors.length ? `page errors: ${errors.join(' | ')}` : `8 screenshots in ${OUT}, no page errors`);
} finally {
  await browser.close();
  server.kill();
}
