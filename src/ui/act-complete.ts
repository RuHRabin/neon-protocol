/**
 * Act complete: shown once after an act's last debrief (what it says is in content/acts.ts). What the act took and gave: time,
 * XP and rank, hints, commands met and mastered, lore found. Then back to the Hideout (free to
 * explore and practise) or straight into the codex.
 */
import { h } from './dom';
import { menuNav } from './menu-nav';
import type { CodexRecord } from './codex';
import type { Act } from '../content/acts';

export class ActComplete {
  readonly root: HTMLElement;
  private backdrop = h('div', { class: 'np-backdrop', 'aria-hidden': 'true' });

  constructor(host: HTMLElement, act: Act, r: CodexRecord, actions: { onContinue(): void; onCodex(): void; onMove(): void }) {
    const mins = Math.max(1, Math.round(r.playMs / 60000));
    const ops = r.missions.filter((m) => m.actId === act.id);
    const hints = ops.reduce((a, m) => a + m.hints, 0);
    const stat = (label: string, value: string) => h('div', { class: 'act__stat' }, h('b', {}, value), h('span', {}, label));
    const cont = h('button', { class: 'np-btn np-btn--primary', type: 'button' }, act.ending.back);
    const codex = h('button', { class: 'np-btn', type: 'button' }, 'Open the codex');
    cont.addEventListener('click', () => actions.onContinue());
    codex.addEventListener('click', () => actions.onCodex());
    const buttons = h('div', { class: 'act__actions' }, cont, codex);
    this.root = h(
      'section',
      { class: 'act np-panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': `Act complete: ${act.name}` },
      h('div', { class: 'act__tag' }, 'Act complete'),
      h('h2', { class: 'act__title' }, act.name),
      h('p', { class: 'act__lead' }, act.ending.lead),
      h(
        'div',
        { class: 'act__grid' },
        stat('operations', `${ops.filter((m) => m.status === 'complete').length}/${ops.length}`),
        stat(`XP · ${r.rank}`, String(r.xp)),
        stat('played', mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} m` : `${mins} min`),
        stat(hints === 1 ? 'hint used' : 'hints used', String(hints)),
        stat('commands met', `${r.commandsMet}/${r.commandsTotal}`),
        stat('lore found', `${r.loreFound}/${r.loreTotal}`),
      ),
      h('p', { class: 'pm-note' }, act.ending.next),
      buttons,
    );
    this.root.setAttribute('aria-description', `${act.ending.lead} ${act.ending.next}`);
    menuNav(buttons, actions.onMove);
    this.root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        actions.onContinue();
      }
    });
    host.append(this.backdrop, this.root);
    requestAnimationFrame(() => {
      this.root.classList.add('is-on');
      cont.focus();
    });
  }

  dispose(): void {
    this.root.remove();
    this.backdrop.remove();
  }
}
