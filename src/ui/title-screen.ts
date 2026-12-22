/**
 * Title screen ("a live view of the Hideout behind the menu"). The App draws
 * the Hideout behind it as the last save left it; this is only the menu: Continue, New game,
 * Load, Codex, Settings, System check, Credits. Keyboard: ↑/↓ and Enter; mouse works too.
 */
import { GAME_TITLE } from '../app/version';
import { h } from './dom';
import { menuNav } from './menu-nav';

export interface TitleActions {
  onContinue(): void;
  onNewGame(): void;
  onLoad(): void;
  onCodex(): void;
  onSettings(): void;
  onSystemCheck(): void;
  onCredits(): void;
  onMove(): void;
}

export interface TitleSave {
  /** e.g. "Slot 1 · Signal · 615 XP · 24 min" */
  line: string;
}

export class TitleScreen {
  readonly root: HTMLElement;
  private menu: HTMLElement;
  private confirm: HTMLElement;
  private continueBtn: HTMLButtonElement;
  private newBtn: HTMLButtonElement;
  private loadBtn: HTMLButtonElement;
  private saveLine: HTMLElement;
  private hasSave = false;

  constructor(host: HTMLElement, buildLabel: string, actions: TitleActions) {
    const btn = (text: string, f: () => void, cls = '') => {
      const b = h('button', { class: `np-btn title__btn ${cls}`, type: 'button' }, text);
      b.addEventListener('click', f);
      return b;
    };
    this.continueBtn = btn('Continue', () => actions.onContinue(), 'np-btn--primary');
    this.newBtn = btn('New game', () => (this.hasSave ? this.askNewGame() : actions.onNewGame()));
    this.loadBtn = btn('Load game', () => actions.onLoad());
    this.menu = h(
      'nav',
      { class: 'title__menu', 'aria-label': 'Main menu' },
      this.continueBtn,
      this.newBtn,
      this.loadBtn,
      btn('Codex', () => actions.onCodex()),
      btn('Settings', () => actions.onSettings()),
      btn('System check', () => actions.onSystemCheck()),
      btn('Credits', () => actions.onCredits()),
    );
    const yes = btn('Start a new game', () => actions.onNewGame(), 'np-btn--primary');
    const no = btn('Back', () => this.showMenu());
    this.confirm = h(
      'div',
      { class: 'title__confirm', role: 'group', 'aria-label': 'Start a new game?' },
      h('p', {}, 'Start a new game? Your saves are kept: the new game goes into a free slot, or the oldest one that isn’t your last.'),
      yes,
      no,
    );
    this.confirm.hidden = true;
    this.saveLine = h('div', { class: 'title__save' });
    const [first, second] = GAME_TITLE.split(' ');
    this.root = h(
      'main',
      { class: 'title', 'aria-label': `${GAME_TITLE} title screen` },
      h(
        'div',
        { class: 'title__col' },
        h('div', { class: 'title__kicker' }, 'Null Sector // Sector 9 // 2089'),
        h('h1', { class: 'title__logo', 'data-text': GAME_TITLE }, `${first} `, h('span', {}, second ?? '')),
        h('p', { class: 'title__tag' }, 'The city is down. Learn the system. Take it back.'),
        this.menu,
        this.confirm,
        this.saveLine,
      ),
      h('footer', { class: 'title__foot' }, h('span', {}, buildLabel), h('span', {}, h('kbd', {}, '↑'), h('kbd', {}, '↓'), ' choose  ', h('kbd', {}, 'Enter'), ' select  ', h('kbd', {}, 'M'), ' mute')),
    );
    menuNav(this.menu, () => actions.onMove());
    menuNav(this.confirm, () => actions.onMove());
    this.confirm.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.showMenu();
      }
    });
    host.append(this.root);
  }

  /** The save Continue would load (null: none, Continue is hidden and New game leads). */
  setSave(save: TitleSave | null, slotsUsed: number): void {
    this.hasSave = !!save;
    this.continueBtn.hidden = !save;
    this.loadBtn.disabled = slotsUsed === 0;
    this.newBtn.classList.toggle('np-btn--primary', !save);
    this.saveLine.textContent = save ? save.line : 'No saved game yet.';
  }

  show(): void {
    this.root.classList.add('is-on'); // visible first: hidden elements can't take the focus
    this.showMenu();
  }

  hide(): void {
    this.root.classList.remove('is-on');
  }

  get isOn(): boolean {
    return this.root.classList.contains('is-on');
  }

  /** Puts the keyboard focus back on the menu (after a page over it closes). */
  focus(): void {
    const first = [...this.menu.querySelectorAll<HTMLButtonElement>('button')].find((b) => !b.hidden && !b.disabled);
    first?.focus();
  }

  dispose(): void {
    this.root.remove();
  }

  private askNewGame(): void {
    this.menu.hidden = true;
    this.confirm.hidden = false;
    this.confirm.querySelector<HTMLButtonElement>('button')?.focus();
  }

  private showMenu(): void {
    this.confirm.hidden = true;
    this.menu.hidden = false;
    this.focus();
  }
}
