/**
 * The codex ("every command learned, with examples, your mastery level and a
 * free sandbox terminal", plus the progress screen). Four pages:
 *   Commands — each command met so far: what it does, examples, mastery from successful uses;
 *   Lore     — story entries and the things read in the Hideout, as they unlock;
 *   Record   — missions, XP, rank, hints, time played, commands mastered;
 *   Sandbox  — opens a practice terminal that is never saved.
 * The App builds the data (CodexData) from the game; this file only shows it.
 */
import { h } from './dom';
import { menuNav } from './menu-nav';

export interface CodexCommand {
  name: string;
  summary: string;
  description: string;
  examples: [string, string][];
  uses: number;
  mastery: { level: number; title: string; next: number | null };
  /** Met: learned in a mission or used at least once. Unmet commands are listed as locked. */
  met: boolean;
  learnedIn: string | null;
}

export interface CodexLore {
  id: string;
  group: string;
  title: string;
  body: string[];
  unlocked: boolean;
}

export interface CodexRecord {
  rank: string;
  xp: number;
  toNext: number | null;
  playMs: number;
  missions: { title: string; act: string; actId: string; actName: string; status: 'locked' | 'available' | 'active' | 'complete'; hints: number; xp: number | null }[];
  commandsMet: number;
  commandsMastered: number;
  commandsTotal: number;
  loreFound: number;
  loreTotal: number;
}

export interface CodexData {
  commands: CodexCommand[];
  lore: CodexLore[];
  record: CodexRecord;
}

export interface CodexActions {
  onClose(): void;
  onSandbox(): void;
  onMove(): void;
}

export type CodexTab = 'commands' | 'lore' | 'record';

export class Codex {
  readonly root: HTMLElement;
  private tabs: Record<CodexTab, HTMLButtonElement>;
  private list: HTMLElement;
  private detail: HTMLElement;
  private record: HTMLElement;
  private data: CodexData | null = null;
  private tab: CodexTab = 'commands';
  private selected = '';

  constructor(host: HTMLElement, actions: CodexActions) {
    const tab = (id: CodexTab, text: string) => {
      const b = h('button', { class: 'cdx__tab', type: 'button', role: 'tab', 'aria-selected': 'false' }, text);
      b.addEventListener('click', () => this.show(id));
      return b;
    };
    this.tabs = { commands: tab('commands', 'Commands'), lore: tab('lore', 'Lore'), record: tab('record', 'Record') };
    const sandbox = h('button', { class: 'cdx__tab cdx__tab--action', type: 'button' }, 'Sandbox ▸');
    sandbox.title = 'A practice terminal: try anything, nothing is saved';
    sandbox.addEventListener('click', () => actions.onSandbox());
    const close = h('button', { class: 'np-btn', type: 'button' }, 'Close  [Esc]');
    close.addEventListener('click', () => actions.onClose());
    this.list = h('div', { class: 'cdx__list', role: 'listbox', 'aria-label': 'Entries' });
    this.detail = h('article', { class: 'cdx__detail', 'aria-live': 'polite' });
    this.record = h('div', { class: 'cdx__record' });
    this.root = h(
      'section',
      { class: 'cdx np-panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Codex' },
      h('header', { class: 'cdx__head' }, h('h2', { class: 'cdx__title' }, 'Codex'), h('nav', { class: 'cdx__tabs', role: 'tablist' }, this.tabs.commands, this.tabs.lore, this.tabs.record, sandbox), close),
      h('div', { class: 'cdx__body' }, this.list, this.detail, this.record),
    );
    menuNav(this.list, () => actions.onMove());
    this.root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        actions.onClose();
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        if ((e.target as HTMLElement).closest('.cdx__tabs')) {
          const order: CodexTab[] = ['commands', 'lore', 'record'];
          const i = order.indexOf(this.tab);
          this.show(order[(i + (e.key === 'ArrowRight' ? 1 : 2)) % 3]!);
          this.tabs[this.tab].focus();
          actions.onMove();
        }
      }
    });
    host.append(this.root);
  }

  get isOpen(): boolean {
    return this.root.classList.contains('is-on');
  }

  open(data: CodexData, tab: CodexTab = 'commands'): void {
    this.data = data;
    this.root.classList.add('is-on');
    this.selected = '';
    this.show(tab);
  }

  close(): void {
    this.root.classList.remove('is-on');
  }

  dispose(): void {
    this.root.remove();
  }

  private show(tab: CodexTab): void {
    this.tab = tab;
    for (const [k, b] of Object.entries(this.tabs)) {
      b.setAttribute('aria-selected', String(k === tab));
      b.classList.toggle('is-on', k === tab);
    }
    const d = this.data;
    if (!d) return;
    const isRecord = tab === 'record';
    this.list.hidden = isRecord;
    this.detail.hidden = isRecord;
    this.record.hidden = !isRecord;
    if (isRecord) {
      this.renderRecord(d.record);
      this.tabs.record.focus();
      return;
    }
    if (tab === 'commands') this.renderCommands(d.commands);
    else this.renderLore(d.lore);
    // the keyboard must be inside the codex (Esc, arrows): an entry, or the tab when there are none
    (this.list.querySelector<HTMLButtonElement>('button.is-on') ?? this.list.querySelector<HTMLButtonElement>('button:not(:disabled)') ?? this.tabs[tab]).focus();
  }

  private item(id: string, label: string, sub: string, locked: boolean, onPick: () => void): HTMLButtonElement {
    const b = h('button', { class: `cdx__item${locked ? ' is-locked' : ''}`, type: 'button', role: 'option', 'data-id': id }, h('span', { class: 'cdx__name' }, label), h('span', { class: 'cdx__sub' }, sub));
    b.disabled = locked;
    const pick = () => {
      this.selected = id;
      for (const x of this.list.querySelectorAll('button')) x.classList.toggle('is-on', x === b);
      onPick();
    };
    b.addEventListener('click', pick);
    b.addEventListener('focus', pick);
    return b;
  }

  private renderCommands(cmds: CodexCommand[]): void {
    const met = cmds.filter((c) => c.met);
    const locked = cmds.length - met.length;
    this.list.replaceChildren(
      ...met.map((c) => this.item(c.name, c.name, c.mastery.title, false, () => this.showCommand(c))),
      ...(locked ? [h('div', { class: 'cdx__more' }, `${locked} more command${locked === 1 ? '' : 's'} to discover`)] : []),
    );
    const first = met.find((c) => c.name === this.selected) ?? met[0];
    if (first) {
      this.selected = first.name;
      this.list.querySelector(`[data-id="${first.name}"]`)?.classList.add('is-on');
      this.showCommand(first);
    } else this.detail.replaceChildren(h('p', { class: 'cdx__empty' }, 'No commands yet. Start your first operation at ECHO’s console on the ops floor.'));
  }

  private showCommand(c: CodexCommand): void {
    const pips = [1, 2, 3].map((i) => h('span', { class: `cdx__pip${c.mastery.level >= i ? ' is-on' : ''}` }));
    this.detail.replaceChildren(
      ...nodes(
      h('h3', { class: 'cdx__h' }, h('code', {}, c.name), h('span', {}, ` — ${c.summary}`)),
      h(
        'div',
        { class: 'cdx__mastery' },
        h('span', { class: 'cdx__pips', 'aria-hidden': 'true' }, ...pips),
        h('b', {}, c.mastery.title),
        h('span', {}, ` · used successfully ${c.uses} time${c.uses === 1 ? '' : 's'}${c.mastery.next !== null ? ` · ${c.mastery.next - c.uses} more for the next level` : ''}`),
      ),
      c.learnedIn ? h('p', { class: 'cdx__from' }, `Learned in: ${c.learnedIn}`) : null,
      h('p', {}, c.description),
      c.examples.length ? h('h4', { class: 'cdx__h4' }, 'Examples') : null,
      ...c.examples.map(([cmd, what]) => h('div', { class: 'cdx__ex' }, h('code', {}, cmd), h('span', {}, what))),
      h('p', { class: 'cdx__tip' }, `In any terminal: man ${c.name} for the full manual. Try it safely in the Sandbox.`),
      ),
    );
  }

  private renderLore(lore: CodexLore[]): void {
    const groups = [...new Set(lore.map((l) => l.group))];
    const children: HTMLElement[] = [];
    for (const g of groups) {
      const items = lore.filter((l) => l.group === g);
      children.push(h('div', { class: 'cdx__group' }, `${g}  ${items.filter((l) => l.unlocked).length}/${items.length}`));
      for (const l of items) children.push(this.item(l.id, l.unlocked ? l.title : 'Not found yet', '', !l.unlocked, () => this.showLore(l)));
    }
    this.list.replaceChildren(...children);
    const first = lore.find((l) => l.unlocked && l.id === this.selected) ?? lore.find((l) => l.unlocked);
    if (first) {
      this.selected = first.id;
      this.list.querySelector(`[data-id="${first.id}"]`)?.classList.add('is-on');
      this.showLore(first);
    } else this.detail.replaceChildren(h('p', { class: 'cdx__empty' }, 'Nothing found yet.'));
  }

  private showLore(l: CodexLore): void {
    this.detail.replaceChildren(h('div', { class: 'cdx__group' }, l.group), h('h3', { class: 'cdx__h' }, l.title), ...l.body.map((p) => h('p', {}, p)));
  }

  private renderRecord(r: CodexRecord): void {
    const mins = Math.round(r.playMs / 60000);
    const time = mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins} min`;
    const stat = (label: string, value: string) => h('div', { class: 'cdx__stat' }, h('span', {}, label), h('b', {}, value));
    const status = { locked: 'Locked', available: 'Waiting at the console', active: 'In progress', complete: 'Complete' } as const;
    this.record.replaceChildren(
      h(
        'div',
        { class: 'cdx__stats' },
        stat('Rank', r.rank),
        stat('XP', r.toNext === null ? `${r.xp}` : `${r.xp}  (${r.toNext} to next rank)`),
        stat('Time played', time),
        stat('Commands', `${r.commandsMet} of ${r.commandsTotal} met · ${r.commandsMastered} mastered`),
        stat('Lore', `${r.loreFound} of ${r.loreTotal} found`),
      ),
      ...r.missions.flatMap((m, i) => [
        ...(m.actId !== r.missions[i - 1]?.actId ? [h('h3', { class: 'cdx__h4' }, `Operations — ${m.actName}`)] : []),
        h(
          'div',
          { class: `cdx__op is-${m.status}` },
          h('span', { class: 'cdx__opn' }, String(r.missions.slice(0, i + 1).filter((x) => x.actId === m.actId).length)),
          h('b', {}, m.status === 'locked' ? '— — —' : m.title),
          h('span', {}, status[m.status]),
          h('span', {}, m.status === 'complete' ? `+${m.xp ?? 0} XP${m.hints ? ` · ${m.hints} hint${m.hints === 1 ? '' : 's'}` : ' · no hints'}` : ''),
        ),
      ]),
    );
  }
}

const nodes = (...xs: (Node | null)[]): Node[] => xs.filter((x): x is Node => x !== null);
