/**
 * The in-game terminal: a full-screen overlay connected to a NeonOS Shell.
 * Keys: Enter run · ↑/↓ history · Tab complete (Tab twice lists) · Ctrl+C cancel line ·
 * Ctrl+D log out · Ctrl+L clear · Ctrl+U delete to start · Esc leave (when the terminal can be left).
 * All text goes in with textContent: nothing a command prints can become markup.
 */
import type { RunResult, Shell } from '../../sim/index';
import { h } from '../dom';
import { parseAnsi } from './ansi';

export interface TerminalOptions {
  title: string;
  /** Printed once, the first time the terminal opens. */
  banner: string;
  /** Called when the player presses Esc; omit to make the terminal impossible to leave. */
  onExit?: () => void;
  /** Optional feedback sounds. */
  sound?: { key(): void; enter(): void; error(): void };
  fontSize?: number;
  onFontSize?: (px: number) => void;
  /** Runs a line instead of shell.execute (the game checks missions after each command). */
  run?: (line: string) => RunResult;
  /** Called after every command with its result. */
  afterRun?: (line: string, result: RunResult) => void;
  /** A side panel shown to the right of the screen (ECHO's tips). */
  aside?: HTMLElement;
}

const MAX_LINES = 2000;

export class TerminalView {
  readonly root: HTMLElement;
  private screen: HTMLElement;
  private output: HTMLElement;
  private inputLine: HTMLElement;
  private promptEl: HTMLElement;
  private input: HTMLInputElement;
  private measure: HTMLElement;
  private historyIndex = -1;
  private draft = '';
  private lastTabLine: string | null = null;
  private bannerShown = false;
  private fontSize: number;
  isOpen = false;

  constructor(parent: HTMLElement, private readonly shell: Shell, private readonly opts: TerminalOptions) {
    this.fontSize = opts.fontSize ?? 15;
    this.output = h('div', { class: 'term__output', role: 'log', 'aria-live': 'polite', 'aria-label': 'Terminal output' });
    this.promptEl = h('span', { class: 'term__prompt' });
    this.input = h('input', {
      class: 'term__input', type: 'text', 'aria-label': 'Terminal input', autocomplete: 'off',
      autocapitalize: 'off', spellcheck: 'false',
    });
    this.inputLine = h('div', { class: 'term__line term__line--input' }, this.promptEl, this.input);
    this.screen = h('div', { class: 'term__screen' }, this.output, this.inputLine);
    this.measure = h('span', { class: 'term__measure', 'aria-hidden': 'true' }, 'MMMMMMMMMM');

    const smaller = h('button', { class: 'term__btn', type: 'button', 'aria-label': 'Smaller text' }, 'A−');
    const larger = h('button', { class: 'term__btn', type: 'button', 'aria-label': 'Larger text' }, 'A+');
    smaller.addEventListener('click', () => this.setFontSize(this.fontSize - 1));
    larger.addEventListener('click', () => this.setFontSize(this.fontSize + 1));
    const hints = h(
      'div', { class: 'term__hints' },
      h('span', {}, h('kbd', {}, 'Tab'), 'complete'),
      h('span', {}, h('kbd', {}, '↑'), 'history'),
      h('span', {}, h('kbd', {}, 'Ctrl+L'), 'clear'),
      opts.onExit ? h('span', {}, h('kbd', {}, 'Esc'), 'leave') : null,
    );

    this.root = h(
      'section', { class: 'term', 'aria-label': `Terminal: ${opts.title}` },
      h('header', { class: 'term__bar' },
        h('div', { class: 'term__title' }, h('span', { class: 'term__dot', 'aria-hidden': 'true' }), opts.title),
        hints,
        h('div', { class: 'term__size' }, smaller, larger),
      ),
      this.screen,
      opts.aside ?? null,
      this.measure,
    );
    if (opts.aside) this.root.classList.add('term--aside');
    parent.append(this.root);
    this.applyFontSize();

    this.input.addEventListener('keydown', (e) => this.onKey(e));
    this.screen.addEventListener('mouseup', () => {
      // clicking the screen focuses the input, unless the player is selecting text to copy
      if (!window.getSelection()?.toString()) this.input.focus();
    });
    window.addEventListener('resize', () => this.updateColumns());
  }

  open(): void {
    this.isOpen = true;
    this.root.classList.add('is-open');
    if (!this.bannerShown) {
      this.bannerShown = true;
      this.write(this.opts.banner, 'out');
    }
    this.renderPrompt();
    this.updateColumns();
    requestAnimationFrame(() => this.input.focus());
  }

  close(): void {
    this.isOpen = false;
    this.root.classList.remove('is-open');
    this.input.blur();
  }

  /** Give the keyboard back to the input line (after a click in the side panel). */
  focus(): void {
    if (this.isOpen) this.input.focus();
  }

  /** Put text on the input line without running it (ECHO's clickable examples). */
  insert(text: string): void {
    this.input.value = text;
    this.input.focus();
    this.input.setSelectionRange(text.length, text.length);
  }

  /** A line from the game itself (e.g. "objective complete"), styled apart from command output. */
  notice(text: string): void {
    const line = h('div', { class: 'term__line term__line--notice' }, text);
    this.output.append(line);
    this.scroll();
  }

  /** Run a line as if typed (used by tests and, later, by tutorials). */
  submit(line: string): void {
    this.input.value = line;
    this.enter();
  }

  // ------------------------------------------------------------------ input

  private onKey(e: KeyboardEvent): void {
    e.stopPropagation(); // game keys (1/2/3, B, Q…) must not fire while typing
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.key === 'Enter') {
      e.preventDefault();
      this.enter();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      this.tab();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      this.browseHistory(-1);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      this.browseHistory(1);
    } else if (e.key === 'Escape' && this.opts.onExit) {
      e.preventDefault();
      this.opts.onExit();
    } else if (ctrl && (e.key === 'c' || e.key === 'C') && !this.input.value.slice(this.input.selectionStart ?? 0, this.input.selectionEnd ?? 0)) {
      e.preventDefault();
      this.echoLine(`${this.input.value}^C`);
      this.input.value = '';
      this.historyIndex = -1;
      this.shell.session.lastExit = 130;
    } else if (ctrl && (e.key === 'd' || e.key === 'D')) {
      e.preventDefault();
      if (!this.input.value) this.submit('exit'); // end of input: log out, as in bash
    } else if (ctrl && (e.key === 'l' || e.key === 'L')) {
      e.preventDefault();
      this.output.replaceChildren();
    } else if (ctrl && (e.key === 'u' || e.key === 'U')) {
      e.preventDefault();
      const pos = this.input.selectionStart ?? 0;
      this.input.value = this.input.value.slice(pos);
      this.input.setSelectionRange(0, 0);
    } else if (e.key.length === 1 && !ctrl) {
      this.opts.sound?.key();
    }
    if (e.key !== 'Tab') this.lastTabLine = null;
  }

  private enter(): void {
    const line = this.input.value;
    this.input.value = '';
    this.historyIndex = -1;
    this.draft = '';
    this.echoLine(line);
    if (!line.trim()) {
      this.scroll();
      return;
    }
    this.opts.sound?.enter();
    const result = this.opts.run ? this.opts.run(line) : this.shell.execute(line);
    if (result.effects.includes('clear')) this.output.replaceChildren();
    for (const ev of result.events) this.write(ev.text, ev.stream);
    if (result.exit !== 0 && result.events.some((e) => e.stream === 'err')) this.opts.sound?.error();
    this.renderPrompt();
    this.scroll();
    this.updateColumns(); // ssh may have moved the prompt into another session
    this.opts.afterRun?.(line, result);
    if (result.effects.includes('leave')) this.opts.onExit?.();
  }

  private tab(): void {
    const line = this.input.value;
    const cursor = this.input.selectionStart ?? line.length;
    const c = this.shell.complete(line, cursor);
    if (c.candidates.length === 0) {
      this.opts.sound?.error();
      return;
    }
    const before = line.slice(0, c.from) + c.text;
    const changed = before !== line.slice(0, cursor);
    this.input.value = before + line.slice(cursor);
    this.input.setSelectionRange(before.length, before.length);
    if (!changed && c.ambiguous) {
      if (this.lastTabLine === line) {
        // second Tab with nothing more to complete: list the choices, as bash does
        this.echoLine(line);
        this.write(c.candidates.join('  ') + '\n', 'out');
        this.scroll();
        this.lastTabLine = null;
        return;
      }
      this.lastTabLine = line;
    }
  }

  private browseHistory(dir: -1 | 1): void {
    const hist = this.shell.session.history;
    if (!hist.length) return;
    if (this.historyIndex === -1) {
      if (dir === 1) return;
      this.draft = this.input.value;
      this.historyIndex = hist.length - 1;
    } else {
      this.historyIndex += dir;
    }
    if (this.historyIndex >= hist.length) {
      this.historyIndex = -1;
      this.input.value = this.draft;
    } else {
      this.historyIndex = Math.max(0, this.historyIndex);
      this.input.value = hist[this.historyIndex]!;
    }
    // Move the cursor to the end now, not on a later frame: a delayed move would land in the
    // middle of whatever the player types next and throw the cursor back.
    const end = this.input.value.length;
    this.input.setSelectionRange(end, end);
  }

  // ------------------------------------------------------------------ output

  private promptParts(): HTMLElement[] {
    const p = this.shell.session.prompt();
    return [
      h('span', { class: 't-userhost' }, `${p.user}@${p.host}`),
      h('span', {}, ':'),
      h('span', { class: 't-path' }, p.path),
      h('span', {}, `${p.symbol} `),
    ];
  }

  private renderPrompt(): void {
    this.promptEl.replaceChildren(...this.promptParts());
  }

  /** Copy the prompt and the typed line into the scrollback. */
  private echoLine(text: string): void {
    this.output.append(h('div', { class: 'term__line' }, ...this.promptParts(), h('span', { class: 't-typed' }, text)));
    this.trim();
  }

  private write(text: string, stream: 'out' | 'err'): void {
    const lines = text.split('\n');
    if (text.endsWith('\n')) lines.pop();
    for (const line of lines) {
      const div = h('div', { class: stream === 'err' ? 'term__line term__line--err' : 'term__line' });
      for (const run of parseAnsi(line)) div.append(run.classes.length ? h('span', { class: run.classes.join(' ') }, run.text) : document.createTextNode(run.text));
      if (!line) div.append(document.createTextNode(' '));
      this.output.append(div);
    }
    this.trim();
  }

  private trim(): void {
    while (this.output.childElementCount > MAX_LINES) this.output.firstElementChild?.remove();
  }

  private scroll(): void {
    this.screen.scrollTop = this.screen.scrollHeight;
  }

  // ------------------------------------------------------------------ sizing

  setFontSize(px: number): void {
    this.fontSize = Math.max(12, Math.min(22, px));
    this.applyFontSize();
    this.opts.onFontSize?.(this.fontSize);
  }

  private applyFontSize(): void {
    this.root.style.setProperty('--term-font', `${this.fontSize}px`);
    this.updateColumns();
  }

  /** Tell the shell how many characters fit across, so ls lays out columns correctly. */
  private updateColumns(): void {
    const charW = this.measure.getBoundingClientRect().width / 10;
    const usable = this.screen.clientWidth - 32;
    if (charW > 0 && usable > 0) this.shell.session.columns = Math.max(20, Math.floor(usable / charW));
  }
}
