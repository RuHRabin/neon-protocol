/**
 * Branded boot screen: title reveal, NeonOS boot log and the "connect" prompt. After connecting it
 * fades out while the Hideout loads behind it (the diagnostics moved to ui/system-check.ts).
 */
import { GAME_TITLE } from '../app/version';
import { h, wait } from './dom';

export type LogLevel = 'ok' | 'warn' | 'err' | 'info';
export interface LogLine {
  level: LogLevel;
  text: string;
}

/** What the boot screen does after "connect" is the App's (the live title screen). */
const TAGS: Record<LogLevel, string> = { ok: '[ OK ]', warn: '[WARN]', err: '[FAIL]', info: '[ .. ]' };

export class BootScreen {
  readonly root: HTMLElement;
  private log: HTMLOListElement;
  private prompt: HTMLButtonElement;
  private title: HTMLHeadingElement;
  private glitchTimer = 0;
  private connected = false;

  constructor(parent: HTMLElement, buildLabel: string, private readonly reducedMotion: boolean) {
    const [first, second] = GAME_TITLE.split(' ');
    this.title = h('h1', { class: 'boot__title', 'data-text': GAME_TITLE }, `${first} `, h('span', {}, second ?? ''));
    this.log = h('ol', { class: 'boot__log np-panel', 'aria-live': 'polite', 'aria-label': 'System boot log' });
    this.prompt = h('button', { class: 'boot__prompt', type: 'button' }, 'Press any key to connect');

    this.root = h(
      'main',
      { class: 'boot', 'aria-label': 'NEON PROTOCOL boot screen' },
      h(
        'header',
        { class: 'boot__bar' },
        h('div', {}, h('span', { class: 'boot__rec', 'aria-hidden': 'true' }), 'Null Sector ', h('b', {}, '//'), ' secure relay'),
        h('div', {}, 'Sector 9 · 2089 · ', buildLabel),
      ),
      h(
        'section',
        { class: 'boot__center' },
        h('div', { class: 'boot__kicker' }, 'A Null Sector transmission'),
        this.title,
        h('div', { class: 'boot__rule', 'aria-hidden': 'true' }),
        h('p', { class: 'boot__tagline' }, 'The city is down. Learn the system. Take it back.'),
      ),
      h(
        'footer',
        { class: 'boot__bottom' },
        this.log,
        this.prompt,
        h(
          'div',
          { class: 'boot__hints' },
          h('div', {}, h('kbd', {}, 'F3'), 'performance overlay'),
          h('div', {}, h('kbd', {}, 'M'), 'mute sound'),
        ),
      ),
    );

    parent.append(this.root);
  }

  async runLog(lines: LogLine[], onLine?: () => void): Promise<void> {
    await wait(this.reducedMotion ? 0 : 1300);
    for (const line of lines) {
      const li = h('li', {}, h('span', { class: line.level === 'info' ? 'hl' : line.level }, TAGS[line.level]), ` ${line.text}`);
      this.log.append(li);
      onLine?.();
      await wait(this.reducedMotion ? 0 : 170 + Math.random() * 160);
    }
  }

  showPrompt(onConnect: () => void): void {
    this.prompt.classList.add('is-ready');
    const go = (e: Event) => {
      if (this.connected) return;
      if (e instanceof KeyboardEvent && (e.key === 'F3' || e.key === 'Tab' || e.altKey || e.ctrlKey || e.metaKey)) return;
      this.connected = true;
      window.removeEventListener('keydown', go);
      window.removeEventListener('pointerdown', go);
      onConnect();
    };
    window.addEventListener('keydown', go);
    window.addEventListener('pointerdown', go);
    this.prompt.addEventListener('click', go);
    this.scheduleGlitch();
  }

  /** After "connect": the prompt goes and a status line shows while the Hideout loads. */
  connect(): void {
    this.root.classList.add('boot--connected');
    this.prompt.classList.remove('is-ready');
    this.prompt.textContent = 'Linking to the Hideout…';
    this.prompt.classList.add('is-linking');
    this.glitch();
  }

  /** Loading progress (0..1) after connecting, or a message if it failed. */
  setLinkProgress(fraction: number, message?: string): void {
    this.prompt.textContent = message ?? `Linking to the Hideout… ${Math.round(fraction * 100)}%`;
  }

  private scheduleGlitch(): void {
    if (this.reducedMotion) return;
    const next = 5000 + Math.random() * 6000;
    this.glitchTimer = window.setTimeout(() => {
      this.glitch();
      this.scheduleGlitch();
    }, next);
  }

  private glitch(): void {
    if (this.reducedMotion) return;
    this.title.classList.remove('is-glitching');
    void this.title.offsetWidth; // restart animation
    this.title.classList.add('is-glitching');
  }

  dispose(): void {
    clearTimeout(this.glitchTimer);
    this.root.remove();
  }
}
