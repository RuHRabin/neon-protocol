/**
 * Credits, from docs/CREDITS.md: third-party software and fonts with their licences, and
 * what was made for the game. The full licence texts ship in every build under licenses/.
 */
import { h } from './dom';

const THIRD_PARTY: [string, string, string][] = [
  ['three.js r187', 'three.js authors', 'MIT'],
  ['Chakra Petch', 'The Chakra Petch Project Authors', 'SIL Open Font License 1.1'],
  ['JetBrains Mono', 'The JetBrains Mono Project Authors', 'SIL Open Font License 1.1'],
];

const MADE_HERE = [
  'The Hideout, the Data Center, the Security Facility, the Network District and the Mainframe: modelled, lit and baked by script in Blender.',
  'Every sound and the music: synthesized in code while you play. No recordings.',
  'Surface textures, screens and holograms: drawn in code.',
  'NeonOS, the simulated Linux system: written for the game and checked against the real tools.',
];

export class Credits {
  readonly root: HTMLElement;
  private back: HTMLButtonElement;

  constructor(host: HTMLElement, buildLabel: string, onClose: () => void) {
    this.back = h('button', { class: 'np-btn np-btn--primary', type: 'button' }, 'Back');
    this.back.addEventListener('click', onClose);
    this.root = h(
      'section',
      { class: 'credits np-panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Credits' },
      h('h2', { class: 'pm-title' }, 'Credits'),
      h('h3', { class: 'pm-h' }, 'Made for NEON PROTOCOL'),
      h('ul', { class: 'credits__list' }, ...MADE_HERE.map((t) => h('li', {}, t))),
      h('h3', { class: 'pm-h' }, 'Open-source software and fonts'),
      h(
        'table',
        { class: 'credits__table' },
        h('tbody', {}, ...THIRD_PARTY.map(([what, who, lic]) => h('tr', {}, h('th', { scope: 'row' }, what), h('td', {}, who), h('td', {}, lic)))),
      ),
      h('p', { class: 'pm-note' }, 'NEON PROTOCOL is open source under the MIT licence. \u00a9 2026 Rakib Ul Hasan Rabin and contributors.'),
      h('p', { class: 'pm-note' }, 'Licence texts are in the licenses folder of every build. Only CC0, CC-BY, OFL and MIT-style licences are used.'),
      h('p', { class: 'pm-note' }, buildLabel),
      this.back,
    );
    this.root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    });
    host.append(this.root);
  }

  open(): void {
    this.root.classList.add('is-on');
    this.back.focus();
  }

  close(): void {
    this.root.classList.remove('is-on');
  }

  get isOpen(): boolean {
    return this.root.classList.contains('is-on');
  }

  dispose(): void {
    this.root.remove();
  }
}
