/**
 * System check (a page of the title screen): graphics, the
 * quality preset, frame rate of the screen behind it, save storage and mouse capture, with the
 * report to copy.
 */
import { h } from './dom';
import { menuNav } from './menu-nav';

export type ChipKind = 'ok' | 'warn' | 'bad' | 'wait';
export interface DiagRow {
  id: string;
  label: string;
  chip?: { kind: ChipKind; text: string };
  value: string;
}

export interface SystemCheckActions {
  onTestPointer(button: HTMLButtonElement): void;
  onCycleQuality(): void;
  onToggleSound(): void;
  onCopyReport(): void;
  onClose(): void;
  onMove?(): void;
}

export class SystemCheck {
  readonly root: HTMLElement;
  private body: HTMLTableSectionElement;
  private status: HTMLElement;
  private qualityBtn: HTMLButtonElement;
  private soundBtn: HTMLButtonElement;
  private closeBtn: HTMLButtonElement;

  constructor(host: HTMLElement, buildLabel: string, actions: SystemCheckActions) {
    this.body = h('tbody');
    this.status = h('div', { class: 'diag__status', role: 'status' });
    const btn = (text: string, f: (b: HTMLButtonElement) => void, primary = false) => {
      const b = h('button', { class: `np-btn${primary ? ' np-btn--primary' : ''}`, type: 'button' }, text);
      b.addEventListener('click', () => f(b));
      return b;
    };
    this.closeBtn = btn('Back', () => actions.onClose(), true);
    this.qualityBtn = btn('Quality', () => actions.onCycleQuality());
    this.soundBtn = btn('Sound', () => actions.onToggleSound());
    const actionsRow = h(
      'div',
      { class: 'diag__actions' },
      this.closeBtn,
      btn('Test mouse capture', (b) => actions.onTestPointer(b)),
      this.qualityBtn,
      this.soundBtn,
      btn('Copy report', () => actions.onCopyReport()),
    );
    this.root = h(
      'section',
      { class: 'diag np-panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'System check' },
      h('div', { class: 'diag__head' }, h('h2', { class: 'diag__title' }, 'System check'), h('span', { class: 'diag__build' }, buildLabel)),
      h(
        'p',
        { class: 'diag__note' },
        'How this computer runs NEON PROTOCOL. If something is marked in red, the report helps to find out why. Quality changes reload the game.',
      ),
      h('table', { class: 'diag__table' }, this.body),
      actionsRow,
      this.status,
    );
    this.root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        actions.onClose();
      }
    });
    menuNav(actionsRow, actions.onMove);
    host.append(this.root);
  }

  open(): void {
    this.root.classList.add('is-open');
    this.closeBtn.focus();
  }

  get isOpen(): boolean {
    return this.root.classList.contains('is-open');
  }

  close(): void {
    this.root.classList.remove('is-open');
  }

  setRows(rows: DiagRow[]): void {
    this.body.replaceChildren(
      ...rows.map((r) =>
        h('tr', { 'data-row': r.id }, h('th', { scope: 'row' }, r.label), h('td', {}, r.chip ? h('span', { class: `chip chip--${r.chip.kind}` }, r.chip.text) : null, r.value)),
      ),
    );
  }

  setQualityLabel(label: string): void {
    this.qualityBtn.textContent = `Quality: ${label}`;
  }

  setSoundLabel(muted: boolean): void {
    this.soundBtn.textContent = muted ? 'Sound: off' : 'Sound: on';
  }

  setStatus(text: string): void {
    this.status.textContent = text;
  }

  dispose(): void {
    this.root.remove();
  }
}
