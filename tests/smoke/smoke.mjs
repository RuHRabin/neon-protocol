/**
 * Smoke test: serves the production build (dist/) and drives it in a real Chrome.
 *
 *   npm run build && npm run smoke
 *
 * Checks: boots without console errors, renders frames, boot log completes,
 * connect flow reaches the title screen (its System check is the old diagnostics panel), makes no request outside the local
 * server, works at every quality preset, honours reduced motion, and survives a
 * sandboxed iframe where storage is blocked; first-person walk-through of the Hideout:
 * movement, collision, doors, interactions, terminal, reading panel, pause menu, settings,
 * benchmark and a quality reload that keeps the player's place; the walk to the Data Center,
 * its rooms, terminals, saves and the way back. Screenshots go to tests/smoke/output/.
 *
 * Note: Chrome here renders WebGL in software (SwiftShader). Screenshots show
 * appearance only. Frame rates measured here say nothing about real hardware.
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = join(ROOT, 'tests/smoke/output');
const PORT = 4173;
const BASE = `http://localhost:${PORT}/`;
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
mkdirSync(OUT, { recursive: true });

const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass: Boolean(pass), detail: String(detail) });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};

// Run Vite's own entry with Node (not through npx) so kill() really stops the server.
const server = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
const waitForServer = async () => {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(BASE);
      if (r.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('preview server did not start');
};

// A second server on another port hosts a page that embeds the game in a sandboxed iframe.
const EMBED_PORT = 4174;
const embedServer = createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html' });
  // /nolock: the Hideout in a frame that may not capture the mouse (tests the drag-to-look fallback)
  const nolock = req.url?.startsWith('/nolock');
  const src = nolock ? `${BASE}?scene=hideout&quality=low` : BASE;
  res.end(`<!doctype html><body style="margin:0;background:#000">
    <iframe src="${src}" sandbox="allow-scripts${nolock ? '' : ' allow-pointer-lock'}" style="border:0;width:100vw;height:100vh"></iframe></body>`);
});

let browser;
/** Mission 1 finished (the exported save from the M4 section), the start of the M5 section. */
let m1Save;
/** The whole Hideout act finished (end of the M5 section), the start of the M6b section. */
let actSave;
/** Act 2 finished too (end of the M6c section), the start of the M7b section. */
let act2Save;
try {
  await waitForServer();
  await new Promise((r) => embedServer.listen(EMBED_PORT, r));
  browser = await chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
  });

  /** Opens a page and records console errors and every request URL. */
  const open = async (viewport, url, opts = {}) => {
    const ctx = await browser.newContext({ viewport, reducedMotion: opts.reducedMotion ?? 'no-preference' });
    const page = await ctx.newPage();
    const errors = [];
    const requests = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => requests.push(r.url()));
    page.on('requestfailed', (r) => errors.push(`request failed: ${r.url()}`));
    await page.goto(url, { waitUntil: 'load' });
    return { ctx, page, errors, requests };
  };
  const hooks = (page) => page.evaluate(() => window.__NEON__);

  // ---------------------------------------------------------------- 1. default boot (auto preset)
  {
    const { ctx, page, errors, requests } = await open({ width: 1280, height: 720 }, BASE);
    await page.waitForFunction(() => window.__NEON__?.ready === true, null, { timeout: 15000 });
    await page.waitForFunction(() => (window.__NEON__?.frames ?? 0) > 20, null, { timeout: 20000 });
    const h0 = await hooks(page);
    check('boots and renders frames', h0.frames > 20, `${h0.frames} frames, preset ${h0.preset}, GPU "${h0.gpu?.renderer}"`);
    check('software renderer is detected as software', h0.gpu?.software === true, h0.gpu?.renderer);
    check('auto preset falls back to Low on software rendering', h0.preset === 'low');

    await page.waitForSelector('.boot__prompt.is-ready', { timeout: 15000 });
    const logLines = await page.$$eval('.boot__log li', (els) => els.map((e) => e.textContent));
    check('boot log completes', logLines.length >= 6, `${logLines.length} lines`);
    check('boot log warns about software rendering', logLines.some((l) => /Software rendering/.test(l)));
    await page.waitForTimeout(900);
    await page.screenshot({ path: join(OUT, '01-boot-1280x720.png') });

    await page.keyboard.press('F3');
    await page.waitForTimeout(600);
    const perf = await page.textContent('.np-perf');
    const calls = Number(/draw calls (\d+)/.exec(perf ?? '')?.[1] ?? NaN);
    check('performance overlay opens with F3', Boolean(perf), (perf ?? '').split('\n').slice(1, 2).join(''));
    check('boot scene stays within the Low draw-call budget (≤150)', calls > 0 && calls <= 150, `${calls} draw calls`);
    await page.screenshot({ path: join(OUT, '02-boot-perf-overlay.png') });
    await page.keyboard.press('F3');

    await page.keyboard.press('Enter');
    const h1 = await hooks(page);
    check('connect moves the app state from boot to title', h1.state === 'title', h1.state);
    // M5b: the Hideout loads behind the boot screen, then the title menu appears over a live view of it
    await page.waitForFunction(() => window.__NEON__?.screen === 'title', null, { timeout: 120000 });
    await page.waitForTimeout(700);
    const titleItems = await page.$$eval('.title__menu button', (els) => els.filter((e) => !e.hidden).map((e) => e.textContent));
    const focused = await page.evaluate(() => document.activeElement?.textContent ?? '');
    const live = (await hooks(page)).explore;
    check('M5b: the title menu appears over a live Hideout view, keyboard focus on its first item', live?.titleView === true && titleItems.join('|') === 'New game|Load game|Codex|Settings|System check|Credits' && focused === 'New game', `${titleItems.join(', ')} · focus: ${focused}`);
    const f1 = (await hooks(page)).frames;
    await page.waitForTimeout(500);
    check('M5b: the view behind the title keeps rendering', (await hooks(page)).frames > f1);
    await page.keyboard.press('ArrowDown');
    // "Load game" is disabled with no saves, so ↓ goes past it
    check('M5b: ↓ moves through the title menu (skipping the disabled Load game)', (await page.evaluate(() => document.activeElement?.textContent)) === 'Codex');
    await page.screenshot({ path: join(OUT, '03-title-1280x720.png') });
    await page.click('.title__menu >> text=System check');
    await page.waitForSelector('.diag.is-open', { timeout: 5000 });
    await page.waitForTimeout(300);
    const rows = await page.$$eval('.diag__table tr', (els) => els.map((e) => e.getAttribute('data-row')));
    check('System check (from the title) lists 5 checks', rows.length === 5, rows.join(', '));
    await page.screenshot({ path: join(OUT, '03b-system-check-1280x720.png') });

    await page.click('.diag__actions button >> nth=1'); // 0 = Back
    await page.waitForFunction(() => /Mouse capture (works|is blocked)/.test(document.querySelector('.diag__status')?.textContent ?? ''), null, { timeout: 5000 });
    check('mouse-capture test finishes with a result', true, await page.textContent('.diag__status'));

    await page.click('.diag__actions button >> nth=4');
    await page.waitForFunction(() => /Report copied|Copy was blocked/.test(document.querySelector('.diag__status')?.textContent ?? ''), null, { timeout: 5000 });
    check('copy report gives feedback', true, await page.textContent('.diag__status'));

    await page.click('.diag__actions button >> nth=3');
    check('sound toggle responds', /Sound: off/.test((await page.textContent('.diag__actions button >> nth=3')) ?? ''));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    check('M5b: Esc closes the System check back to the title menu', !(await page.isVisible('.diag.is-open')) && (await hooks(page)).screen === 'title');
    await page.click('.title__menu >> text=Credits');
    const credits = (await page.textContent('.credits.is-on')) ?? '';
    check('M5b: Credits list the open-source parts with their licences', /three\.js/.test(credits) && /SIL Open Font License/.test(credits) && /MIT/.test(credits));
    await page.keyboard.press('Escape');
    await page.click('.title__menu >> text=Codex');
    await page.waitForSelector('.cdx.is-on', { timeout: 3000 });
    const empty = (await page.textContent('.cdx__detail')) ?? '';
    check('M5b: the codex opens from the title (no commands yet in a new game)', /No commands yet/.test(empty), empty.slice(0, 60));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    check('M5b: Esc closes the codex back to the title', !(await page.isVisible('.cdx.is-on')) && (await hooks(page)).screen === 'title');

    const outside = requests.filter((u) => !u.startsWith(BASE) && !u.startsWith('data:') && !u.startsWith('blob:'));
    check('no requests outside the game folder (offline-safe, no tracking)', outside.length === 0, outside.join(' ') || `${requests.length} local requests`);
    check('no console errors (default boot)', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---------------------------------------------------------------- 2. each preset forced by URL
  for (const preset of ['low', 'medium', 'high']) {
    const { ctx, page, errors } = await open({ width: 1920, height: 1080 }, `${BASE}?quality=${preset}`);
    await page.waitForFunction(() => (window.__NEON__?.frames ?? 0) > 15, null, { timeout: 30000 });
    await page.waitForSelector('.boot__prompt.is-ready', { timeout: 20000 });
    await page.waitForTimeout(900);
    const h = await hooks(page);
    check(`preset "${preset}" boots without errors`, h.preset === preset && errors.length === 0, errors.join(' | '));
    await page.screenshot({ path: join(OUT, `04-boot-${preset}-1920x1080.png`) });
    await ctx.close();
  }

  // ---------------------------------------------------------------- 3. reduced motion
  {
    const { ctx, page, errors } = await open({ width: 1280, height: 720 }, BASE, { reducedMotion: 'reduce' });
    const t0 = Date.now();
    await page.waitForSelector('.boot__prompt.is-ready', { timeout: 15000 });
    const ms = Date.now() - t0;
    check('reduced-motion: boot log is instant and error-free', errors.length === 0, `prompt ready after ${ms} ms`);
    await ctx.close();
  }

  // ---------------------------------------------------------------- 4. sandboxed iframe (storage blocked)
  {
    const { ctx, page } = await open({ width: 1280, height: 720 }, `http://localhost:${EMBED_PORT}/`);
    const frame = page.frames().find((f) => f.url().startsWith(BASE));
    const errors = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    if (!frame) {
      check('sandboxed iframe: game loads', false, 'iframe not found');
    } else {
      await frame.waitForSelector('.boot__prompt.is-ready', { timeout: 30000 });
      const log = await frame.$$eval('.boot__log li', (els) => els.map((e) => e.textContent).join(' / '));
      check('sandboxed iframe: boots, reports blocked storage, no errors', /Save storage blocked/.test(log) && errors.length === 0, errors.join(' | ') || 'storage blocked was reported');
      await page.screenshot({ path: join(OUT, '05-sandboxed-iframe.png') });
    }
    await ctx.close();
  }

  // ---------------------------------------------------------------- 6. title → New game → the intro → the stairwell
  {
    const { ctx, page, errors, requests } = await open({ width: 1280, height: 720 }, `${BASE}?quality=low`);
    await page.waitForSelector('.boot__prompt.is-ready', { timeout: 20000 });
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__NEON__?.screen === 'title', null, { timeout: 120000 });
    await page.waitForTimeout(500);
    await page.keyboard.press('Enter'); // "New game" has the focus
    await page.keyboard.press('Space'); // an impatient second press while the wipe runs
    await page.waitForFunction(() => window.__NEON__?.screen === 'intro', null, { timeout: 5000 });
    await page.waitForTimeout(800);
    check('v0.0.11: a second press on New game during the wipe starts the intro once, without errors', (await page.$$('.intro')).length === 1 && !errors.some((e) => /Illegal state transition/.test(e)), errors.join(' | ') || 'one intro');
    await page.waitForSelector('.intro__panel--nexus.is-on', { timeout: 5000 });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: join(OUT, '06-intro-nexus.png') });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    check('M5b: the first time, the intro cannot be skipped with Esc (it can be sped up)', (await hooks(page)).screen === 'intro' && !(await page.isVisible('text=skip intro')));
    const seen = new Set();
    for (let i = 0; i < 40 && (await hooks(page)).screen === 'intro'; i++) {
      seen.add(await page.evaluate(() => document.querySelector('.intro')?.dataset.panel));
      if (seen.has('kestrel') && !seen.has('shot')) {
        seen.add('shot');
        await page.waitForTimeout(1200);
        await page.screenshot({ path: join(OUT, '07-intro-kestrel.png') });
      }
      await page.keyboard.press('Space');
      await page.waitForTimeout(450);
    }
    await page.waitForFunction(() => window.__NEON__?.screen === null && window.__NEON__?.explore?.zone, null, { timeout: 15000 });
    const h2 = await hooks(page);
    check('M5b: the intro plays NEXUS → Kestrel → waking, and ends in the stairwell with the flashlight on', ['nexus', 'kestrel', 'wake'].every((k) => seen.has(k)) && h2.state === 'location' && h2.explore.zone === 'stair' && h2.explore.flashlight === true, `${[...seen].join(', ')} → ${h2.state}, ${h2.explore.zone}, flashlight ${h2.explore.flashlight}`);
    await page.waitForTimeout(1000);
    await page.screenshot({ path: join(OUT, '08-after-intro-stairwell.png') });
    await page.keyboard.press('f');
    await page.waitForTimeout(200);
    check('M5b: F switches the flashlight off', (await hooks(page)).explore.flashlight === false);
    const outside = requests.filter((u) => !u.startsWith(BASE) && !u.startsWith('data:') && !u.startsWith('blob:'));
    check('M3: the Hideout makes no requests outside the game folder', outside.length === 0, outside.join(' '));
    // second time: the title has a save now (the page-close autosave), New game asks first, the intro can be skipped
    await page.reload();
    await page.waitForSelector('.boot__prompt.is-ready', { timeout: 20000 });
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__NEON__?.screen === 'title', null, { timeout: 120000 });
    await page.waitForTimeout(500);
    const cont = await page.evaluate(() => document.activeElement?.textContent ?? '');
    await page.click('.title__menu >> text=New game');
    const asked = await page.isVisible('.title__confirm button >> text=Start a new game');
    check('M5b: with a save, the title leads with Continue and New game asks before starting', cont === 'Continue' && asked, `focus ${cont}, asked ${asked}`);
    await Promise.all([page.waitForNavigation({ timeout: 30000 }), page.click('.title__confirm button >> text=Start a new game')]);
    await page.waitForFunction(() => window.__NEON__?.screen === 'intro', null, { timeout: 120000 });
    await page.waitForSelector('text=skip intro', { timeout: 5000 });
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__NEON__?.screen === null && window.__NEON__?.state === 'location', null, { timeout: 5000 });
    check('M5b: after the first viewing, Esc skips the intro', true);
    check('M5b: no console errors through title, intro and new games', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---------------------------------------------------------------- 7. M1: style frame on Low — budgets, views, benchmark
  {
    const { ctx, page, errors } = await open({ width: 1280, height: 720 }, `${BASE}?scene=opsfloor&quality=low&bench=4`);
    await page.waitForFunction(() => window.__NEON__?.frame, null, { timeout: 90000 });
    await page.waitForTimeout(1500);
    const f = (await hooks(page)).frame;
    check('M1 Low: live screens within budget (≤4 animated)', f.animatedScreens <= 4 && f.screens > 0, JSON.stringify(f));
    check('M1 Low: no bloom on Low', f.bloom === false);
    check('M1 Low: dust within particle budget (≤200)', f.dust <= 200, `${f.dust}`);
    await page.keyboard.press('F3');
    await page.waitForTimeout(700);
    const perf = (await page.textContent('.np-perf')) ?? '';
    const calls = Number(/draw calls (\d+)/.exec(perf)?.[1] ?? NaN);
    const tris = Number(/tris (\d+)/.exec(perf)?.[1] ?? NaN);
    check('M1 Low: ops floor within draw-call budget (≤150)', calls > 0 && calls <= 150, `${calls} draw calls`);
    check('M1 Low: ops floor within triangle budget (≤150,000)', tris > 0 && tris <= 150000, `${tris} triangles`);
    await page.keyboard.press('F3');
    await page.screenshot({ path: join(OUT, '06-opsfloor-low.png') });
    for (const [key, view] of [['2', 'hud'], ['3', 'title'], ['1', 'clean']]) {
      await page.keyboard.press(key);
      await page.waitForTimeout(450);
      const v = await page.evaluate(() => document.querySelector('.sf')?.dataset.view);
      if (view !== 'clean') await page.screenshot({ path: join(OUT, `07-opsfloor-${view}-mockup.png`) });
      check(`M1: key ${key} switches to the ${view} view`, v === view, v);
    }
    await page.keyboard.press('b');
    await page.waitForSelector('.sf-bench.is-open', { timeout: 30000 });
    const report = (await page.textContent('.sf-bench__body')) ?? '';
    check('M1: benchmark runs to completion and shows a report', /fps average/.test(report) && /draw calls/.test(report), report.split('\n')[1] ?? '');
    check('M1: benchmark labels software rendering as not representative', /not representative/.test(report));
    await page.screenshot({ path: join(OUT, '08-benchmark-result.png') });
    check('M1 Low: no console errors in the style frame', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---------------------------------------------------------------- 8. M1: style frame on Medium and High
  for (const preset of ['medium', 'high']) {
    const { ctx, page, errors } = await open({ width: 1280, height: 720 }, `${BASE}?scene=opsfloor&quality=${preset}`);
    await page.waitForFunction(() => window.__NEON__?.frame, null, { timeout: 90000 });
    await page.waitForTimeout(1500);
    const f = (await hooks(page)).frame;
    const bloomOk = preset === 'high' ? f.bloom === true : f.bloom === false;
    check(`M1 ${preset}: loads without errors; bloom ${preset === 'high' ? 'on' : 'off'}`, bloomOk && errors.length === 0, errors.join(' | ') || JSON.stringify(f));
    await page.screenshot({ path: join(OUT, `09-opsfloor-${preset}.png`) });
    await ctx.close();
  }

  // ---------------------------------------------------------------- 10. M2: standalone NeonOS terminal (keyboard only)
  {
    const { ctx, page, errors, requests } = await open({ width: 1280, height: 720 }, `${BASE}?scene=terminal`);
    await page.waitForSelector('.term.is-open', { timeout: 15000 });
    const type = async (line) => {
      await page.keyboard.type(line, { delay: 2 });
      await page.keyboard.press('Enter');
    };
    const lastLines = (n) => page.$$eval('.term__output .term__line', (els, k) => els.slice(-k).map((e) => e.textContent), n);
    const h0 = await hooks(page);
    check('M2: terminal opens standalone without WebGL (state terminal)', h0.state === 'terminal' && h0.terminalOpen === true, h0.state);
    const banner = (await page.textContent('.term__output')) ?? '';
    check('M2: login banner and message of the day are shown', /NeonOS 0\.2/.test(banner) && /N U L L/.test(banner));

    await type('pwd');
    check('M2: pwd prints the home directory', (await lastLines(1))[0] === '/home/operator', (await lastLines(1)).join('|'));
    await type('ls');
    check('M2: ls lists the home directory', /README\.txt\s+notes/.test((await lastLines(1))[0] ?? ''), (await lastLines(1)).join('|'));
    await type('cd notes');
    const prompt = (await page.textContent('.term__prompt')) ?? '';
    check('M2: cd changes the prompt path', prompt === 'operator@null-ops:~/notes$ ', JSON.stringify(prompt));
    await type('cat day-2.txt');
    check('M2: cat prints a file', (await page.textContent('.term__output'))?.includes('ECHO') === true);
    await type('frobnicate');
    const errLine = await page.$eval('.term__output .term__line:last-child', (e) => ({ text: e.textContent, err: e.classList.contains('term__line--err') }));
    check('M2: errors use bash wording and error styling', errLine.text === 'bash: frobnicate: command not found' && errLine.err, JSON.stringify(errLine));

    await page.keyboard.press('ArrowUp');
    check('M2: ↑ recalls the previous command', (await page.inputValue('.term__input')) === 'frobnicate');
    await page.keyboard.press('ArrowDown');
    check('M2: ↓ returns to an empty line', (await page.inputValue('.term__input')) === '');
    await type('rm day-2.txt');
    const rmLine = await page.$eval('.term__output .term__line:last-child', (e) => e.textContent);
    check('M6a: the ops terminal has no rm (the Data Center\'s commands live on its machines; mission files are safe)', rmLine === 'bash: rm: command not found', rmLine);

    await page.keyboard.type('cat day-', { delay: 2 });
    await page.keyboard.press('Tab');
    check('M2: Tab completes the common start of file names', (await page.inputValue('.term__input')) === 'cat day-');
    await page.keyboard.press('Tab');
    check('M2: second Tab lists the choices', (await lastLines(1))[0] === 'day-1.txt  day-2.txt', (await lastLines(1)).join('|'));
    await page.keyboard.type('1', { delay: 2 });
    await page.keyboard.press('Tab');
    check('M2: Tab completes a unique file name', (await page.inputValue('.term__input')) === 'cat day-1.txt ');
    await page.keyboard.press('Control+c');
    check('M2: Ctrl+C cancels the line', (await page.inputValue('.term__input')) === '' && /\^C$/.test((await lastLines(1))[0] ?? ''));

    await type('ls -la ~ | cat > /tmp/home.txt && cat /tmp/home.txt');
    check('M2: pipes and redirection work through the UI', /README\.txt/.test((await page.textContent('.term__output')) ?? ''));
    await page.keyboard.press('Control+l');
    check('M2: Ctrl+L clears the screen', (await page.$$('.term__output .term__line')).length === 0);
    await type('clear');
    await page.keyboard.press('Escape');
    check('M2: Esc does not leave the standalone terminal', (await hooks(page)).state === 'terminal');
    await page.screenshot({ path: join(OUT, '10-terminal-standalone.png') });
    const outside = requests.filter((u) => !u.startsWith(BASE) && !u.startsWith('data:') && !u.startsWith('blob:'));
    check('M2: terminal makes no requests outside the game folder', outside.length === 0, outside.join(' '));
    check('M2: no console errors in the terminal', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---------------------------------------------------------------- 11. M2: terminal inside the Hideout style frame
  {
    const { ctx, page, errors } = await open({ width: 1280, height: 720 }, `${BASE}?scene=opsfloor&quality=low`);
    await page.waitForFunction(() => window.__NEON__?.frame, null, { timeout: 90000 });
    await page.keyboard.press('t');
    await page.waitForSelector('.term.is-open', { timeout: 5000 });
    check('M2: T opens the terminal from the Hideout (location → terminal)', (await hooks(page)).state === 'terminal');
    const framesBefore = (await hooks(page)).frames;
    await page.keyboard.type('2', { delay: 2 });
    await page.waitForTimeout(400);
    const view = await page.evaluate(() => document.querySelector('.sf')?.dataset.view);
    check('M2: typing in the terminal does not trigger game keys', view === 'clean' && (await page.inputValue('.term__input')) === '2', view);
    await page.keyboard.press('Control+u');
    await page.keyboard.type('ls /usr/bin', { delay: 2 });
    await page.keyboard.press('Enter');
    check('M2: commands run in the Hideout terminal', /mkdir/.test((await page.textContent('.term__output')) ?? ''));
    await page.screenshot({ path: join(OUT, '11-terminal-in-hideout.png') });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    const h = await hooks(page);
    check('M2: Esc returns to the Hideout (terminal → location)', h.state === 'location' && h.terminalOpen === false, h.state);
    check('M2: the render loop kept running and resumes', h.frames > framesBefore, `${framesBefore} → ${h.frames}`);
    await page.keyboard.press('t');
    await page.waitForSelector('.term.is-open', { timeout: 5000 });
    check('M2: reopening keeps the session (history survives)', /ls \/usr\/bin/.test((await page.textContent('.term__output')) ?? ''));
    check('M2: no console errors with the terminal in the Hideout', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---------------------------------------------------------------- 12. M2: no WebGL → terminal still available
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await ctx.addInitScript(() => {
      // simulate a browser where WebGL can't start
      const orig = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
        return /webgl/.test(String(type)) ? null : orig.call(this, type, ...rest);
      };
    });
    const page = await ctx.newPage();
    await page.goto(BASE);
    await page.waitForSelector('.fatal', { timeout: 15000 });
    await page.click('.fatal .np-btn--primary');
    await page.waitForSelector('.term.is-open', { timeout: 5000 });
    await page.keyboard.type('pwd', { delay: 2 });
    await page.keyboard.press('Enter');
    const last = await page.$eval('.term__output .term__line:last-child', (e) => e.textContent);
    check('M2: without WebGL the error panel offers the terminal, and it works', last === '/home/operator', last);
    await ctx.close();
  }

  // ---------------------------------------------------------------- 13. M3: first-person walk-through on Low
  {
    const meta = JSON.parse(readFileSync(join(ROOT, 'public/models/hideout/hideout-meta.json'), 'utf8'));
    const zoneCentre = (id) => {
      const z = meta.zones.find((zn) => zn.id === id);
      return [(z.min[0] + z.max[0]) / 2, (z.min[1] + z.max[1]) / 2];
    };
    const { ctx, page, errors, requests } = await open({ width: 960, height: 540 }, `${BASE}?scene=hideout&quality=low&debug&bench=4`);
    await page.waitForFunction(() => window.__NEON__?.explore?.zone && window.__NEON_DEBUG__?.teleport, null, { timeout: 120000 });
    await page.waitForTimeout(800);
    const ex = async () => (await hooks(page)).explore;
    const teleport = (x, z, yaw = 0, pitch = 0) => page.evaluate((a) => window.__NEON_DEBUG__.teleport(...a), [x, z, yaw, pitch]);
    /** Stand `dist` metres from an interactable (towards `from`, default its room's centre) and look straight at it. */
    const faceTarget = async (id, dist = 1.2, from) => {
      const it = meta.interactables.find((i) => i.id === id);
      const [cx, cz] = from ?? zoneCentre(it.zone);
      const dx = cx - it.pos[0];
      const dz = cz - it.pos[2];
      const len = Math.hypot(dx, dz) || 1;
      const px = it.pos[0] + (dx / len) * (dist + it.radius * 0.5);
      const pz = it.pos[2] + (dz / len) * (dist + it.radius * 0.5);
      const yaw = Math.atan2(-(it.pos[0] - px), -(it.pos[2] - pz));
      const pitch = Math.atan2(it.pos[1] - 1.62, Math.hypot(it.pos[0] - px, it.pos[2] - pz));
      await teleport(px, pz, yaw, pitch);
      await page.waitForTimeout(400);
    };
    const press = async (key, holdMs = 120) => {
      await page.keyboard.down(key);
      await page.waitForTimeout(holdMs);
      await page.keyboard.up(key);
      await page.waitForTimeout(250);
    };

    const e0 = await ex();
    check('M3: spawns in the stairwell, controls card and look hint shown', e0.zone === 'stair' && (await page.isVisible('.hud-controls.is-on')) && (await page.isVisible('.hud-hint.is-on')), JSON.stringify({ zone: e0.zone, look: e0.lookMode }));
    await page.screenshot({ path: join(OUT, '13-hideout-spawn-low.png') });
    const f = (await hooks(page)).frame;
    check('M3 Low: effects within budget (≤4 animated screens, ≤200 dust, ≤40 sprites, no bloom)', f.animatedScreens <= 4 && f.dust <= 200 && f.sprites <= 40 && !f.bloom, JSON.stringify(f));

    // mouse look: pointer lock where the browser allows it, otherwise drag-to-look
    const yaw0 = (await ex()).yaw;
    await page.mouse.click(480, 270);
    await page.waitForTimeout(600);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(480 - i * 20, 270, { steps: 1 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    const lookNow = await ex();
    check('M3: moving the mouse turns the view', Math.abs(lookNow.yaw - yaw0) > 0.1, `look mode ${lookNow.lookMode}, yaw ${yaw0.toFixed(2)} → ${lookNow.yaw.toFixed(2)}`);
    await page.keyboard.press('Escape'); // release a captured mouse (opens the pause menu)…
    await page.waitForTimeout(400);
    if ((await hooks(page)).paused) await page.click('.pm .np-btn >> text=Resume'); // …and resume
    await page.waitForTimeout(300);
    await teleport(-5.0, 6.4, 0, 0);

    // walk forward into the ops floor
    await page.keyboard.down('w');
    const reached = await page.waitForFunction(() => window.__NEON__.explore.zone === 'ops', null, { timeout: 30000 }).then(() => true, () => false);
    await page.keyboard.up('w');
    check('M3: W walks the player from the stairwell into the ops floor', reached, JSON.stringify((await ex()).pos));
    await page.waitForTimeout(300);
    check('M3: entering a room shows its name', ((await page.textContent('.hud-zone__name')) ?? '') === 'Ops floor');
    const au = (await ex()).audio;
    check('M3b: audio starts after the first click (context running, room tone, hums, music)', au?.started && au.context === 'running' && au.loops >= 6 && au.chords >= 1, JSON.stringify({ started: au?.started, context: au?.context, loops: au?.loops, chords: au?.chords }));
    check('M3b: footsteps play while walking', au?.footsteps >= 1, `${au?.footsteps} steps on the 1.5 m walk, ${au?.played} sounds played, ${au?.skipped} skipped by the voice limit`);
    // across the stairwell puddle: the steps should splash
    const stepsBefore = au.footsteps;
    await teleport(-6.1, 6.4, -Math.PI / 2); // facing +x, along the puddle
    await page.keyboard.down('w');
    await page.waitForFunction((n) => window.__NEON__.explore.audio.footsteps >= n + 3 || window.__NEON__.explore.pos[0] > -3.9, stepsBefore, { timeout: 20000 }).catch(() => undefined);
    await page.keyboard.up('w');
    const wet = (await ex()).audio;
    check('M3b: walking through the puddle splashes (surface: water)', wet.footsteps > stepsBefore && wet.lastSurface === 'water', `${wet.footsteps - stepsBefore} steps, last on ${wet.lastSurface}`);
    check('M3b: the room tone follows the player into the ops floor', au?.zone === 'ops', au?.zone);

    // collision: walk into the solid west wall
    await teleport(-6.0, 0.2, Math.PI / 2);
    await page.keyboard.down('w');
    await page.waitForTimeout(2500);
    await page.keyboard.up('w');
    const wallX = (await ex()).pos[0];
    check('M3: walls stop the player (west wall at x = −7.0)', wallX >= -7.0 + 0.29 && wallX < -6.4, `x = ${wallX.toFixed(3)}`);

    // screens and signs must not be upside down (glTF UVs need flipY = false on their canvases)
    const flipped = await page.evaluate(() => {
      const bad = [];
      window.__NEON_DEBUG__.scene.traverse((o) => {
        const map = o.material?.map;
        if (map?.isCanvasTexture && /^screen_/.test(o.name) && map.flipY !== false) bad.push(o.name);
      });
      return bad;
    });
    check('M3: screen and sign textures use the glTF orientation (not upside down)', flipped.length === 0, flipped.join(', ') || 'all screens ok');

    // F3 budgets in the busiest view
    await teleport(-4.6, 4.0, -0.82, -0.04);
    await page.waitForTimeout(600);
    await page.keyboard.press('F3');
    await page.waitForTimeout(700);
    const perf = (await page.textContent('.np-perf')) ?? '';
    const calls = Number(/draw calls (\d+)/.exec(perf)?.[1] ?? NaN);
    const tris = Number(/tris (\d+)/.exec(perf)?.[1] ?? NaN);
    check('M3 Low: ops-floor view within draw-call budget (≤150)', calls > 0 && calls <= 150, `${calls} draw calls`);
    check('M3 Low: ops-floor view within triangle budget (≤150,000)', tris > 0 && tris <= 150000, `${tris} triangles`);
    await page.keyboard.press('F3');

    // read the crew board
    await faceTarget('crew_board', 1.0);
    check('M3: looking at the crew board shows an [E] prompt', (await ex()).target === 'crew_board' && (await page.isVisible('.hud-prompt.is-on')), (await ex()).target);
    await page.screenshot({ path: join(OUT, '14-hideout-prompt.png') });
    await press('e');
    const readerText = (await page.textContent('.hud-reader__body')) ?? '';
    check('M3: E opens the reading panel with the board text', (await ex()).readerOpen && /Relay 3 dropped/.test(readerText));
    await page.screenshot({ path: join(OUT, '15-hideout-reader.png') });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    const afterRead = await hooks(page);
    check('M3: Esc closes the reading panel without pausing', !afterRead.explore.readerOpen && afterRead.state === 'location' && !afterRead.paused, afterRead.state);

    // info note and a locked hatch
    await faceTarget('holo_table', 0.9);
    await press('e');
    check('M3: E on the holo-table shows a one-line note', /Standby mode/.test((await page.textContent('.hud-note.is-on')) ?? ''));
    await faceTarget('hatch', 1.2, [-5.9, -5.0]);
    await press('e');
    check('M3: the blast hatch is locked and says why', /Sealed from the other side/.test((await page.textContent('.hud-note.is-on')) ?? ''));

    // the ops terminal (the first time, Kestrel's briefing comes first)
    await faceTarget('ops_terminal', 0.8);
    await press('e');
    const briefed = await page.waitForSelector('.brief.is-on', { timeout: 5000 }).then(() => true, () => false);
    check('M4: E at the ECHO console starts Kestrel\'s briefing (location → dialog)', briefed && (await hooks(page)).state === 'dialog');
    await page.keyboard.press('Space');
    await page.keyboard.press('Enter');
    const termOpen = await page.waitForSelector('.term.is-open', { timeout: 5000 }).then(() => true, () => false);
    check('M3: accepting opens the NeonOS terminal (dialog → terminal)', termOpen && (await hooks(page)).state === 'terminal');
    await page.keyboard.type('whoami', { delay: 2 });
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
    check('M3: the console runs commands', /operator/.test((await page.textContent('.term__output')) ?? ''));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    const back = await hooks(page);
    check('M3: Esc leaves the terminal back to walking (not the pause menu)', back.state === 'location' && !back.paused && !back.terminalOpen, back.state);

    // the bunk-room door (press)
    await faceTarget('door_bunk', 1.0, [-5.5, 3.3]);
    await press('e');
    await page.waitForTimeout(1200);
    check('M3: E opens the bunk-room door', ((await ex()).doors.door_bunk ?? 0) > 0.99, JSON.stringify((await ex()).doors));
    await teleport(-6.3, 3.3, Math.PI / 2);
    await page.keyboard.down('w');
    const inBunk = await page.waitForFunction(() => window.__NEON__.explore.zone === 'bunk', null, { timeout: 20000 }).then(() => true, () => false);
    await page.keyboard.up('w');
    check('M3: the player walks through the open door into the bunks', inBunk);
    await page.screenshot({ path: join(OUT, '16-hideout-bunks.png') });

    // the generator-bay door (hold)
    await teleport(1.9, 4.0, Math.PI);
    await page.keyboard.down('w');
    await page.waitForTimeout(2500);
    await page.keyboard.up('w');
    const shutZ = (await ex()).pos[2];
    check('M3: the shut generator door blocks the way', shutZ < 5.0, `z = ${shutZ.toFixed(3)}`);
    await faceTarget('door_gen', 0.9, [1.9, 3.0]);
    await press('e', 200);
    check('M3: tapping E does not force the heavy door', ((await ex()).doors.door_gen ?? 0) === 0);
    await page.keyboard.down('e');
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(OUT, '17-hideout-hold-door.png') });
    const opened = await page.waitForFunction(() => (window.__NEON__.explore.doors.door_gen ?? 0) > 0.5, null, { timeout: 20000 }).then(() => true, () => false);
    await page.keyboard.up('e');
    check('M3: holding E forces the generator door open', opened);
    const doorSounds = (await ex()).audio;
    check('M3b: the heavy door makes sound while forced (more sounds played)', doorSounds.played > au.played, `${au.played} → ${doorSounds.played}`);
    await page.waitForFunction(() => (window.__NEON__.explore.doors.door_gen ?? 0) >= 1, null, { timeout: 20000 }).catch(() => undefined);
    await teleport(1.9, 4.2, Math.PI);
    await page.keyboard.down('w');
    const inGen = await page.waitForFunction(() => window.__NEON__.explore.zone === 'gen', null, { timeout: 20000 }).then(() => true, () => false);
    await page.keyboard.up('w');
    check('M3: the player walks into the generator bay', inGen);

    // pause menu and settings
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    const paused = await hooks(page);
    check('M3: Esc opens the pause menu (location → paused)', paused.state === 'paused' && paused.paused && (await page.isVisible('.pm.is-on')), paused.state);
    await page.waitForTimeout(300);
    const pa = (await ex()).audio;
    check('M3b: pausing dims the view and ducks ambience and music', pa?.ducked === true && (await page.evaluate(() => document.querySelector('#scene').classList.contains('is-dimmed'))));
    check('M3: the pause menu shows only its main page at first', !(await page.isVisible('#pm-fov')) && !(await page.isVisible('.pm .np-btn >> text=Apply quality and reload')));
    await page.screenshot({ path: join(OUT, '18-pause-menu.png') });
    await page.click('.pm .np-btn >> text=Settings');
    await page.evaluate(() => {
      const r = document.querySelector('#pm-fov');
      r.value = '85';
      r.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.screenshot({ path: join(OUT, '19-pause-settings.png') });
    const busBefore = (await ex()).audio.buses.ambience;
    await page.evaluate(() => {
      const r = document.querySelector('#pm-ambience');
      r.value = '0.2';
      r.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.waitForTimeout(200);
    const busAfter = (await ex()).audio.buses.ambience;
    check('M3b: the ambience slider changes the ambience bus', busAfter < busBefore, `${busBefore.toFixed(3)} → ${busAfter.toFixed(3)}`);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('neon-protocol:settings') ?? '{}'));
    check('M3: settings apply and are saved', saved.fov === 85, JSON.stringify(saved));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    check('M3: Esc in a settings page goes back to the menu', (await page.isVisible('.pm .np-btn >> text=Resume')) && !(await page.isVisible('#pm-fov')));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    const resumed = await hooks(page);
    check('M3: Esc again resumes play', resumed.state === 'location' && !resumed.paused, resumed.state);
    await page.waitForTimeout(400);
    check('M3b: resuming restores the view and the sound', (await ex()).audio.ducked === false && !(await page.evaluate(() => document.querySelector('#scene').classList.contains('is-dimmed'))));
    await page.keyboard.press('m');
    await page.waitForTimeout(150);
    const muted = (await ex()).audio.buses.master;
    await page.keyboard.press('m');
    await page.waitForTimeout(150);
    check('M3b: M mutes and unmutes everything (master bus)', muted === 0 && (await ex()).audio.buses.master > 0, `muted master ${muted}`);

    // benchmark from the pause menu (whole-Hideout route)
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    await page.click('.pm .np-btn >> text=Run benchmark');
    await page.waitForSelector('.bench-panel', { timeout: 60000 });
    const report = (await page.textContent('.bench-panel__report')) ?? '';
    const peakCalls = Number(/(\d+) draw calls/.exec(report)?.[1] ?? NaN);
    const peakTris = Number(/(\d+) triangles/.exec(report)?.[1] ?? NaN);
    check('M3: whole-Hideout benchmark runs from the pause menu', /full route/.test(report) && /fps average/.test(report), report.split('\n')[1] ?? '');
    check('M3 Low: benchmark peak frame within budgets (≤150 calls, ≤150k triangles)', peakCalls <= 150 && peakTris <= 150000, `${peakCalls} calls, ${peakTris} triangles`);
    await page.screenshot({ path: join(OUT, '20-benchmark-hideout.png') });
    await page.click('.bench-panel .np-btn >> text=Close');

    // quality change keeps the player's place
    const before = (await ex()).pos;
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    await page.click('.pm .np-btn >> text=Settings');
    await page.selectOption('#pm-quality', 'medium');
    await Promise.all([page.waitForNavigation({ timeout: 30000 }), page.click('.pm .np-btn >> text=Apply quality and reload')]);
    await page.waitForFunction(() => window.__NEON__?.explore?.zone, null, { timeout: 120000 });
    const after = await hooks(page);
    const moved = Math.hypot(after.explore.pos[0] - before[0], after.explore.pos[2] - before[2]);
    check('M3: changing quality reloads on the new preset and keeps the player\'s place', after.preset === 'medium' && moved < 0.6 && (after.explore.doors.door_gen ?? 0) === 1, `preset ${after.preset}, moved ${moved.toFixed(2)} m, gen door ${after.explore.doors.door_gen}`);

    const outside = requests.filter((u) => !u.startsWith(BASE) && !u.startsWith('data:') && !u.startsWith('blob:'));
    check('M3: no requests outside the game folder during play', outside.length === 0, outside.join(' '));
    check('M3: no console errors during the walk-through', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---------------------------------------------------------------- 14. M3: Medium and High in first person
  for (const preset of ['medium', 'high']) {
    const { ctx, page, errors } = await open({ width: 1280, height: 720 }, `${BASE}?scene=hideout&quality=${preset}&debug`);
    await page.waitForFunction(() => window.__NEON__?.explore?.zone && window.__NEON_DEBUG__?.teleport, null, { timeout: 120000 });
    await page.evaluate(() => window.__NEON_DEBUG__.teleport(-4.6, 4.0, -0.82, -0.04));
    await page.waitForTimeout(1500);
    const f = (await hooks(page)).frame;
    const bloomOk = preset === 'high' ? f.bloom === true : f.bloom === false;
    check(`M3 ${preset}: first person loads without errors; bloom ${preset === 'high' ? 'on' : 'off'}`, bloomOk && errors.length === 0, errors.join(' | ') || JSON.stringify(f));
    await page.screenshot({ path: join(OUT, `21-hideout-${preset}.png`) });
    await ctx.close();
  }

  // ---------------------------------------------------------------- 15. M3: reduced motion in first person
  {
    const { ctx, page, errors } = await open({ width: 960, height: 540 }, `${BASE}?scene=hideout&quality=low`, { reducedMotion: 'reduce' });
    await page.waitForFunction(() => window.__NEON__?.explore?.zone, null, { timeout: 120000 });
    await page.keyboard.down('w');
    await page.waitForTimeout(1500);
    const ys = [];
    for (let i = 0; i < 8; i++) {
      ys.push((await hooks(page)).explore.pos[1]);
      await page.waitForTimeout(90);
    }
    await page.keyboard.up('w');
    check('M3: reduced motion: no head-bob while walking, no errors', errors.length === 0 && new Set(ys.map((y) => y.toFixed(3))).size === 1, ys.map((y) => y.toFixed(3)).join(' '));
    await ctx.close();
  }

  // ---------------------------------------------------------------- 16. M3: mouse capture blocked → drag to look
  {
    const { ctx, page } = await open({ width: 960, height: 540 }, `http://localhost:${EMBED_PORT}/nolock`);
    const frame = page.frames().find((f) => f.url().startsWith(BASE));
    const errors = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    if (!frame) {
      check('M3: drag-to-look where mouse capture is blocked', false, 'iframe not found');
    } else {
      await frame.waitForFunction(() => window.__NEON__?.explore?.zone, null, { timeout: 120000 });
      const yaw0 = await frame.evaluate(() => window.__NEON__.explore.yaw);
      await page.mouse.move(480, 270);
      await page.mouse.down();
      for (let i = 1; i <= 10; i++) await page.mouse.move(480 - i * 20, 270, { steps: 1 });
      await page.mouse.up();
      await page.waitForTimeout(400);
      const e = await frame.evaluate(() => window.__NEON__.explore);
      const hint = await frame.evaluate(() => document.querySelector('.hud-hint')?.textContent ?? '');
      check('M3: where mouse capture is blocked, dragging looks around and the hint says so', e.lookMode === 'drag' && Math.abs(e.yaw - yaw0) > 0.1 && /drag/.test(hint), `mode ${e.lookMode}, yaw ${yaw0.toFixed(2)} → ${e.yaw.toFixed(2)}, hint "${hint}"`);
      // Chrome itself logs the refused capture as an error; that line is expected here and nothing else is.
      const other = errors.filter((m) => !/Blocked pointer lock .* sandboxed/.test(m));
      check('M3: no console errors in the blocked-capture frame (other than Chrome\'s own "blocked pointer lock" notice)', other.length === 0, other.join(' | '));
    }
    await ctx.close();
  }

  // ---------------------------------------------------------------- 17. M4: a mission start to finish, save and reload
  {
    const meta = JSON.parse(readFileSync(join(ROOT, 'public/models/hideout/hideout-meta.json'), 'utf8'));
    const it = meta.interactables.find((i) => i.id === 'ops_terminal');
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, acceptDownloads: true });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    const URL_PLAY = `${BASE}?scene=hideout&quality=low&debug`;
    const ready = () => page.waitForFunction(() => window.__NEON__?.explore?.zone && window.__NEON_DEBUG__?.teleport && window.__NEON__?.game?.flow, null, { timeout: 120000 });
    const G = () => page.evaluate(() => window.__NEON__);
    const atConsole = async () => {
      const px = it.pos[0] - 0.85;
      const pz = it.pos[2] + 0.55;
      const yaw = Math.atan2(-(it.pos[0] - px), -(it.pos[2] - pz));
      const pitch = Math.atan2(it.pos[1] - 1.62, Math.hypot(it.pos[0] - px, it.pos[2] - pz));
      await page.evaluate((a) => window.__NEON_DEBUG__.teleport(...a), [px, pz, yaw, pitch]);
      await page.waitForTimeout(400);
      await page.keyboard.press('e');
    };
    const type = async (line) => {
      await page.keyboard.type(line, { delay: 3 });
      await page.keyboard.press('Enter');
      await page.waitForTimeout(150);
    };
    const mission = async () => (await G()).game.missions['hideout-01-cold-boot'];

    await page.goto(`${URL_PLAY}&new`);
    await ready();
    check('M4: a new game starts with Mission 1 waiting, nothing saved yet', (await mission()).status === 'available' && (await G()).game.lastSave === null);
    await atConsole();
    await page.waitForSelector('.brief.is-on', { timeout: 5000 });
    const typingAtFirst = await page.evaluate(() => !document.querySelector('.brief').classList.contains('is-done'));
    await page.keyboard.press('Space');
    const allShown = await page.evaluate(() => document.querySelector('.brief').classList.contains('is-done') && document.querySelectorAll('.brief__obj.is-on').length === 3);
    check('M4: the briefing types out, Space shows all of it with the 3 objectives', typingAtFirst && allShown);
    await page.waitForTimeout(500); // let the entrance fade finish
    await page.screenshot({ path: join(OUT, '22-briefing.png') });
    await page.keyboard.press('Enter');
    await page.waitForSelector('.term.is-open .echo', { timeout: 5000 });
    await page.waitForFunction(() => document.activeElement?.classList.contains('term__input'), null, { timeout: 5000 });
    const started = await mission();
    check('M4: accepting starts the mission and opens the terminal with ECHO\'s panel', started.status === 'active' && started.current === 0 && (await G()).game.lastSave?.reason === 'mission started');

    await type('LS');
    const tip = await page.textContent('.echo__tip');
    check('M4: ECHO explains a common mistake in plain words', /lower case/.test(tip ?? ''), tip);
    await type('cat');
    const waitTip = (await page.textContent('.echo__tip')) ?? '';
    await page.keyboard.press('Control+c');
    await type("echo 'hello");
    const quoteTip = (await page.textContent('.echo__tip')) ?? '';
    const quotePrompt = await page.textContent('.term.is-open .term__prompt');
    await page.keyboard.press('Control+c');
    await page.waitForTimeout(80);
    const backPrompt = await page.textContent('.term.is-open .term__prompt');
    check(
      'M9a: a command that waits and a quote that is still open are explained, and Ctrl+C brings the prompt back',
      /cat was given no file.*Ctrl\+C/.test(waitTip) && quotePrompt === '> ' && /single quote/.test(quoteTip) && /operator@null-ops/.test(backPrompt ?? '') && !/quote/.test((await page.textContent('.echo__tip')) ?? '') && (await mission()).current === 0,
      `${waitTip} | ${quoteTip} | ${backPrompt}`,
    );
    await type('ls');
    await type('cat README.txt');
    check('M4: reading the README completes objective 1 (and autosaves)', (await mission()).current === 1 && (await G()).game.lastSave?.reason === 'objective complete');
    await page.click('.echo__hintbtn');
    await page.waitForTimeout(150);
    const hintShown = (await page.$$('.echo__hint')).length === 1;
    await type('cd /opt/echo');
    check('M4: the hint shows and typing continues without clicking back (objective 2 done)', hintShown && (await mission()).current === 2);
    await type('mkdir ~/proof');
    await page.screenshot({ path: join(OUT, '23-terminal-echo-panel.png') });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    const objText = await page.textContent('.hud-objective.is-on .hud-objective__text');
    check('M4: back in the world, the HUD shows the current objective', (await G()).state === 'location' && /wake log/.test(objText ?? ''), objText);

    // ---- reload in the middle of the mission
    await page.evaluate(() => window.__NEON__.game.lastSave); // the last autosave happened on objective 2
    await page.reload();
    await ready();
    const mid = await mission();
    check('M4: after a reload the mission continues where it was (objective 3 of 3)', mid.status === 'active' && mid.current === 2, JSON.stringify(mid));
    await atConsole();
    const directTerm = await page.waitForSelector('.term.is-open', { timeout: 5000 }).then(() => true, () => false);
    check('M4: with a mission running, the console opens the terminal directly', directTerm && !(await page.isVisible('.brief')));
    await page.waitForFunction(() => document.activeElement?.classList.contains('term__input'), null, { timeout: 5000 }); // it takes the keyboard one frame later
    await type('ls ~');
    const out = (await page.textContent('.term__output')) ?? '';
    await page.keyboard.press('ArrowUp');
    const recalled = await page.inputValue('.term__input');
    await page.keyboard.press('Control+u');
    check('M4: the machine was saved: files made before the reload are there, and the history too', /proof/.test(out) && recalled === 'ls ~', `history recall: ${recalled}`);
    await type('cat core/wake.log');
    await page.waitForSelector('.deb.is-on', { timeout: 8000 });
    const done = await G();
    check('M4: reading the wake log completes the mission: debrief with XP', done.game.missions['hideout-01-cold-boot'].status === 'complete' && done.game.xp === 140 && done.state === 'dialog', `xp ${done.game.xp}`);
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(OUT, '24-debrief.png') });
    await page.keyboard.press('Enter');
    await page.waitForTimeout(1200);
    const after = await G();
    check('M4: continuing returns to the world, where ECHO wakes', after.state === 'location' && after.explore.echoAwake === true);
    await page.screenshot({ path: join(OUT, '25-echo-awake.png') });

    // ---- reload after finishing: the world remembers
    await page.reload();
    await ready();
    const fin = await G();
    check('M4: after another reload, the mission stays complete and ECHO stays awake', fin.game.missions['hideout-01-cold-boot'].status === 'complete' && fin.explore.echoAwake === true && fin.game.xp === 140);

    // ---- save & load page: export, new game, load, import
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    await page.click('.pm .np-btn >> text=Save & load');
    const slotText = (await page.textContent('.pm-slots')) ?? '';
    check('M4: the save page lists slot 1 as the finished mission', /Slot 1/.test(slotText) && /Done: Cold Boot/.test(slotText), slotText.slice(0, 80));
    await page.screenshot({ path: join(OUT, '26-save-slots.png') });
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }), page.click('.pm-slot >> nth=0 >> text=Export')]);
    const exportedPath = await download.path();
    const exported = JSON.parse(readFileSync(exportedPath, 'utf8'));
    m1Save = readFileSync(exportedPath, 'utf8'); // the M5 section starts from this game
    check('M4: export downloads a save file with the whole machine inside', exported.v === 1 && exported.machines['null-ops']?.vfs?.nodes?.length > 30 && /^neon-protocol-save-[0-9-]+\.json$/.test(download.suggestedFilename()), download.suggestedFilename());
    await Promise.all([page.waitForNavigation({ timeout: 30000 }), page.click('.pm .np-btn >> text=New game')]);
    // M5b: a new game plays the intro first (this context hasn't seen it: speed through with Space)
    await page.waitForFunction(() => window.__NEON__?.screen === 'intro', null, { timeout: 120000 });
    while ((await page.evaluate(() => window.__NEON__?.screen)) === 'intro') {
      await page.keyboard.press('Space');
      await page.waitForTimeout(300);
    }
    await ready();
    const fresh = await G();
    check('M4: "New game" starts over in another slot and keeps the old save', fresh.game.slot === 2 && fresh.game.missions['hideout-01-cold-boot'].status === 'available' && (await page.evaluate(() => !!localStorage.getItem('neon-protocol:save:1'))), `slot ${fresh.game.slot}`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    await page.click('.pm .np-btn >> text=Save & load');
    await page.setInputFiles('.pm input[type=file]', { name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{"v":1,"player":"nope"}') });
    await page.waitForFunction(() => !/Checking/.test(document.querySelector('.pm-slots + .pm-note')?.textContent ?? 'Checking'), null, { timeout: 5000 });
    const refusal = (await page.textContent('.pm-slots + .pm-note')) ?? '';
    check('M4: importing a damaged file is refused with a reason, nothing changes', /damaged|not a NEON/.test(refusal) && (await G()).game.slot === 2, refusal);
    await Promise.all([page.waitForNavigation({ timeout: 30000 }), page.setInputFiles('.pm input[type=file]', exportedPath)]);
    await ready();
    const imported = await G();
    check('M4: importing the exported file brings the finished game back', imported.game.missions['hideout-01-cold-boot'].status === 'complete' && imported.explore.echoAwake === true && imported.game.slot === 2);

    // ---- the boot screen offers to continue
    await page.goto(BASE);
    await page.waitForSelector('.boot__prompt.is-ready', { timeout: 20000 });
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__NEON__?.screen === 'title', null, { timeout: 120000 });
    const saveLine = (await page.textContent('.title__save')) ?? '';
    check('M4: with a save, the title offers Continue (with the save described) and a new game', (await page.isVisible('.title__menu >> text=Continue')) && (await page.isVisible('.title__menu >> text=New game')) && /Slot 2 · Done: Cold Boot/.test(saveLine), saveLine);
    check('M4: no console errors through the mission, saves and reloads', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---------------------------------------------------------------- M5: Missions 2–5 and the world reactions
  if (m1Save) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    const meta = JSON.parse(readFileSync(join(ROOT, 'public/models/hideout/hideout-meta.json'), 'utf8'));
    const URL_PLAY = `${BASE}?scene=hideout&quality=low&debug`;
    const ready = () => page.waitForFunction(() => window.__NEON__?.explore?.zone && window.__NEON_DEBUG__?.teleport && window.__NEON__?.game?.flow, null, { timeout: 120000 });
    const G = () => page.evaluate(() => window.__NEON__);
    const M = async (n) => (await G()).game.missions[['', 'hideout-01-cold-boot', 'hideout-02-lights-out', 'hideout-03-dead-drop', 'hideout-04-signal', 'hideout-05-way-out'][n]];
    const teleport = (x, z, yaw = 0, pitch = 0) => page.evaluate((a) => window.__NEON_DEBUG__.teleport(...a), [x, z, yaw, pitch]);
    /** Stand at (x, z) and look at a point. */
    const lookAt = async (x, z, [tx, ty, tz]) => {
      await teleport(x, z, Math.atan2(-(tx - x), -(tz - z)), Math.atan2(ty - 1.62, Math.hypot(tx - x, tz - z)));
      await page.waitForTimeout(300);
    };
    const pos = (id) => meta.interactables.find((i) => i.id === id).pos;
    const note = async () => (await page.textContent('.hud-note.is-on').catch(() => '')) ?? '';
    const type = async (line) => {
      await page.keyboard.type(line, { delay: 2 });
      await page.keyboard.press('Enter');
      await page.waitForTimeout(150);
    };
    const toConsole = async () => {
      const it = pos('ops_terminal');
      await lookAt(it[0] - 0.85, it[2] + 0.55, it);
      await page.keyboard.press('e');
    };
    const accept = async () => {
      await page.waitForSelector('.brief.is-on', { timeout: 5000 });
      await page.keyboard.press('Space');
      await page.keyboard.press('Enter');
      await page.waitForSelector('.term.is-open .echo', { timeout: 5000 });
      await page.waitForFunction(() => document.activeElement?.classList.contains('term__input'), null, { timeout: 5000 });
    };
    const debriefThenWorld = async () => {
      await page.waitForSelector('.deb.is-on', { timeout: 15000 });
      await page.waitForTimeout(400);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(600);
    };
    const walk = async (ms) => {
      await page.keyboard.down('w');
      await page.waitForTimeout(ms);
      await page.keyboard.up('w');
      await page.waitForTimeout(200);
    };

    await page.goto(BASE);
    await page.evaluate((s) => {
      localStorage.setItem('neon-protocol:save:1', s);
      localStorage.setItem('neon-protocol:save:last', '1');
    }, m1Save);
    await page.goto(URL_PLAY);
    await ready();
    await page.mouse.click(640, 360);
    const g0 = await G();
    check('M5: the saved game loads with Mission 1 done and the Hideout on battery', g0.game.missions['hideout-01-cold-boot'].status === 'complete' && g0.explore.reactions.power === 'off');

    // ---- before Mission 2: the shutter blocks the workshop; breaker C is locked out
    await teleport(-6.4, -2.1, Math.PI / 2, 0);
    await page.screenshot({ path: join(OUT, '30-shutter-closed.png') });
    await walk(1200);
    const blockedX = (await G()).explore.pos[0];
    check('M5: the workshop shutter blocks the way while there is no power', blockedX > -7.2 + 0.12 + 0.2 && (await G()).explore.zone === 'ops', `x = ${blockedX.toFixed(2)}`);
    await lookAt(4.2, 8.6, [4.615, 1.4, 8.6]);
    const c0 = (await G()).explore.target;
    await page.keyboard.press('e');
    await page.waitForTimeout(250);
    check('M5: breaker C in the bay is tripped and locked out before the mission', c0 === 'breaker_c' && /locked out/.test(await note()), `${c0}: ${await note()}`);

    // ---- Mission 2 "Lights Out"
    await toConsole();
    await accept();
    await type('cd /srv/power');
    await type('ls -l breakers');
    await type('cat breakers/C.log');
    const m2 = await M(2);
    check('M5 Mission 2: the terminal objectives complete by state (absolute cd, then the newest log)', m2.status === 'active' && m2.current === 2, JSON.stringify(m2));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    await lookAt(4.2, 8.6, [4.615, 1.4, 8.6]);
    check('M5: a note shown before the terminal is gone when you come back', !(await page.isVisible('.hud-note.is-on')), await note());
    await page.screenshot({ path: join(OUT, '31-breaker-before.png') });
    const prompt = (await page.textContent('.hud-prompt.is-on').catch(() => '')) ?? '';
    await page.keyboard.press('e');
    await page.waitForTimeout(300);
    const r1 = await G();
    check('M5 Mission 2: throwing breaker C by hand completes the mission and the power comes on', /Throw breaker/.test(prompt) && r1.game.missions['hideout-02-lights-out'].status === 'complete' && r1.explore.reactions.power === 'run' && r1.game.flow.actions.includes('breaker_c'), `${prompt} / ${r1.explore.reactions.power}`);
    await page.waitForTimeout(2600);
    await lookAt(1.9, 5.8, [3.0, 2.6, 9.5]);
    await page.screenshot({ path: join(OUT, '32-generator-bay-powering.png') });
    await debriefThenWorld();
    const r2 = await G();
    check('M5 Mission 2: the debrief follows once the lights are up; the shutter rolled up', r2.explore.reactions.power === 'done' && (r2.explore.doors.shutter_work ?? 0) > 0.99 && r2.state === 'location', JSON.stringify(r2.explore.doors));
    await lookAt(1.9, 5.8, [3.0, 2.6, 9.5]);
    await page.screenshot({ path: join(OUT, '33-generator-bay-powered.png') });
    await teleport(-6.4, -2.1, Math.PI / 2, 0);
    await walk(1500);
    check('M5 Mission 2: with power, the player walks into the workshop', (await G()).explore.zone === 'work', (await G()).explore.zone);
    await teleport(-3.2, -2.1, Math.PI / 2, 0.02);
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(OUT, '34-workshop-open.png') });

    // ---- Mission 3 "Dead Drop"
    await toConsole();
    await accept();
    for (const l of ['ls -a', 'cat ~/.handoff/README', 'cat ~/.handoff/kestrel.history', 'cd /var/spool/relay', 'ls -a', 'cd .drop', 'cat notes.txt']) await type(l);
    check('M5 Mission 3: the decoy does not count (3 of 4 done)', (await M(3)).current === 3);
    await type('cat .msg-1104');
    await debriefThenWorld();
    await page.waitForTimeout(1500);
    const r3 = await G();
    check('M5 Mission 3: the hidden drop completes it; Kestrel\'s live note glows on the crew board', r3.game.missions['hideout-03-dead-drop'].status === 'complete' && r3.explore.reactions.crew === 'done');
    await lookAt(3.3, 0.7, [4.9, 2.27, 0.6]);
    await page.screenshot({ path: join(OUT, '35-crew-board-live.png') });

    // ---- Mission 4 "Signal"
    await toConsole();
    await page.waitForSelector('.brief.is-on', { timeout: 5000 });
    const live = await page.evaluate(() => document.querySelector('.brief').classList.contains('is-live'));
    await page.keyboard.press('Space');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.term.is-open .echo', { timeout: 5000 });
    await page.waitForFunction(() => document.activeElement?.classList.contains('term__input'), null, { timeout: 5000 });
    await type('cat /srv/relay/SPEC');
    await type('mkdir /srv/relay/outbox/ops/manifest');
    check('M5 Mission 4: a mistaken mkdir fails (no outbox yet) and nothing counts', (await M(4)).current === 1);
    await type('mkdir -p /srv/relay/outbox/ops /srv/relay/outbox/crew/kestrel /srv/relay/outbox/crew/operator');
    await type('mkdir /srv/relay/outbox/ops/manifest');
    await type('rmdir /srv/relay/outbox/ops/manifest');
    await type('touch /srv/relay/outbox/ops/manifest');
    check('M5 Mission 4: a folder made by mistake can be removed with rmdir, then the file made', (await M(4)).current === 3);
    await type('echo operator online > /srv/relay/outbox/crew/operator/hello');
    await debriefThenWorld();
    await page.waitForTimeout(3200);
    const r4 = await G();
    check('M5 Mission 4: building the outbox completes it; the relay mast rises and the city map lights up', r4.game.missions['hideout-04-signal'].status === 'complete' && r4.explore.reactions.relay === 'done', `live briefing: ${live}`);
    check('M5: from Mission 4, Kestrel\'s briefings are marked live', live === true);
    await lookAt(0.6, 2.6, [3.2, 2.2, 3.0]);
    await page.screenshot({ path: join(OUT, '36-relay-mast-and-holo.png') });

    // ---- Mission 5 "Way Out"
    await toConsole();
    await accept();
    await type('cat /srv/hatch/README');
    await type('ls -l /var/log/nexus');
    await type('cat /var/log/nexus/seal.log');
    await type('cat /var/log/nexus/seal.log.1');
    await type('echo 4471 > /srv/hatch/override');
    check('M5 Mission 5: the expired code does not count', (await M(5)).current === 2);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    await lookAt(-5.9, -7.6, pos('hatch'));
    await page.keyboard.press('e');
    await page.waitForTimeout(250);
    check('M5 Mission 5: the hatch rejects a wrong code, and says where to look', /rejected/.test(await note()), await note());
    await toConsole();
    await page.waitForSelector('.term.is-open', { timeout: 5000 });
    await page.waitForFunction(() => document.activeElement?.classList.contains('term__input'), null, { timeout: 5000 });
    await type('echo 7319 > /srv/hatch/override');
    check('M5 Mission 5: the code still in force is accepted by the controller', (await M(5)).current === 3);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    await lookAt(-5.9, -7.0, pos('hatch'));
    await page.keyboard.press('e');
    await page.waitForTimeout(1600);
    await page.screenshot({ path: join(OUT, '37-hatch-opening.png') });
    await lookAt(-5.9, -12.8, pos('way_out'));
    await page.keyboard.press('e');
    await page.waitForTimeout(250);
    const waitNote = (await page.textContent('.hud-toast').catch(() => '')) ?? '';
    check('M6b: running for the Data Center before the debrief: the door waits for Kestrel', (await G()).explore.location === 'hideout' && (await G()).travel.trips === 0 && /transmission is coming in/.test(waitNote), waitNote);
    await debriefThenWorld();
    await page.waitForSelector('.act.is-on', { timeout: 5000 });
    const actText = (await page.textContent('.act')) ?? '';
    check('M5b: after the last debrief, the act-complete screen sums up the act', /The Hideout/.test(actText) && /5\/5/.test(actText) && (await G()).screen === 'act', actText.slice(0, 80));
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(OUT, '39-act-complete.png') });
    await page.keyboard.press('Enter'); // "Back to the Hideout" has the focus
    await page.waitForTimeout(300);
    const r5 = await G();
    check('M5 Mission 5: opening the hatch completes the act; the seal dies and the hatch slides open', r5.game.missions['hideout-05-way-out'].status === 'complete' && r5.explore.reactions.hatch === 'done' && (r5.explore.doors.door_hatch ?? 0) > 0.99);
    await teleport(-5.9, -7.6, 0, 0);
    await walk(2200);
    check('M5: the player walks through the open hatch into the service corridor', (await G()).explore.zone === 'beyond', (await G()).explore.zone);
    await teleport(-5.9, -5.0, 0, 0.03);
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(OUT, '38-hatch-open.png') });

    // ---- the world remembers all of it
    await page.reload();
    await ready();
    const rr = await G();
    const all = Object.entries(rr.game.missions).filter(([id]) => id.startsWith('hideout')).every(([, m]) => m.status === 'complete');
    check('M5: after a reload, the whole act stays done and every reaction is restored at once', all && rr.explore.reactions.power === 'done' && rr.explore.reactions.crew === 'done' && rr.explore.reactions.relay === 'done' && rr.explore.reactions.hatch === 'done' && rr.explore.doors.shutter_work === 1 && rr.explore.doors.door_hatch === 1, JSON.stringify(rr.explore.reactions));
    check('M5: XP for the whole act (Mission 1 used one hint)', rr.game.xp === 140 + 200 + 200 + 225 + 325, `xp ${rr.game.xp}`);
    await toConsole();
    await page.waitForSelector('.term.is-open', { timeout: 5000 });
    const idle = (await page.textContent('.echo')) ?? '';
    check('M5: with the act complete, ECHO\'s panel says so (no "next update" placeholder)', /Hideout act is complete/.test(idle), idle.slice(0, 120));
    await page.waitForFunction(() => document.activeElement?.classList.contains('term__input'), null, { timeout: 5000 });
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__NEON__?.state === 'location', null, { timeout: 3000 });
    await page.waitForTimeout(300);

    // ---- M5b: the operations board, the codex, lore, the sandbox, quitting to the title
    await lookAt(-5.6, 0.95, [-6.86, 2.0, 0.95]);
    const boardTarget = (await G()).explore.target;
    await page.screenshot({ path: join(OUT, '40-operations-board.png') });
    await page.keyboard.press('e');
    await page.waitForSelector('.cdx.is-on', { timeout: 3000 });
    const rec = (await page.textContent('.cdx__record')) ?? '';
    check('M5b: E on the operations board opens the codex record: 5 operations complete', boardTarget === 'ops_board' && (rec.match(/Complete/g) ?? []).length === 5, `${boardTarget}: ${rec.slice(0, 100)}`);
    await page.screenshot({ path: join(OUT, '41-codex-record.png') });
    await page.click('.cdx__tab >> text=Commands');
    await page.click('.cdx__item[data-id="cd"]');
    const cdText = (await page.textContent('.cdx__detail')) ?? '';
    const cdUses = Number(/used successfully (\d+) time/.exec(cdText)?.[1] ?? NaN);
    check('M5b: the codex counts successful uses of each command and credits the mission that taught it', cdUses >= 4 && /Novice|Practised|Mastered/.test(cdText) && /Learned in: Cold Boot/.test(cdText), cdText.slice(0, 140));
    await page.screenshot({ path: join(OUT, '42-codex-command.png') });
    await page.click('.cdx__tab >> text=Sandbox');
    await page.waitForSelector('.term.is-open', { timeout: 3000 });
    await page.waitForFunction(() => document.activeElement?.classList.contains('term__input'), null, { timeout: 3000 });
    await type('mkdir sandbox-only');
    await type('ls');
    const sandboxOut = (await page.textContent('.term.is-open .term__output')) ?? '';
    // M6a: the Data Center's commands work in the sandbox, with grep's colours on the terminal
    await type('clear');
    await type('cp README.txt sandbox-only/copy.txt && mv sandbox-only/copy.txt sandbox-only/moved.txt');
    await type('find . -name "*.txt"');
    await type('grep -n STEPS sandbox-only/moved.txt README.txt');
    await type('rm -rv sandbox-only');
    await type('grep -c Kestrel notes/day-1.txt notes/nope.txt');
    const m6Out = (await page.textContent('.term.is-open .term__output')) ?? '';
    const hits = await page.$$eval('.term.is-open .term__output .t-r.t-bold', (els) => els.map((e) => e.textContent));
    await page.screenshot({ path: join(OUT, '43-sandbox-m6a.png') });
    check(
      'M6a: the sandbox has cp, mv, rm, find and grep: copy, move, find, coloured grep matches, remove',
      /Every command works here/.test(sandboxOut) && /\.\/sandbox-only\/moved\.txt/.test(m6Out) && /sandbox-only\/moved\.txt:\d+:/.test(m6Out) && /README\.txt:\d+:/.test(m6Out) &&
        /removed directory 'sandbox-only'/.test(m6Out) && /grep: notes\/nope\.txt: No such file or directory/.test(m6Out) && hits.includes('STEPS'),
      `${hits.join(',')} | ${m6Out.slice(0, 260)}`,
    );
    // M7a: permissions, scripts and sudo in the sandbox
    await type('clear');
    await type('id');
    await type('echo "echo hatch open" > open.sh');
    await type('./open.sh');
    const m7Tip = await page.evaluate(() => document.querySelector('.term.is-open .term__output').textContent);
    await type('chmod u+x open.sh && ls -l open.sh && ./open.sh');
    await type('cat /home/kestrel/plans.txt');
    await type('sudo cat /home/kestrel/plans.txt');
    await type('sudo chown kestrel open.sh; chmod 777 open.sh');
    const m7Out = (await page.textContent('.term.is-open .term__output')) ?? '';
    await page.screenshot({ path: join(OUT, '43b-sandbox-m7a.png') });
    check(
      'M7a: the sandbox has permissions, scripts and sudo: refused, allowed with chmod, read with sudo, given away with chown',
      /uid=1000\(operator\)/.test(m7Out) && /bash: \.\/open\.sh: Permission denied/.test(m7Tip) && /-rwxr--r-- 1 operator/.test(m7Out) && /hatch open/.test(m7Out.split('rwxr--r--')[1] ?? '') &&
        /cat: \/home\/kestrel\/plans\.txt: Permission denied/.test(m7Out) && /Not for operators\. Yet\./.test(m7Out) && /changing permissions of 'open\.sh': Operation not permitted/.test(m7Out),
      m7Out.slice(-300),
    );
    // M8a: the practice network: travelling, the prompt, copying, a cable switched on, coming back
    await type('clear');
    const promptNow = () => page.textContent('.term.is-open .term__prompt');
    await type('ip -br addr');
    await type('ping -c 2 board');
    await type('ssh board && echo "back on $(1)"'.replace('$(1)', '$HOSTNAME'));
    const away = await promptNow();
    await type('ls logs');
    await page.screenshot({ path: join(OUT, '43c-sandbox-m8a.png') });
    await type('exit');
    const back = await promptNow();
    await type('scp board:logs/visits.log . && grep -c gate visits.log');
    await type('ssh kiosk');
    await type('ping -c 1 yard-cam');
    await type('sudo ip link set eth1 up; ssh -q yard-cam hostname');
    const m8Out = (await page.textContent('.term.is-open .term__output')) ?? '';
    await page.screenshot({ path: join(OUT, '43d-sandbox-m8a.png') });
    check(
      'M8a: the sandbox has a network: addresses, ping, ssh moves the prompt to another machine and exit brings it back, scp',
      /operator@board/.test(away ?? '') && /operator@null-ops/.test(back ?? '') && /2 packets transmitted, 2 received, 0% packet loss/.test(m8Out) && /visits\.log/.test(m8Out) &&
        /Connection to board closed\./.test(m8Out) && /back on null-ops/.test(m8Out) && /visits\.log +100%/.test(m8Out),
      `${away} | ${back} | ${m8Out.slice(-400)}`,
    );
    check(
      'M8a: a machine without ssh refuses, an unknown way is said so, and an interface switched on opens it',
      /port 22: Connection refused/.test(m8Out) && /Destination Net Unreachable/.test(m8Out) && /hostname.*yard-cam$/s.test(m8Out.trim()),
      m8Out.slice(-300),
    );
    // M9a: scripts that ask and wait, unfinished commands, Ctrl+C, services, top and nano
    await type('clear');
    const termText = () => page.textContent('.term.is-open .term__output');
    const rows = () => page.$$eval('.term.is-open .term__row', (els) => els.map((e) => e.textContent));
    await type('cd practice');
    await type('./hello.sh');
    const asked = await promptNow();
    await type('Ada');
    await type('for i in 1 2; do');
    const second = await promptNow();
    await type('echo "round $i"; sleep 0.3');
    await type('done');
    const running = await promptNow();
    const hintsNow = await page.textContent('.term.is-open .term__hints');
    await page.waitForFunction(() => /\$ $/.test(document.querySelector('.term.is-open .term__prompt').textContent), null, { timeout: 5000 });
    await page.screenshot({ path: join(OUT, '43e-sandbox-m9a-script.png') });
    const scriptOut = (await termText()) ?? '';
    check(
      'M9a: a script asks a question, a loop goes over several lines with the prompt "> ", and sleeps while the terminal waits',
      asked === 'Who is there? ' && /Who is there\? Ada\s*Hello, Ada\. You are on null-ops\./.test(scriptOut) && second === '> ' && running === '' && /Ctrl\+C/.test(hintsNow ?? '') && /round 1\s*round 2/.test(scriptOut),
      `${asked} | ${second} | ${running} | ${hintsNow} | ${scriptOut.slice(-200)}`,
    );
    await type("read -n 1 -p 'y/n? ' k; echo [$k]");
    await page.keyboard.type('y');
    await type("read -s -p 'word: ' p; echo [$p]");
    await page.keyboard.type('open');
    const hidden = await page.evaluate(() => getComputedStyle(document.activeElement).color);
    await page.keyboard.press('Enter');
    await type("read -t 0.4 -p 'quick: ' q; echo [$q] $?");
    await page.waitForTimeout(700);
    const short = (await termText()) ?? '';
    check(
      'M9a: read takes one key, hides a word, and gives up in time, each on the line it asked on',
      /y\/n\? y\[y\]/.test(short) && /word: \[open\]/.test(short) && hidden === 'rgba(0, 0, 0, 0)' && /quick: \[\] 142/.test(short),
      `${hidden} · ${short.slice(-170)}`,
    );
    await type('while true; do echo busy; done');
    await page.waitForTimeout(400);
    await page.keyboard.press('Control+c');
    await type('echo "status $?"');
    const stopped = (await termText()) ?? '';
    const lineCount = await page.$$eval('.term.is-open .term__output > div', (els) => els.length);
    check('M9a: Ctrl+C stops a loop that never ends, and the page stays usable', /\^C.*status 130/s.test(stopped) && lineCount <= 2000, `${lineCount} lines · ${stopped.slice(-80)}`);
    await type('clear');
    await type('systemctl --failed');
    await type('sudo journalctl -u kettle');
    const why = (await termText()) ?? '';
    await page.screenshot({ path: join(OUT, '43f-sandbox-m9a-services.png') });
    await type('nano kettle.conf');
    await page.waitForSelector('.term.is-app .term__row');
    for (const k of ['ArrowDown', 'End', 'Backspace', 'Backspace']) await page.keyboard.press(k);
    await page.keyboard.type('yes');
    const editing = await rows();
    await page.screenshot({ path: join(OUT, '43g-sandbox-m9a-nano.png') });
    await page.keyboard.press('Control+o');
    await page.keyboard.press('Enter');
    const wrote = (await rows()).join('\n');
    await page.keyboard.press('Control+x');
    await page.waitForFunction(() => document.activeElement?.classList.contains('term__input'), null, { timeout: 3000 });
    await type('sudo systemctl start kettle; systemctl is-active kettle');
    const boiling = (await termText()) ?? '';
    check(
      'M9a: the journal says why a service failed, nano mends its file, and the service starts',
      /kettle\.service loaded failed failed/.test(why) && /water=no/.test(why) && editing.includes('water=yes ') && /Wrote 3 lines/.test(wrote) && /active$/.test(boiling.trim()) && !/inactive$/.test(boiling.trim()),
      `${editing.slice(0, 4).join(' / ')} | ${wrote.match(/\[ .* \]/)?.[0]} | ${boiling.slice(-60)}`,
    );
    await type('top');
    await page.waitForSelector('.term.is-app .term__row');
    const top1 = await rows();
    await page.screenshot({ path: join(OUT, '43h-sandbox-m9a-top.png') });
    const fits = await page.evaluate(() => {
      const app = document.querySelector('.term__app').getBoundingClientRect();
      return [...document.querySelectorAll('.term__row')].every((r) => r.getBoundingClientRect().bottom <= app.bottom + 1);
    });
    await page.keyboard.press('q');
    await type('sudo pkill moth; pgrep moth; sleep 2.5; pgrep moth');
    await page.waitForFunction(() => /\$ $/.test(document.querySelector('.term.is-open .term__prompt').textContent), null, { timeout: 6000 });
    const cameBack = ((await termText()) ?? '').trim();
    await type('sudo systemctl stop moth; pgrep moth; echo "gone: $?"');
    check(
      'M9a: top shows the busiest process first and fits the screen; a killed service comes back, a stopped one does not',
      /^top - /.test(top1[0] ?? '') && /moth/.test(top1[7] ?? '') && fits && /pgrep moth\s*\d+$/.test(cameBack) && /gone: 1/.test((await termText()) ?? ''),
      `${top1[7]} | fits ${fits} | ${cameBack.slice(-60)}`,
    );
    await type('cd');
    await type('ssh board');
    await page.keyboard.press('Control+d');
    const afterD = await promptNow();
    await type('exit');
    await page.waitForSelector('.cdx.is-on', { timeout: 3000 });
    check('M8a: Ctrl+D logs out, and exit at the terminal\u2019s own prompt leaves it', /operator@null-ops/.test(afterD ?? '') && (await G()).screen === 'codex', String(afterD));
    await page.click('.cdx__tab >> text=Sandbox').catch(() => undefined);
    await page.waitForSelector('.term.is-open', { timeout: 3000 });
    await page.waitForFunction(() => document.activeElement?.classList.contains('term__input'), null, { timeout: 3000 }); // it takes the keyboard one frame later
    await page.keyboard.press('Escape');
    await page.waitForSelector('.cdx.is-on', { timeout: 3000 });
    check('M5b: the sandbox is a separate practice copy (nothing reaches the game)', /sandbox-only/.test(sandboxOut) && (await G()).screen === 'codex' && !(await page.evaluate(() => JSON.stringify(window.__NEON__.game).includes('sandbox-only'))));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    check('M5b: closing the codex returns to walking', (await G()).screen === null && (await G()).state === 'location');
    const it = pos('crew_board');
    await lookAt(it[0] - 1.2, it[2], it);
    await page.keyboard.press('e');
    await page.waitForTimeout(250);
    const toast = (await page.textContent('.hud-toast').catch(() => '')) ?? '';
    await page.keyboard.press('Escape');
    check('M5b: reading the crew board adds it to the codex lore', /New codex entry/.test(toast), toast);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.pm.is-on', { timeout: 3000 });
    const before = (await G()).explore.pos;
    await page.click('.pm .np-btn >> text=Quit to title');
    await page.waitForFunction(() => window.__NEON__?.screen === 'title', null, { timeout: 5000 });
    const t = await G();
    check('M5b: Quit to title goes back to the live title screen without reloading (saved first)', t.state === 'title' && t.explore.titleView === true && t.game.lastSave?.reason === 'title');
    await page.screenshot({ path: join(OUT, '43-title-after-act.png') });
    await page.click('.title__menu >> text=Continue');
    await page.waitForFunction(() => window.__NEON__?.state === 'location', null, { timeout: 5000 });
    await page.waitForTimeout(300);
    const after = (await G()).explore.pos;
    check('M5b: Continue hands the view back where the player stood', Math.hypot(after[0] - before[0], after[2] - before[2]) < 0.05, JSON.stringify({ before, after }));
    check('M5: no console errors through Missions 2–5 and the reload', errors.length === 0, errors.join(' | '));
    actSave = await page.evaluate(() => localStorage.getItem(`neon-protocol:save:${localStorage.getItem('neon-protocol:save:last')}`));
    await ctx.close();
  }

  // ---------------------------------------------------------------- M6b: the Data Center
  if (actSave) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();
    const errors = [];
    const missing = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('response', (r) => r.status() >= 400 && missing.push(r.url()));
    const dc = JSON.parse(readFileSync(join(ROOT, 'public/models/datacenter/datacenter-meta.json'), 'utf8'));
    const G = () => page.evaluate(() => window.__NEON__);
    const ready = (where) => page.waitForFunction((w) => window.__NEON__?.explore?.zone && window.__NEON__.explore.location === w && window.__NEON_DEBUG__?.teleport && window.__NEON__.game?.flow && !window.__NEON__.travel?.busy, where, { timeout: 120000 });
    const lookAt = async (x, z, [tx, ty, tz]) => {
      await page.evaluate((a) => window.__NEON_DEBUG__.teleport(...a), [x, z, Math.atan2(-(tx - x), -(tz - z)), Math.atan2(ty - 1.62, Math.hypot(tx - x, tz - z))]);
      await page.waitForTimeout(350);
    };
    const pos = (id) => dc.interactables.find((i) => i.id === id).pos;
    const walk = async (ms) => {
      await page.keyboard.down('w');
      await page.waitForTimeout(ms);
      await page.keyboard.up('w');
      await page.waitForTimeout(150);
    };
    const shot = (n) => page.screenshot({ path: join(OUT, n) });
    const terminal = async () => {
      await page.waitForSelector('.term.is-open .echo', { timeout: 5000 });
      await page.waitForFunction(() => document.activeElement?.classList.contains('term__input'), null, { timeout: 5000 });
    };
    const type = async (line) => {
      await page.keyboard.type(line, { delay: 2 });
      await page.keyboard.press('Enter');
      await page.waitForTimeout(150);
    };
    const perf = async () => {
      await page.keyboard.press('F3');
      await page.waitForTimeout(700);
      const t = (await page.textContent('.np-perf')) ?? '';
      await page.keyboard.press('F3');
      const n = (re) => Number(re.exec(t)?.[1] ?? NaN);
      return { calls: n(/draw calls (\d+)/), tris: n(/tris (\d+)/), textures: n(/textures (\d+)/), geometries: n(/geometries (\d+)/) };
    };
    await page.addInitScript((s) => {
      if (localStorage.getItem('neon-protocol:save:last')) return;
      localStorage.setItem('neon-protocol:save:1', s);
      localStorage.setItem('neon-protocol:save:last', '1');
    }, actSave);
    await page.goto(`${BASE}?scene=hideout&quality=low&debug`);
    await ready('hideout');

    // ---- through the hatch, on foot, to the end of the corridor
    await lookAt(-5.9, -8.6, [-5.9, 1.3, -13.9]);
    await walk(3400);
    const end = (await G()).explore;
    check('M6b: past the hatch the service corridor can be walked to its end', end.zone === 'beyond' && end.pos[2] < -12.6, JSON.stringify(end.pos));
    check('M6b: the door at its end offers the way on', end.target === 'way_out', `${end.target}: ${end.prompt}`);
    await lookAt(-5.9, -11.6, [-5.9, 1.3, -13.9]);
    await shot('50-service-corridor-end.png');
    // The sign was blank from M5a to M6a: is the lit lettering really in front of the player's eyes?
    const sign = await page.evaluate(async () => {
      const o = window.__NEON_DEBUG__.scene.getObjectByName('screen_dc_0');
      o.updateWorldMatrix(true, false);
      const n = o.geometry.getAttribute('normal');
      const e = o.matrixWorld.elements;
      return { z: e[14], faces: e[2] * n.getX(0) + e[6] * n.getY(0) + e[10] * n.getZ(0) };
    });
    check('M6b: the Data Center sign hangs in front of its case and faces the corridor', sign.z > -13.96 && sign.faces > 0.9, JSON.stringify(sign));
    await lookAt(-5.9, -12.8, [-5.9, 1.3, -13.9]);
    await page.keyboard.press('e');
    await page.keyboard.press('Escape'); // an impatient player: must not open a menu between two places
    await ready('datacenter');
    await page.waitForTimeout(900);
    const arr = await G();
    check('M6b: E on it leads into the Data Center: entrance, facing in, walking', arr.state === 'location' && arr.explore.zone === 'dc_entry' && Math.abs(arr.explore.yaw) < 0.01 && !arr.paused, JSON.stringify({ zone: arr.explore.zone, state: arr.state }));
    const leftHideout = arr.travel.left;
    check('M6b: arriving saves the game', arr.game.lastSave?.reason === 'arrived');
    const over = (await page.textContent('.hud-zone')) ?? '';
    check('M6b: the room name says where you are', /Abandoned Data Center/.test(over) && /Service entrance/.test(over), over);
    check('M6b: with the hall door shut, only the entrance is drawn', arr.explore.drawn.join() === 'dc_entry', arr.explore.drawn.join());
    await shot('51-dc-entrance.png');

    // ---- walk in through the first door
    await walk(2600);
    await page.waitForTimeout(200);
    check('M6b: the hall door stops the player until it is opened', (await G()).explore.zone === 'dc_entry' && (await G()).explore.target === 'door_dc_entry', JSON.stringify((await G()).explore.pos));
    await page.keyboard.press('e');
    await page.waitForTimeout(1100);
    await walk(2200);
    const hall = (await G()).explore;
    check('M6b: E opens it, and the player walks into the server hall', hall.zone === 'dc_hall' && hall.doors.door_dc_entry === 1, hall.zone);
    check('M6b: the hall draws what is behind glass and arches, not what is behind the shut plant door', ['dc_hall', 'dc_noc', 'dc_vault', 'dc_tape'].every((z) => hall.drawn.includes(z)) && !hall.drawn.includes('dc_cool'), hall.drawn.join());
    await lookAt(-0.75, -8.75, [0.35, 1.66, -16]);
    await shot('52-dc-server-hall.png');
    const inHall = await perf();
    check('M6b Low: the view down the server hall stays well under 150 draw calls', inHall.calls > 0 && inHall.calls <= 100 && inHall.tris < 40000, `${inHall.calls} draw calls, ${inHall.tris} triangles`);

    // ---- collisions and steps
    await lookAt(0, -12, [3, 1.6, -12]);
    await walk(1500);
    check('M6b: racks are solid', (await G()).explore.pos[0] < 1.2, JSON.stringify((await G()).explore.pos));
    const au = (await G()).explore.audio;
    check('M6b: its own sound runs: hall room tone, raised-floor steps, several machines humming', au?.started === true && au.zone === 'dc_hall' && au.lastSurface === 'tile' && au.loops >= 9, JSON.stringify({ zone: au?.zone, surface: au?.lastSurface, loops: au?.loops }));

    // ---- the storage server
    const cart = pos('dc_store_terminal');
    await lookAt(cart[0] - 1.1, cart[2], cart);
    await shot('53-dc-crash-cart.png');
    await page.keyboard.press('e');
    await page.waitForSelector('.brief.is-on', { timeout: 5000 });
    check('M6c: the storage server brings Kestrel\'s first briefing of the act', /Night Shift/.test((await page.textContent('.brief')) ?? ''));
    await page.keyboard.press('Space');
    await page.keyboard.press('Enter');
    await terminal();
    await type('hostname');
    await type('clear');
    await type('cat README.txt');
    await type('find /srv/inbox -name "*.tmp"');
    await type('rm /srv/inbox/*.tmp');
    await type('cp /srv/archive/2089/relay-map.txt .');
    await type('mv relay-map.txt relays.txt');
    await type('grep -n WARDEN relays.txt');
    const out = (await page.textContent('.term.is-open .term__output')) ?? '';
    const marks = await page.$$eval('.term.is-open .term__output .t-r.t-bold', (els) => els.map((e) => e.textContent));
    check('M6b: the storage server runs find, rm, cp, mv and grep on its own files', /cam-04\.tmp/.test(out) && /3:relay 3/.test(out) && marks.filter((m) => m === 'WARDEN').length === 3, out.slice(-160));
    check('M6b: the terminal says whose machine it is, and ECHO is there with the operation', (await G()).game.flow.host === 's9-store-03' && /Night Shift/.test((await page.textContent('.term.is-open .echo')) ?? ''));
    await type('rm /srv/archive/2086');
    check('M6b: ECHO explains a failed rm on a folder', /rm -r FOLDER/.test((await page.textContent('.term.is-open .echo__tip')) ?? ''));
    await shot('54-dc-store-terminal.png');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__NEON__?.state === 'location', null, { timeout: 3000 });
    check('M6b: leaving the terminal saves what was done on it', (await G()).game.lastSave?.reason === 'terminal closed');

    // ---- the other rooms
    const visit = async (door, [x, z], hold) => {
      await lookAt(x, z, pos(door));
      if (hold) {
        await page.keyboard.down('e');
        await page.waitForTimeout(1900);
        await page.keyboard.up('e');
        await page.waitForTimeout(1900);
      } else {
        await page.keyboard.press('e');
        await page.waitForTimeout(1000);
      }
      return (await G()).explore.doors[door];
    };
    const noc = await visit('door_dc_noc', [6.9, -9.8], false);
    await walk(1500);
    check('M6b: the operations room opens with E', noc === 1 && (await G()).explore.zone === 'dc_noc', `${noc} ${(await G()).explore.zone}`);
    await lookAt(9.4, -9.6, [13.9, 1.5, -13.4]);
    await shot('55-dc-operations-room.png');
    const desk = pos('dc_noc_terminal');
    await lookAt(desk[0] - 1.1, desk[2], desk);
    await page.keyboard.press('e');
    await terminal();
    await type('grep vault /var/log/site/*.log');
    await type('rm /var/log/site/access.log');
    const nocOut = (await page.textContent('.term.is-open .term__output')) ?? '';
    check('M6b: the workstation is a second machine; its logs can be searched but not removed', (await G()).game.flow.host === 's9-noc-01' && /access\.log:.*relay vault/.test(nocOut) && /Permission denied/.test(nocOut), nocOut.slice(-200));
    await shot('56-dc-noc-terminal.png');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__NEON__?.state === 'location', null, { timeout: 3000 });
    const log = pos('dc_shiftlog');
    await lookAt(log[0] - 1.0, log[2], log);
    await page.keyboard.press('e');
    await page.waitForTimeout(300);
    const read = (await page.textContent('.hud-reader')) ?? '';
    check('M6b: the shift log reads, and unlocks a codex entry', /Oren on\. Alone again/.test(read) && /New codex entry/.test((await page.textContent('.hud-toast')) ?? ''));
    await page.keyboard.press('Escape');
    const cool = await visit('door_dc_cool', [-6.9, -12.2], true);
    await walk(1700);
    check('M6b: the cooling plant is forced open by holding E', cool === 1 && (await G()).explore.zone === 'dc_cool', `${cool} ${(await G()).explore.zone}`);
    await lookAt(-9.4, -12.2, [-13.8, 1.5, -13.4]);
    await shot('57-dc-cooling-plant.png');
    await lookAt(-7.4, -21.2, [-12, 1.5, -21.4]);
    await walk(1200);
    check('M6b: the tape archive is reached through its arch', (await G()).explore.zone === 'dc_tape', (await G()).explore.zone);
    await lookAt(-9.0, -21.2, [-13, 1.5, -21.8]);
    await shot('58-dc-tape-archive.png');
    await lookAt(0, -23.4, [0, 2.0, -30]);
    await shot('59-dc-relay-vault.png');
    await walk(1500);
    const glass = (await G()).explore;
    check('M6b: the vault is seen, not entered: the glass holds', glass.zone === 'dc_hall' && glass.pos[2] > -26 && glass.target === 'dc_vault', JSON.stringify(glass.pos));

    // ---- the save knows where you are
    await page.reload();
    await ready('datacenter');
    const rl = await G();
    check('M6b: after a reload you are still in the Data Center, where you stood, doors as you left them', Math.hypot(rl.explore.pos[0] - glass.pos[0], rl.explore.pos[2] - glass.pos[2]) < 0.1 && rl.explore.doors.door_dc_noc === 1 && rl.explore.doors.door_dc_cool === 1, JSON.stringify(rl.explore.pos));
    await lookAt(cart[0] - 1.1, cart[2], cart);
    await page.keyboard.press('e');
    await terminal();
    await type('ls ~ /srv/inbox');
    const kept = (await page.textContent('.term.is-open .term__output')) ?? '';
    check('M6b: and the storage server kept its changes', /relays\.txt/.test(kept) && !/cam-04\.tmp/.test(kept), kept.slice(-160));
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__NEON__?.state === 'location', null, { timeout: 3000 });
    await page.keyboard.press('Escape');
    await page.waitForSelector('.pm.is-on', { timeout: 3000 });
    await page.click('.pm .np-btn >> text=Quit to title');
    await page.waitForFunction(() => window.__NEON__?.screen === 'title', null, { timeout: 5000 });
    await page.waitForTimeout(900);
    check('M6b: the title screen shows the Data Center when that is where the save is', (await G()).explore.location === 'datacenter' && (await G()).explore.titleView === true);
    await shot('60-title-in-the-data-center.png');
    await page.click('.title__menu >> text=Continue');
    await page.waitForFunction(() => window.__NEON__?.state === 'location', null, { timeout: 5000 });

    // ---- and back
    await lookAt(0, -1.3, pos('dc_exit'));
    const back = (await G()).explore.prompt;
    await page.keyboard.press('e');
    await ready('hideout');
    await page.waitForTimeout(700);
    const home = await G();
    check('M6b: the way back leads to the corridor\'s end in the Hideout, everything there as it was', back === 'Service corridor' && home.explore.zone === 'beyond' && home.explore.doors.door_hatch === 1 && home.explore.reactions.power === 'done' && home.explore.echoAwake === true, JSON.stringify({ zone: home.explore.zone, r: home.explore.reactions }));
    const leftDc = home.travel.left;
    check('M6b: each location is taken off the graphics card before the next one loads', leftHideout.textures <= 3 && leftHideout.geometries <= 3 && leftDc.textures <= 3 && leftDc.geometries <= 3, `left by the Hideout: ${JSON.stringify(leftHideout)}, by the Data Center: ${JSON.stringify(leftDc)}`);
    const ops = JSON.parse(readFileSync(join(ROOT, 'public/models/hideout/hideout-meta.json'), 'utf8')).interactables.find((i) => i.id === 'ops_terminal').pos;
    await lookAt(ops[0] - 0.85, ops[2] + 0.55, ops);
    await page.keyboard.press('e');
    await terminal();
    await type('rm README.txt');
    await type('chmod 000 README.txt');
    check('M7a: nor chmod', /chmod: command not found/.test((await page.textContent('.term.is-open .term__output')) ?? ''));
    check('M6b: the ops terminal still has no rm', /rm: command not found/.test((await page.textContent('.term.is-open .term__output')) ?? ''));
    await page.keyboard.press('Escape');
    check('M6b: no console errors, no missing files', errors.length === 0 && missing.length === 0, [...errors, ...missing].join(' | '));
    await ctx.close();
  }
  for (const quality of ['medium', 'high']) {
    // ---- a visit (?scene=datacenter): no save is needed, and none is written
    const { ctx, page, errors } = await open({ width: 1280, height: 720 }, `${BASE}?scene=datacenter&quality=${quality}&debug&bench=6`);
    await page.waitForFunction(() => window.__NEON__?.explore?.zone && window.__NEON_DEBUG__, null, { timeout: 120000 });
    await page.evaluate(() => window.__NEON_DEBUG__.teleport(-0.75, -8.75, -0.15, 0.02));
    await page.waitForTimeout(900);
    await page.screenshot({ path: join(OUT, `61-dc-hall-${quality}.png`) });
    const v = await hooks(page);
    check(`M6b ${quality}: a visit straight to the Data Center loads without errors`, errors.length === 0 && v.travel.visit === true, `${JSON.stringify(v.frame)} ${errors.join(' | ')}`);
    if (quality === 'medium') {
      await page.keyboard.press('Escape');
      await page.waitForSelector('.pm.is-on', { timeout: 3000 });
      await page.click('.pm .np-btn >> text=Run benchmark');
      const bench = await page.evaluate(() => new Promise((r) => window.addEventListener('neon:benchmark', (e) => r(e.detail), { once: true })));
      const rep = bench.report;
      check('M6b medium: even the busiest frame of the whole route, every door open, stays within 150 draw calls and 40,000 triangles', bench.peakCalls > 0 && bench.peakCalls <= 150 && bench.peakTriangles < 40000, `${bench.peakCalls} draw calls, ${bench.peakTriangles} triangles`);
      check('M6b: the benchmark runs the Data Center\'s own route and names it', /Abandoned Data Center, full route/.test(rep), rep.split('\n').find((l) => /Scene|draw/i.test(l)) ?? '');
      check('M6b: a visit writes no save', (await page.evaluate(() => Object.keys(localStorage).filter((k) => /save:\d|save:last/.test(k)).length)) === 0);
    }
    await ctx.close();
  }

  // ---------------------------------------------------------------- M6c: the Data Center's five operations, played
  if (actSave) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    const dc = JSON.parse(readFileSync(join(ROOT, 'public/models/datacenter/datacenter-meta.json'), 'utf8'));
    const pos = (id) => dc.interactables.find((i) => i.id === id).pos;
    const G = () => page.evaluate(() => window.__NEON__);
    const ready = () => page.waitForFunction(() => window.__NEON__?.explore?.zone && window.__NEON_DEBUG__?.teleport && window.__NEON__.game?.flow && !window.__NEON__.travel?.busy, null, { timeout: 120000 });
    const lookAt = async (x, z, [tx, ty, tz], wait = 350) => {
      await page.evaluate((a) => window.__NEON_DEBUG__.teleport(...a), [x, z, Math.atan2(-(tx - x), -(tz - z)), Math.atan2(ty - 1.62, Math.hypot(tx - x, tz - z))]);
      await page.waitForTimeout(wait);
    };
    const shot = (n) => page.screenshot({ path: join(OUT, n) });
    const type = async (...lines) => {
      for (const line of lines) {
        await page.keyboard.type(line, { delay: 2 });
        await page.keyboard.press('Enter');
        await page.waitForTimeout(150);
      }
    };
    const M = async (n) => Object.entries((await G()).game.missions).find(([id]) => id.startsWith(`datacenter-0${n}`))[1];
    const use = async (id) => {
      const it = pos(id);
      await lookAt(it[0] - 1.1, it[2], it);
      await page.keyboard.press('e');
    };
    const typing = async () => {
      await page.waitForSelector('.term.is-open .echo', { timeout: 5000 });
      await page.waitForFunction(() => document.activeElement?.classList.contains('term__input'), null, { timeout: 5000 });
    };
    const begin = async (terminal) => {
      await use(terminal);
      await page.waitForSelector('.brief.is-on', { timeout: 5000 });
      await page.keyboard.press('Space');
      await page.keyboard.press('Enter');
      await typing();
    };
    const leave = async () => {
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => window.__NEON__?.state === 'location', null, { timeout: 3000 });
      await page.waitForTimeout(300);
    };
    const debriefThenWorld = async () => {
      await page.waitForSelector('.deb.is-on', { timeout: 20000 });
      await page.waitForTimeout(400);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(400);
    };
    const term = async () => (await page.textContent('.term.is-open .term__output')) ?? '';
    const racks = (n) => page.waitForFunction((k) => window.__NEON__.explore.dc?.racks >= k, n, { timeout: 30000 }).then(() => true, () => false);
    const AISLE = [-0.75, -8.75, [0.35, 1.66, -16]];
    const VAULT = [0, -23.4, [0, 2.0, -30]];
    const WALL = [9.4, -9.6, [13.9, 1.5, -13.4]];

    const atDc = JSON.parse(actSave);
    await page.addInitScript((s) => {
      if (localStorage.getItem('neon-protocol:save:last')) return;
      localStorage.setItem('neon-protocol:save:1', s);
      localStorage.setItem('neon-protocol:save:last', '1');
    }, JSON.stringify(atDc));
    await page.goto(`${BASE}?scene=hideout&quality=low&debug`);
    await ready();
    const brd = (await G()).game;
    check('M6c: a finished Hideout act has the Data Center\'s first operation waiting', brd.missions['datacenter-01-night-shift']?.status === 'available', JSON.stringify(brd.missions['datacenter-01-night-shift']));
    await lookAt(-5.9, -12.8, [-5.9, 1.3, -13.9]);
    await page.keyboard.press('e');
    await page.waitForFunction(() => window.__NEON__?.explore?.location === 'datacenter' && !window.__NEON__.travel?.busy, null, { timeout: 120000 });
    await page.waitForTimeout(700);
    await page.evaluate(() => window.__NEON_DEBUG__.setDoors(true));
    check('M6c: nine racks run when you first arrive', (await G()).explore.dc.racks === 9);
    await lookAt(...AISLE);
    await shot('70-hall-before.png');
    await lookAt(...WALL);
    await shot('71-video-wall-before.png');
    await lookAt(...VAULT);
    await shot('72-vault-before.png');

    // ---- 1 Night Shift
    await begin('dc_store_terminal');
    await type('find /srv -name "oren*"', 'cat /srv/archive/2087/scans/box-14/oren-for-null-sector.txt', 'find /srv -type d -name "relay-14"');
    await shot('73-night-shift.png');
    await type('cd /srv/archive/2088/misc/relay-14', 'cat INDEX');
    await debriefThenWorld();
    check('M6c Mission 1: find leads to Mira\'s folder; a few racks wake up', (await M(1)).status === 'complete' && (await racks(14)), JSON.stringify((await G()).explore.dc));

    // ---- 2 Make Room
    await begin('dc_store_terminal');
    await type('cat /srv/inbox/NOTICE', 'cd /srv/inbox', 'rm *');
    const oops = await term();
    check('M6c Mission 2: rm * cannot lose the evidence: ECHO brings it back and says so', /ls the pattern first/.test(oops) && (await M(2)).status === 'active', oops.slice(-260));
    await shot('74-rm-star.png');
    await type('rm -r cache', 'grep -l relay *', 'mv lunch-menu.txt /srv/archive/2088/misc/relay-14/relay-14.log');
    await debriefThenWorld();
    await lookAt(...AISLE);
    const forty = await racks(40);
    await page.waitForTimeout(700);
    await shot('75-hall-half-awake.png');
    check('M6c Mission 2: the stolen log is back in its folder; half the hall wakes', (await M(2)).status === 'complete' && forty, JSON.stringify((await G()).explore.dc));

    // ---- 3 Two Copies
    await begin('dc_store_terminal');
    await type('cat /srv/tape/README', 'cp -r /srv/archive/2088/misc/relay-14 /srv/tape/out', 'cp /srv/archive/2087/scans/box-14/oren* /srv/tape/out', 'echo "Relay 14, Mira and Oren" > /srv/tape/out/LABEL');
    check('M6c Mission 3: the terminal part is done, the cartridge is still to be taken', (await M(3)).current === 4 && (await M(3)).status === 'active', JSON.stringify(await M(3)));
    await leave();
    const drive = pos('dc_drive');
    await lookAt(drive[0] - 1.0, drive[2] - 0.35, drive);
    const cart = await G();
    await shot('76-cartridge.png');
    check('M6c Mission 3: a cartridge waits in the drive', cart.explore.dc.cartridge === true && cart.explore.target === 'dc_drive' && /Take the cartridge/.test((await page.textContent('.hud-prompt.is-on')) ?? ''), `${cart.explore.target} ${JSON.stringify(cart.explore.dc)}`);
    await page.keyboard.press('e');
    await page.waitForTimeout(300);
    check('M6c Mission 3: taking it completes the operation', (await M(3)).status === 'complete' && (await G()).explore.dc.cartridge === false);
    await debriefThenWorld();

    // ---- 4 No Badge
    await use('dc_store_terminal');
    await typing();
    check('M6c: at the wrong machine, ECHO says where the next operation is', /starts at the workstation in the operations room/.test((await page.textContent('.term.is-open .echo')) ?? ''));
    await leave();
    await begin('dc_noc_terminal');
    await type('grep vault /var/log/doors/*.log', 'clear', 'grep vault /var/log/doors/*.log | grep "badge ----"');
    await shot('77-no-badge.png');
    const spill = await page.$$eval('.term.is-open .echo__card, .term.is-open .echo__ex', (els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).length);
    await page.setViewportSize({ width: 1366, height: 640 }); // a 1366×768 screen, minus the browser's own bars
    await page.waitForTimeout(200);
    const btn = await page.evaluate(() => document.querySelector('.term.is-open .echo__hintbtn').getBoundingClientRect().bottom);
    check('M6c: the hint button stays in view on a small laptop screen', btn <= 640, `bottom at ${Math.round(btn)} of 640`);
    await shot('77b-no-badge-1366x640.png');
    await page.setViewportSize({ width: 1280, height: 720 });
    check('M6c: long example commands fit in ECHO\'s panel', spill === 0, `${spill} spill over`);
    await type('grep vault /var/log/doors/*.log | grep "badge ----" > ~/visits.txt', 'grep -r mira /srv/plant');
    await debriefThenWorld();
    await lookAt(...WALL);
    await page.waitForTimeout(500);
    await shot('78-video-wall-after.png');
    check('M6c Mission 4: grep and a pipe find the five visits; the video wall comes back', (await M(4)).status === 'complete' && (await G()).explore.dc.wall === true);

    // ---- 5 Cold Loop
    await begin('dc_noc_terminal');
    await type('cat /srv/plant/README', 'rm /srv/plant/orders/warden-*.order', 'grep -r "relay vault" /srv/plant/valves', 'cp /srv/plant/templates/close.order /srv/plant/orders/valve-26.order');
    check('M6c Mission 5: an order for the wrong valve does not count', (await M(5)).current === 2);
    await leave();
    const pump = pos('dc_pump');
    const atPump = [pump[0] + 0.9, pump[2] + 0.9];
    await lookAt(...atPump, pump);
    await page.keyboard.press('e');
    await page.waitForTimeout(250);
    const locked = (await page.textContent('.hud-note.is-on').catch(() => '')) ?? '';
    check('M6c Mission 5: and the wheel stays locked, and says why', /valid order/.test(locked), `${(await G()).explore.target}: ${locked}`);
    await use('dc_noc_terminal');
    await typing();
    await type('mv /srv/plant/orders/valve-26.order /srv/plant/orders/valve-27.order');
    check('M6c Mission 5: the order under the right name does', (await M(5)).current === 3);
    await leave();
    await lookAt(...atPump, pump);
    await shot('79-valve.png');
    await page.keyboard.press('e');
    await page.waitForTimeout(400);
    check('M6c Mission 5: the wheel is turned by hand', (await M(5)).current === 4, JSON.stringify(await M(5)));
    // ---- the save in the middle of the finale
    await page.reload();
    await ready();
    const mid = await G();
    check('M6c: a reload in the middle of the finale keeps the world as it was', mid.explore.dc.racks === 40 && mid.explore.dc.wall === true && mid.explore.dc.cartridge === false && mid.explore.dc.relay === 'off' && (await M(5)).current === 4, JSON.stringify(mid.explore.dc));
    await page.mouse.click(640, 360);
    const v = pos('dc_vault');
    await lookAt(v[0], v[2] + 1.0, v);
    await page.keyboard.press('e');
    await page.waitForTimeout(500);
    check('M6c Mission 5: taking the relay completes the act\'s last operation', (await M(5)).status === 'complete' && (await G()).explore.dc.relay === 'run', `${(await G()).explore.target} ${JSON.stringify((await G()).explore.dc)}`);
    await lookAt(...VAULT, 0);
    await page.waitForTimeout(1300);
    await shot('80-relay-dark.png');
    await debriefThenWorld();
    await page.waitForSelector('.act.is-on', { timeout: 5000 });
    const act = (await page.textContent('.act')) ?? '';
    check('M6c: the finale had finished playing before the debrief came up', (await G()).explore.dc.relay === 'done', JSON.stringify((await G()).explore.dc));
    await page.waitForTimeout(500);
    await shot('81-act-complete.png');
    check('M6c: the act-complete screen is the Data Center\'s', /Data Center/.test(act) && /5\/5/.test(act), act.slice(0, 160));
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
    const done = (await G()).explore.dc;
    check('M6c: afterwards the relay is ours and every rack runs', done.relay === 'done' && done.racks === dc.racks.length && done.racks === 75, JSON.stringify(done));
    await lookAt(...AISLE, 800);
    await shot('82-hall-after.png');
    await page.keyboard.press('F3');
    await page.waitForTimeout(700);
    const perf = (await page.textContent('.np-perf')) ?? '';
    await page.keyboard.press('F3');
    const calls = Number(/draw calls (\d+)/.exec(perf)?.[1] ?? NaN);
    check('M6c Low: the restored hall still draws in few calls', calls > 0 && calls <= 110, `${calls} draw calls`);
    await lookAt(...VAULT, 600);
    await shot('83-vault-after.png');
    await lookAt(...WALL, 600);
    await shot('84-video-wall-ours.png');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.pm.is-on', { timeout: 3000 });
    await page.click('.pm .np-btn >> text=Codex');
    await page.waitForSelector('.cdx.is-on', { timeout: 3000 });
    await page.waitForTimeout(300);
    await page.click('.cdx__tab >> text=Record');
    await shot('85-codex-both-acts.png');
    const rec = (await page.textContent('.cdx__record')) ?? '';
    check('M6c: the codex record lists both acts, ten operations complete', /Hideout/.test(rec) && /Data Center/.test(rec) && (rec.match(/Complete/g) ?? []).length === 10, rec.slice(0, 200));
    await page.reload();
    await ready();
    const rl = await G();
    check('M6c: after a reload everything stays won, at once', rl.explore.dc.relay === 'done' && rl.explore.dc.racks === 75 && Object.entries(rl.game.missions).every(([k, m]) => /^(security|network|mainframe)-/.test(k) || m.status === 'complete'), JSON.stringify(rl.explore.dc));
    const bytes = await page.evaluate(() => (localStorage.getItem(`neon-protocol:save:${localStorage.getItem('neon-protocol:save:last')}`) ?? '').length);
    check('M6c: the finished save is still small', bytes > 0 && bytes < 100_000, `${bytes} characters`);
    await lookAt(0, -1.3, pos('dc_exit'));
    await page.keyboard.press('e');
    await page.waitForFunction(() => window.__NEON__?.explore?.location === 'hideout' && !window.__NEON__.travel?.busy, null, { timeout: 120000 });
    await lookAt(-5.6, 0.95, [-6.86, 2.0, 0.95]);
    await page.waitForTimeout(400);
    await shot('86-operations-board-act2.png');
    check('M6c: no console errors through the whole act', errors.length === 0, errors.join(' | '));
    act2Save = await page.evaluate(() => localStorage.getItem(`neon-protocol:save:${localStorage.getItem('neon-protocol:save:last')}`));
    writeFileSync(join(OUT, 'act2-save.json'), act2Save);
    await ctx.close();
  }
  {
    // ---- the finale on Medium, with everything lit: the frame budget at its busiest
    const { ctx, page, errors } = await open({ width: 1280, height: 720 }, `${BASE}?scene=datacenter&quality=medium&debug&bench=6`);
    await page.waitForFunction(() => window.__NEON__?.explore?.zone && window.__NEON_DEBUG__, null, { timeout: 120000 });
    await page.evaluate(() => {
      for (const f of ['index-online', 'disks-online', 'tape-ready', 'tape-taken', 'wall-live', 'valve-closed', 'relay-ours']) window.__NEON_DEBUG__.react(f);
      window.__NEON_DEBUG__.teleport(-0.75, -8.75, -0.15, 0.02);
    });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: join(OUT, '87-hall-after-medium.png') });
    await page.keyboard.press('Escape');
    await page.waitForSelector('.pm.is-on', { timeout: 3000 });
    await page.click('.pm .np-btn >> text=Run benchmark');
    const bench = await page.evaluate(() => new Promise((r) => window.addEventListener('neon:benchmark', (e) => r(e.detail), { once: true })));
    check('M6c medium: with every light, rack and screen on, the busiest frame of the route stays within 150 draw calls and 40,000 triangles', errors.length === 0 && bench.peakCalls > 0 && bench.peakCalls <= 150 && bench.peakTriangles < 40000, `${bench.peakCalls} draw calls, ${bench.peakTriangles} triangles`);
    await ctx.close();
  }

  // ---------------------------------------------------------------- M7b: the Security Facility
  if (act2Save) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();
    const errors = [];
    const missing = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('response', (r) => r.status() >= 400 && missing.push(r.url()));
    const read = (n) => JSON.parse(readFileSync(join(ROOT, `public/models/${n}/${n}-meta.json`), 'utf8'));
    const sf = read('security');
    const dc = read('datacenter');
    const pos = (id, m = sf) => m.interactables.find((i) => i.id === id).pos;
    const G = () => page.evaluate(() => window.__NEON__);
    const ready = (where) => page.waitForFunction((w) => window.__NEON__?.explore?.zone && window.__NEON__.explore.location === w && window.__NEON_DEBUG__?.teleport && window.__NEON__.game?.flow && !window.__NEON__.travel?.busy, where, { timeout: 120000 });
    const lookAt = async (x, z, [tx, ty, tz]) => {
      await page.evaluate((a) => window.__NEON_DEBUG__.teleport(...a), [x, z, Math.atan2(-(tx - x), -(tz - z)), Math.atan2(ty - 1.62, Math.hypot(tx - x, tz - z))]);
      await page.waitForTimeout(350);
    };
    const walk = async (ms) => {
      await page.keyboard.down('w');
      await page.waitForTimeout(ms);
      await page.keyboard.up('w');
      await page.waitForTimeout(150);
    };
    const shot = (n) => page.screenshot({ path: join(OUT, n) });
    const door = async (id, x, z, hold = false) => {
      await lookAt(x, z, pos(id));
      await page.keyboard.down('e');
      await page.waitForTimeout(hold ? 1900 : 60);
      await page.keyboard.up('e');
      await page.waitForTimeout(hold ? 1900 : 1000);
      return (await G()).explore.doors[id];
    };
    const use = async (id, x, z) => {
      await lookAt(x, z, pos(id));
      await page.keyboard.press('e');
      // the act's first briefing plays here: accept it and go on
      await page.waitForSelector('.term.is-open .echo, .brief.is-on', { timeout: 5000 });
      if (await page.$('.brief.is-on')) {
        await page.keyboard.press('Space');
        await page.keyboard.press('Enter');
      }
      await page.waitForSelector('.term.is-open .echo', { timeout: 5000 });
      await page.waitForFunction(() => document.activeElement?.classList.contains('term__input'), null, { timeout: 5000 });
    };
    const type = async (line) => {
      await page.keyboard.type(line, { delay: 2 });
      await page.keyboard.press('Enter');
      await page.waitForTimeout(150);
    };
    const output = async () => (await page.textContent('.term.is-open .term__output')) ?? '';
    const leave = async () => {
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => window.__NEON__?.state === 'location', null, { timeout: 3000 });
    };
    await page.addInitScript((s) => {
      if (localStorage.getItem('neon-protocol:save:last')) return;
      localStorage.setItem('neon-protocol:save:1', s);
      localStorage.setItem('neon-protocol:save:last', '1');
    }, act2Save);
    await page.goto(`${BASE}?scene=hideout&quality=low&debug`);
    await ready('hideout');
    await lookAt(-5.9, -12.8, [-5.9, 1.3, -13.9]);
    await page.keyboard.press('e');
    await ready('datacenter');

    // ---- the server hall's east door, which the relay unlocked
    const east = pos('dc_security', dc);
    await lookAt(east[0] - 1.3, east[2], east);
    const offer = (await G()).explore;
    check('M7b: with the relay won, the server hall\'s east door offers the way on', offer.target === 'dc_security' && /Security Facility/.test(offer.prompt), `${offer.target}: ${offer.prompt}`);
    await shot('90-east-door.png');
    await page.keyboard.press('e');
    await ready('security');
    await page.waitForTimeout(900);
    const arr = await G();
    check('M7b: it leads to the staff gate, facing in, and the game is saved', arr.state === 'location' && arr.explore.zone === 'sf_gate' && arr.game.lastSave?.reason === 'arrived' && arr.explore.drawn.join() === 'sf_gate', JSON.stringify({ zone: arr.explore.zone, drawn: arr.explore.drawn }));
    check('M7b: the room name says where you are', /NEXUS Security Facility/.test((await page.textContent('.hud-zone')) ?? ''));
    await shot('91-sf-staff-gate.png');

    // ---- in on foot
    await walk(2600);
    const atDoor = (await G()).explore;
    check('M7b: the checkpoint door stops the player until it is opened', atDoor.zone === 'sf_gate' && atDoor.target === 'door_sf_gate', JSON.stringify(atDoor.pos));
    await page.keyboard.press('e');
    await page.waitForTimeout(1100);
    await walk(1500);
    const inn = (await G()).explore;
    check('M7b: E opens it, and the player walks into the checkpoint', inn.zone === 'sf_check' && inn.drawn.includes('sf_watch') && !inn.drawn.includes('sf_records') && !inn.drawn.includes('sf_cells'), `${inn.zone}: ${inn.drawn.join()}`);
    const au = inn.audio;
    check('M7b: its own sound runs: polished-floor steps, alarm, monitors, keys', au?.started === true && au.zone === 'sf_check' && au.lastSurface === 'polished' && au.loops >= 6, JSON.stringify({ zone: au?.zone, surface: au?.lastSurface, loops: au?.loops }));
    await lookAt(-3.6, -6.9, [1.1, 1.75, -14.8]);
    await shot('92-sf-checkpoint.png');

    // ---- the checkpoint desk
    const desk = pos('sf_gate_terminal');
    await use('sf_gate_terminal', desk[0], desk[2] - 1.0);
    await type('whoami');
    await type('./lamps.sh');
    await type('chmod u+x lamps.sh');
    await type('./lamps.sh');
    await type('cat /var/log/gate/entry.log');
    await type('sudo cat /var/log/gate/entry.log');
    const gate = await output();
    check('M7b: the gate terminal knows who you are, runs a script once it may, and lets sudo read one log', (await G()).game.flow.host === 's9-gate-01' && /lamp 3/.test(gate) && /entry\.log: Permission denied/.test(gate) && /WARDEN override/.test(gate), gate.slice(-240));
    check('M7b: ECHO is there with the act\'s first operation', /Nobody in Particular/.test((await page.textContent('.term.is-open .echo')) ?? ''));
    await shot('93-sf-gate-terminal.png');
    await leave();

    // ---- the other rooms
    const watch = await door('door_sf_watch', pos('door_sf_watch')[0] - 1.2, pos('door_sf_watch')[2]);
    await walk(1500);
    check('M7b: the watch room opens', watch === 1 && (await G()).explore.zone === 'sf_watch', `${watch} ${(await G()).explore.zone}`);
    await lookAt(7.5, -8.4, [12.6, 1.6, -12]);
    await shot('94-sf-watch-room.png');
    const wt = pos('sf_watch_terminal');
    await use('sf_watch_terminal', wt[0] - 0.9, wt[2]);
    await type('ls -l /srv');
    await type('ls /srv/cells');
    const w = await output();
    check('M7b: the watch terminal is another machine, with a sticky and a set-group folder and one it won\'t open', (await G()).game.flow.host === 's9-watch-01' && /drwxrwxrwt/.test(w) && /drwxrwsr-x/.test(w) && /Permission denied/.test(w), w.slice(-200));
    await shot('95-sf-watch-terminal.png');
    await leave();
    const rec = await door('door_sf_records', pos('door_sf_records')[0] + 1.2, pos('door_sf_records')[2]);
    await walk(1300);
    check('M7b: the records room opens', rec === 1 && (await G()).explore.zone === 'sf_records', `${rec} ${(await G()).explore.zone}`);
    await lookAt(-7.4, -13.0, [-12.3, 1.2, -11.4]);
    await shot('96-sf-records-room.png');
    const cells = await door('door_sf_cells', 0, -15.2, true);
    await lookAt(0, -15.2, [0, 1.5, -20]);
    await walk(1500);
    check('M7b: the cell block is forced open by holding E', cells === 1 && (await G()).explore.zone === 'sf_cells', `${cells} ${(await G()).explore.zone}`);
    await lookAt(0, -17.2, [0, 1.6, -26]);
    await shot('97-sf-cells.png');
    const wall = pos('sf_wall');
    await lookAt(wall[0], wall[2] - 1.0, wall);
    await page.keyboard.press('e');
    await page.waitForTimeout(300);
    check('M7b: the writing in cell 3 can be read, and unlocks a codex entry', /I told the disk/.test((await page.textContent('.hud-reader')) ?? '') && /New codex entry/.test((await page.textContent('.hud-toast')) ?? ''));
    await page.keyboard.press('Escape');
    await lookAt(-2.6, -21.6, [-5.4, 1.4, -20.6]);
    await shot('98-sf-cell-3.png');
    await lookAt(0, -23.6, [0, 1.6, -30]);
    await walk(1500);
    const key = (await G()).explore;
    check('M7b: the key room is seen, not entered', key.zone === 'sf_cells' && key.pos[2] > -26.4, JSON.stringify(key.pos));
    await lookAt(1.0, -24.2, [0.3, 1.7, -29]);
    await shot('99-sf-key-room.png');

    // ---- the save, the title, and back
    await page.reload();
    await ready('security');
    const rl = await G();
    check('M7b: after a reload you are still here, doors as you left them', rl.explore.zone === 'sf_cells' && ['door_sf_gate', 'door_sf_watch', 'door_sf_records', 'door_sf_cells'].every((d) => rl.explore.doors[d] === 1), JSON.stringify(rl.explore.pos));
    await page.keyboard.press('Escape');
    await page.waitForSelector('.pm.is-on', { timeout: 3000 });
    await page.click('.pm .np-btn >> text=Quit to title');
    await page.waitForFunction(() => window.__NEON__?.screen === 'title', null, { timeout: 5000 });
    await page.waitForTimeout(900);
    check('M7b: the title screen shows the Security Facility when that is where the save is', (await G()).explore.location === 'security' && (await G()).explore.titleView === true);
    await shot('100-title-in-the-security-facility.png');
    await page.click('.title__menu >> text=Continue');
    await page.waitForFunction(() => window.__NEON__?.state === 'location', null, { timeout: 5000 });
    await lookAt(0, -1.3, pos('sf_exit'));
    await page.keyboard.press('e');
    await ready('datacenter');
    await page.waitForTimeout(700);
    const back = await G();
    check('M7b: the way back ends at the server hall\'s east door, everything there still won', back.explore.zone === 'dc_hall' && Math.hypot(back.explore.pos[0] - east[0], back.explore.pos[2] - east[2]) < 2 && back.explore.dc.relay === 'done' && back.explore.dc.racks === 75, JSON.stringify(back.explore.pos));
    check('M7b: the Security Facility was taken off the graphics card', back.travel.left.textures <= 3 && back.travel.left.geometries <= 3, JSON.stringify(back.travel.left));
    check('M7b: no console errors, no missing files', errors.length === 0 && missing.length === 0, [...errors, ...missing].join(' | '));
    await ctx.close();
  }
  for (const quality of ['low', 'medium', 'high']) {
    const { ctx, page, errors } = await open({ width: 1280, height: 720 }, `${BASE}?scene=security&quality=${quality}&debug&bench=6`);
    await page.waitForFunction(() => window.__NEON__?.explore?.zone && window.__NEON_DEBUG__, null, { timeout: 120000 });
    await page.evaluate(() => window.__NEON_DEBUG__.teleport(-3.6, -6.9, -0.54, 0.01));
    await page.waitForTimeout(900);
    await page.screenshot({ path: join(OUT, `101-sf-checkpoint-${quality}.png`) });
    check(`M7b ${quality}: a visit straight to the Security Facility loads without errors`, errors.length === 0 && (await hooks(page)).travel.visit === true, errors.join(' | '));
    if (quality === 'medium') {
      await page.keyboard.press('Escape');
      await page.waitForSelector('.pm.is-on', { timeout: 3000 });
      await page.click('.pm .np-btn >> text=Run benchmark');
      const bench = await page.evaluate(() => new Promise((r) => window.addEventListener('neon:benchmark', (e) => r(e.detail), { once: true })));
      check('M7b medium: the busiest frame of the whole route, every door open, stays within 150 draw calls and 40,000 triangles', bench.peakCalls > 0 && bench.peakCalls <= 150 && bench.peakTriangles < 40000, `${bench.peakCalls} draw calls, ${bench.peakTriangles} triangles`);
      check('M7b: the benchmark names the place', /NEXUS Security Facility, full route/.test(bench.report));
      check('M7b: a visit writes no save', (await page.evaluate(() => Object.keys(localStorage).filter((k) => /save:\d|save:last/.test(k)).length)) === 0);
    }
    await ctx.close();
  }
  {
    // ---- reduced motion: the lamps, the wash and the cameras stand still
    const { ctx, page, errors } = await open({ width: 1280, height: 720 }, `${BASE}?scene=security&quality=low&debug`, { reducedMotion: 'reduce' });
    await page.waitForFunction(() => window.__NEON__?.explore?.zone && window.__NEON_DEBUG__, null, { timeout: 120000 });
    const lamps = () => page.evaluate(() => window.__NEON_DEBUG__.scene.getObjectByName('merged_emit_red|sf_check').material.color.r);
    const seen = new Set();
    for (let i = 0; i < 5; i++) {
      seen.add(await lamps());
      await page.waitForTimeout(300);
    }
    check('M7b reduced motion: the alarm lamps shine steadily', seen.size === 1 && errors.length === 0, `${[...seen].join()} ${errors.join(' | ')}`);
    await ctx.close();
  }

  // ---------------------------------------------------------------- M7c: the Security Facility's five operations, played
  if (act2Save) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    const sf = JSON.parse(readFileSync(join(ROOT, 'public/models/security/security-meta.json'), 'utf8'));
    const pos = (id) => sf.interactables.find((i) => i.id === id).pos;
    const G = () => page.evaluate(() => window.__NEON__);
    const IDS = ['security-01-nobody', 'security-02-eyes-down', 'security-03-closed-folder', 'security-04-borrowed-rights', 'security-05-the-ring'];
    const M = async (n) => (await G()).game.missions[IDS[n - 1]];
    const ready = () => page.waitForFunction(() => window.__NEON__?.explore?.zone && window.__NEON_DEBUG__?.teleport && window.__NEON__.game?.flow && !window.__NEON__.travel?.busy, null, { timeout: 120000 });
    const shot = (n) => page.screenshot({ path: join(OUT, n) });
    const lookAt = async (x, z, [tx, ty, tz], wait = 350) => {
      await page.evaluate((a) => window.__NEON_DEBUG__.teleport(...a), [x, z, Math.atan2(-(tx - x), -(tz - z)), Math.atan2(ty - 1.62, Math.hypot(tx - x, tz - z))]);
      await page.waitForTimeout(wait);
    };
    const STAND = { sf_gate_terminal: [0, -1.0], sf_watch_terminal: [-0.9, 0] };
    const use = async (id) => {
      const p = pos(id);
      await lookAt(p[0] + STAND[id][0], p[2] + STAND[id][1], p);
      await page.keyboard.press('e');
    };
    const typing = async () => {
      await page.waitForSelector('.term.is-open .echo', { timeout: 5000 });
      await page.waitForFunction(() => document.activeElement?.classList.contains('term__input'), null, { timeout: 5000 });
    };
    const begin = async (id) => {
      await use(id);
      await page.waitForSelector('.brief.is-on', { timeout: 5000 });
      await page.keyboard.press('Space');
      await page.keyboard.press('Enter');
      await typing();
    };
    const type = async (...lines) => {
      for (const line of lines) {
        await page.keyboard.type(line, { delay: 2 });
        await page.keyboard.press('Enter');
        await page.waitForTimeout(150);
      }
    };
    const leave = async () => {
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => window.__NEON__?.state === 'location', null, { timeout: 3000 });
      await page.waitForTimeout(300);
    };
    const debrief = async () => {
      await page.waitForSelector('.deb.is-on', { timeout: 20000 });
      await page.waitForTimeout(400);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(500);
    };
    const term = async () => (await page.textContent('.term.is-open .term__output')) ?? '';
    const echo = async () => (await page.textContent('.term.is-open .echo')) ?? '';

    const start = JSON.parse(act2Save);
    start.location = 'security';
    start.player = { x: 0, z: -7, yaw: 0 };
    await page.addInitScript((s) => {
      if (localStorage.getItem('neon-protocol:save:last')) return;
      localStorage.setItem('neon-protocol:save:1', s);
      localStorage.setItem('neon-protocol:save:last', '1');
    }, JSON.stringify(start));
    await page.goto(`${BASE}?scene=hideout&quality=low&debug`);
    await ready();
    await page.mouse.click(640, 360);
    const first = await G();
    check('M7c: after Act 2 the act\'s first operation waits, and nothing here has changed yet', first.game.missions[IDS[0]]?.status === 'available' && JSON.stringify(first.explore.sf) === JSON.stringify({ badge: false, cameras: 'follow', wall: false, cells: false, ring: 'off' }), JSON.stringify(first.explore.sf));
    await use('sf_watch_terminal');
    await typing();
    check('M7c: at the wrong machine, ECHO says where the first operation is', /starts at the desk in the checkpoint/.test(await echo()));
    await leave();

    // ---- 1: Nobody in Particular
    await begin('sf_gate_terminal');
    await type('cat /srv/gate/desk/RULES', 'id > badge.txt', 'ls -l /srv/gate/logbook');
    await shot('102-m1-logbook.png');
    await type('cat /srv/gate/logbook/night-10.txt');
    await debrief();
    check('M7c Mission 1: id, ls -l and one shared log; the gate believes the badge', (await M(1)).status === 'complete' && (await G()).explore.sf.badge === true, JSON.stringify(await M(1)));
    await lookAt(0.9, -7.0, [-0.4, 0.9, -9.6]);
    await shot('103-turnstiles-blue.png');

    // ---- 2: Eyes Down
    await begin('sf_gate_terminal');
    await type('cat FROM-BELL.txt', './cameras.sh');
    check('M7c Mission 2: running a file without x is refused, and ECHO explains the x', /Permission denied/.test(await term()) && /chmod u\+x/.test((await page.textContent('.term.is-open .echo__tip')) ?? ''));
    await type('chmod u+x cameras.sh', './cameras.sh', 'rm route.txt');
    check('M7c Mission 2: a deleted paper comes back, and ECHO says so', /ECHO: .*route\.txt.*it’s back/.test(await term()), (await term()).slice(-200));
    await type('chmod 600 route.txt', 'chgrp staff to-bell.txt', 'chmod 640 to-bell.txt');
    await debrief();
    check('M7c Mission 2: 600 and 640; the cameras look at the floor', (await M(2)).status === 'complete' && (await G()).explore.sf.cameras === 'down', JSON.stringify(await M(2)));
    await lookAt(-3.6, -9.8, [-6.1, 3.0, -7.6], 1800);
    await shot('104-cameras-down.png');

    // ---- 3: The Closed Folder
    await begin('sf_watch_terminal');
    await type('cat /srv/drop/for-whoever-is-next.txt', 'ls /srv/ives', 'cat /srv/ives/what-i-saw.txt', 'cp /srv/ives/what-i-saw.txt /srv/shared');
    check('M7c Mission 3: a copy that everyone may read does not count', (await M(3)).current === 2, JSON.stringify(await M(3)));
    await type('chmod o-r /srv/shared/what-i-saw.txt');
    await debrief();
    check('M7c Mission 3: a folder that can\'t be listed, a file reached by name; the wall plays', (await M(3)).status === 'complete' && (await G()).explore.sf.wall === true, JSON.stringify(await M(3)));
    await lookAt(10.4, -10.2, [12.9, 1.8, -10.9], 700);
    await shot('105-camera-wall-recording.png');

    // ---- 4: Borrowed Rights
    await begin('sf_watch_terminal');
    await type('sudo -l', 'sudo -u halloran cat /home/halloran/the-order.txt', 'cd /srv/evidence', 'sudo chown temp cell-3.slip');
    check('M7c Mission 4: a rule with a whole path wants the whole path, and ECHO says so', /whole path/.test((await page.textContent('.term.is-open .echo__tip')) ?? '') && (await M(4)).current === 1);
    const seen = await page.evaluate(() => { const t = document.querySelector('.term.is-open .echo__tip').getBoundingClientRect(); return t.height > 0 && t.bottom <= window.innerHeight; });
    check('M7c: a tip under a long card is scrolled into view', seen === true);
    await shot('106-m4-sudo.png');
    await type('sudo chown temp /srv/evidence/cell-3.slip', 'cat cell-3.slip');
    await debrief();
    check('M7c Mission 4: as halloran, as root, as yourself; the cell locks let go', (await M(4)).status === 'complete' && (await G()).explore.sf.cells === true, JSON.stringify(await M(4)));
    await page.evaluate(() => window.__NEON_DEBUG__.setDoors(true));
    await lookAt(0, -17.2, [0, 1.6, -26], 500);
    await shot('107-cells-open.png');
    await page.evaluate(() => window.__NEON_DEBUG__.setDoors(false));
    await page.waitForTimeout(300);

    // ---- 5: The Ring, with a reload in the middle
    await page.reload();
    await ready();
    await page.mouse.click(640, 360);
    const mid = (await G()).explore;
    check('M7c: a reload keeps every change, at once', mid.sf.badge && mid.sf.cameras === 'down' && mid.sf.wall && mid.sf.cells && mid.sf.ring === 'off' && (mid.doors.door_sf_key ?? 0) === 0, JSON.stringify(mid.sf));
    await begin('sf_watch_terminal');
    await type('cat /srv/keyroom/README', 'chmod o-w /srv/keyroom/ring/*');
    check('M7c Mission 5: one star closes the ring; the key that isn\'t yours is refused, and that is fine', (await M(5)).current === 2 && /key-07.*not permitted/.test(await term()), JSON.stringify(await M(5)));
    await type('sudo chown temp /srv/keyroom/ring/key-07', 'chmod u+x /srv/keyroom/open.sh', '/srv/keyroom/open.sh');
    check('M7c Mission 5: the script opens the key room', (await M(5)).current === 4, JSON.stringify(await M(5)));
    await leave();
    await page.waitForTimeout(1500);
    check('M7c: its door sinks away in the world', (await G()).explore.doors.door_sf_key === 1, String((await G()).explore.doors.door_sf_key));
    await page.evaluate(() => window.__NEON_DEBUG__.teleport(0, -24.6, 0, 0));
    await page.keyboard.down('w');
    await page.waitForTimeout(1300);
    await page.keyboard.up('w');
    check('M7c: the player walks into the key room', (await G()).explore.zone === 'sf_auth', JSON.stringify((await G()).explore.pos));
    const con = pos('sf_auth_console');
    await lookAt(con[0] + 1.1, con[2] + 0.2, con);
    check('M7c: the console offers the ring', /Take the ring/.test((await page.textContent('.hud-prompt')) ?? ''), (await G()).explore.target ?? 'no target');
    await shot('108-take-the-ring.png');
    await page.keyboard.press('e');
    await page.waitForTimeout(400);
    check('M7c Mission 5: taking it completes the act\'s last operation', (await M(5)).status === 'complete' && (await G()).explore.sf.ring === 'run', JSON.stringify((await G()).explore.sf));
    await lookAt(-1.9, -27.3, [0.4, 1.8, -30], 1500);
    await shot('109-ring-dark.png');
    await debrief();
    await page.waitForSelector('.act.is-on', { timeout: 5000 });
    const act = (await page.textContent('.act')) ?? '';
    check('M7c: the finale had finished playing before the debrief came up', (await G()).explore.sf.ring === 'done', JSON.stringify((await G()).explore.sf));
    check('M7c: the act-complete screen is the Security Facility\'s', /Security Facility/.test(act) && /5\/5/.test(act), act.slice(0, 160));
    await page.waitForTimeout(500);
    await shot('110-act-3-complete.png');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
    await lookAt(-1.6, -27.2, [0.6, 1.7, -30], 600);
    await shot('111-key-room-after.png');
    await lookAt(-3.6, -6.9, [1.1, 1.75, -14.8], 600);
    await shot('112-checkpoint-after.png');
    const lift = pos('sf_lift');
    await lookAt(lift[0], lift[2] + 1.0, lift);
    check('M7c: the lift answers now, and offers the way up', /Network District/.test((await page.textContent('.hud-prompt')) ?? ''));
    await use('sf_gate_terminal');
    await typing();
    check('M7c: ECHO says where the next act starts: up in the lift', /lift at the checkpoint works.*Who’s There.*city kiosk/.test(await echo()), (await echo()).slice(0, 300));
    await leave();
    await page.reload();
    await ready();
    const rl = await G();
    check('M7c: after a reload everything stays won: fifteen operations, the calm light, the open door', rl.explore.sf.ring === 'done' && rl.explore.doors.door_sf_key === 1 && Object.values(rl.game.missions).filter((m) => m.status === 'complete').length === 15, JSON.stringify(rl.explore.sf));
    const bytes = await page.evaluate(() => (localStorage.getItem(`neon-protocol:save:${localStorage.getItem('neon-protocol:save:last')}`) ?? '').length);
    check('M7c: the finished save is still small', bytes > 0 && bytes < 150_000, `${bytes} characters`);
    writeFileSync(join(OUT, 'act3-save.json'), await page.evaluate(() => localStorage.getItem(`neon-protocol:save:${localStorage.getItem('neon-protocol:save:last')}`)));
    await page.keyboard.press('Escape');
    await page.waitForSelector('.pm.is-on', { timeout: 3000 });
    await page.click('.pm .np-btn >> text=Codex');
    await page.waitForSelector('.cdx.is-on', { timeout: 3000 });
    await page.click('.cdx__tab >> text=Record');
    await page.waitForTimeout(300);
    const rec = (await page.textContent('.cdx__record')) ?? '';
    check('M7c: the codex record lists three acts, fifteen operations complete', /Security Facility/.test(rec) && (rec.match(/Complete/g) ?? []).length === 15, String((rec.match(/Complete/g) ?? []).length));
    await shot('113-codex-three-acts.png');
    check('M7c: no console errors through the whole act', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
  for (const after of [false, true]) {
    // ---- Medium, every reaction on, with the alarm and without it: the frame budget at its busiest
    const { ctx, page, errors } = await open({ width: 1280, height: 720 }, `${BASE}?scene=security&quality=medium&debug&bench=6`);
    await page.waitForFunction(() => window.__NEON__?.explore?.zone && window.__NEON_DEBUG__, null, { timeout: 120000 });
    await page.evaluate((a) => {
      for (const f of ['badge-valid', 'cameras-down', 'wall-replay', 'cells-open', 'key-room-open', ...(a ? ['ring-taken', 'ring-ours'] : [])]) window.__NEON_DEBUG__.react(f);
      window.__NEON_DEBUG__.teleport(-3.6, -6.9, -0.54, 0.01);
    }, after);
    await page.waitForTimeout(1200);
    if (after) await page.screenshot({ path: join(OUT, '114-checkpoint-after-medium.png') });
    await page.keyboard.press('Escape');
    await page.waitForSelector('.pm.is-on', { timeout: 3000 });
    await page.click('.pm .np-btn >> text=Run benchmark');
    const bench = await page.evaluate(() => new Promise((r) => window.addEventListener('neon:benchmark', (e) => r(e.detail), { once: true })));
    check(`M7c medium: with every reaction on${after ? ' and the alarm gone' : ''}, the busiest frame stays within 150 draw calls and 40,000 triangles`, errors.length === 0 && bench.peakCalls > 0 && bench.peakCalls <= 150 && bench.peakTriangles < 40000, `${bench.peakCalls} draw calls, ${bench.peakTriangles} triangles`);
    await ctx.close();
  }

  // ---------------------------------------------------------------- M8b: the Network District
  if (existsSync(join(OUT, 'act3-save.json'))) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    const nd = JSON.parse(readFileSync(join(ROOT, 'public/models/network/network-meta.json'), 'utf8'));
    const sf = JSON.parse(readFileSync(join(ROOT, 'public/models/security/security-meta.json'), 'utf8'));
    const pos = (id, m = nd) => m.interactables.find((i) => i.id === id).pos;
    const G = () => page.evaluate(() => window.__NEON__);
    const ready = (where) => page.waitForFunction((w) => window.__NEON__?.explore?.zone && window.__NEON__.explore.location === w && window.__NEON_DEBUG__?.teleport && window.__NEON__.game?.flow && !window.__NEON__.travel?.busy, where, { timeout: 120000 });
    const lookAt = async (x, z, [tx, ty, tz]) => {
      await page.evaluate((a) => window.__NEON_DEBUG__.teleport(...a), [x, z, Math.atan2(-(tx - x), -(tz - z)), Math.atan2(ty - 1.62, Math.hypot(tx - x, tz - z))]);
      await page.waitForTimeout(350);
    };
    const walk = async (ms) => {
      await page.keyboard.down('w');
      await page.waitForTimeout(ms);
      await page.keyboard.up('w');
      await page.waitForTimeout(150);
    };
    const shot = (n) => page.screenshot({ path: join(OUT, n) });
    const type = async (...lines) => {
      for (const line of lines) {
        await page.keyboard.type(line, { delay: 2 });
        await page.keyboard.press('Enter');
        await page.waitForTimeout(200);
      }
    };
    const output = async () => (await page.textContent('.term.is-open .term__output')) ?? '';
    const use = async (id, dx, dz) => {
      const p = pos(id);
      await lookAt(p[0] + dx, p[2] + dz, p);
      await page.keyboard.press('e');
      await page.waitForSelector('.brief.is-on, .term.is-open .echo', { timeout: 5000 });
      if (await page.$('.brief.is-on')) { // the act's first operation starts at the kiosk (M8c, below)
        await page.keyboard.press('Space');
        await page.keyboard.press('Enter');
      }
      await page.waitForSelector('.term.is-open .echo', { timeout: 5000 });
      await page.waitForFunction(() => document.activeElement?.classList.contains('term__input'), null, { timeout: 5000 });
    };
    const leave = async () => {
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => window.__NEON__?.state === 'location', null, { timeout: 3000 });
    };
    await page.addInitScript((s) => {
      if (localStorage.getItem('neon-protocol:save:last')) return;
      localStorage.setItem('neon-protocol:save:1', s);
      localStorage.setItem('neon-protocol:save:last', '1');
    }, readFileSync(join(OUT, 'act3-save.json'), 'utf8'));
    await page.goto(`${BASE}?scene=hideout&quality=low&debug`);
    await ready('security');
    const lift = pos('sf_lift', sf);
    await lookAt(lift[0], lift[2] + 1.0, lift);
    await page.keyboard.press('e');
    await ready('network');
    await page.waitForTimeout(900);
    const arr = await G();
    check('M8b: the checkpoint\'s lift goes up to the Network District, and the game is saved', arr.explore.zone === 'nd_lift' && arr.game.lastSave?.reason === 'arrived' && arr.explore.drawn.join() === 'nd_lift', JSON.stringify({ zone: arr.explore.zone, drawn: arr.explore.drawn }));
    await lookAt(0, -1.2, pos('door_nd_lift'));
    await page.keyboard.press('e');
    await page.waitForTimeout(1200);
    await walk(2600);
    const out = (await G()).explore;
    check('M8b: the lift opens and the player walks out into the rain', out.zone === 'nd_street' && out.drawn.includes('nd_junction') && !out.drawn.includes('nd_exchange'), `${out.zone}: ${out.drawn.join()}`);
    check('M8b: its own sound runs: wet steps, rain, neon, the junction', out.audio?.zone === 'nd_street' && out.audio.lastSurface === 'wet' && out.audio.loops >= 8, JSON.stringify({ zone: out.audio?.zone, surface: out.audio?.lastSurface, loops: out.audio?.loops }));
    await lookAt(0.6, -5.2, [-0.6, 2.2, -20]);
    await shot('120-nd-cable-street.png');

    // ---- the kiosk: more than one machine
    await use('nd_kiosk_terminal', -1.0, 0);
    await type('hostname', 'ping -c 2 radio', 'ssh radio', 'hostname', 'exit', 'ssh junction-8');
    const k = await output();
    check('M8b: from the kiosk: ping answers, ssh goes to another machine and exit comes back', (await G()).game.flow.host === 's9-kiosk' && /2 received, 0% packet loss/.test(k) && /runner@s9-radio/.test(k) && /Connection to .*radio.* closed/.test(k), k.slice(-300));
    check('M8b: junction-8 is there, and turns the key down', /Permission denied/.test(k), k.slice(-200));
    await shot('121-nd-kiosk-terminal.png');
    await type('scp WELCOME.txt radio:sent.txt');
    await leave();

    // ---- the shop, through its door; the file sent over the wire is there
    const sd = pos('door_nd_shop');
    await lookAt(sd[0] + 1.1, sd[2], sd);
    await page.keyboard.press('e');
    await page.waitForTimeout(1000);
    await walk(1500);
    check('M8b: the radio shop can be entered', (await G()).explore.zone === 'nd_shop', JSON.stringify((await G()).explore.pos));
    const st = pos('nd_shop_terminal');
    const bench = nd.bench.positions.filter((p) => p[0] < -5 && p[0] > -11.8 && p[2] < -12.5 && p[2] > -19.3).sort((a, b) => Math.hypot(a[0] - st[0], a[2] - st[2]) - Math.hypot(b[0] - st[0], b[2] - st[2]))[0];
    const d = Math.hypot(bench[0] - st[0], bench[2] - st[2]);
    await use('nd_shop_terminal', ((bench[0] - st[0]) / d) * 1.05, ((bench[2] - st[2]) / d) * 1.05);
    await type('ls', 'sudo ip link set eth1 up', 'ping -c 1 old-set');
    const r = await output();
    check('M8b: the file sent from the kiosk lies on the shop\'s machine, and Juno\'s second card can be switched on', /sent\.txt/.test(r) && /1 received/.test(r), r.slice(-300));
    await leave();

    // ---- on foot through the arch to the junction
    await lookAt(0, -21.5, [0, 1.6, -30]);
    await walk(2200);
    const j = (await G()).explore;
    check('M8b: the arch leads to Junction 8', j.zone === 'nd_junction', JSON.stringify(j.pos));
    await lookAt(-3.6, -25.2, [1.2, 2.6, -31]);
    await shot('122-nd-junction-8.png');

    await page.reload();
    await ready('network');
    const rl = await G();
    check('M8b: after a reload you are still here, doors as you left them', rl.explore.zone === 'nd_junction' && rl.explore.doors.door_nd_lift === 1 && rl.explore.doors.door_nd_shop === 1, JSON.stringify(rl.explore.pos));
    await use('nd_kiosk_terminal', -1.0, 0);
    await type('ssh radio ls');
    check('M8b: and so is the file on the other machine', /sent\.txt/.test(await output()));
    await leave();
    await lookAt(0, -1.25, pos('nd_exit'));
    await page.keyboard.press('e');
    await ready('security');
    await page.waitForTimeout(500);
    const back = await G();
    check('M8b: the lift goes back down to the checkpoint', back.explore.zone === 'sf_check', JSON.stringify(back.explore.pos));
    check('M8b: the district was taken off the graphics card', back.travel.left.textures <= 3 && back.travel.left.geometries <= 3, JSON.stringify(back.travel.left));
    check('M8b: no console errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
  for (const quality of ['low', 'medium', 'high']) {
    const { ctx, page, errors } = await open({ width: 1280, height: 720 }, `${BASE}?scene=network&quality=${quality}&debug&bench=6`);
    await page.waitForFunction(() => window.__NEON__?.explore?.zone && window.__NEON_DEBUG__, null, { timeout: 120000 });
    await page.evaluate(() => window.__NEON_DEBUG__.teleport(0.6, -5.2, 0.08, 0.03));
    await page.waitForTimeout(900);
    await page.screenshot({ path: join(OUT, `123-nd-street-${quality}.png`) });
    check(`M8b ${quality}: a visit straight to the Network District loads without errors`, errors.length === 0 && (await hooks(page)).travel.visit === true, errors.join(' | '));
    if (quality !== 'high') {
      await page.keyboard.press('Escape');
      await page.waitForSelector('.pm.is-on', { timeout: 3000 });
      await page.click('.pm .np-btn >> text=Run benchmark');
      const bench = await page.evaluate(() => new Promise((r) => window.addEventListener('neon:benchmark', (e) => r(e.detail), { once: true })));
      check(`M8b ${quality}: the busiest frame of the whole route, every door open, stays within 150 draw calls and 40,000 triangles`, bench.peakCalls > 0 && bench.peakCalls <= 150 && bench.peakTriangles < 40000, `${bench.peakCalls} draw calls, ${bench.peakTriangles} triangles`);
      check(`M8b ${quality}: the benchmark names the place`, /Network District, full route/.test(bench.report));
    }
    await ctx.close();
  }

  // ---------------------------------------------------------------- M8c: the Network District's five operations, played
  if (existsSync(join(OUT, 'act3-save.json'))) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    const nd = JSON.parse(readFileSync(join(ROOT, 'public/models/network/network-meta.json'), 'utf8'));
    const pos = (id) => nd.interactables.find((i) => i.id === id).pos;
    const G = () => page.evaluate(() => window.__NEON__);
    const IDS = ['network-01-whos-there', 'network-02-chair-to-chair', 'network-03-eight-notes', 'network-04-right-key', 'network-05-way-back'];
    const M = async (n) => (await G()).game.missions[IDS[n - 1]];
    const ready = () => page.waitForFunction(() => window.__NEON__?.explore?.zone && window.__NEON_DEBUG__?.teleport && window.__NEON__.game?.flow && !window.__NEON__.travel?.busy, null, { timeout: 120000 });
    const shot = (n) => page.screenshot({ path: join(OUT, n) });
    const lookAt = async (x, z, [tx, ty, tz], wait = 350) => {
      await page.evaluate((a) => window.__NEON_DEBUG__.teleport(...a), [x, z, Math.atan2(-(tx - x), -(tz - z)), Math.atan2(ty - 1.62, Math.hypot(tx - x, tz - z))]);
      await page.waitForTimeout(wait);
    };
    const STAND = { nd_kiosk_terminal: [-1.0, 0], nd_shop_terminal: [0.05, 1.05], nd_exchange_terminal: [0.75, 0.75] };
    const use = async (id) => {
      const p = pos(id);
      await lookAt(p[0] + STAND[id][0], p[2] + STAND[id][1], p);
      await page.keyboard.press('e');
    };
    const typing = async () => {
      await page.waitForSelector('.term.is-open .echo', { timeout: 5000 });
      await page.waitForFunction(() => document.activeElement?.classList.contains('term__input'), null, { timeout: 5000 });
    };
    const tall = [];
    const begin = async (id, name) => {
      await use(id);
      await page.waitForSelector('.brief.is-on', { timeout: 5000 });
      await page.keyboard.press('Space');
      if (name) {
        await page.waitForTimeout(700);
        await shot(name);
      }
      const from = (await page.textContent('.brief__from')) ?? '';
      tall.push(await page.evaluate(() => { const b = document.querySelector('.brief').getBoundingClientRect(); return b.top >= 0 && b.bottom <= window.innerHeight && document.querySelector('.brief').scrollHeight <= document.querySelector('.brief').clientHeight + 1; }));
      await page.keyboard.press('Enter');
      await typing();
      return from;
    };
    const type = async (...lines) => {
      for (const line of lines) {
        await page.keyboard.type(line, { delay: 2 });
        await page.keyboard.press('Enter');
        await page.waitForTimeout(170);
      }
    };
    const leave = async () => {
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => window.__NEON__?.state === 'location', null, { timeout: 3000 });
      await page.waitForTimeout(300);
    };
    const ends = [];
    const debrief = async (name) => {
      await page.waitForSelector('.deb.is-on', { timeout: 25000 });
      await page.waitForTimeout(400);
      ends.push(await page.evaluate(() => { const d = document.querySelector('.deb'); const b = d.querySelector('.deb__actions').getBoundingClientRect(); return d.scrollTop === 0 && b.bottom <= window.innerHeight; }));
      if (name) await shot(name);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(600);
    };
    const term = async () => (await page.textContent('.term.is-open .term__output')) ?? '';
    const echo = async () => (await page.textContent('.term.is-open .echo')) ?? '';
    const cardFits = () => page.evaluate(() => { const e = document.querySelector('.term.is-open .echo'); return e.scrollWidth <= e.clientWidth + 1; });
    const start = JSON.parse(readFileSync(join(OUT, 'act3-save.json'), 'utf8'));
    start.location = 'network';
    start.player = { x: 0, z: -8, yaw: 0 };
    start.doors = [];
    await page.addInitScript((s) => {
      if (localStorage.getItem('neon-protocol:save:last')) return;
      localStorage.setItem('neon-protocol:save:1', s);
      localStorage.setItem('neon-protocol:save:last', '1');
    }, JSON.stringify(start));
    await page.goto(`${BASE}?scene=hideout&quality=low&debug`);
    await ready();
    await page.mouse.click(640, 360);
    const first = await G();
    check('M8c: after Act 3 the act\'s first operation waits, and nothing here has changed yet', first.game.missions[IDS[0]]?.status === 'available' && JSON.stringify(first.explore.nd) === JSON.stringify({ sign: false, radios: false, junction: false, lamps: 'off', bake: 'base' }), JSON.stringify(first.explore.nd));
    await use('nd_exchange_terminal');
    await typing();
    check('M8c: at another machine, ECHO says where the first operation is', /starts at the city kiosk in Cable Street/.test(await echo()));
    await leave();

    // ---- 1: Who's There
    await begin('nd_kiosk_terminal', '130-m1-briefing.png');
    await type('cat fault/FORM.txt', 'hostname > fault/this-machine.txt', 'ip -br addr >> fault/this-machine.txt', 'cat /etc/hosts', 'ping -c 1 exchange', 'ping -c 1 radio', 'ping -c 1 noodles', 'ping -c 1 lamps', 'ping -c 1 junction-8');
    check('M8c Mission 1: a form, a name and an address, five questions and four answers', (await M(1)).current === 3 && /Destination Host Unreachable/.test(await term()), JSON.stringify(await M(1)));
    check('M8c: the longest card fits its panel', await cardFits());
    await shot('131-m1-ping.png');
    await type('echo s9-lamps > fault/not-answering.txt');
    await debrief('132-m1-debrief.png');
    check('M8c Mission 1: the report is right, and the exchange\'s sign is mended', (await M(1)).status === 'complete' && (await G()).explore.nd.sign === true, JSON.stringify(await M(1)));

    // ---- 2: Chair to Chair
    await begin('nd_kiosk_terminal');
    await type('ssh radio', 'cat for-you.txt', 'ssh exchange', 'cat /srv/exchange/lost-property/0388.txt');
    check('M8c Mission 2: from the kiosk to the shop and on to the exchange, without getting wet', (await M(2)).current === 2 && /runner@s9-exchange/.test(await term()), JSON.stringify(await M(2)));
    await shot('133-m2-lost-property.png');
    await type('echo s9-kiosk > /srv/exchange/lost-property/answer.txt');
    await debrief();
    const booth = pos('nd_booth');
    await lookAt(booth[0] + 0.35, booth[2] + 1.0, booth, 500);
    check('M8c Mission 2: she has her answer, and the phone box can be answered', (await M(2)).status === 'complete' && /Answer/.test((await page.textContent('.hud-prompt')) ?? ''), JSON.stringify(await M(2)));
    await page.keyboard.press('e');
    await page.waitForTimeout(400);
    await shot('134-phone-box.png');
    await page.keyboard.press('e');
    await page.waitForTimeout(300);

    // ---- 3: Eight Notes
    await begin('nd_shop_terminal');
    await type('sudo ip link set eth1 up', 'scp old-set:eight-notes.txt .', 'cat eight-notes.txt', `ssh exchange 'grep "up up down up down down up down" /srv/exchange/tones.txt'`);
    check('M8c Mission 3: a card switched on, a recording fetched, one line of the table', (await M(3)).current === 2 && / {2}K {3}up up down up/.test(await term()), JSON.stringify(await M(3)));
    await shot('135-m3-eight-notes.png');
    await type('echo K > who.txt');
    await debrief();
    check('M8c Mission 3: the radios wake up', (await M(3)).status === 'complete' && (await G()).explore.nd.radios === true, JSON.stringify(await M(3)));
    await lookAt(-6.4, -14.2, [-11, 1.3, -16.6], 900);
    await shot('136-radios-awake.png');

    // ---- 4: The Right Key
    await begin('nd_exchange_terminal');
    await type('cat from-kestrel/LETTER.txt', 'ssh -i from-kestrel/kestrel_key kestrel@junction-8');
    check('M8c Mission 4: ssh refuses a private key that others can read, and ECHO says what to do', /UNPROTECTED PRIVATE KEY FILE/.test(await term()) && /chmod 600/.test((await page.textContent('.term.is-open .echo__tip')) ?? ''));
    await type('chmod 600 from-kestrel/kestrel_key', 'scp -i from-kestrel/kestrel_key .ssh/id_ed25519.pub kestrel@junction-8:', 'ssh -i from-kestrel/kestrel_key kestrel@junction-8', 'cat hello.txt');
    await shot('137-m4-wren.png');
    await type('cat id_ed25519.pub >> .ssh/authorized_keys', 'exit', 'ssh kestrel@junction-8 hostname', 'rm -r from-kestrel');
    await debrief('138-m4-debrief.png');
    check('M8c Mission 4: in with her key, your own on the list, hers deleted; the junction opens its lines', (await M(4)).status === 'complete' && (await G()).explore.nd.junction === true, JSON.stringify(await M(4)));

    // ---- 5: The Way Back, with a reload in the middle
    await page.reload();
    await ready();
    await page.mouse.click(640, 360);
    const mid = (await G()).explore;
    check('M8c: a reload keeps every change, at once', mid.nd.sign && mid.nd.radios && mid.nd.junction && mid.nd.lamps === 'off' && (mid.doors.door_nd_den ?? 0) === 0, JSON.stringify(mid.nd));
    const from = await begin('nd_kiosk_terminal', '139-m5-briefing-mira.png');
    check('M8c: the last briefing is Mira\'s', /MIRA/.test(from), from);
    check('M8c: all five briefings fit a 720-pixel screen', tall.length === 5 && tall.every(Boolean), tall.join());
    await type('ssh exchange', 'ssh kestrel@junction-8', 'cat /srv/junction/lamps.txt', 'ssh lamps-back', 'sudo ip link set eth0 up', 'ip route');
    check('M8c Mission 5: four machines deep, the card is on and the way back is missing', (await M(5)).current === 2 && /kestrel@s9-lamps/.test(await term()), JSON.stringify(await M(5)));
    await type('sudo ip route add default via 10.20.8.1', 'cd /srv/lamps', 'cat README', 'echo on > street');
    await shot('140-m5-lamps.png');
    check('M8c Mission 5: the street gets its answer; one switch of two is not enough', (await M(5)).current === 3, JSON.stringify(await M(5)));
    await type('echo open > door-8');
    check('M8c Mission 5: both switches', (await M(5)).current === 4 && (await G()).explore.nd.lamps === 'off', JSON.stringify((await G()).explore.nd));
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__NEON__?.state === 'location', null, { timeout: 3000 });
    await lookAt(0.6, -9.2, [-0.4, 2.6, -22], 500);
    check('M8c: outside, the lamps start to come on in front of the player', (await G()).explore.nd.lamps === 'run', JSON.stringify((await G()).explore.nd));
    await page.waitForFunction(() => window.__NEON__.explore.nd.lamps === 'done', null, { timeout: 30000 });
    await page.waitForFunction(() => window.__NEON__.explore.doors.door_nd_den > 0.9, null, { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(600);
    const lit = (await G()).explore;
    check('M8c: the street is in its second light, and the door with the bird has opened', lit.nd.bake === 'lit' && lit.doors.door_nd_den > 0.9, JSON.stringify([lit.nd, lit.doors.door_nd_den]));
    await shot('141-street-lit.png');
    await lookAt(-3.6, -25.2, [1.8, 3.2, -31], 500);
    await shot('142-junction-lit.png');
    await page.evaluate(() => window.__NEON_DEBUG__.teleport(-2.5, -34.4, 0, 0));
    await page.keyboard.down('w');
    await page.waitForTimeout(1500);
    await page.keyboard.up('w');
    check('M8c: the player walks in through Door 8', (await G()).explore.zone === 'nd_den', JSON.stringify((await G()).explore.pos));
    const swan = pos('nd_swan');
    await lookAt(swan[0] - 0.75, swan[2] + 0.75, swan, 500);
    check('M8c: the swan can be unfolded', /Unfold it/.test((await page.textContent('.hud-prompt')) ?? ''), (await G()).explore.target ?? 'no target');
    await shot('143-the-tenth-swan.png');
    await page.keyboard.press('e');
    await page.waitForTimeout(300);
    check('M8c Mission 5: unfolding it completes the act\'s last operation', (await M(5)).status === 'complete', JSON.stringify(await M(5)));
    await debrief('144-m5-debrief.png');
    check('M8c: all five debriefs start at their beginning, with the button in view', ends.length === 5 && ends.every(Boolean), ends.join());
    await page.waitForSelector('.act.is-on', { timeout: 5000 });
    const act = (await page.textContent('.act')) ?? '';
    check('M8c: the act-complete screen is the Network District\'s', /Network District/.test(act) && /5\/5/.test(act), act.slice(0, 160));
    await page.waitForTimeout(500);
    await shot('145-act-4-complete.png');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
    const stall = pos('nd_noodles');
    await lookAt(stall[0] + 1.3, stall[2] + 0.2, stall, 400);
    await page.keyboard.press('e');
    await page.waitForTimeout(400);
    check('M8c: there is a bowl with your name on it', /OPERATOR/.test((await page.textContent('body')) ?? ''));
    await shot('146-three-bowls.png');
    await page.keyboard.press('e');
    await page.waitForTimeout(300);
    await use('nd_kiosk_terminal');
    await typing();
    check('M8c: ECHO says that the way up is open, and where the last act begins', /lane goes up to the towers.*The Escort.*starts at the front desk/s.test(await echo()), (await echo()).slice(0, 400));
    await type('ping -c 1 lamps');
    check('M8c: and from the kiosk, the lamps answer', /1 received/.test(await term()));
    await leave();
    await page.reload();
    await ready();
    const rl = await G();
    check('M8c: after a reload everything stays won: twenty operations, the lamps, the open door', rl.explore.nd.lamps === 'done' && rl.explore.nd.bake === 'lit' && rl.explore.doors.door_nd_den === 1 && Object.values(rl.game.missions).filter((m) => m.status === 'complete').length === 20, JSON.stringify(rl.explore.nd));
    const bytes = await page.evaluate(() => (localStorage.getItem(`neon-protocol:save:${localStorage.getItem('neon-protocol:save:last')}`) ?? '').length);
    check('M8c: the finished save stays within its budget of 256 KB', bytes > 0 && bytes < 256 * 1024, `${bytes} characters`);
    writeFileSync(join(OUT, 'act4-save.json'), await page.evaluate(() => localStorage.getItem(`neon-protocol:save:${localStorage.getItem('neon-protocol:save:last')}`)));
    await page.keyboard.press('Escape');
    await page.waitForSelector('.pm.is-on', { timeout: 3000 });
    await page.click('.pm .np-btn >> text=Codex');
    await page.waitForSelector('.cdx.is-on', { timeout: 3000 });
    await page.click('.cdx__tab >> text=Record');
    await page.waitForTimeout(300);
    const rec = (await page.textContent('.cdx__record')) ?? '';
    check('M8c: the codex record lists four acts, twenty operations complete', /Network District/.test(rec) && (rec.match(/Complete/g) ?? []).length === 20, String((rec.match(/Complete/g) ?? []).length));
    await shot('147-codex-four-acts.png');
    check('M8c: no console errors through the whole act', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
  {
    // ---- Medium, every reaction on: the frame budget at its busiest
    const { ctx, page, errors } = await open({ width: 1280, height: 720 }, `${BASE}?scene=network&quality=medium&debug&bench=6`);
    await page.waitForFunction(() => window.__NEON__?.explore?.zone && window.__NEON_DEBUG__, null, { timeout: 120000 });
    await page.evaluate(() => {
      for (const f of ['street-answers', 'phone-rings', 'radios-wake', 'junction-open', 'street-lit', 'good-morning']) window.__NEON_DEBUG__.react(f);
      window.__NEON_DEBUG__.teleport(0.6, -5.2, 0.08, 0.03);
    });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: join(OUT, '148-street-lit-medium.png') });
    await page.keyboard.press('Escape');
    await page.waitForSelector('.pm.is-on', { timeout: 3000 });
    await page.click('.pm .np-btn >> text=Run benchmark');
    const bench = await page.evaluate(() => new Promise((r) => window.addEventListener('neon:benchmark', (e) => r(e.detail), { once: true })));
    check('M8c medium: with every reaction on, the busiest frame stays within 150 draw calls and 40,000 triangles', errors.length === 0 && bench.peakCalls > 0 && bench.peakCalls <= 150 && bench.peakTriangles < 40000, `${bench.peakCalls} draw calls, ${bench.peakTriangles} triangles`);
    await ctx.close();
  }

  // ---------------------------------------------------------------- M9b: the NEXUS Mainframe
  if (existsSync(join(OUT, 'act4-save.json'))) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    const mf = JSON.parse(readFileSync(join(ROOT, 'public/models/mainframe/mainframe-meta.json'), 'utf8'));
    const nd = JSON.parse(readFileSync(join(ROOT, 'public/models/network/network-meta.json'), 'utf8'));
    const pos = (id, m = mf) => m.interactables.find((i) => i.id === id).pos;
    const G = () => page.evaluate(() => window.__NEON__);
    const ready = (where) => page.waitForFunction((w) => window.__NEON__?.explore?.zone && window.__NEON__.explore.location === w && window.__NEON_DEBUG__?.teleport && window.__NEON__.game?.flow && !window.__NEON__.travel?.busy, where, { timeout: 120000 });
    const lookAt = async (x, z, [tx, ty, tz]) => {
      await page.evaluate((a) => window.__NEON_DEBUG__.teleport(...a), [x, z, Math.atan2(-(tx - x), -(tz - z)), Math.atan2(ty - 1.62, Math.hypot(tx - x, tz - z))]);
      await page.waitForTimeout(350);
    };
    const walk = async (ms) => {
      await page.keyboard.down('w');
      await page.waitForTimeout(ms);
      await page.keyboard.up('w');
      await page.waitForTimeout(150);
    };
    const shot = (n) => page.screenshot({ path: join(OUT, n) });
    const type = async (...lines) => {
      for (const line of lines) {
        await page.keyboard.type(line, { delay: 2 });
        await page.keyboard.press('Enter');
        await page.waitForTimeout(200);
      }
    };
    const output = async () => (await page.textContent('.term.is-open .term__output')) ?? '';
    const use = async (id, dx, dz) => {
      const p = pos(id);
      await lookAt(p[0] + dx, p[2] + dz, p);
      await page.keyboard.press('e');
      await page.waitForSelector('.brief.is-on, .term.is-open .echo', { timeout: 5000 });
      if (await page.$('.brief.is-on')) { // the act's first operation starts at the front desk (M9c, below)
        await page.keyboard.press('Space');
        await page.keyboard.press('Enter');
      }
      await page.waitForSelector('.term.is-open .echo', { timeout: 5000 });
      await page.waitForFunction(() => document.activeElement?.classList.contains('term__input'), null, { timeout: 5000 });
    };
    const leave = async () => {
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => window.__NEON__?.state === 'location', null, { timeout: 3000 });
    };
    const door = async (id, dx, dz, ms) => {
      const p = pos(id);
      await lookAt(p[0] + dx, p[2] + dz, p);
      await page.keyboard.press('e');
      await page.waitForTimeout(1100);
      if (ms) await walk(ms);
    };
    await page.addInitScript((s) => {
      if (localStorage.getItem('neon-protocol:save:last')) return;
      localStorage.setItem('neon-protocol:save:1', s);
      localStorage.setItem('neon-protocol:save:last', '1');
    }, readFileSync(join(OUT, 'act4-save.json'), 'utf8'));
    await page.goto(`${BASE}?scene=hideout&quality=low&debug`);
    await ready('network');
    const way = pos('nd_barrier', nd);
    await lookAt(way[0] - 2.2, way[2] + 0.5, [6.9, 1.5, way[2]]);
    await shot('150-the-way-up.png');
    await lookAt(way[0] - 1, way[2], way);
    check('M9b: at the junction, the barrier is a way up now', /Go up to the towers/.test((await page.textContent('body')) ?? ''));
    await page.keyboard.press('e');
    await ready('mainframe');
    await page.waitForTimeout(900);
    const arr = await G();
    check('M9b: it leads to the Mainframe, and the game is saved', arr.explore.zone === 'mf_gate' && arr.game.lastSave?.reason === 'arrived' && arr.explore.drawn.join() === 'mf_gate', JSON.stringify({ zone: arr.explore.zone, drawn: arr.explore.drawn }));
    await door('door_mf_gate', 0, 1.2, 2600);
    const out = (await G()).explore;
    check('M9b: the gate opens and the player walks into the lobby', out.zone === 'mf_lobby' && out.drawn.includes('mf_ops') && !out.drawn.includes('mf_hall') && !out.drawn.includes('mf_room07'), `${out.zone}: ${out.drawn.join()}`);
    check('M9b: its own sound runs: hard steps, the building\'s note, what was left on', out.audio?.zone === 'mf_lobby' && out.audio.lastSurface === 'polished' && out.audio.loops >= 12, JSON.stringify({ zone: out.audio?.zone, surface: out.audio?.lastSurface, loops: out.audio?.loops }));
    await lookAt(1.1, -6.2, [-0.35, 2.75, -18]);
    await shot('151-mf-lobby.png');

    // ---- the front desk: processes and a script
    await use('mf_front_terminal', 0.3, -0.95);
    await type('ps aux', 'pkill egg-timer', 'pgrep egg-timer; echo "left: $?"', './rounds.sh');
    await page.waitForFunction(() => /there is no Room 07/.test(document.querySelector('.term.is-open .term__output')?.textContent ?? ''), null, { timeout: 8000 });
    const f = await output();
    check('M9b: at the front desk ps lists everybody\'s processes, pkill ends one, and a script walks the building', (await G()).game.flow.host === 'nx-front' && /1131 .*egg-timer/.test(f) && /left: 1/.test(f) && /core: shut/.test(f), f.slice(-300));
    await shot('152-mf-front-terminal.png');
    await leave();

    // ---- operations: services
    await door('door_mf_ops', 1.1, 0, 1700);
    check('M9b: operations can be entered', (await G()).explore.zone === 'mf_ops', JSON.stringify((await G()).explore.pos));
    await lookAt(-10.4, -11.8, [-19.3, 1.9, -13.1]);
    await shot('153-mf-operations.png');
    await use('mf_ops_terminal', 0.45, 0);
    await type('systemctl --failed', 'journalctl -u reports', 'mkdir /srv/ops/reports', 'sudo systemctl start reports', 'systemctl is-active reports coffee');
    const o = await output();
    check('M9b: the failed service says why, and runs once its folder is back', /today\.txt: No such file or directory/.test(o) && /active\s*active/.test(o), o.slice(-300));
    await shot('154-mf-ops-terminal.png');
    await type('clear', 'top');
    await page.waitForTimeout(900);
    const busy = (await page.textContent('.term.is-open')) ?? '';
    check('M9b: top shows what the machine is doing, and q leaves it', /load average/.test(busy), busy.slice(0, 120));
    await page.keyboard.press('q');
    await page.waitForTimeout(250);
    await leave();

    // ---- kitchen, and the door that is not on the plan
    await lookAt(11.2, -7.6, [13.8, 1.2, -8.3]);
    await shot('155-mf-kitchen.png');
    await door('door_mf_07', 0, 1.05, 1500);
    const r7 = (await G()).explore;
    check('M9b: behind the kitchen is Room 07', r7.zone === 'mf_room07', JSON.stringify(r7.pos));
    await lookAt(9.6, -17.2, [13.6, 1.3, -15]);
    await shot('156-mf-room-07.png');
    await use('mf_07_terminal', 0, 0.75);
    await type('cd wren', './wren.sh', 'Mira');
    const w = await output();
    check('M9b: her first program answers a knock', (await G()).game.flow.host === 'nx-07' && /a knock. who is it\?/.test(w) && /come in anyway/.test(w), w.slice(-200));
    await type('nano residents.txt');
    await page.waitForTimeout(400);
    await page.keyboard.press('Control+End');
    await page.keyboard.type('Mira', { delay: 5 });
    await page.keyboard.press('Control+o');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Control+x');
    await page.waitForTimeout(300);
    await type('./wren.sh', 'mira');
    check('M9b: and knows a name that was added in nano', /hello mira\. come in\./.test(await output()), (await output()).slice(-200));
    await shot('157-mf-room-07-terminal.png');
    await leave();

    // ---- the hall and the core
    await door('door_mf_hall', 0, 1.1, 2600);
    const h = (await G()).explore;
    check('M9b: the machine hall can be entered, and the core is seen through its glass', h.zone === 'mf_hall' && h.drawn.includes('mf_core'), `${h.zone}: ${h.drawn.join()}`);
    await lookAt(0, -20.8, [0, 2.3, -43]);
    await shot('158-mf-hall.png');
    await lookAt(0.9, -35.6, [0, 3.2, -43.2]);
    await shot('159-mf-core.png');
    const shut = pos('mf_coredoor');
    await lookAt(shut[0], shut[2] + 1, shut);
    await page.keyboard.press('e');
    await walk(1200);
    check('M9b: the core\'s door stays shut', (await G()).explore.zone === 'mf_hall', JSON.stringify((await G()).explore.pos));
    await use('mf_core_terminal', -0.1, 0.95);
    await type('systemctl list-unit-files', 'systemctl stop warden', 'systemctl is-active warden');
    const c = await output();
    check('M9b: at the core everything can be read and nothing stopped', /lamps\.service\s+disabled/.test(c) && /authentication required/.test(c) && /\bactive\b/.test(c), c.slice(-300));
    await shot('160-mf-core-terminal.png');
    await leave();

    // ---- something to read, the codex, a reload, and back down
    const note = pos('mf_whiteboard');
    await lookAt(note[0] - 1.5, note[2], note);
    await page.keyboard.press('e');
    await page.waitForTimeout(400);
    check('M9b: what was read is in the codex', /Ask them in/.test((await page.textContent('body')) ?? ''));
    await page.keyboard.press('e');
    await page.waitForTimeout(300);
    await page.reload();
    await ready('mainframe');
    const rl = await G();
    check('M9b: after a reload you are still here, doors as you left them', rl.explore.zone === 'mf_room07' && ['door_mf_gate', 'door_mf_ops', 'door_mf_07', 'door_mf_hall'].every((d) => rl.explore.doors[d] === 1), JSON.stringify(rl.explore.doors));
    await use('mf_ops_terminal', 0.45, 0);
    await type('systemctl is-active reports');
    check('M9b: and the service you started still runs', /^.*reports\s*active/s.test(await output()), (await output()).slice(-120));
    await leave();
    const bytes = await page.evaluate(() => (localStorage.getItem(`neon-protocol:save:${localStorage.getItem('neon-protocol:save:last')}`) ?? '').length);
    check('M9b: a save with every machine used stays within 400 KB', bytes > 0 && bytes < 400 * 1024, `${bytes} characters`);
    await lookAt(0, -1.25, pos('mf_exit'));
    await page.keyboard.press('e');
    await ready('network');
    await page.waitForTimeout(500);
    const back = await G();
    check('M9b: the way out leads back to the junction', back.explore.zone === 'nd_junction' && back.explore.nd.lamps === 'done', JSON.stringify(back.explore.pos));
    check('M9b: the Mainframe was taken off the graphics card', back.travel.left.textures <= 3 && back.travel.left.geometries <= 3, JSON.stringify(back.travel.left));
    check('M9b: no console errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
  for (const quality of ['low', 'medium', 'high']) {
    const { ctx, page, errors } = await open({ width: 1280, height: 720 }, `${BASE}?scene=mainframe&quality=${quality}&debug&bench=6`);
    await page.waitForFunction(() => window.__NEON__?.explore?.zone && window.__NEON_DEBUG__, null, { timeout: 120000 });
    await page.evaluate(() => window.__NEON_DEBUG__.teleport(1.1, -6.2, 0.12, 0.1));
    await page.waitForTimeout(900);
    await page.screenshot({ path: join(OUT, `161-mf-lobby-${quality}.png`) });
    check(`M9b ${quality}: a visit straight to the Mainframe loads without errors`, errors.length === 0 && (await hooks(page)).travel.visit === true, errors.join(' | '));
    if (quality !== 'high') {
      await page.keyboard.press('Escape');
      await page.waitForSelector('.pm.is-on', { timeout: 3000 });
      await page.click('.pm .np-btn >> text=Run benchmark');
      const bench = await page.evaluate(() => new Promise((r) => window.addEventListener('neon:benchmark', (e) => r(e.detail), { once: true })));
      check(`M9b ${quality}: the busiest frame of the whole route, every door open, stays within 150 draw calls and 40,000 triangles`, bench.peakCalls > 0 && bench.peakCalls <= 150 && bench.peakTriangles < 40000, `${bench.peakCalls} draw calls, ${bench.peakTriangles} triangles`);
      check(`M9b ${quality}: the benchmark names the place`, /NEXUS Mainframe, full route/.test(bench.report));
    }
    await ctx.close();
  }

  // ---------------------------------------------------------------- M9c: the Mainframe's five operations and the ending, played
  if (existsSync(join(OUT, 'act4-save.json'))) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    const mf = JSON.parse(readFileSync(join(ROOT, 'public/models/mainframe/mainframe-meta.json'), 'utf8'));
    const pos = (id) => mf.interactables.find((i) => i.id === id).pos;
    const G = () => page.evaluate(() => window.__NEON__);
    const IDS = ['mainframe-01-escort', 'mainframe-02-comes-back', 'mainframe-03-reserved', 'mainframe-04-ask-them-in', 'mainframe-05-not-any-more'];
    const M = async (n) => (await G()).game.missions[IDS[n - 1]];
    const ready = () => page.waitForFunction(() => window.__NEON__?.explore?.zone && window.__NEON_DEBUG__?.teleport && window.__NEON__.game?.flow && !window.__NEON__.travel?.busy, null, { timeout: 120000 });
    const shot = (n) => page.screenshot({ path: join(OUT, n) });
    const lookAt = async (x, z, [tx, ty, tz], wait = 350) => {
      await page.evaluate((a) => window.__NEON_DEBUG__.teleport(...a), [x, z, Math.atan2(-(tx - x), -(tz - z)), Math.atan2(ty - 1.62, Math.hypot(tx - x, tz - z))]);
      await page.waitForTimeout(wait);
    };
    const STAND = { mf_front_terminal: [0.3, -0.95], mf_ops_terminal: [0.45, 0], mf_07_terminal: [0, 0.75], mf_core_terminal: [-0.1, 0.95] };
    const typing = async () => {
      await page.waitForSelector('.term.is-open .echo', { timeout: 5000 });
      await page.waitForFunction(() => document.activeElement?.classList.contains('term__input'), null, { timeout: 5000 });
    };
    const use = async (id) => {
      const p = pos(id);
      await lookAt(p[0] + STAND[id][0], p[2] + STAND[id][1], p);
      await page.keyboard.press('e');
    };
    const fits = [];
    const cardFits = async () => fits.push(await page.evaluate(() => { const e = document.querySelector('.term.is-open .echo'); return e.scrollWidth <= e.clientWidth + 1; }));
    const begin = async (id, name) => {
      await use(id);
      await page.waitForSelector('.brief.is-on', { timeout: 5000 });
      await page.keyboard.press('Space');
      if (name) {
        await page.waitForTimeout(700);
        await shot(name);
      }
      const from = (await page.textContent('.brief__from')) ?? '';
      fits.push(await page.evaluate(() => { const b = document.querySelector('.brief').getBoundingClientRect(); return b.top >= 0 && b.bottom <= window.innerHeight && document.querySelector('.brief').scrollHeight <= document.querySelector('.brief').clientHeight + 1; }));
      await page.keyboard.press('Enter');
      await typing();
      await cardFits();
      return from;
    };
    const type = async (...lines) => {
      for (const line of lines) {
        await page.keyboard.type(line, { delay: 2 });
        await page.keyboard.press('Enter');
        await page.waitForTimeout(200);
      }
      await cardFits();
    };
    const leave = async () => {
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => window.__NEON__?.state === 'location', null, { timeout: 3000 });
      await page.waitForTimeout(250);
    };
    const debrief = async (name) => {
      await page.waitForSelector('.deb.is-on', { timeout: 30000 });
      await page.waitForTimeout(400);
      fits.push(await page.evaluate(() => { const d = document.querySelector('.deb'); return d.scrollTop === 0 && d.querySelector('.deb__actions').getBoundingClientRect().bottom <= window.innerHeight; }));
      if (name) await shot(name);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(600);
    };
    const term = async () => (await page.textContent('.term.is-open .term__output')) ?? '';
    const says = (text, ms = 20000) => page.waitForFunction((t) => (document.querySelector('.term.is-open .term__output')?.textContent ?? '').includes(t), text, { timeout: ms });
    const prompt = async () => (await page.textContent('.hud-prompt')) ?? '';
    const press = async (...keys) => {
      for (const k of keys) await page.keyboard.press(k);
      await page.waitForTimeout(250);
    };
    const times = (n, k) => Array.from({ length: n }, () => k);
    const start = JSON.parse(readFileSync(join(OUT, 'act4-save.json'), 'utf8'));
    start.location = 'mainframe';
    start.player = { x: 1.1, z: -7, yaw: 0 };
    start.doors = [];
    await page.addInitScript((s) => {
      if (localStorage.getItem('neon-protocol:save:last')) return;
      localStorage.setItem('neon-protocol:save:1', s);
      localStorage.setItem('neon-protocol:save:last', '1');
    }, JSON.stringify(start));
    await page.goto(`${BASE}?scene=hideout&quality=low&debug`);
    await ready();
    await page.mouse.click(640, 360);
    const first = await G();
    check('M9c: after Act 4 the act\'s first operation waits, and nothing here has changed yet', first.game.missions[IDS[0]]?.status === 'available' && JSON.stringify(first.explore.mf) === JSON.stringify({ eye: true, coffee: true, row7: false, first: false, wire: false, hush: 'off', morning: 'off', bake: 'base' }), JSON.stringify(first.explore.mf));

    // ---- 1: The Escort
    await begin('mf_front_terminal', '170-m1-briefing.png');
    await type('ps aux', 'echo escort > busiest.txt', 'pkill escort', 'pgrep -a escort');
    check('M9c Mission 1: the busiest program is named, asked to stop, and stays', (await M(1)).current === 2 && /\d+ \/srv\/front\/escort --follow caretaker/.test(await term()), JSON.stringify(await M(1)));
    await shot('171-m1-escort.png');
    await type('pkill -9 escort', 'cat /srv/front/trail.txt');
    await debrief('172-m1-debrief.png');
    await lookAt(0.3, -9.5, [0, 3.4, -19], 900);
    check('M9c Mission 1: gone with signal 9, and the eye over the hall\'s door is dark', (await M(1)).status === 'complete' && (await G()).explore.mf.eye === false, JSON.stringify((await G()).explore.mf));
    await shot('173-eye-closed.png');

    // ---- 2: It Comes Back
    const ilse = await begin('mf_ops_terminal', '174-m2-briefing-ilse.png');
    check('M9c: the second briefing is Ilse\'s', /ILSE/.test(ilse), ilse);
    await type('pgrep -a coffee', 'pkill coffee.sh');
    await page.waitForTimeout(1600);
    await type('pgrep -a coffee', 'systemctl cat coffee');
    check('M9c Mission 2: the coffee machine comes back by itself, and its file says why', (await M(2)).current === 2 && /Restart=always/.test(await term()) && new Set((await term()).match(/\d+ \/bin\/bash \/srv\/ops\/coffee\.sh/g)).size === 2, JSON.stringify(await M(2)));
    await shot('175-m2-comes-back.png');
    await type('sudo systemctl disable --now coffee', 'sudo systemctl enable --now watering');
    await debrief();
    check('M9c Mission 2: no more coffee, and water for the tree', (await M(2)).status === 'complete' && (await G()).explore.mf.coffee === false, JSON.stringify(await M(2)));
    const tree = pos('mf_tree');
    await lookAt(tree[0] - 1.6, tree[2] + 0.9, tree, 400);
    await page.keyboard.press('e');
    await page.waitForTimeout(400);
    check('M9c: the soil is wet, and the board in operations knows', /smells of rain/.test((await page.textContent('body')) ?? ''));
    await page.keyboard.press('e');
    await page.waitForTimeout(250);

    // ---- 3: Reserved, at two machines, with nano
    await begin('mf_core_terminal');
    await type('journalctl -u warden -p warning', 'echo "row 7" > singer.txt');
    check('M9c Mission 3: the journal says where the singing comes from', (await M(3)).current === 1 && /it comes from the machine hall: row 7/.test(await term()), JSON.stringify(await M(3)));
    await shot('176-m3-journal.png');
    await leave();
    await use('mf_ops_terminal');
    await typing();
    await type('nano /srv/ops/rows.conf');
    await page.waitForTimeout(300);
    await press(...times(8, 'ArrowDown'), 'End', ...times(3, 'Backspace'));
    await page.keyboard.type('on', { delay: 5 });
    await page.waitForTimeout(200);
    await shot('177-m3-nano.png');
    await press('Control+o', 'Enter', 'Control+x');
    await type('sudo systemctl restart rows', 'journalctl -u rows -n 2');
    check('M9c Mission 3: one word changed in nano, and the service has read it', (await M(3)).current === 3 && /row7=on/.test(await term()), JSON.stringify(await M(3)));
    await type('clear', 'cat /srv/ops/from-row-7.txt');
    await page.waitForTimeout(300);
    await shot('178-m3-letter.png');
    await debrief();
    await lookAt(-0.1, -33.3, [-2.6, 1.5, -35.3], 900);
    check('M9c Mission 3: row 7 is lit', (await M(3)).status === 'complete' && (await G()).explore.mf.row7 === true, JSON.stringify((await G()).explore.mf));
    await shot('179-row-seven.png');

    // ---- 4: Ask Them In, with a reload in the middle
    await begin('mf_07_terminal', '180-m4-briefing.png');
    await type('cd wren', 'cat wren.sh', './wren.sh', 'rabin', 'cat door.sh');
    check('M9c Mission 4: WREN was read, and asked who is there', (await M(4)).current === 2 && /come in anyway/.test(await term()), JSON.stringify(await M(4)));
    await leave();
    await page.reload();
    await ready();
    await page.mouse.click(640, 360);
    const mid = await G();
    check('M9c: a reload keeps every change, at once', !mid.explore.mf.eye && !mid.explore.mf.coffee && mid.explore.mf.row7 && !mid.explore.mf.first && mid.game.missions[IDS[3]].current === 2, JSON.stringify(mid.explore.mf));
    await use('mf_07_terminal');
    await typing();
    await type('cd ~/wren', 'nano door.sh');
    await page.waitForTimeout(300);
    await press(...times(7, 'ArrowDown'), 'Control+k');
    await page.keyboard.type('    answer="$name! come in. you must be soaked."', { delay: 3 });
    await press('Enter');
    await shot('181-m4-one-line.png');
    await press('Control+o', 'Enter', 'Control+x');
    await type('chmod +x door.sh', './door.sh');
    check('M9c Mission 4: the changed line asks everybody in', /mira! come in\. you must be soaked\./.test(await term()), (await term()).slice(-200));
    await debrief('182-m4-debrief.png');
    await lookAt(-4.9, -8.6, [-6.5, 1.25, -7.1], 900);
    check('M9c Mission 4: the first machine is awake', (await M(4)).status === 'complete' && (await G()).explore.mf.first === true, JSON.stringify((await G()).explore.mf));
    await shot('183-first-machine.png');

    // ---- 5: Not Any More
    await begin('mf_07_terminal', '184-m5-briefing.png');
    await type('ssh core');
    check('M9c Mission 5: without the wire there is no way', /unreachable/.test(await term()));
    await leave();
    const box = pos('mf_boxes');
    await lookAt(box[0] + 1.1, box[2] - 0.5, box, 400);
    check('M9c: the wire can be plugged in by hand', /Plug it in/.test(await prompt()), await prompt());
    await page.keyboard.press('e');
    await page.waitForTimeout(500);
    await shot('185-the-wire.png');
    check('M9c Mission 5: it is in', (await M(5)).current === 1 && (await G()).explore.mf.wire === true, JSON.stringify(await M(5)));
    await use('mf_07_terminal');
    await typing();
    await type('ssh core', 'sudo systemctl stop warden');
    await says('i will be back in three seconds');
    await says('started it again');
    check('M9c Mission 5: stopped, WARDEN is back after three seconds, and says so on every terminal', (await M(5)).current === 1, JSON.stringify(await M(5)));
    await type('clear', 'sudo systemctl disable --now restarts', 'sudo systemctl disable --now warden');
    await says('may i wait by the door?');
    await page.waitForTimeout(300);
    await shot('186-m5-farewell.png');
    await page.waitForFunction((id) => window.__NEON__.game.missions[id].current === 3, IDS[4], { timeout: 15000 });
    check('M9c Mission 5: once nobody picks it up it says five things and stops', /if i stop, who looks after everybody\?/.test(await term()), (await term()).slice(-300));
    await page.waitForTimeout(300);
    await leave();
    await page.waitForFunction(() => window.__NEON__.explore.mf.hush === 'done', null, { timeout: 20000 });
    await page.waitForTimeout(300);
    await lookAt(11.5, -7.2, [13.8, 1.2, -9], 500);
    await shot('187-hush-kitchen.png');
    await lookAt(1.1, -6.2, [-0.35, 2.75, -18], 600);
    await shot('188-hush-lobby.png');
    check('M9c: the building is quiet', (await G()).explore.mf.hush === 'done', JSON.stringify((await G()).explore.mf));
    await use('mf_07_terminal');
    await typing();
    // the terminal is where it was left: on the core
    await type('exit', 'scp ~/wren/door.sh core:/srv/wren/', 'ssh core');
    await type('clear', 'sudo systemctl enable --now wren', 'cat /srv/wren/answers.txt');
    check('M9c Mission 5: everybody in the line has an answer, and the last one is WARDEN\'s', (await M(5)).current === 5 && /warden! come in\. you must be soaked\./.test(await term()), JSON.stringify(await M(5)));
    await shot('189-m5-answers.png');
    await leave();
    await page.waitForFunction(() => window.__NEON__.explore.doors.door_mf_core > 0.95, null, { timeout: 8000 }).catch(() => {});
    const opened = await G();
    check('M9c: the last door is open', opened.explore.doors.door_mf_core > 0.9, JSON.stringify(opened.explore.doors));
    await lookAt(0.5, -35.9, [0.3, 2.6, -43], 500);
    await shot('190-the-last-door.png');
    await lookAt(0.55, -36.9, [0.5, 1.6, -42]);
    await page.keyboard.down('w');
    await page.waitForTimeout(1500);
    await page.keyboard.up('w');
    check('M9c: the player walks in to the core', (await G()).explore.zone === 'mf_core', JSON.stringify((await G()).explore.pos));
    await lookAt(0, -39.7, [0, 2.3, -43], 500);
    check('M9c: somebody is there to say hello to', /Say hello/.test(await prompt()), await prompt());
    await page.keyboard.press('e');
    await page.waitForTimeout(300);
    check('M9c Mission 5: saying hello completes the last operation, and the morning begins', (await M(5)).status === 'complete' && (await G()).explore.mf.morning === 'run', JSON.stringify((await G()).explore.mf));
    await page.waitForFunction(() => window.__NEON__.explore.mf.morning === 'done', null, { timeout: 40000 });
    await shot('191-wren-in-the-core.png');
    await debrief('192-m5-debrief.png');
    check('M9c: every briefing, card and debrief fits a 720-pixel screen', fits.every(Boolean), `${fits.filter(Boolean).length} of ${fits.length}`);

    // ---- the ending
    await page.waitForSelector('.epi.is-on', { timeout: 5000 });
    await page.waitForTimeout(1100);
    check('M9c: then the ending begins', (await G()).screen === 'ending' && /1 \/ 9/.test((await page.textContent('.epi')) ?? ''), (await page.textContent('.epi'))?.slice(0, 120));
    await shot('193-ending-first.png');
    for (let i = 0; i < 7; i++) await press(i % 2 ? 'Space' : 'Enter');
    await page.waitForTimeout(900);
    check('M9c: and quotes what the player\'s own line said to WARDEN', /warden! come in\. you must be soaked\./.test((await page.textContent('.epi__quote')) ?? ''), (await page.textContent('.epi'))?.slice(0, 200));
    await shot('194-ending-warden.png');
    await press('ArrowLeft');
    check('M9c: one card back', /WREN/.test((await page.textContent('.epi__title')) ?? ''));
    await press('Escape');
    await page.waitForTimeout(900);
    const end = (await page.textContent('.epi')) ?? '';
    check('M9c: the last screen counts all twenty-five operations', /25\/25/.test(end) && /The end/.test(end), end.slice(0, 200));
    await shot('195-the-end.png');
    await page.click('.epi .np-btn >> text=Credits');
    await page.waitForSelector('.credits.is-on', { timeout: 3000 });
    await page.waitForTimeout(200);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    check('M9c: the credits open over it and close again', (await page.$('.credits.is-on')) === null && (await page.$('.epi.is-on')) !== null);
    await page.click('.epi .np-btn >> text=Stay a while');
    await page.waitForFunction(() => window.__NEON__?.screen === null, null, { timeout: 3000 });
    await lookAt(1.1, -6.2, [-0.35, 2.75, -18], 700);
    await shot('196-morning-lobby.png');
    await lookAt(1, -18.6, [0, 3.4, -5], 700);
    await shot('197-morning-window.png');
    const done = await G();
    check('M9c: the tower is in its second light, and the keyboard is the player\'s again', done.explore.mf.bake === 'morning' && done.state === 'location', JSON.stringify(done.explore.mf));
    await use('mf_core_terminal');
    await typing();
    check('M9c: ECHO says that it is all done, and what there is to read here now', /Every operation is complete.*answers\.txt/s.test((await page.textContent('.term.is-open .echo')) ?? ''));
    await type('systemctl status wren', 'systemctl is-active warden');
    check('M9c: the caretaker sees WREN at the door, and WARDEN at rest', /wren\.service[\s\S]*active \(running\)[\s\S]*inactive/.test(await term()), (await term()).slice(-300));
    await leave();
    await page.reload();
    await ready();
    const rl = await G();
    check('M9c: after a reload everything stays won: twenty-five operations, the light, the open door', rl.explore.mf.bake === 'morning' && rl.explore.doors.door_mf_core === 1 && Object.values(rl.game.missions).filter((m) => m.status === 'complete').length === 25, JSON.stringify(rl.explore.mf));
    await page.mouse.click(640, 360);
    await lookAt(0, -39.7, [0, 2.3, -43], 500);
    await page.keyboard.press('e');
    await page.waitForSelector('.epi.is-on', { timeout: 5000 });
    check('M9c: saying hello again tells the ending again', (await G()).screen === 'ending');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__NEON__?.screen === null, null, { timeout: 3000 });
    await page.waitForTimeout(300);
    check('M9c: and puts the player back in the core', (await G()).explore.zone === 'mf_core', (await G()).explore.zone);
    const bytes = await page.evaluate(() => (localStorage.getItem(`neon-protocol:save:${localStorage.getItem('neon-protocol:save:last')}`) ?? '').length);
    check('M9c: the finished save stays within its budget of 256 KB', bytes > 0 && bytes < 256 * 1024, `${bytes} characters`);
    writeFileSync(join(OUT, 'act5-save.json'), await page.evaluate(() => localStorage.getItem(`neon-protocol:save:${localStorage.getItem('neon-protocol:save:last')}`)));
    await page.keyboard.press('Escape');
    await page.waitForSelector('.pm.is-on', { timeout: 3000 });
    await page.click('.pm .np-btn >> text=Codex');
    await page.waitForSelector('.cdx.is-on', { timeout: 3000 });
    await page.click('.cdx__tab >> text=Record');
    await page.waitForTimeout(300);
    const rec = (await page.textContent('.cdx__record')) ?? '';
    check('M9c: the codex record lists five acts, twenty-five operations complete', /NEXUS Mainframe/.test(rec) && (rec.match(/Complete/g) ?? []).length === 25, String((rec.match(/Complete/g) ?? []).length));
    await shot('198-codex-five-acts.png');
    check('M9c: no console errors through the whole act', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
  for (const quality of ['low', 'medium']) {
    // ---- every reaction on: the frame budget at its busiest
    const { ctx, page, errors } = await open({ width: 1280, height: 720 }, `${BASE}?scene=mainframe&quality=${quality}&debug&bench=6`);
    await page.waitForFunction(() => window.__NEON__?.explore?.zone && window.__NEON_DEBUG__, null, { timeout: 120000 });
    await page.evaluate(() => {
      for (const f of ['eye-closed', 'tree-watered', 'row-seven', 'first-machine', 'wire-in', 'warden-quiet', 'core-open', 'came-in', 'tower-morning']) window.__NEON_DEBUG__.react(f);
      window.__NEON_DEBUG__.teleport(1, -18.6, Math.PI, 0.1);
    });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: join(OUT, `199-morning-${quality}.png`) });
    await page.keyboard.press('Escape');
    await page.waitForSelector('.pm.is-on', { timeout: 3000 });
    await page.click('.pm .np-btn >> text=Run benchmark');
    const bench = await page.evaluate(() => new Promise((r) => window.addEventListener('neon:benchmark', (e) => r(e.detail), { once: true })));
    check(`M9c ${quality}: with every reaction on, the busiest frame stays within 150 draw calls and 40,000 triangles`, errors.length === 0 && bench.peakCalls > 0 && bench.peakCalls <= 150 && bench.peakTriangles < 40000, `${bench.peakCalls} draw calls, ${bench.peakTriangles} triangles`);
    await ctx.close();
  }

  // ---------------------------------------------------------------- M10a: achievements, with a save from before there were any
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    const mf = JSON.parse(readFileSync(join(ROOT, 'public/models/mainframe/mainframe-meta.json'), 'utf8'));
    const G = () => page.evaluate(() => window.__NEON__);
    const ready = () => page.waitForFunction(() => window.__NEON__?.explore?.zone && window.__NEON_DEBUG__?.teleport && window.__NEON__.game?.flow && !window.__NEON__.travel?.busy, null, { timeout: 120000 });
    const shot = (n) => page.screenshot({ path: join(OUT, n) });
    const card = (re, ms = 12000) => page.waitForFunction((s) => new RegExp(s).test(document.querySelector('.ach-note.is-on')?.textContent ?? ''), re.source, { timeout: ms }).then(() => true, () => false);
    const gone = () => page.waitForFunction(() => !document.querySelector('.ach-note.is-on'), null, { timeout: 12000 });
    const kept = () => page.evaluate(() => JSON.parse(localStorage.getItem('neon-protocol:save:1')).achievements ?? null);
    const old = JSON.parse(readFileSync(join(ROOT, 'tests/unit/fixtures/save-m9b.json'), 'utf8'));
    await page.addInitScript((s) => {
      if (localStorage.getItem('neon-protocol:save:last')) return;
      localStorage.setItem('neon-protocol:save:1', s);
      localStorage.setItem('neon-protocol:save:last', '1');
    }, JSON.stringify(old));
    await page.goto(`${BASE}?scene=hideout&quality=low&debug`);
    await ready();
    const all = await card(/\d+ are yours already/);
    await page.waitForTimeout(350);
    await shot('200-achievements-old-save.png');
    const clear = await page.evaluate(() => { const a = document.querySelector('.ach-note').getBoundingClientRect(); const c = document.querySelector('.hud-controls.is-on')?.getBoundingClientRect(); return !c || a.top >= c.bottom || a.right <= c.left; });
    check('M10a: the card doesn\'t cover the list of keys', clear);
    const first = await kept();
    check('M10a: a save from before the achievements gets them on one card, and keeps them', all && first?.includes('act-4') && !first.includes('act-5'), JSON.stringify(first));
    await gone();

    await page.keyboard.press('Escape');
    await page.waitForSelector('.pm.is-on', { timeout: 3000 });
    await page.click('.pm .np-btn >> text=Codex');
    await page.waitForSelector('.cdx.is-on', { timeout: 3000 });
    await page.click('.cdx__tab >> text=Achievements');
    const list = await page.$$eval('.cdx__ach li', (els) => els.map((e) => ({ id: e.dataset.id, earned: e.classList.contains('is-earned'), text: e.textContent })));
    await shot('201-achievements-codex.png');
    check('M10a: the codex lists twenty-five, with what is earned and how far the rest is', list.length === 25 && list.filter((a) => a.earned).length === first.length && /\d+ of 25/.test(list.find((a) => a.id === 'words-25').text), JSON.stringify(list.find((a) => a.id === 'words-25')));
    check('M10a: a secret keeps what it is to itself', /A secret/.test(list.find((a) => a.id === 'cake').text) && !/cake/i.test(list.find((a) => a.id === 'cake').text));
    await page.keyboard.press('ArrowRight');
    const wrapped = await page.textContent('.cdx__tab.is-on');
    await page.keyboard.press('Shift+Tab').catch(() => undefined);
    await page.click('.cdx__tab >> text=Commands');
    await page.focus('.cdx__tab.is-on');
    await page.keyboard.press('ArrowLeft');
    const back = await page.textContent('.cdx__tab.is-on');
    check('M10a: the arrow keys go round all four pages', wrapped === 'Commands' && back === 'Achievements', `${wrapped} ${back}`);
    for (const [w, h] of [[1024, 600], [800, 600]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(200);
      const fit = await page.evaluate(() => { const r = document.querySelector('.cdx__record'); const head = document.querySelector('.cdx').getBoundingClientRect(); const x = [...document.querySelectorAll('.cdx__head button')].map((b) => b.getBoundingClientRect()); return r.scrollWidth <= r.clientWidth + 1 && r.getBoundingClientRect().right <= head.right + 1 && x.every((b) => b.right <= head.right + 1 && b.left >= head.left - 1) && x.every((b, i) => x.every((c, j) => i === j || b.left >= c.right - 1 || c.left >= b.right - 1 || b.top >= c.bottom - 1 || c.top >= b.bottom - 1)); });
      check(`M10a: the page and its tabs fit at ${w}×${h}`, fit);
      if (w === 800) await shot('202-achievements-800.png');
    }
    await page.setViewportSize({ width: 1280, height: 720 });

    await page.click('.cdx__tab >> text=Sandbox');
    await page.waitForSelector('.term.is-open', { timeout: 3000 });
    await page.waitForFunction(() => document.activeElement?.classList.contains('term__input'), null, { timeout: 3000 });
    await page.keyboard.type('pwd');
    await page.keyboard.press('Enter');
    const castle = await card(/Sandcastle/);
    await page.waitForTimeout(350);
    await shot('203-achievement-card-terminal.png');
    const focus = await page.evaluate(() => document.activeElement?.classList.contains('term__input'));
    check('M10a: trying something in the sandbox earns one, shown over the terminal, and typing goes on', castle && focus);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__NEON__?.screen === null && window.__NEON__.state === 'location', null, { timeout: 5000 });
    await gone();

    const cake = mf.interactables.find((i) => i.id === 'mf_cake').pos;
    const look = async () => {
      await page.evaluate(([x, y, z]) => window.__NEON_DEBUG__.teleport(x + 1, z, Math.PI / 2, Math.atan2(y - 1.62, 1)), cake);
      await page.waitForTimeout(500);
      await page.keyboard.press('e');
    };
    await look();
    const found = await card(/Second verse/);
    await page.waitForTimeout(250);
    await shot('204-achievement-card.png');
    check('M10a: finding a secret shows its card, and saves the game', found && (await kept()).includes('cake') && (await G()).game.lastSave?.reason === 'achievement', JSON.stringify(await kept()));
    await page.reload();
    await ready();
    await page.waitForTimeout(900);
    await look();
    check('M10a: after a reload it is kept, and not shown again', (await kept()).includes('cake') && !(await card(/./, 1800)));

    // the first command of a new game, with ECHO's panel beside it
    await page.goto(`${BASE}?scene=hideout&quality=low&debug&new`);
    await ready();
    const ops = JSON.parse(readFileSync(join(ROOT, 'public/models/hideout/hideout-meta.json'), 'utf8')).interactables.find((i) => i.id === 'ops_terminal').pos;
    await page.evaluate(([x, y, z]) => window.__NEON_DEBUG__.teleport(x - 0.85, z + 0.55, Math.atan2(-0.85, 0.55), Math.atan2(y - 1.62, 1)), ops);
    await page.waitForTimeout(400);
    await page.keyboard.press('e');
    await page.waitForSelector('.brief.is-on', { timeout: 5000 });
    await page.keyboard.press('Space');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.activeElement?.classList.contains('term__input'), null, { timeout: 5000 });
    await page.keyboard.type('pwd');
    await page.keyboard.press('Enter');
    const words = await card(/First words/);
    await page.waitForTimeout(350);
    await shot('205-achievement-first.png');
    const beside = await page.evaluate(() => document.querySelector('.ach-note').getBoundingClientRect().right <= document.querySelector('.term.is-open .echo').getBoundingClientRect().left);
    check('M10a: a new game\'s first command earns the first, beside ECHO\'s panel', words && beside, `${words} ${beside}`);

    // a visit earns nothing and keeps nothing
    await page.goto(`${BASE}?scene=mainframe&quality=low&debug`); // (leaving the game saved it once more)
    await ready();
    const before = await page.evaluate(() => localStorage.getItem('neon-protocol:save:1'));
    await look();
    const silent = !(await card(/./, 1800));
    check('M10a: a visit earns nothing, and leaves the save alone', silent && (await page.evaluate(() => localStorage.getItem('neon-protocol:save:1'))) === before);
    check('M10a: no console errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---------------------------------------------------------------- M10b: accessibility. No mouse is used in this section.
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    const G = () => page.evaluate(() => window.__NEON__);
    const ready = () => page.waitForFunction(() => window.__NEON__?.explore?.zone && window.__NEON_DEBUG__?.teleport && window.__NEON__.game?.flow && !window.__NEON__.travel?.busy, null, { timeout: 120000 });
    const shot = (n) => page.screenshot({ path: join(OUT, n) });
    const press = async (...keys) => {
      for (const k of keys) await page.keyboard.press(k);
      await page.waitForTimeout(200);
    };
    const hold = async (key, ms) => {
      await page.keyboard.down(key);
      await page.waitForTimeout(ms);
      await page.keyboard.up(key);
      await page.waitForTimeout(150);
    };
    /** Tab and Shift+Tab, many times: does the focus ever leave `root`? */
    const stays = async (root) => {
      for (const key of ['Tab', 'Shift+Tab']) {
        for (let i = 0; i < 40; i++) {
          await page.keyboard.press(key);
          if (!(await page.evaluate((r) => !!document.activeElement?.closest(r), root))) return false;
        }
      }
      return true;
    };
    /** Opens a menu's button with the keyboard alone. */
    const choose = async (scope, text) => {
      for (let i = 0; i < 40; i++) {
        if (await page.evaluate(([s, t]) => !!document.activeElement?.closest(s) && document.activeElement.textContent.trim().startsWith(t), [scope, text])) break;
        await page.keyboard.press('Tab');
      }
      await press('Enter');
    };
    /** What "Go to" offers now. */
    const list = async () => {
      await press('g');
      await page.waitForSelector('.goto.is-on', { timeout: 5000 });
      return page.$$eval('.goto__item', (els) => els.map((e) => ({ id: e.dataset.id, text: e.textContent })));
    };
    const go = async (id) => {
      const ids = (await list()).map((x) => x.id);
      for (let i = 0; i < ids.indexOf(id); i++) await page.keyboard.press('ArrowDown');
      await press('Enter');
      await page.waitForTimeout(250);
    };
    await page.addInitScript((s) => {
      if (localStorage.getItem('neon-protocol:save:last')) return;
      localStorage.setItem('neon-protocol:save:1', s);
      localStorage.setItem('neon-protocol:save:last', '1');
    }, readFileSync(join(ROOT, 'tests/unit/fixtures/save-m9b.json'), 'utf8'));
    await page.goto(`${BASE}?quality=low&debug`);
    await page.waitForSelector('.boot__prompt.is-ready', { timeout: 30000 });
    await press('Enter');
    await page.waitForFunction(() => window.__NEON__?.screen === 'title', null, { timeout: 90000 });
    const kept = [];
    for (const [name, root] of [['System check', '.diag'], ['Credits', '.credits'], ['Codex', '.cdx'], ['Settings', '.pm']]) {
      await choose('.title', name);
      kept.push([name, await stays(root)]);
      await press('Escape');
    }
    check('M10b: Tab never leaves an open page of the title screen', kept.every((k) => k[1]), JSON.stringify(kept));
    await choose('.title', 'Continue');
    await ready();
    await page.waitForTimeout(600);

    const before = (await G()).explore;
    await hold('j', 500);
    const left = (await G()).explore;
    await hold('k', 300);
    const down = (await G()).explore;
    check('M10b: J turns left and K looks down, without the mouse', Math.sin(left.yaw - before.yaw) > 0.2 && down.pitch < before.pitch - 0.05, `${before.yaw} ${left.yaw} ${down.pitch}`);

    const first = await list();
    await shot('210-go-to.png');
    check('M10b: G lists what is in the room, with what E does', first.some((x) => x.id === 'mf_front_terminal') && first.some((x) => /Bell.*Ring/.test(x.text)), JSON.stringify(first.map((x) => x.text)).slice(0, 200));
    check('M10b: a room behind a shut door isn\'t on the list', !first.some((x) => x.id === 'room:mf_ops') && first.some((x) => x.id === 'door_mf_ops'), JSON.stringify(first.map((x) => x.id)));
    check('M10b: Tab stays in the list', await stays('.goto'));
    await press('Escape');
    check('M10b: Esc closes the list and the player walks again', (await G()).screen === null && (await G()).state === 'location');
    await go('door_mf_ops');
    const atDoor = (await G()).explore.target;
    await press('e');
    await page.waitForFunction(() => window.__NEON__.explore.doors.door_mf_ops === 1, null, { timeout: 8000 });
    const open = await list();
    await press('Escape');
    check('M10b: the door is opened with E like always, and then the room is offered', atDoor === 'door_mf_ops' && open.some((x) => x.id === 'room:mf_ops'), `${atDoor} ${JSON.stringify(open.map((x) => x.id))}`);
    await go('room:mf_ops');
    check('M10b: and one is there', (await G()).explore.zone === 'mf_ops', (await G()).explore.zone);
    await go('room:mf_lobby');

    await go('mf_front_terminal');
    await press('e');
    await page.waitForSelector('.brief.is-on', { timeout: 5000 });
    const said = await page.getAttribute('.brief', 'aria-description');
    await press('Space');
    const inBrief = await stays('.brief');
    await choose('.brief', 'Accept');
    await page.waitForFunction(() => document.activeElement?.classList.contains('term__input'), null, { timeout: 5000 });
    check('M10b: a briefing is taken and accepted with the keyboard, and is described as a whole', inBrief && /lobby/.test(said) && /Objectives:/.test(said), String(said).slice(0, 80));
    await press('F2');
    const inPanel = await page.evaluate(() => !!document.activeElement?.closest('.echo'));
    await choose('.echo', 'Hint');
    const hint = (await page.textContent('.echo__hints').catch(() => '')) ?? '';
    await press('F2');
    await press('F2');
    const back = await page.evaluate(() => document.activeElement?.classList.contains('term__input'));
    check('M10b: F2 goes to ECHO\'s panel, a hint is taken there, and F2 goes back to the prompt', inPanel && /Hint 1/.test(hint) && back, `${inPanel} ${hint.slice(0, 50)} ${back}`);
    await press('Escape');

    // text size, contrast, arrows: set with the keyboard, kept after a reload (the title's menu was open before: its controls are still there)
    await press('Escape');
    await page.waitForSelector('.pm.is-on', { timeout: 3000 });
    await choose('.pm.is-on', 'Settings');
    await page.focus('#pm-uiScale');
    await press('End');
    await page.focus('#pm-arrows');
    await press('End');
    await page.focus('#pm-contrast');
    await press('Space');
    await page.focus('#pm-holdDoors');
    await press('Space');
    const size = () => page.evaluate(() => [parseFloat(getComputedStyle(document.querySelector('.pm-row, .hud-hint')).fontSize), document.documentElement.classList.contains('np-contrast')]);
    const big = await size();
    await shot('211-settings-large.png');
    await press('Escape', 'Escape');
    await page.goto(`${BASE}?scene=hideout&quality=low&debug`);
    await ready();
    await page.waitForTimeout(700);
    const still = await size();
    check('M10b: 150 % text and high contrast apply at once, and stay after a reload', big[0] === 19.5 && big[1] && still[0] === 19.5 && still[1], JSON.stringify([big, still]));
    const y0 = (await G()).explore;
    await hold('ArrowRight', 400);
    const y1 = (await G()).explore;
    check('M10b: the arrow keys look around when that is chosen', Math.sin(y0.yaw - y1.yaw) > 0.15 && Math.hypot(y1.pos[0] - y0.pos[0], y1.pos[2] - y0.pos[2]) < 0.05, `${y0.yaw} ${y1.yaw}`);
    await page.waitForTimeout(5200);
    await shot('212-walking-large.png');
    const fits = [];
    for (const [w, h] of [[1280, 720], [1024, 600]]) {
      await page.setViewportSize({ width: w, height: h });
      await press('Escape');
      await page.waitForSelector('.pm.is-on', { timeout: 3000 });
      await choose('.pm.is-on', 'Codex');
      await page.waitForSelector('.cdx.is-on', { timeout: 3000 });
      for (let i = 0; i < 4; i++) {
        fits.push(await page.evaluate(() => { const c = document.querySelector('.cdx').getBoundingClientRect(); return [...document.querySelectorAll('.cdx__head button, .cdx__body > *')].every((e) => { const b = e.getBoundingClientRect(); return !b.width || (b.left >= c.left - 1 && b.right <= c.right + 1); }); }));
        await page.focus('.cdx__tab.is-on');
        await press('ArrowRight');
      }
      await press('Escape');
      await press('Escape');
    }
    check('M10b: the codex fits at 150 % text, also at 1024×600', fits.every(Boolean), fits.join());
    await page.setViewportSize({ width: 1280, height: 720 });
    check('M10b: no console errors', errors.length === 0, errors.join(' | '));

    // one press for a heavy door
    await page.goto(`${BASE}?scene=hideout&quality=low&debug&new`);
    await ready();
    await page.waitForTimeout(600);
    if ((await G()).explore.zone !== 'ops') {
      const ways = (await list()).map((x) => x.id);
      await press('Escape');
      if (!ways.includes('room:ops')) { // down the stairs first
        await go(ways.find((x) => x.startsWith('door_')));
        await press('e');
        await page.waitForTimeout(2500);
      }
      await go('room:ops');
    }
    await go('door_gen');
    await press('e');
    const opened = await page.waitForFunction(() => window.__NEON__.explore.doors.door_gen === 1, null, { timeout: 12000 }).then(() => true, () => false);
    check('M10b: a heavy door opens after one press if the player wants that', opened, JSON.stringify((await G()).explore.doors));
    await ctx.close();
  }

  // ---------------------------------------------------------------- M10c: the map, offline play, the security policy
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    const G = () => page.evaluate(() => window.__NEON__);
    const ready = () => page.waitForFunction(() => window.__NEON__?.explore?.zone && window.__NEON_DEBUG__?.teleport && window.__NEON__.game?.flow && !window.__NEON__.travel?.busy, null, { timeout: 120000 });
    const shot = (n) => page.screenshot({ path: join(OUT, n) });
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('neon-protocol:save:1')));
    const old = JSON.parse(readFileSync(join(ROOT, 'tests/unit/fixtures/save-m9b.json'), 'utf8'));
    Object.assign(old, { player: { x: 1.1, z: -7, yaw: 0 }, doors: [] });
    await page.addInitScript((s) => {
      if (localStorage.getItem('neon-protocol:save:last')) return;
      localStorage.setItem('neon-protocol:save:1', s);
      localStorage.setItem('neon-protocol:save:last', '1');
    }, JSON.stringify(old));
    await page.goto(`${BASE}?scene=hideout&quality=low&debug`);
    await ready();
    await page.waitForTimeout(700);
    await page.keyboard.press('g');
    await page.waitForSelector('.goto.is-on', { timeout: 5000 });
    const way = await page.$$eval('.way__stop', (els) => els.map((e) => e.textContent));
    const line = await page.textContent('.goto__line');
    await shot('220-map.png');
    check('M10c: the map shows the way through the five acts and what comes next', way.length === 5 && /5 of 5/.test(way[0]) && /0 of 5 · you’re here/.test(way[4]) && /Next: The Escort .*front desk/.test(line), `${way.join(' | ')} — ${line}`);
    const plan = () => page.evaluate(() => {
      const c = document.querySelector('.map__plan');
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let amber = 0;
      let green = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i] > 240 && d[i + 1] > 160 && d[i + 1] < 190 && d[i + 2] < 60) amber++;
        if (d[i] < 90 && d[i + 1] > 240 && d[i + 2] > 150 && d[i + 2] < 180) green++;
      }
      return { amber, green };
    });
    const drawn = await plan();
    check('M10c: the floor plan is drawn, with the player, doors and the next operation', drawn.amber > 60 && drawn.green > 40, JSON.stringify(drawn));
    // a click on a room that can be walked to goes there: the kitchen is right of the lobby
    const box = await page.locator('.map__plan').boundingBox();
    let hit = null;
    for (let x = box.x + box.width - 10; x > box.x + box.width / 2 && !hit; x -= 12) {
      for (let y = box.y + 10; y < box.y + box.height - 10; y += 14) {
        await page.mouse.move(x, y);
        if (await page.evaluate(() => document.querySelector('.map__plan').style.cursor === 'pointer')) {
          hit = [x - 14, y + 14];
          break;
        }
      }
    }
    if (hit) await page.mouse.click(...hit);
    await page.waitForTimeout(400);
    check('M10c: a click on a room on the plan goes there', (await G()).explore.zone === 'mf_kitchen' && (await G()).screen === null, `${hit} ${(await G()).explore.zone}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.pm.is-on', { timeout: 3000 });
    await page.click('.pm.is-on .np-btn >> text=Save & load');
    await page.click('.pm-slot.is-current .np-btn >> text=Save here');
    const savedRooms = (await saved()).rooms;
    check('M10c: the rooms one has been in are in the save', ['mf_lobby', 'mf_kitchen'].every((r) => (savedRooms ?? []).includes(r)), JSON.stringify(savedRooms));
    await page.waitForTimeout(400); // right after the menu opens, Esc is ignored
    await page.keyboard.press('Escape');

    // ---- offline
    await page.waitForFunction(async () => (await caches.match(new URL('./', location.href).href, { ignoreSearch: true })) !== undefined, null, { timeout: 60000 });
    await page.click('.pm.is-on .np-btn >> text=Settings');
    await page.waitForFunction(() => /Places you/.test(document.querySelector('.pm.is-on .pm-offline')?.textContent ?? ''), null, { timeout: 10000 });
    const offer = await page.textContent('.pm.is-on .pm-offline');
    check('M10c: after one visit this place is kept, and the rest is offered with its size', /Places you visited work without a connection\. \d+ MB are missing/.test(offer), offer);
    await ctx.setOffline(true);
    await page.reload();
    await ready();
    check('M10c: without a connection the game starts where it was left', (await G()).explore.zone === 'mf_kitchen', (await G()).explore.zone);
    await page.evaluate(() => window.__NEON_DEBUG__.teleport(0, -1.2, Math.PI, 0));
    await page.waitForTimeout(500);
    const exit = JSON.parse(readFileSync(join(ROOT, 'public/models/mainframe/mainframe-meta.json'), 'utf8')).interactables.find((i) => i.id === 'mf_exit' || i.id === 'mf_down' || i.id === 'mf_shutter');
    const leave = async () => {
      const ids = exit ? [exit.id] : [];
      await page.keyboard.press('g');
      await page.waitForSelector('.goto.is-on', { timeout: 5000 });
      const list = await page.$$eval('.goto__item', (els) => els.map((e) => [e.dataset.id, e.textContent]));
      const wayOut = list.find(([id, t]) => ids.includes(id) || /street|junction|down|district/i.test(t));
      if (!wayOut) return JSON.stringify(list);
      await page.click(`.goto__item[data-id="${wayOut[0]}"]`);
      await page.waitForTimeout(400);
      await page.keyboard.press('e');
      return wayOut[0];
    };
    const used = await leave();
    await page.waitForTimeout(700);
    const said = await page.textContent('.hud-toast');
    check('M10c: a place that isn\'t here yet can\'t be entered offline, and the game says so and goes on', /offline/.test(said) && (await G()).explore.location === 'mainframe' && (await G()).state === 'location', `${used}: ${said}`);
    await ctx.setOffline(false);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.pm.is-on', { timeout: 3000 });
    await page.click('.pm.is-on .np-btn >> text=Settings');
    await page.click('.pm.is-on .np-btn >> text=Save the whole game');
    await page.waitForFunction(() => /whole game is on this computer/.test(document.querySelector('.pm.is-on .pm-offline')?.textContent ?? ''), null, { timeout: 120000 });
    await page.evaluate(() => document.querySelector('.pm.is-on .pm-offline').scrollIntoView({ block: 'center' }));
    await shot('221-offline.png');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await ctx.setOffline(true);
    await leave();
    await page.waitForFunction(() => window.__NEON__.explore?.location === 'network' && !window.__NEON__.travel.busy, null, { timeout: 90000 });
    check('M10c: with the whole game saved, one travels without a connection', (await G()).explore.location === 'network');
    await page.goto(`${BASE}?quality=low`).catch(() => undefined);
    const titled = await page.waitForSelector('.boot__prompt.is-ready', { timeout: 30000 }).then(() => true, () => false);
    check('M10c: and the game starts from its front page', titled);
    await ctx.setOffline(false);

    // ---- an older version's files go, and a newer page is used at once
    await page.goto(`${BASE}?scene=hideout&quality=low&debug`);
    await ready();
    await page.evaluate(async () => {
      const store = await caches.open('neon-files');
      await store.put(new URL('./assets/index-OLD.js', location.href).href, new Response('old'));
      await store.put(new URL('./models/hideout/hideout.glb?v=0000000000', location.href).href, new Response('old'));
    });
    await page.reload();
    await ready();
    const gone = await page.waitForFunction(async () => !(await (await caches.open('neon-files')).keys()).some((r) => /OLD|v=0000000000/.test(r.url)), null, { timeout: 30000 }).then(() => true, () => false);
    check('M10c: what an older version left is cleared away', gone);

    // ---- the policy
    const blocked = await page.evaluate(async () => {
      const seen = [];
      document.addEventListener('securitypolicyviolation', (e) => seen.push(e.effectiveDirective));
      const s = document.createElement('script');
      s.textContent = 'window.__bad = 1';
      document.head.append(s);
      const d = document.createElement('div');
      d.innerHTML = '<p style="color:red">x</p><img src=x onerror="window.__bad = 2">';
      document.body.append(d);
      await fetch('https://example.com/').catch(() => undefined);
      await new Promise((r) => setTimeout(r, 400));
      d.remove();
      return { seen, bad: window.__bad ?? null };
    });
    check('M10c: the page runs no foreign script and reaches no other website', blocked.bad === null && blocked.seen.some((x) => x.startsWith('script-src')) && blocked.seen.includes('connect-src'), JSON.stringify(blocked));
    const mine = errors.filter((e) => !/Content Security Policy|violates|ERR_INTERNET_DISCONNECTED|ERR_FAILED|404/.test(e));
    check('M10c: no console errors', mine.length === 0, mine.join(' | '));
    await ctx.close();
  }

  // ---------------------------------------------------------------- M10d: the build for itch.io, and a graphics card that gives up
  {
    execFileSync('node', ['tools/build/itch.mjs'], { cwd: ROOT, stdio: 'ignore' });
    const files = spawn('python3', ['-m', 'http.server', '4191', '-d', join(ROOT, 'dist-itch')], { stdio: 'ignore' });
    const host = createServer((q, r) => {
      r.setHeader('content-type', 'text/html');
      r.end('<body style="height:3000px"><iframe src="http://127.0.0.1:4191/index.html?quality=low&debug" allow="autoplay; fullscreen *; gamepad" style="width:1200px;height:680px;border:0"></iframe></body>');
    });
    await new Promise((r) => host.listen(4192, r));
    await new Promise((r) => setTimeout(r, 900));
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();
    const errors = [];
    const asked = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => asked.push(r.url()));
    await page.goto('http://localhost:4192/');
    const game = page.frameLocator('iframe');
    await game.locator('.boot__prompt.is-ready').waitFor({ timeout: 40000 });
    await page.mouse.click(600, 340);
    await game.locator('.title__menu').waitFor({ state: 'visible', timeout: 90000 });
    const frame = page.frames().find((f) => f.url().includes('4191'));
    await frame.waitForFunction(() => window.__NEON__?.screen === 'title', null, { timeout: 60000 });
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowUp');
    await game.locator('.title__menu >> text=Settings').click();
    const text = await game.locator('.pm.is-on .pm-offline').textContent();
    check('M10d: the itch.io build starts in another site\'s frame, and the keys don\'t scroll that page', (await page.evaluate(() => window.scrollY)) === 0 && errors.length === 0, errors.join(' | '));
    check('M10d: there it offers no offline play, and asks only for its own files', /Not available here/.test(text) && asked.every((u) => /^http:\/\/(?:localhost:4192|127\.0\.0\.1:4191)\//.test(u) || u.startsWith('blob:') || u.startsWith('data:')) && !asked.some((u) => /sw\.js|\?v=/.test(u)), text);
    await ctx.close();
    files.kill();
    host.close();
  }
  {
    const { ctx, page, errors } = await open({ width: 1280, height: 720 }, `${BASE}?scene=hideout&quality=low&debug&new`);
    await page.waitForFunction(() => window.__NEON__?.explore?.zone && window.__NEON__.game?.flow, null, { timeout: 120000 });
    await page.waitForTimeout(500);
    await page.evaluate(() => (window.__lose = document.querySelector('#scene').getContext('webgl2').getExtension('WEBGL_lose_context')).loseContext());
    const told = await page.waitForSelector('.fatal', { timeout: 5000 }).then((e) => e.textContent(), () => '');
    const kept = await page.evaluate(() => window.__NEON__.game.lastSave?.reason);
    await page.screenshot({ path: join(OUT, '230-graphics-lost.png') });
    await page.evaluate(() => window.__lose.restoreContext());
    await page.waitForSelector('.fatal', { state: 'detached', timeout: 10000 }).catch(() => undefined);
    await page.waitForTimeout(800);
    const back = (await page.$('.fatal')) === null;
    const f0 = (await hooks(page)).frames;
    await page.waitForTimeout(600);
    check('M10d: when the graphics card gives up, the game says so and has saved', /picture usually comes back/.test(told) && kept === 'graphics lost', `${kept}: ${told.slice(0, 60)}`);
    check('M10d: and goes on when it is back', back && (await hooks(page)).frames > f0);
    check('M10d: no page errors from that', errors.filter((e) => !/CONTEXT_LOST|context/i.test(e)).length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---------------------------------------------------------------- 5. opened from disk (file://)
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();
    await page.goto(`file://${join(ROOT, 'dist/index.html')}`);
    const shown = await page
      .waitForSelector('text=NO LINK TO GAME FILES', { timeout: 15000 })
      .then(() => true)
      .catch(() => false);
    check('opened from disk: shows how-to-serve help instead of a black screen', shown);
    await ctx.close();
  }
  {
    // ---- a slow connection: the message comes, and goes when the game starts
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();
    let release;
    const held = new Promise((r) => (release = r));
    await page.route('**/assets/index-*.js', async (route) => {
      await held;
      await route.continue();
    });
    await page.goto(BASE, { waitUntil: 'commit' });
    const waits = await page.waitForSelector('text=STILL LOADING', { timeout: 40000 }).then(() => true, () => false);
    release();
    const gone = await page.waitForSelector('text=STILL LOADING', { state: 'detached', timeout: 20000 }).then(() => true, () => false);
    check('slow connection: a message says so, and disappears when the game starts', waits && gone, `${waits} ${gone}`);
    await ctx.close();
  }
} catch (err) {
  check('smoke run completed', false, err?.stack ?? err);
} finally {
  await browser?.close();
  embedServer.close();
  server.kill();
}

writeFileSync(join(OUT, 'results.json'), JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
