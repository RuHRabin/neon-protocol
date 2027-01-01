/** "Achievement": a small card at the top right, one after the other. It waits while something more important is on screen. */
import { h } from './dom';

const SHOWN = 4600;
const GAP = 350;

export class AchievementNotice {
  readonly root = h('div', { class: 'ach-note', role: 'status', 'aria-live': 'polite' });
  private queue: { title: string; text: string }[] = [];
  private timer = 0;

  constructor(host: HTMLElement, private readonly hold: () => boolean, private readonly onShow: () => void) {
    host.append(this.root);
  }

  show(title: string, text: string): void {
    this.queue.push({ title, text });
    if (!this.timer) this.timer = window.setTimeout(() => this.next(), GAP);
  }

  /** Forgets what is waiting (another game is loaded). */
  clear(): void {
    this.queue = [];
    window.clearTimeout(this.timer);
    this.timer = 0;
    this.root.classList.remove('is-on');
  }

  dispose(): void {
    this.clear();
    this.root.remove();
  }

  private next(): void {
    this.timer = 0;
    this.root.classList.remove('is-on');
    if (!this.queue.length) return;
    if (this.hold()) {
      this.timer = window.setTimeout(() => this.next(), 500);
      return;
    }
    const n = this.queue.shift()!;
    this.root.replaceChildren(h('div', { class: 'ach-note__kicker' }, 'Achievement'), h('b', {}, n.title), h('div', { class: 'ach-note__text' }, n.text));
    this.root.classList.add('is-on');
    this.onShow();
    this.timer = window.setTimeout(() => {
      this.root.classList.remove('is-on');
      this.timer = window.setTimeout(() => this.next(), GAP);
    }, SHOWN);
  }
}
