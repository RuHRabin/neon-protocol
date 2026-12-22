/**
 * The intro ("a cold open. An intercepted NEXUS broadcast breaks up,
 * Kestrel's transmission cuts in over static, and you wake in the dark stairwell with a
 * flashlight. It can be skipped after the first viewing.")
 *
 * Three panels over black. Lines type out and each panel moves on by itself; Space, Enter or a
 * click finishes the typing, then moves on. Esc skips the whole intro once it has been seen.
 * Reduced motion: no typing, no jitter or static, the same text. The App fades into the world.
 */
import { h, wait } from './dom';

export interface IntroSounds {
  tick(): void;
  /** The NEXUS broadcast's chime. */
  broadcast(): void;
  /** Static: 0 = stop, 1 = full. */
  static(level: number): void;
  /** Kestrel's signal locking in. */
  transmission(): void;
  /** Waking up. */
  wake(): void;
}

interface Panel {
  kind: 'nexus' | 'kestrel' | 'wake';
  head: string;
  lines: string[];
  /** Seconds to stay after the last line, before moving on by itself. */
  hold: number;
}

export const INTRO: readonly Panel[] = [
  {
    kind: 'nexus',
    head: 'NEXUS // PUBLIC CHANNEL 01 // SECTOR 9',
    lines: [
      'Citizens of Sector 9.',
      'A network integrity event is in progress.',
      'WARDEN PROTOCOL is active. Remain in your homes.',
      'Unregistered terminals will be traced and',
    ],
    hold: 1.2,
  },
  {
    kind: 'kestrel',
    head: 'KESTREL // NULL SECTOR RELAY',
    lines: [
      'Operator, if you can hear this, you made it under the sweep.',
      'You’re in the Hideout’s maintenance stairwell. The street entrance came down behind you.',
      'Go down to the ops floor. ECHO’s console is there. It’s dormant, so you’ll have to wake it.',
      'Use your flashlight. Everything else you need is on that terminal.',
    ],
    hold: 2.6,
  },
  {
    kind: 'wake',
    head: 'SAT 5 NOV 2089 · 02:14',
    lines: ['Underground Hideout · maintenance stairwell'],
    hold: 1.6,
  },
];

export class Intro {
  readonly root: HTMLElement;
  private stage: HTMLElement;
  private skipHint: HTMLElement;
  private rush = false;
  private skipped = false;
  private resolveSkip: (() => void) | null = null;

  constructor(host: HTMLElement, private readonly reduced: boolean, private readonly canSkip: boolean, private readonly sound: IntroSounds) {
    this.stage = h('div', { class: 'intro__stage' });
    this.skipHint = h('div', { class: 'intro__hint' }, h('kbd', {}, 'Space'), ' continue', canSkip ? '   ' : '', canSkip ? h('kbd', {}, 'Esc') : '', canSkip ? ' skip intro' : '');
    this.root = h('section', { class: `intro${reduced ? ' is-reduced' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Intro' }, h('div', { class: 'intro__static', 'aria-hidden': 'true' }), this.stage, this.skipHint);
    host.append(this.root);
  }

  /** Plays the intro; resolves when it ends or is skipped. Returns true if skipped. */
  async play(): Promise<boolean> {
    const key = (e: KeyboardEvent) => {
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        this.rush = true;
      } else if (e.key === 'Escape' && this.canSkip) {
        e.preventDefault();
        this.skip();
      }
      e.stopPropagation();
    };
    const click = () => (this.rush = true);
    window.addEventListener('keydown', key, true);
    this.root.addEventListener('pointerdown', click);
    requestAnimationFrame(() => this.root.classList.add('is-on'));
    const skipped = new Promise<void>((r) => (this.resolveSkip = r));
    try {
      await Promise.race([this.run(), skipped]);
    } finally {
      window.removeEventListener('keydown', key, true);
      this.sound.static(0);
    }
    return this.skipped;
  }

  dispose(): void {
    this.root.remove();
  }

  private skip(): void {
    this.skipped = true;
    this.resolveSkip?.();
  }

  private async run(): Promise<void> {
    for (const p of INTRO) {
      if (this.skipped) return;
      await this.panel(p);
    }
  }

  private async panel(p: Panel): Promise<void> {
    this.rush = false;
    const lines = p.lines.map(() => h('p', { class: 'intro__line' }));
    const el = h('div', { class: `intro__panel intro__panel--${p.kind}` }, h('div', { class: 'intro__head' }, p.head), ...lines);
    this.stage.replaceChildren(el);
    this.root.dataset.panel = p.kind;
    if (p.kind === 'nexus') this.sound.broadcast();
    if (p.kind === 'kestrel') {
      // the broadcast breaks up into static, then Kestrel's signal locks in over it
      this.sound.static(1);
      this.root.classList.add('is-static');
      await this.pause(this.reduced ? 0.2 : 1.1);
      this.root.classList.remove('is-static');
      this.sound.static(0.25);
      this.sound.transmission();
    }
    if (p.kind === 'wake') {
      this.sound.static(0);
      this.sound.wake();
    }
    requestAnimationFrame(() => el.classList.add('is-on'));
    for (let i = 0; i < p.lines.length; i++) {
      await this.type(lines[i]!, p.lines[i]!);
      if (this.skipped) return;
      await this.pause(this.rush ? 0 : 0.35);
    }
    if (p.kind === 'nexus') {
      // cut off mid-sentence: the broadcast is breaking up
      el.classList.add('is-breaking');
      this.sound.static(0.6);
    }
    this.rush = false;
    await this.pause(p.hold);
  }

  private async type(el: HTMLElement, text: string): Promise<void> {
    el.classList.add('is-on');
    if (this.reduced || this.rush) {
      el.textContent = text;
      return;
    }
    for (let i = 1; i <= text.length; i++) {
      if (this.rush || this.skipped) {
        el.textContent = text;
        return;
      }
      el.textContent = text.slice(0, i);
      if (i % 3 === 0) this.sound.tick();
      await wait(24);
    }
  }

  /** Waits `seconds`, or less if the player presses Space / clicks. */
  private async pause(seconds: number): Promise<void> {
    const end = performance.now() + seconds * 1000;
    while (performance.now() < end && !this.rush && !this.skipped) await wait(50);
  }
}
