/**
 * Review screenshots at fixed moments (uses ?freeze=), for comparing visual changes.
 *   node tools/screenshot.mjs [outDir]
 * Serves dist/ with Vite preview. Software-rendered: appearance only, never speed.
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
// node tools/screenshot.mjs [outDir] [boot|frame|zones [low|medium|high]]
const OUT = process.argv[2] ?? join(ROOT, 'tests/smoke/output/review');
const SET = process.argv[3] ?? 'boot';
mkdirSync(OUT, { recursive: true });
const PORT = 4180;
const server = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  if (SET === 'frame') {
    for (const [preset, view] of [['low', 'clean'], ['high', 'clean'], ['low', 'hud'], ['high', 'title']]) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
      const errors = [];
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(`http://localhost:${PORT}/?scene=opsfloor&quality=${preset}&freeze=7&view=${view}`);
      await page.waitForFunction(() => window.__NEON__?.frame, null, { timeout: 90000 });
      await page.waitForTimeout(2500);
      await page.screenshot({ path: join(OUT, `frame-${preset}-${view}.png`) });
      console.log(preset, view, JSON.stringify(await page.evaluate(() => window.__NEON__.frame)), errors.length ? `ERRORS: ${errors.join(' | ')}` : 'no errors');
      await page.close();
    }
  }
  if (SET === 'zones') {
    // One view per zone, standing where a player would. Positions in three.js metres.
    const preset = process.argv[4] ?? 'low';
    const views = [
      ['stair-spawn', -5.0, 6.4, 0, -0.05],
      ['stair-up', -5.0, 6.9, Math.PI, 0.18],
      ['ops-from-stairs', -4.6, 4.0, -0.82, -0.04],
      ['ops-echo', -0.6, 2.8, -0.55, -0.06],
      ['ops-west', 1.5, 0.8, 1.45, -0.03],
      ['gen', 1.9, 5.7, Math.PI + 0.15, 0.0],
      ['work', -7.9, -1.6, 0.95, -0.12],
      ['bunk', -7.9, 2.6, 1.9, -0.06],
      ['hatch', -5.9, -5.2, 0, 0.0],
    ];
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errors = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://localhost:${PORT}/?scene=hideout&quality=${preset}&freeze=7&debug`);
    await page.waitForFunction(() => window.__NEON__?.frame && window.__NEON_DEBUG__?.teleport, null, { timeout: 120000 });
    await page.waitForTimeout(1500);
    await page.evaluate(() => window.__NEON_DEBUG__.setDoors(true));
    for (const [name, x, z, yaw, pitch] of views) {
      await page.evaluate(([a, b, c, d]) => window.__NEON_DEBUG__.teleport(a, b, c, d), [x, z, yaw, pitch]);
      await page.waitForTimeout(900);
      await page.screenshot({ path: join(OUT, `zone-${preset}-${name}.png`) });
      console.log(name, JSON.stringify(await page.evaluate(() => ({ zone: window.__NEON__.explore.zone, target: window.__NEON__.explore.target }))));
    }
    console.log(errors.length ? `ERRORS: ${errors.join(' | ')}` : 'no errors');
    await page.close();
  }
  for (const [preset, t, connect] of SET !== 'boot' ? [] : [['low', 3, false], ['low', 11, false], ['high', 3, false], ['high', 11, true]]) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(`http://localhost:${PORT}/?quality=${preset}&freeze=${t}`);
    await page.waitForSelector('.boot__prompt.is-ready', { timeout: 30000 });
    await page.waitForTimeout(1000);
    if (connect) {
      await page.keyboard.press('Enter');
      await page.waitForTimeout(1800);
    }
    await page.screenshot({ path: join(OUT, `${preset}-t${t}${connect ? '-diag' : ''}.png`) });
    await page.close();
  }
} finally {
  await browser.close();
  server.kill();
}
console.log('screenshots in', OUT);
