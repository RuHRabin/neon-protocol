/**
 * The ending, after the last debrief (what it says is in content/epilogue.ts): one card after another over the tower in the
 * morning, then the title, what the whole game took and gave, and the way back into the world. Space, Enter or a click
 * goes on, ← goes back, Esc goes to the end. Nothing moves on by itself: everybody reads at their own speed.
 */
import { h } from './dom';
import { menuNav } from './menu-nav';
import type { CodexRecord } from './codex';
import type { EpilogueCard } from '../content/epilogue';

export class Epilogue {
  readonly root: HTMLElement;
  private readonly stage = h('div', { class: 'epi__stage', 'aria-live': 'polite' });
  private readonly hint = h('div', { class: 'intro__hint epi__hint' }, h('kbd', {}, 'Space'), ' go on   ', h('kbd', {}, '←'), ' back   ', h('kbd', {}, 'Esc'), ' to the end');
  /** Index of the card on screen; cards.length is the last screen. */
  at = -1;

  constructor(host: HTMLElement, private readonly cards: readonly EpilogueCard[], private readonly record: CodexRecord, private readonly actions: { onContinue(): void; onCodex(): void; onCredits(): void; onTurn(): void; onMove(): void }) {
    this.root = h('section', { class: 'epi', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'The end', tabindex: '-1' }, this.stage, this.hint);
    this.root.addEventListener('keydown', (e) => this.key(e));
    this.root.addEventListener('pointerdown', (e) => {
      if (this.at < this.cards.length && !(e.target as HTMLElement).closest('button')) this.show(this.at + 1);
    });
    host.append(this.root);
    requestAnimationFrame(() => {
      this.root.classList.add('is-on');
      this.show(0);
    });
  }

  private key(e: KeyboardEvent): void {
    const last = this.at >= this.cards.length;
    if (e.key === 'Escape') {
      if (last) this.actions.onContinue();
      else this.show(this.cards.length);
    } else if (!last && (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowRight')) this.show(this.at + 1);
    else if (e.key === 'ArrowLeft' && this.at > 0) this.show(this.at - 1);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  private show(i: number): void {
    if (i === this.at) return;
    if (this.at >= 0) this.actions.onTurn();
    this.at = i;
    const card = this.cards[i];
    const el = card ? this.card(card, i) : this.end();
    this.stage.replaceChildren(el);
    this.hint.hidden = !card;
    requestAnimationFrame(() => el.classList.add('is-on'));
    if (card) this.root.focus({ preventScroll: true });
  }

  private card(c: EpilogueCard, i: number): HTMLElement {
    const [first, ...rest] = c.lines;
    return h(
      'article',
      { class: 'epi__card' },
      h('div', { class: 'epi__count' }, `${i + 1} / ${this.cards.length}`),
      h('h2', { class: 'epi__title' }, c.title),
      h('p', {}, first!),
      ...(c.quote ? [h('blockquote', { class: 'epi__quote' }, c.quote)] : []),
      ...rest.map((l) => h('p', {}, l)),
    );
  }

  private end(): HTMLElement {
    const r = this.record;
    const mins = Math.max(1, Math.round(r.playMs / 60000));
    const hints = r.missions.reduce((a, m) => a + m.hints, 0);
    const stat = (label: string, value: string) => h('div', { class: 'act__stat' }, h('b', {}, value), h('span', {}, label));
    const stay = h('button', { class: 'np-btn np-btn--primary', type: 'button' }, 'Stay a while');
    const codex = h('button', { class: 'np-btn', type: 'button' }, 'Open the codex');
    const credits = h('button', { class: 'np-btn', type: 'button' }, 'Credits');
    stay.addEventListener('click', () => this.actions.onContinue());
    codex.addEventListener('click', () => this.actions.onCodex());
    credits.addEventListener('click', () => this.actions.onCredits());
    const buttons = h('div', { class: 'act__actions' }, stay, codex, credits);
    menuNav(buttons, this.actions.onMove);
    requestAnimationFrame(() => stay.focus({ preventScroll: true }));
    return h(
      'article',
      { class: 'epi__card epi__card--end' },
      h('div', { class: 'epi__count' }, 'The end'),
      h('h2', { class: 'epi__title' }, 'NEON PROTOCOL'),
      h('p', {}, 'Thank you for playing. Everything stays open: every place, every machine, and the sandbox in the codex.'),
      h(
        'div',
        { class: 'act__grid' },
        stat('operations', `${r.missions.filter((m) => m.status === 'complete').length}/${r.missions.length}`),
        stat(`XP · ${r.rank}`, String(r.xp)),
        stat('played', mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} m` : `${mins} min`),
        stat(hints === 1 ? 'hint used' : 'hints used', String(hints)),
        stat('commands met', `${r.commandsMet}/${r.commandsTotal}`),
        stat('lore found', `${r.loreFound}/${r.loreTotal}`),
      ),
      h('p', { class: 'pm-note' }, 'To hear this again, say hello to the core.'),
      buttons,
    );
  }

  /** The keyboard comes back from the credits. */
  focus(): void {
    (this.root.querySelector<HTMLElement>('.act__actions button') ?? this.root).focus({ preventScroll: true });
  }

  dispose(): void {
    this.root.remove();
  }
}
