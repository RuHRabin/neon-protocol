/**
 * Pause menu (Esc): resume, settings, controls, benchmark, quit to title.
 * Every control is a real form element with a label, so it works with the keyboard and
 * screen readers. Settings apply at once and are saved; only the quality preset needs a
 * reload (lights and textures are built for a preset), which keeps the player's place.
 *
 * Title mode: the title screen opens the same Settings and Save & load pages directly;
 * there, Back closes the menu, and the slots offer loading but not saving.
 */
import { h } from './dom';
import { LIMITS, UI_SCALES, type MotionSetting, type Settings } from '../engine/settings';
import type { QualityPresetId } from '../engine/quality';
import type { SlotSummary } from '../game/save';
import { menuNav } from './menu-nav';

export interface SlotRow {
  slot: number;
  summary: SlotSummary | null;
  current: boolean;
}

export interface PauseMenuHandlers {
  onResume(): void;
  onChange(s: Settings): void;
  onQuality(id: QualityPresetId): void;
  onBenchmark(): void;
  onQuit(): void;
  /** Save & load page. */
  slots(): SlotRow[];
  onSaveTo(slot: number): void;
  onLoad(slot: number): void;
  onExport(slot: number): void;
  /** Returns an error message, or '' when the file was accepted (the game then reloads). */
  onImport(file: File): Promise<string>;
  onNewGame(): void;
  /** The codex. */
  onCodex?(): void;
  /** The list of what is here. */
  onGoTo?(): void;
  /** Offline play: how much is here, get the rest, delete it. */
  offline: { possible: boolean; state(): Promise<{ total: number; missing: number }>; save(onProgress: (done: number, total: number) => void): Promise<void>; remove(): Promise<void> };
  /** Focus moved to another item (menu sound). */
  onMove?(): void;
}

export type PauseTab = 'main' | 'settings' | 'controls' | 'saves';
type Tab = PauseTab;
const TITLES: Record<Tab, string> = { main: 'Paused', settings: 'Settings', controls: 'Controls', saves: 'Save & load' };

export class PauseMenu {
  readonly root: HTMLElement;
  private panels: Record<Tab, HTMLElement>;
  private savesList!: HTMLElement;
  private saveStatus!: HTMLElement;
  private qualityNote: HTMLElement;
  private s: Settings;
  private heading: HTMLElement;

  constructor(
    host: HTMLElement,
    settings: Settings,
    private quality: QualityPresetId,
    private readonly handlers: PauseMenuHandlers,
    private readonly mode: 'pause' | 'title' = 'pause',
  ) {
    this.s = { ...settings };
    const btn = (text: string, onClick: () => void, primary = false) => {
      const b = h('button', { class: `np-btn${primary ? ' np-btn--primary' : ''}`, type: 'button' }, text);
      b.addEventListener('click', onClick);
      return b;
    };

    const main = h(
      'div',
      { class: 'pm-col' },
      btn('Resume', () => handlers.onResume(), true),
      btn('Save & load', () => this.show('saves')),
      handlers.onGoTo ? btn('Map and go to', () => handlers.onGoTo?.()) : null,
      handlers.onCodex ? btn('Codex', () => handlers.onCodex?.()) : null,
      btn('Settings', () => this.show('settings')),
      btn('Controls', () => this.show('controls')),
      btn('Run benchmark', () => handlers.onBenchmark()),
      btn('Quit to title', () => handlers.onQuit()),
    );

    this.qualityNote = h('p', { class: 'pm-note' });
    const settingsPanel = h(
      'div',
      { class: 'pm-col pm-settings' },
      h('h3', { class: 'pm-h' }, 'Graphics'),
      this.select('Quality', 'quality', [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']], quality, (v) => {
        this.qualityNote.textContent = v === this.quality ? '' : 'Applying reloads the Hideout. You keep your place.';
        applyQ.hidden = v === this.quality;
        pendingQ = v as QualityPresetId;
      }),
      this.qualityNote,
      this.range('Field of view', 'fov', LIMITS.fov[0], LIMITS.fov[1], 1, this.s.fov, (v) => `${v}°`),
      h('h3', { class: 'pm-h' }, 'Controls'),
      this.range('Mouse sensitivity', 'sensitivity', LIMITS.sensitivity[0], LIMITS.sensitivity[1], 0.05, this.s.sensitivity, (v) => `${v.toFixed(2)}×`),
      this.check('Invert mouse Y', 'invertY', this.s.invertY),
      this.select('Arrow keys', 'arrows', [['walk', 'Walk'], ['look', 'Look around']], this.s.arrows, (v) => this.set('arrows', v as Settings['arrows'])),
      this.check('Hold E for heavy doors (off: press once)', 'holdDoors', this.s.holdDoors),
      h('h3', { class: 'pm-h' }, 'Reading'),
      this.select('Text size', 'uiScale', UI_SCALES.map((v) => [String(v), pct(v)]), String(this.s.uiScale), (v) => this.set('uiScale', Number(v))),
      this.range('Terminal text size', 'termFont', LIMITS.termFont[0], LIMITS.termFont[1], 1, this.s.termFont, (v) => `${v}px`),
      this.check('High contrast', 'contrast', this.s.contrast),
      h('h3', { class: 'pm-h' }, 'Comfort'),
      this.check('Head-bob while walking', 'headBob', this.s.headBob),
      this.select('Motion effects', 'motion', [['system', 'Follow system setting'], ['reduced', 'Reduced'], ['full', 'Full']], this.s.motion, (v) => this.set('motion', v as MotionSetting)),
      h('h3', { class: 'pm-h' }, 'Audio'),
      this.range('Master volume', 'master', 0, 1, 0.05, this.s.master, pct),
      this.range('Music volume', 'music', 0, 1, 0.05, this.s.music, pct),
      this.range('Ambience volume', 'ambience', 0, 1, 0.05, this.s.ambience, pct),
      this.range('Effects volume', 'sfx', 0, 1, 0.05, this.s.sfx, pct),
      ...this.offlineRows(btn),
      btn('Back', () => this.back()),
    );
    let pendingQ: QualityPresetId = quality;
    const applyQ = btn('Apply quality and reload', () => handlers.onQuality(pendingQ), true);
    applyQ.hidden = true;
    this.qualityNote.after(applyQ);

    const key = (k: string, v: string) => h('div', { class: 'pm-keyrow' }, h('span', { class: 'hud-key hud-key--wide' }, k), h('span', {}, v));
    const controls = h(
      'div',
      { class: 'pm-col' },
      key('W A S D / arrows', 'move'),
      key('Mouse', 'look around (click the view first)'),
      key('I J K L', 'look around without the mouse'),
      key('G', 'map: where you are, what is here, and the way to it'),
      key('Shift', 'sprint'),
      key('C / Ctrl', 'crouch'),
      key('E', 'use, read, open doors (hold E for heavy doors)'),
      key('F', 'flashlight on / off'),
      key('F2', 'in a terminal: to ECHO’s hints and examples, and back'),
      key('Esc', 'pause, close a note, leave the terminal'),
      key('F3', 'performance numbers'),
      key('M', 'mute'),
      h('p', { class: 'pm-note' }, 'If the mouse can’t be captured in this window, hold the left button and drag to look.'),
      btn('Back', () => this.back()),
    );

    this.savesList = h('div', { class: 'pm-slots' });
    this.saveStatus = h('p', { class: 'pm-note', role: 'status', 'aria-live': 'polite' });
    const file = h('input', { type: 'file', accept: '.json,application/json', class: 'np-sr-only', 'aria-label': 'Save file to import' });
    file.addEventListener('change', () => {
      const f = file.files?.[0];
      file.value = '';
      if (!f) return;
      this.saveStatus.textContent = 'Checking the file…';
      void handlers.onImport(f).then((err) => (this.saveStatus.textContent = err || 'Save accepted. Loading it…'));
    });
    const saves = h(
      'div',
      { class: 'pm-col' },
      h('p', { class: 'pm-note' }, 'The game saves itself after every objective. Saves stay in this browser; export one to keep a copy.'),
      this.savesList,
      this.saveStatus,
      btn('Import a save file into the current slot', () => file.click()),
      mode === 'pause' ? btn('New game (keeps your saves)', () => handlers.onNewGame()) : null,
      file,
      btn('Back', () => this.back()),
    );

    this.panels = { main, settings: settingsPanel, controls, saves };
    this.heading = h('h2', { class: 'pm-title' }, 'Paused');
    this.root = h(
      'div',
      { class: `pm${mode === 'title' ? ' pm--title' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': mode === 'title' ? 'Menu' : 'Paused' },
      h('div', { class: 'pm-panel np-panel' }, this.heading, main, settingsPanel, controls, saves),
    );
    host.append(this.root);
    menuNav(main, () => handlers.onMove?.());
    menuNav(controls, () => handlers.onMove?.());
    this.show('main');
  }

  get isOpen(): boolean {
    return this.root.classList.contains('is-on');
  }

  open(): void {
    this.openAt('main');
  }

  /** Opens straight onto one page (the title screen's Settings and Load). */
  openAt(tab: Tab): void {
    this.root.classList.add('is-on');
    this.show(tab);
  }

  close(): void {
    this.root.classList.remove('is-on');
  }

  /** Esc or Back inside the menu: back out of a sub-page, or resume (title mode: close). */
  back(): void {
    if (this.mode === 'title' || !this.panels.main.hidden) this.handlers.onResume();
    else this.show('main');
  }

  dispose(): void {
    this.root.remove();
  }

  /** Redraws the save slots (after saving into one). */
  renderSlots(message = ''): void {
    const rows = this.handlers.slots();
    this.savesList.replaceChildren(
      ...rows.map((r) => {
        const s = r.summary;
        const when = s?.savedAt ? new Date(s.savedAt).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
        const desc = s ? `${s.label} · ${s.xp} XP · ${Math.max(1, Math.round(s.playMs / 60000))} min${when ? ` · ${when}` : ''}` : 'Empty';
        const save = h('button', { class: 'np-btn', type: 'button' }, 'Save here');
        save.hidden = this.mode === 'title';
        const load = h('button', { class: 'np-btn', type: 'button' }, 'Load');
        const exp = h('button', { class: 'np-btn', type: 'button' }, 'Export');
        load.disabled = !s || s.label === 'Damaged save';
        exp.disabled = !s || s.label === 'Damaged save';
        save.addEventListener('click', () => this.handlers.onSaveTo(r.slot));
        load.addEventListener('click', () => this.handlers.onLoad(r.slot));
        exp.addEventListener('click', () => this.handlers.onExport(r.slot));
        return h(
          'div', { class: `pm-slot${r.current ? ' is-current' : ''}` },
          h('div', { class: 'pm-slot__name' }, `Slot ${r.slot}${r.current ? '  · playing' : ''}`),
          h('div', { class: 'pm-slot__desc' }, desc),
          h('div', { class: 'pm-slot__btns' }, save, load, exp),
        );
      }),
    );
    this.saveStatus.textContent = message;
  }

  private show(tab: Tab): void {
    if (tab === 'saves') this.renderSlots();
    for (const [k, el] of Object.entries(this.panels)) el.hidden = k !== tab;
    this.heading.textContent = this.mode === 'title' && tab === 'saves' ? 'Load game' : TITLES[tab];
    if (this.isOpen) (this.panels[tab].querySelector('input, select, button') as HTMLElement | null)?.focus();
  }

  /** "Offline play": what is saved on this computer, and the buttons to change that. */
  private offlineRows(btn: (text: string, onClick: () => void) => HTMLButtonElement): HTMLElement[] {
    const { offline } = this.handlers;
    const text = h('p', { class: 'pm-note pm-offline', role: 'status' });
    const head = h('h3', { class: 'pm-h' }, 'Offline play');
    if (!offline.possible) {
      text.textContent = 'Not available here: it needs the game’s own website, outside of other pages.';
      return [head, text];
    }
    const mb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1e6))} MB`;
    let busy = false;
    const save = btn('', () => {
      busy = true;
      save.disabled = true;
      offline
        .save((done, total) => (text.textContent = `Saving… ${mb(done)} of ${mb(total)}`))
        .then(() => '', () => 'That stopped halfway: no connection, or no room on the disk. What is here stays; try again later. ')
        .then((trouble) => {
          busy = false;
          return refresh(trouble);
        });
    });
    const remove = btn('Delete the offline copy', () => void offline.remove().then(() => refresh()));
    const refresh = async (before = '') => {
      const { total, missing } = await offline.state();
      if (busy) return;
      text.textContent = before + (missing === 0 ? 'The whole game is on this computer, at this quality. It works without a connection.' : missing === total ? 'Places you visit are kept, and work without a connection. You can also get all of them at once.' : `Places you visited work without a connection. ${mb(missing)} are missing for the rest.`);
      save.textContent = `Save the whole game (${mb(missing)})`;
      save.disabled = false;
      save.hidden = missing === 0;
      remove.hidden = missing === total;
    };
    save.hidden = remove.hidden = true;
    void refresh();
    return [head, text, save, remove];
  }

  /** The title's menu and the pause menu can both be on the page: their labels must not point at each other's controls. */
  private idOf(k: string): string {
    return `${this.mode === 'title' ? 'tm' : 'pm'}-${k}`;
  }

  private set<K extends keyof Settings>(k: K, v: Settings[K]): void {
    this.s[k] = v;
    this.handlers.onChange({ ...this.s });
  }

  private range(label: string, k: 'fov' | 'sensitivity' | 'master' | 'music' | 'ambience' | 'sfx' | 'termFont', min: number, max: number, step: number, value: number, fmt: (v: number) => string): HTMLElement {
    const id = this.idOf(k);
    const out = h('output', { class: 'pm-value', for: id }, fmt(value));
    const input = h('input', { id, type: 'range', min: String(min), max: String(max), step: String(step), value: String(value) });
    input.addEventListener('input', () => {
      const v = Number(input.value);
      out.textContent = fmt(v);
      this.set(k, v);
    });
    return h('label', { class: 'pm-row', for: id }, h('span', {}, label), input, out);
  }

  private check(label: string, k: 'invertY' | 'headBob' | 'contrast' | 'holdDoors', value: boolean): HTMLElement {
    const id = this.idOf(k);
    const input = h('input', { id, type: 'checkbox' });
    input.checked = value;
    input.addEventListener('change', () => this.set(k, input.checked));
    return h('label', { class: 'pm-row pm-row--check', for: id }, h('span', {}, label), input);
  }

  private select(label: string, k: string, options: [string, string][], value: string, onChange: (v: string) => void): HTMLElement {
    const id = this.idOf(k);
    const sel = h('select', { id }, ...options.map(([v, t]) => h('option', { value: v }, t)));
    sel.value = value;
    sel.addEventListener('change', () => onChange(sel.value));
    return h('label', { class: 'pm-row', for: id }, h('span', {}, label), sel);
  }
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
