/**
 * ECHO's side panel in the terminal ("a side panel for ECHO's tips").
 * Shows the operation's objectives, the concept for the current one (with examples the player can
 * click to type), a plain-words explanation after a common mistake, and the three-level hints.
 * While ECHO is dormant it speaks in low-power fragments; once awake, in full.
 */
import { h } from '../dom';
import type { TeachCard } from '../../game/missions/types';

export interface PanelState {
  awake: boolean;
  mission: { act: string; title: string; objectives: { text: string; state: 'done' | 'current' | 'todo' }[] } | null;
  card: TeachCard | null;
  hints: string[];
  hintsLeft: number;
  hintCost: number;
  /** Shown when there is no active mission. */
  idle: string[];
}

export class EchoPanel {
  readonly root: HTMLElement;
  private head: HTMLElement;
  private body: HTMLElement;
  private tipEl: HTMLElement;
  private toastEl: HTMLElement;
  private toastTimer = 0;

  constructor(private readonly actions: { onHint(): void; onExample(cmd: string): void }) {
    this.head = h('div', { class: 'echo__head' });
    this.body = h('div', { class: 'echo__body' });
    this.tipEl = h('div', { class: 'echo__tip', role: 'status', 'aria-live': 'polite' });
    this.toastEl = h('div', { class: 'echo__toast', role: 'status', 'aria-live': 'polite' });
    this.root = h('aside', { class: 'echo', tabindex: '-1', 'aria-label': 'ECHO: operation and tips' }, this.head, this.toastEl, this.body, this.tipEl);
  }

  private step = '';

  render(s: PanelState): void {
    this.head.replaceChildren(
      h('span', { class: `echo__dot${s.awake ? ' is-awake' : ''}`, 'aria-hidden': 'true' }),
      h('span', {}, s.awake ? 'ECHO' : 'ECHO // low-power fragment'),
    );
    this.root.classList.toggle('is-awake', s.awake);
    const parts: Node[] = [];
    if (s.mission) {
      parts.push(
        h('div', { class: 'echo__mhead' }, h('div', { class: 'echo__act' }, s.mission.act), h('div', { class: 'echo__title' }, s.mission.title)),
        h(
          'ol', { class: 'echo__objs' },
          ...s.mission.objectives.map((o) => h('li', { class: `echo__obj is-${o.state}` }, h('span', { class: 'echo__mark', 'aria-hidden': 'true' }, o.state === 'done' ? '✓' : o.state === 'current' ? '▸' : '·'), o.text, o.state === 'done' ? h('span', { class: 'np-sr-only' }, ' (done)') : null)),
        ),
      );
    }
    if (s.card) {
      parts.push(
        h(
          'section', { class: 'echo__card' },
          h('div', { class: 'echo__cardtitle' }, s.card.title),
          h('p', {}, this.voice(s.card.body, s.awake)),
          ...s.card.examples.map(([cmd, what]) => {
            const b = h('button', { class: 'echo__ex', type: 'button', title: 'Click to type it' }, h('code', {}, cmd), h('span', {}, what));
            b.addEventListener('click', () => this.actions.onExample(cmd));
            return b;
          }),
        ),
      );
    }
    if (s.mission) {
      const hintBtn = h('button', { class: 'np-btn echo__hintbtn', type: 'button' }, s.hintsLeft > 0 ? `Hint ${4 - s.hintsLeft} of 3  ·  −${s.hintCost} bonus XP` : 'No hints left for this step');
      hintBtn.disabled = s.hintsLeft === 0;
      hintBtn.addEventListener('click', () => this.actions.onHint());
      if (s.hints.length) parts.push(h('section', { class: 'echo__hints' }, ...s.hints.map((t, i) => h('p', { class: 'echo__hint' }, h('b', {}, `Hint ${i + 1}: `), t))));
      parts.push(hintBtn); // stays in view at the bottom when the panel is taller than the window
    } else {
      parts.push(h('section', { class: 'echo__idle' }, ...s.idle.map((t) => h('p', {}, t))));
    }
    this.body.replaceChildren(...parts);
    const step = s.mission ? `${s.mission.title}/${s.mission.objectives.findIndex((o) => o.state === 'current')}` : '';
    if (step !== this.step) this.root.scrollTop = 0; // a new objective: show it from the top
    this.step = step;
  }

  /** A plain-words explanation of the last mistake ('' clears it). */
  setTip(text: string, awake: boolean): void {
    this.tipEl.textContent = text ? this.voice(text, awake) : '';
    this.tipEl.classList.toggle('is-on', !!text);
    if (text) this.root.scrollTop = this.root.scrollHeight; // it stands last: with a long card it would be below the window
  }

  /** A short success line ("objective complete"). */
  toast(text: string): void {
    this.toastEl.textContent = text;
    this.toastEl.classList.remove('is-on');
    void this.toastEl.offsetWidth;
    this.toastEl.classList.add('is-on');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('is-on'), 4000);
  }

  /** Dormant ECHO speaks in fragments: the same words, framed as a weak signal. */
  private voice(text: string, awake: boolean): string {
    return awake ? text : `…${text}`;
  }
}
