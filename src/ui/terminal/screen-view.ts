/**
 * Shows a program that takes the whole terminal (nano, top): its lines, its cursor, and the keys on their way to it.
 * The program itself knows nothing about the browser (sim/screen/screen.ts).
 */
import type { ScreenApp } from '../../sim/index';
import { h } from '../dom';
import { parseAnsi } from './ansi';

export class ScreenView {
  readonly root: HTMLElement;
  private readonly rows: HTMLElement;
  private timer = 0;
  private charWidth = 0;
  private readonly onPaste = (e: ClipboardEvent) => {
    const text = e.clipboardData?.getData('text/plain');
    if (!text || !this.app.paste) return;
    e.preventDefault();
    this.app.paste(text);
    this.draw();
  };

  constructor(parent: HTMLElement, private readonly app: ScreenApp, private readonly onDone: () => void, private readonly sound?: () => void) {
    this.rows = h('div', { class: 'term__rows' });
    this.root = h('div', { class: 'term__app', tabindex: '0', role: 'application', 'aria-label': app.name }, this.rows);
    parent.append(this.root);
    this.root.addEventListener('keydown', (e) => this.onKey(e));
    document.addEventListener('paste', this.onPaste);
    this.root.focus();
  }

  focus(): void {
    this.root.focus();
  }

  /** Works out how many characters fit; `charW`: width of one, in pixels. */
  resize(charW = this.charWidth): void {
    this.charWidth = charW;
    const line = parseFloat(getComputedStyle(this.root).lineHeight);
    if (!(charW > 0) || !(line > 0)) return;
    this.app.resize(Math.floor(this.root.clientWidth / charW), Math.floor(this.root.clientHeight / line));
    this.draw();
  }

  private onKey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.metaKey || /^(Control|Shift|Alt|AltGraph|Meta|CapsLock|Dead|F12)$/.test(e.key)) return;
    // Ctrl+V and Ctrl+Shift+V paste; the browser does that, and tells us with a paste event
    if (e.ctrlKey && e.key.toLowerCase() === 'v') return;
    if (e.ctrlKey && e.key.toLowerCase() === 'c' && window.getSelection()?.toString()) return;
    e.preventDefault();
    const typed = e.key.length === 1 && !(e.ctrlKey && e.altKey) ? { ctrl: e.ctrlKey, alt: e.altKey } : e.key.length === 1 ? { ctrl: false, alt: false } : { ctrl: e.ctrlKey, alt: e.altKey };
    this.app.key({ key: e.key, ...typed, shift: e.shiftKey });
    if (e.key.length === 1) this.sound?.();
    this.draw();
    if (this.app.done) this.onDone();
  }

  draw(): void {
    window.clearTimeout(this.timer);
    const at = this.app.cursor;
    const lines = this.app.lines();
    this.rows.replaceChildren(
      ...lines.map((line, y) => {
        const row = h('div', { class: 'term__row' });
        let x = 0;
        const caret = at?.row === y ? at.column : null;
        let marked = caret === null;
        for (const run of parseAnsi(line)) {
          const put = (text: string, extra: string[] = []) => {
            const cls = [...run.classes, ...extra];
            if (text) row.append(cls.length ? h('span', { class: cls.join(' ') }, text) : document.createTextNode(text));
          };
          const k = (caret ?? 0) - x;
          if (!marked && k < run.text.length) {
            put(run.text.slice(0, k));
            put(run.text[k]!, ['term__caret']);
            put(run.text.slice(k + 1));
            marked = true;
          } else put(run.text);
          x += run.text.length;
        }
        if (!marked) row.append(document.createTextNode(' '.repeat(Math.max(0, (caret ?? 0) - x))), h('span', { class: 'term__caret' }, ' '));
        else if (!line) row.append(document.createTextNode(' '));
        return row;
      }),
    );
    if (this.app.every && !this.app.done) this.timer = window.setTimeout(() => this.draw(), this.app.every);
  }

  dispose(): void {
    window.clearTimeout(this.timer);
    document.removeEventListener('paste', this.onPaste);
    this.root.remove();
  }
}
