/**
 * The in-game terminal: a full-screen overlay connected to a NeonOS Shell.
 * Keys: Enter run · ↑/↓ history · Tab complete (Tab twice lists) · Ctrl+C cancel line, or stop what runs ·
 * Ctrl+D end of input, or log out · Ctrl+L clear · Ctrl+U delete to start · Esc leave (when the terminal can be left).
 * All text goes in with textContent: nothing a command prints can become markup.
 *
 * A line may take its time: it sleeps, asks for a line, or fills the screen (see sim/shell/wait.ts). The
 * terminal then has no prompt, and moves the line on when what it waits for has come.
 */
import type { Move, RunResult, Shell, Wait } from '../../sim/index';
import { LIMITS } from '../../engine/settings';
import { h } from '../dom';
import { parseAnsi } from './ansi';
import { ScreenView } from './screen-view';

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
  /** Moves the shell instead of the terminal itself (the game checks missions after each move). */
  drive?: (move: Move) => RunResult;
  /** There is no prompt, and it isn't obvious why: a command reads the keyboard without a question, or the line isn't complete. */
  onStall?: (why: 'input' | 'unfinished', line: string) => void;
  /** Called after every command that has ended, with its result and all it said. */
  afterRun?: (line: string, result: RunResult) => void;
  /** A side panel shown to the right of the screen (ECHO's tips). */
  aside?: HTMLElement;
}

const MAX_LINES = 2000;
/** How to get out of the programs that fill the screen. */
const LEAVE_APP: Readonly<Record<string, string>> = { nano: 'Ctrl+X', top: 'q' };
/** How often a waiting line is looked after, in ms. */
const LOOK = 120;
/** Long work: this many ms of it, then this many ms for everything else. */
const WORK_MS = 5;
const WORK_PAUSE = 10;
/** … and background jobs while the prompt waits. */
const LOOK_BEHIND = 600;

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
  private readonly hints: HTMLElement;
  private fontSize: number;
  isOpen = false;
  /** The line that is running, and everything it has printed so far. */
  private current = '';
  private said: RunResult['events'] = [];
  /** What it waits for; null at the prompt. */
  private waiting: Wait | null = null;
  private timer = 0;
  /** A last line that hasn't ended yet: what comes next is written behind it. */
  private openLine: HTMLElement | null = null;
  private screenView: ScreenView | null = null;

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

    const smaller = h('button', { class: 'term__btn', type: 'button', title: 'Smaller text' }, 'A−', h('span', { class: 'np-sr-only' }, ' smaller text'));
    const larger = h('button', { class: 'term__btn', type: 'button', title: 'Larger text' }, 'A+', h('span', { class: 'np-sr-only' }, ' larger text'));
    smaller.addEventListener('click', () => this.setFontSize(this.fontSize - 1));
    larger.addEventListener('click', () => this.setFontSize(this.fontSize + 1));
    this.hints = h('div', { class: 'term__hints' });
    this.renderHints();

    this.root = h(
      'section', { class: 'term', 'aria-label': `Terminal: ${opts.title}` },
      h('header', { class: 'term__bar' },
        h('div', { class: 'term__title' }, h('span', { class: 'term__dot', 'aria-hidden': 'true' }), opts.title),
        this.hints,
        h('div', { class: 'term__size' }, smaller, larger),
      ),
      this.screen,
      opts.aside ?? null,
      this.measure,
    );
    if (opts.aside) {
      this.root.classList.add('term--aside');
      // Tab completes here, so the panel needs a key of its own
      opts.aside.addEventListener('keydown', (e) => this.onAsideKey(e));
    }
    parent.append(this.root);
    this.applyFontSize();

    this.input.addEventListener('keydown', (e) => this.onKey(e));
    this.input.addEventListener('paste', (e) => this.onPaste(e));
    this.input.addEventListener('input', () => {
      if (this.waiting?.kind === 'line' && this.waiting.max && this.input.value.length >= this.waiting.max) this.enter();
    });
    this.screen.addEventListener('mouseup', () => {
      // clicking the screen focuses the input, unless the player is selecting text to copy
      if (!window.getSelection()?.toString()) this.input.focus();
    });
    window.addEventListener('resize', () => this.updateColumns());
  }

  /** A command is running, or a question waits for its answer. */
  get busy(): boolean {
    return this.waiting !== null;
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
    this.watch();
  }

  close(): void {
    this.isOpen = false;
    window.clearTimeout(this.timer);
    // what runs in front ends with the terminal; jobs in the background go on
    if (this.busy) this.stop();
    this.pending = false;
    this.root.classList.remove('is-open');
    this.input.blur();
  }

  /** Give the keyboard back to the input line (after a click in the side panel). */
  focus(): void {
    if (!this.isOpen) return;
    if (this.screenView) this.screenView.focus();
    else this.input.focus();
  }

  /** Put text on the input line without running it (ECHO's clickable examples). */
  insert(text: string): void {
    if (this.screenView) {
      this.screenView.focus();
      return;
    }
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

  /** F2: into the side panel, to its hint and its examples. */
  private enterAside(): void {
    const buttons = [...(this.opts.aside?.querySelectorAll<HTMLButtonElement>('button') ?? [])].filter((b) => !b.disabled && b.offsetParent !== null);
    (buttons[0] ?? this.opts.aside)?.focus();
  }

  /** In the side panel: Tab and the arrows go through its buttons, F2 or Esc goes back to the prompt. */
  private onAsideKey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.key === 'F2' || e.key === 'Escape') this.focus();
    else if (e.key === 'Tab' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const list = [...this.opts.aside!.querySelectorAll<HTMLButtonElement>('button')].filter((b) => !b.disabled && b.offsetParent !== null);
      const back = e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey);
      const i = list.indexOf(document.activeElement as HTMLButtonElement);
      list[(i + (back ? list.length - 1 : 1)) % Math.max(1, list.length)]?.focus();
    } else return;
    e.preventDefault();
  }

  private onKey(e: KeyboardEvent): void {
    e.stopPropagation(); // game keys (1/2/3, B, Q…) must not fire while typing
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.key === 'Enter') {
      e.preventDefault();
      this.enter();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      if (!this.busy) this.tab();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!this.busy) this.browseHistory(-1);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!this.busy) this.browseHistory(1);
    } else if (e.key === 'F2' && this.opts.aside) {
      e.preventDefault();
      this.enterAside();
    } else if (e.key === 'Escape' && this.opts.onExit) {
      e.preventDefault();
      this.opts.onExit();
    } else if (ctrl && (e.key === 'c' || e.key === 'C') && !this.input.value.slice(this.input.selectionStart ?? 0, this.input.selectionEnd ?? 0)) {
      e.preventDefault();
      this.stop();
    } else if (ctrl && (e.key === 'd' || e.key === 'D')) {
      e.preventDefault();
      if (this.input.value) return;
      if (this.waiting?.kind === 'line') {
        this.closeQuestion('', true);
        this.move({ do: 'answer', text: null });
      } else if (!this.busy && !this.pending) this.submit('exit'); // end of input: log out, as in bash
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

  /** Lines that were pasted and wait for their turn. */
  private ahead: string[] = [];

  /** Several lines at once are typed one after the other, as in a real terminal. */
  private onPaste(e: ClipboardEvent): void {
    const text = (e.clipboardData?.getData('text/plain') ?? '').replace(/\r\n?/g, '\n');
    if (!text.includes('\n')) return;
    e.preventDefault();
    const { value, selectionStart: from, selectionEnd: to } = this.input;
    this.ahead = (value.slice(0, from ?? value.length) + text + value.slice(to ?? value.length)).split('\n').slice(0, MAX_LINES);
    this.next();
  }

  /** Types the next pasted line; the last one stays in the input, without Enter. */
  private next(): void {
    if (!this.ahead.length || (this.waiting && this.waiting.kind !== 'line')) return;
    this.input.value = this.ahead.shift()!;
    if (this.ahead.length) window.setTimeout(() => this.isOpen && this.enter(), 0);
    else this.scroll();
  }

  private enter(): void {
    const line = this.input.value;
    if (this.waiting?.kind === 'line') {
      const { max, secret } = this.waiting;
      const answer = max ? line.slice(0, max) : line;
      this.input.value = '';
      this.closeQuestion(secret ? '' : answer, !!secret || (!!max && line.length >= max));
      this.move({ do: 'answer', text: answer });
      return;
    }
    if (this.busy) return; // what was typed stays there until the prompt is back
    this.input.value = '';
    this.historyIndex = -1;
    this.draft = '';
    this.echoLine(line);
    if (!line.trim() && !this.pending) {
      this.look(true);
      this.scroll();
      this.next();
      return;
    }
    this.opts.sound?.enter();
    if (!this.pending) this.current = '';
    this.current += (this.current ? '\n' : '') + line;
    this.said = [];
    this.move({ do: 'run', line });
  }

  /** The question and its answer become part of the text. `open`: without Enter, so what comes next follows on the same line. */
  private closeQuestion(answer: string, open: boolean): void {
    this.openLine = null;
    if (!open || answer || this.question.length) {
      this.echoLine(answer);
      if (open) this.openLine = this.output.lastElementChild as HTMLElement;
    }
    this.question = [];
  }

  /** Ctrl+C: stops what runs, or forgets the line. */
  private stop(): void {
    this.echoLine(`${this.waiting && this.waiting.kind !== 'line' ? '' : this.input.value}^C`);
    this.input.value = '';
    this.ahead = [];
    this.historyIndex = -1;
    const begun = this.pending;
    this.pending = false;
    if (this.busy) this.move({ do: 'stop' });
    else {
      const r = this.shell.interrupt();
      if (begun) this.opts.afterRun?.('', r);
      this.renderPrompt();
      this.scroll();
    }
  }

  /** The prompt is "> ": a command was begun and isn't complete. */
  private pending = false;

  /** Moves the shell, shows what came of it, and sees to it that it goes on. */
  private move(m: Move): void {
    window.clearTimeout(this.timer);
    const r = this.opts.drive ? this.opts.drive(m) : this.shell.move(m);
    if (r.waiting && r.waiting === this.waiting) { // too early; but somebody may have said something meanwhile
      for (const ev of r.events) this.write(ev.text, ev.stream);
      this.said.push(...r.events);
      if (r.events.length) this.scroll();
      this.watch();
      return;
    }
    // no answer in time: the question stays where it was asked
    if (m.do === 'wake' && this.waiting?.kind === 'line') this.closeQuestion('', true);
    if (this.waiting && r.waiting?.kind === this.waiting.kind && r.waiting.kind !== 'line' && !r.events.length && !r.effects.length) {
      this.waiting = r.waiting; // nothing to show
      this.watch();
      return;
    }
    if (r.effects.includes('clear')) this.output.replaceChildren();
    for (const ev of r.events) this.write(ev.text, ev.stream);
    this.said.push(...r.events);
    this.waiting = r.waiting ?? null;
    this.pending = r.more === true;
    this.showScreen();
    this.renderHints();
    this.renderPrompt();
    this.scroll();
    this.updateColumns(); // ssh may have moved the prompt into another session
    if (!r.waiting && !r.more) {
      const whole = { ...r, events: this.said };
      this.said = [];
      if (r.exit !== 0 && whole.events.some((e) => e.stream === 'err')) this.opts.sound?.error();
      this.opts.afterRun?.(this.current, whole);
      if (r.effects.includes('leave')) this.opts.onExit?.();
    } else if (r.more) this.opts.onStall?.('unfinished', this.current);
    else if (r.waiting?.kind === 'line' && !this.said.length) this.opts.onStall?.('input', this.current);
    this.watch();
    this.next();
  }

  /** Comes back when there is something to do: the running line, or jobs in the background. */
  private watch(): void {
    window.clearTimeout(this.timer);
    if (!this.isOpen) return;
    const w = this.waiting;
    if (w?.kind === 'screen' || (w?.kind === 'line' && w.until === undefined)) return;
    if (w?.kind === 'line') {
      this.timer = window.setTimeout(() => this.move({ do: 'wake' }), Math.max(10, w.until! - this.shell.session.machine.now()));
    } else if (w) {
      if (w.kind === 'tick') {
        this.timer = window.setTimeout(() => this.work(), WORK_PAUSE);
        return;
      }
      const wait = w.kind === 'sleep' ? Math.max(10, Math.min(LOOK, w.until - this.shell.session.machine.now())) : LOOK;
      this.timer = window.setTimeout(() => this.move({ do: 'wake' }), wait);
    } else if (this.shell.session.jobs.length || this.shell.session.strays.length || this.shell.session.machine.services) {
      this.timer = window.setTimeout(() => {
        this.look();
        this.watch();
      }, LOOK_BEHIND);
    }
  }

  /** A loop that is busy: a little of it at a time, so that keys still count and a slow computer stays cool. */
  private work(): void {
    const until = performance.now() + WORK_MS;
    do this.move({ do: 'wake' });
    while (this.isOpen && this.waiting?.kind === 'tick' && performance.now() < until);
  }

  /** News from the background, written above the line that is being typed. */
  private look(enter = false): void {
    const r = this.shell.news(enter);
    if (!r) return;
    for (const ev of r.events) this.write(ev.text, ev.stream);
    this.openLine = null;
    this.scroll();
  }

  /** The keys that matter now, in the bar. */
  private renderHints(): void {
    const w = this.waiting;
    const leave: [string, string][] = this.opts.onExit ? [['Esc', 'leave']] : [];
    const keys: [string, string][] =
      w?.kind === 'screen' ? [[LEAVE_APP[w.app.name] ?? 'Ctrl+C', `leave ${w.app.name}`]]
      : w ? [['Ctrl+C', 'stop'], ...(w.kind === 'line' ? [['Ctrl+D', 'end of input'] as [string, string]] : []), ...leave]
      : [['Tab', 'complete'], ['↑', 'history'], ['Ctrl+L', 'clear'], ...(this.opts.aside ? [['F2', 'ECHO'] as [string, string]] : []), ...leave];
    const text = keys.join('|');
    if (this.hints.dataset.keys === text) return;
    this.hints.dataset.keys = text;
    this.hints.replaceChildren(...keys.map(([k, what]) => h('span', {}, h('kbd', {}, k), what)));
  }

  /** nano and top take the place of the text; the last lines come back when they close. */
  private showScreen(): void {
    const app = this.waiting?.kind === 'screen' ? this.waiting.app : null;
    if (app && !this.screenView) {
      this.screenView = new ScreenView(this.screen, app, () => this.move({ do: 'wake' }), this.opts.sound?.key);
      this.root.classList.add('is-app');
      this.root.dataset.app = app.name;
    } else if (!app && this.screenView) {
      this.screenView.dispose();
      this.screenView = null;
      this.root.classList.remove('is-app');
      delete this.root.dataset.app;
      if (this.isOpen) this.input.focus();
    }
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

  private promptParts(): Node[] {
    if (this.waiting) return this.question.map((n) => n.cloneNode(true));
    if (this.pending) return [h('span', {}, '> ')];
    const p = this.shell.session.prompt();
    return [
      h('span', { class: 't-userhost' }, `${p.user}@${p.host}`),
      h('span', {}, ':'),
      h('span', { class: 't-path' }, p.path),
      h('span', {}, `${p.symbol} `),
    ];
  }

  /** What stands in front of an answer: "Name: ", the end of what the command printed. */
  private question: Node[] = [];

  private renderPrompt(): void {
    // the beginning of an unfinished line moves in front of the cursor
    this.question = [];
    if (this.waiting && this.openLine) {
      this.question = [...this.openLine.childNodes];
      this.openLine.remove();
    }
    if (!this.waiting || this.question.length) this.openLine = null;
    this.promptEl.replaceChildren(...this.promptParts());
    this.input.classList.toggle('is-secret', this.waiting?.kind === 'line' && !!this.waiting.secret);
  }

  /** Copy the prompt and the typed line into the scrollback. */
  private echoLine(text: string): void {
    this.output.append(h('div', { class: 'term__line' }, ...this.promptParts(), h('span', { class: 't-typed' }, text)));
    this.trim();
  }

  private write(text: string, stream: 'out' | 'err'): void {
    if (this.waiting && this.question.length) {
      // the question goes back into the text it came from
      this.openLine = h('div', { class: 'term__line' }, ...this.question);
      this.output.append(this.openLine);
      this.question = [];
    }
    const lines = text.split('\n');
    const ended = text.endsWith('\n');
    if (ended) lines.pop();
    for (const [i, line] of lines.entries()) {
      const cls = stream === 'err' ? 'term__line term__line--err' : 'term__line';
      const div = i === 0 && this.openLine ? this.openLine : h('div', { class: cls });
      const into = div === this.openLine && !div.classList.contains('term__line--err') && stream === 'err' ? h('span', { class: 'term__line--err' }) : div;
      for (const run of parseAnsi(line)) into.append(run.classes.length ? h('span', { class: run.classes.join(' ') }, run.text) : document.createTextNode(run.text));
      if (into !== div) div.append(into);
      if (!line && !div.childNodes.length) div.append(document.createTextNode(' '));
      if (div !== this.openLine) this.output.append(div);
      this.openLine = ended || i < lines.length - 1 ? null : div;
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
    this.fontSize = Math.max(LIMITS.termFont[0], Math.min(LIMITS.termFont[1], px));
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
    this.screenView?.resize(charW);
  }
}
