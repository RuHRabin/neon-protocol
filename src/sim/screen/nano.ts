/**
 * nano, the small text editor: the screen, the keys and the messages of the real one (compared key by key in
 * neonos-nano.test.ts). Two things differ on purpose. "Where Is" is on F6, because Ctrl+W closes the
 * browser's tab; and the key list at the bottom only names what is really there.
 */
import type { Session } from '../machine';
import { isSimError, STRERROR } from '../errors';
import { dirname } from '../path';
import type { Key, ScreenApp } from './screen';

const INV = '\x1b[7m';
const OFF = '\x1b[0m';
const RED = '\x1b[1;31m';
const TAB = 8;

type Ask =
  | { kind: 'text'; label: string; value: string; then(value: string | null): void; keys: [string, string][] }
  | { kind: 'yes'; label: string; then(answer: 'y' | 'n' | 'a' | null): void; all?: boolean };

interface Past {
  what: string;
  lines: string[];
  line: number;
  col: number;
}

export class Nano implements ScreenApp {
  readonly name = 'nano';
  done = false;
  exit = 0;
  private columns = 80;
  private rows = 24;
  private buffer: string[] = [''];
  private line = 0;
  private col = 0;
  /** The column the cursor wants to be in while it moves up and down. */
  private want = 0;
  private top = 0;
  private saved = '';
  private message = '';
  private wrong = false;
  /** Keys until the message goes away. */
  private left = 0;
  private ask: Ask | null = null;
  private cut: string[] = [];
  private cutting = false;
  private sought = '';
  private past: Past[] = [];
  private future: Past[] = [];
  private help = false;

  constructor(private readonly sh: Session, private path: string | null, start: { line?: number; col?: number } = {}) {
    this.load(start);
  }

  // ---------------------------------------------------------------- files

  private get vfs() {
    return this.sh.machine.vfs;
  }

  private abs(p: string): string {
    return this.vfs.locate(this.sh.cwd, p.replace(/^~(?=\/|$)/, this.sh.home), this.sh.cred);
  }

  private load(start: { line?: number; col?: number }): void {
    const { path } = this;
    if (path === null) return this.say('Welcome to nano.  For basic help, type Ctrl+G.');
    const abs = this.abs(path);
    const { cred } = this.sh;
    if (this.vfs.isDir(abs, cred)) {
      this.path = null;
      return this.say(`"${path}" is a directory`, true);
    }
    if (!this.vfs.exists(abs, cred)) {
      const dir = dirname(abs);
      if (!this.vfs.isDir(dir, cred)) return this.say(`Directory '${dirname(path)}' does not exist`, true);
      return this.say('New File');
    }
    let text: string;
    try {
      text = this.vfs.readFile(abs, cred);
    } catch (e) {
      if (!isSimError(e)) throw e;
      this.path = null;
      return this.say(`Error reading ${path}: ${STRERROR[e.code]}`, true);
    }
    this.buffer = text.split('\n');
    const count = text === '' ? 0 : text.endsWith('\n') ? this.buffer.length - 1 : this.buffer.length;
    if (text && !text.endsWith('\n')) this.buffer.push('');
    this.saved = this.text;
    if (this.vfs.canAccess(abs, cred, 'w')) this.say(`Read ${count} line${count === 1 ? '' : 's'}`);
    else this.say(`File '${path}' is unwritable`, true);
    if (start.line) this.goTo(start.line, start.col ?? 1);
  }

  private get text(): string {
    const t = this.buffer.join('\n');
    return t === '' || t.endsWith('\n') ? t : `${t}\n`;
  }

  /** Something was changed since it was last written; only undo can take that back. */
  private modified = false;

  /** Writes the file. True if that worked. */
  private write(name: string): boolean {
    const abs = this.abs(name);
    try {
      if (this.vfs.isDir(abs, this.sh.cred)) {
        this.say(`Error writing ${name}: Is a directory`, true);
        return false;
      }
      this.vfs.writeFile(abs, this.text, this.sh.cred);
    } catch (e) {
      if (!isSimError(e)) throw e;
      this.say(`Error writing ${name}: ${STRERROR[e.code]}`, true);
      return false;
    }
    this.path = name;
    this.saved = this.text;
    this.modified = false;
    const n = this.text === '' ? 0 : this.text.split('\n').length - 1;
    this.say(`Wrote ${n} line${n === 1 ? '' : 's'}`);
    return true;
  }

  private save(value: string, after: (ok: boolean) => void): void {
    this.ask = {
      kind: 'text', label: 'File Name to Write: ', value, keys: [['^C', 'Cancel'], ['Enter', 'Write it']],
      then: (name) => {
        if (name === null || !name.trim()) {
          this.say('Cancelled');
          return after(false);
        }
        const other = name !== this.path;
        const exists = other && this.vfs.exists(this.abs(name), this.sh.cred);
        const overwrite = () => {
          if (!exists) return after(this.write(name));
          this.ask = { kind: 'yes', label: `File "${name}" exists; OVERWRITE? `, then: (a) => (a === 'y' ? after(this.write(name)) : this.save(name, after)) };
        };
        if (other && this.path !== null) this.ask = { kind: 'yes', label: 'Save file under DIFFERENT NAME? ', then: (a) => (a === 'y' ? overwrite() : a === 'n' ? this.save(name, after) : this.cancel()) };
        else overwrite();
      },
    };
  }

  private cancel(): void {
    this.say('Cancelled');
  }

  private leave(): void {
    if (!this.modified) {
      this.done = true;
      return;
    }
    this.ask = {
      kind: 'yes', label: 'Save modified buffer? ',
      then: (a) => {
        if (a === 'n') this.done = true;
        else if (a === 'y') this.save(this.path ?? '', (ok) => (this.done = ok));
        else this.cancel();
      },
    };
  }

  private say(text: string, wrong = false): void {
    this.message = text;
    this.wrong = wrong;
    this.left = 20;
  }

  // ---------------------------------------------------------------- editing

  private remember(what: string): void {
    this.modified = true;
    const last = this.past.at(-1);
    // letters typed one after another are taken back together
    if (what === 'addition' && last?.what === 'addition' && this.steady) return;
    this.past.push({ what, lines: [...this.buffer], line: this.line, col: this.col });
    if (this.past.length > 200) this.past.shift();
    this.future = [];
    this.steady = what === 'addition';
  }

  /** Nothing but typing has happened since the last addition. */
  private steady = false;

  private back(from: Past[], to: Past[], word: string): void {
    const p = from.pop();
    if (!p) return this.say(`Nothing to ${word === 'Undid' ? 'undo' : 'redo'}`, true);
    to.push({ what: p.what, lines: [...this.buffer], line: this.line, col: this.col });
    Object.assign(this, { buffer: p.lines, line: p.line, col: p.col });
    this.steady = false;
    this.settle();
    this.modified = this.text !== this.saved;
    this.say(`${word} ${p.what}`);
  }

  /** The last line of the text is always an empty one, as soon as there is any text. */
  private settle(): void {
    if (this.buffer.at(-1) !== '') this.buffer.push('');
    this.line = Math.min(this.line, this.buffer.length - 1);
    this.col = Math.min(this.col, this.buffer[this.line]!.length);
    this.want = this.width(this.line, this.col);
  }

  private insert(text: string): void {
    this.remember('addition');
    const parts = text.split('\n');
    const now = this.buffer[this.line]!;
    const [a, b] = [now.slice(0, this.col), now.slice(this.col)];
    const fresh = parts.length === 1 ? [a + text + b] : [a + parts[0]!, ...parts.slice(1, -1), parts.at(-1)! + b];
    this.buffer.splice(this.line, 1, ...fresh);
    this.line += parts.length - 1;
    this.col = parts.length === 1 ? this.col + text.length : parts.at(-1)!.length;
    this.settle();
  }

  private breakLine(): void {
    this.remember('line break');
    const now = this.buffer[this.line]!;
    this.buffer.splice(this.line, 1, now.slice(0, this.col), now.slice(this.col));
    this.line++;
    this.col = 0;
    this.settle();
  }

  private erase(forward: boolean): void {
    if (!forward) {
      if (this.line === 0 && this.col === 0) return;
      // at the empty last line there is nothing to take away: the cursor only goes back
      if (this.line === this.buffer.length - 1 && this.buffer[this.line] === '' && this.line > 0) return this.step(-1);
      this.remember('deletion');
      this.step(-1);
    } else {
      if (this.line === this.buffer.length - 1 && this.col === this.buffer[this.line]!.length) return;
      this.remember('deletion');
    }
    const now = this.buffer[this.line]!;
    if (this.col < now.length) this.buffer[this.line] = now.slice(0, this.col) + now.slice(this.col + 1);
    else if (this.line < this.buffer.length - 1) this.buffer.splice(this.line, 2, now + this.buffer[this.line + 1]!);
    this.settle();
  }

  private cutLine(): void {
    if (this.line === this.buffer.length - 1 && this.buffer[this.line] === '') return this.say('Nothing was cut');
    this.remember('cut');
    if (!this.cutting) this.cut = [];
    this.cut.push(this.buffer[this.line]!);
    this.buffer.splice(this.line, 1);
    if (!this.buffer.length) this.buffer = [''];
    this.col = 0;
    this.settle();
    this.message = '';
  }

  private pasteCut(): void {
    if (!this.cut.length) return this.say('Cutbuffer is empty', true);
    this.remember('paste');
    const now = this.buffer[this.line]!;
    this.buffer.splice(this.line, 1, now.slice(0, this.col) + this.cut[0]!, ...this.cut.slice(1), now.slice(this.col));
    this.line += this.cut.length;
    this.col = 0;
    this.settle();
    this.message = '';
  }

  // ---------------------------------------------------------------- moving

  private width(line: number, col: number): number {
    let w = 0;
    for (const c of this.buffer[line]!.slice(0, col)) w += c === '\t' ? TAB - (w % TAB) : 1;
    return w;
  }

  private colAt(line: number, want: number): number {
    const t = this.buffer[line]!;
    let w = 0;
    for (let i = 0; i < t.length; i++) {
      const n = w + (t[i] === '\t' ? TAB - (w % TAB) : 1);
      if (n > want) return i;
      w = n;
    }
    return t.length;
  }

  private step(d: -1 | 1): void {
    const len = this.buffer[this.line]!.length;
    if (d < 0) {
      if (this.col > 0) this.col--;
      else if (this.line > 0) this.col = this.buffer[--this.line]!.length;
    } else if (this.col < len) this.col++;
    else if (this.line < this.buffer.length - 1) {
      this.line++;
      this.col = 0;
    }
    this.want = this.width(this.line, this.col);
  }

  private vertical(d: number): void {
    this.line = Math.max(0, Math.min(this.buffer.length - 1, this.line + d));
    this.col = this.colAt(this.line, this.want);
  }

  private page(d: -1 | 1): void {
    const jump = Math.max(1, this.body - 2);
    if (d < 0 ? this.top === 0 : this.top + this.body >= this.buffer.length) this.line = d < 0 ? 0 : this.buffer.length - 1;
    else {
      const row = this.line - this.top;
      this.top = Math.max(0, Math.min(this.buffer.length - 1, this.top + d * jump));
      this.line = Math.max(0, Math.min(this.buffer.length - 1, this.top + (d < 0 && this.top === 0 ? 0 : row)));
    }
    this.col = this.colAt(this.line, this.want = 0);
  }

  private word(d: -1 | 1): void {
    const isWord = () => /[\p{L}\p{N}_]/u.test(this.buffer[this.line]![this.col] ?? '');
    const edge = () => (d < 0 ? this.line === 0 && this.col === 0 : this.line === this.buffer.length - 1 && this.col === this.buffer[this.line]!.length);
    if (d > 0) {
      while (!edge() && isWord()) this.step(1);
      while (!edge() && !isWord()) this.step(1);
    } else {
      this.step(-1);
      while (!edge() && !isWord()) this.step(-1);
      while (this.col > 0 && /[\p{L}\p{N}_]/u.test(this.buffer[this.line]![this.col - 1]!)) this.step(-1);
    }
  }

  /** Shows a line in the middle of the screen, unless it is on it already. */
  private goTo(line: number, col = 1): void {
    this.line = Math.max(0, Math.min(this.buffer.length - 1, (line < 0 ? this.buffer.length + line : line - 1)));
    this.col = Math.max(0, Math.min(this.buffer[this.line]!.length, col - 1));
    this.want = this.width(this.line, this.col);
    if (this.line < this.top || this.line >= this.top + this.body) this.top = Math.max(0, this.line - Math.floor(this.body / 2));
  }

  private find(needle: string, from: { line: number; col: number }): { line: number; col: number } | null {
    const n = needle.toLowerCase();
    for (let k = 0; k <= this.buffer.length; k++) {
      const line = (from.line + k) % this.buffer.length;
      const at = this.buffer[line]!.toLowerCase().indexOf(n, k === 0 ? from.col : 0);
      if (at >= 0 && !(k === this.buffer.length && at >= from.col)) return { line, col: at };
    }
    return null;
  }

  private search(then?: (hit: { line: number; col: number }) => void): void {
    this.ask = {
      kind: 'text', label: this.sought ? `Search [${this.sought}]: ` : 'Search: ', value: '', keys: [['^C', 'Cancel'], ['Enter', 'Search']],
      then: (v) => {
        if (v === null) return this.cancel();
        const needle = v || this.sought;
        if (!needle) return this.cancel();
        this.sought = needle;
        const hit = this.find(needle, { line: this.line, col: this.col + 1 });
        if (!hit) return this.say(`"${needle}" not found`, true);
        if (then) return then(hit);
        if (hit.line === this.line && hit.col === this.col) return this.say('This is the only occurrence');
        this.message = '';
        this.goTo(hit.line + 1, hit.col + 1);
      },
    };
  }

  private replace(): void {
    this.ask = {
      kind: 'text', label: `Search (to replace)${this.sought ? ` [${this.sought}]` : ''}: `, value: '', keys: [['^C', 'Cancel'], ['Enter', 'Next']],
      then: (v) => {
        const needle = v === null ? null : v || this.sought;
        if (!needle) return this.cancel();
        this.sought = needle;
        const first = this.find(needle, { line: this.line, col: this.col });
        if (!first) return this.say(`"${needle}" not found`, true);
        this.ask = { kind: 'text', label: 'Replace with: ', value: '', keys: [['^C', 'Cancel'], ['Enter', 'Next']], then: (to) => (to === null ? this.cancel() : this.replaceAll(needle, to)) };
      },
    };
  }

  private replaceAll(needle: string, to: string): void {
    let count = 0;
    let from = { line: this.line, col: this.col };
    const end = { line: this.line, col: this.col };
    let wrapped = false;
    const finish = () => this.say(`Replaced ${count} occurrence${count === 1 ? '' : 's'}`);
    const swap = (h: { line: number; col: number }) => {
      if (!count) this.remember('replacement');
      const t = this.buffer[h.line]!;
      this.buffer[h.line] = t.slice(0, h.col) + to + t.slice(h.col + needle.length);
      count++;
      from = { line: h.line, col: h.col + to.length };
      this.settle();
    };
    const next = (all: boolean): void => {
      for (;;) {
        const h = this.find(needle, from);
        if (h && (h.line < from.line || (h.line === from.line && h.col < from.col))) wrapped = true;
        if (!h || (wrapped && (h.line > end.line || (h.line === end.line && h.col >= end.col)))) return finish();
        this.goTo(h.line + 1, h.col + 1);
        if (all) {
          swap(h);
          continue;
        }
        this.ask = {
          kind: 'yes', label: 'Replace this instance? ', all: true,
          then: (a) => {
            if (a === null) return this.cancel();
            if (a === 'n') from = { line: h.line, col: h.col + needle.length };
            else swap(h);
            next(a === 'a');
          },
        };
        return;
      }
    };
    next(false);
  }

  private insertFile(): void {
    this.ask = {
      kind: 'text', label: 'File to insert [from ./]: ', value: '', keys: [['^C', 'Cancel'], ['Enter', 'Insert']],
      then: (name) => {
        if (!name) return this.cancel();
        try {
          const text = this.vfs.readFile(this.abs(name), this.sh.cred);
          const n = text ? text.replace(/\n$/, '').split('\n').length : 0;
          this.insert(text);
          this.say(`Read ${n} line${n === 1 ? '' : 's'}`);
        } catch (e) {
          if (!isSimError(e)) throw e;
          this.say(e.code === 'ENOENT' ? `File "${name}" not found` : `Error reading ${name}: ${STRERROR[e.code]}`, true);
        }
      },
    };
  }

  private where(): void {
    const total = this.buffer.length;
    const len = this.width(this.line, Infinity) + 1;
    const at = this.width(this.line, this.col) + 1;
    const before = this.buffer.slice(0, this.line).reduce((a, l) => a + l.length + 1, 0) + this.col;
    const all = this.buffer.join('\n').length;
    const pct = (a: number, b: number) => (b ? Math.floor((100 * a) / b) : 0);
    const w = (n: number, of: number) => String(n).padStart(Math.max(2, String(of).length));
    this.say(`line ${w(this.line + 1, total)}/${total} (${pct(this.line + 1, total)}%), col ${w(at, 10)}/${w(len, 10)} (${String(pct(at, len)).padStart(2)}%), char ${w(before, all)}/${all} (${pct(before, all)}%)`);
  }

  // ---------------------------------------------------------------- keys

  key(k: Key): void {
    if (this.help) {
      if (k.key === 'PageDown' || k.key === 'PageUp') return;
      this.help = false;
      return;
    }
    if (this.ask) return this.answer(k);
    if (this.message && --this.left <= 0) this.message = '';
    const c = k.ctrl ? k.key.toLowerCase() : '';
    const was = this.cutting;
    this.cutting = false;
    if (k.alt && k.key.toLowerCase() === 'u') return this.back(this.past, this.future, 'Undid');
    if (k.alt && k.key.toLowerCase() === 'e') return this.back(this.future, this.past, 'Redid');
    if (k.alt && k.key.toLowerCase() === 'g') return this.toLine();
    const typed = k.key.length === 1 && !k.ctrl && !k.alt;
    if (typed) this.insert(k.key);
    else if (k.key === 'Enter' || c === 'm') this.breakLine();
    else if (k.key === 'Tab' || c === 'i') this.insert('\t');
    else if (k.key === 'Backspace' || c === 'h') this.erase(false);
    else if (k.key === 'Delete' || c === 'd') this.erase(true);
    else {
      this.steady = false;
      if (c === 'k' || k.key === 'F9') {
        this.cutting = was;
        this.cutLine();
        this.cutting = true;
      } else if (c === 'u' || k.key === 'F10') this.pasteCut();
      else if (c === 'o' || c === 's' || k.key === 'F3') this.save(this.path ?? '', () => undefined);
      else if (c === 'x' || k.key === 'F2') this.leave();
      else if (c === 'g' || k.key === 'F1') this.help = true;
      else if (c === 'c' || k.key === 'F11') this.where();
      else if (c === 'w' || k.key === 'F6') this.search();
      else if (c === '\\' || (k.alt && k.key === 'r')) this.replace();
      else if (c === 'r' || k.key === 'F5') this.insertFile();
      else if (c === '_' || c === '/' || c === '-') this.toLine();
      else if (k.key === 'ArrowLeft' && k.ctrl) this.word(-1);
      else if (k.key === 'ArrowRight' && k.ctrl) this.word(1);
      else if (k.key === 'ArrowLeft' || c === 'b') this.step(-1);
      else if (k.key === 'ArrowRight' || c === 'f') this.step(1);
      else if (k.key === 'ArrowUp' || c === 'p') this.vertical(-1);
      else if (k.key === 'ArrowDown' || c === 'n') this.vertical(1);
      else if (k.key === 'Home' && k.ctrl) this.goTo(1);
      else if (k.key === 'End' && k.ctrl) this.goTo(this.buffer.length);
      else if (k.key === 'Home' || c === 'a') {
        this.col = 0;
        this.want = 0;
      } else if (k.key === 'End' || c === 'e') {
        this.col = this.buffer[this.line]!.length;
        this.want = this.width(this.line, this.col);
      } else if (k.key === 'PageUp' || c === 'y') this.page(-1);
      else if (k.key === 'PageDown' || c === 'v') this.page(1);
    }
  }

  paste(text: string): void {
    const t = text.replace(/\r\n?/g, '\n');
    if (this.ask?.kind === 'text') this.ask.value += t.split('\n')[0]!;
    else if (!this.ask && !this.help) {
      this.steady = false;
      this.insert(t);
      this.steady = false;
    }
  }

  private toLine(): void {
    this.ask = {
      kind: 'text', label: 'Enter line number, column number: ', value: '', keys: [['^C', 'Cancel'], ['Enter', 'Go there']],
      then: (v) => {
        if (v === null || !v.trim()) return this.cancel();
        const m = /^\s*(-?\d+)?\s*(?:[,.\s]\s*(\d+))?\s*$/.exec(v);
        if (!m || (m[1] === '0' && !m[2])) return this.say('Invalid line or column number', true);
        this.message = '';
        this.goTo(m[1] ? Number(m[1]) : this.line + 1, m[2] ? Number(m[2]) : 1);
      },
    };
  }

  /** Keys while a question stands at the bottom. */
  private answer(k: Key): void {
    const a = this.ask!;
    const c = k.ctrl ? k.key.toLowerCase() : '';
    const stop = c === 'c' || k.key === 'Escape';
    if (a.kind === 'yes') {
      const y = k.key.toLowerCase();
      const pick = stop ? null : !k.ctrl && y === 'y' ? 'y' : !k.ctrl && y === 'n' ? 'n' : a.all && y === 'a' ? 'a' : undefined;
      if (pick === undefined) return;
      this.ask = null;
      return a.then(pick);
    }
    if (stop) {
      this.ask = null;
      return a.then(null);
    }
    if (k.key === 'Enter') {
      this.ask = null;
      return a.then(a.value);
    }
    if (k.key === 'Backspace') a.value = a.value.slice(0, -1);
    else if (c === 'u' || c === 'k') a.value = '';
    else if (k.key.length === 1 && !k.ctrl && !k.alt) a.value += k.key;
  }

  // ---------------------------------------------------------------- screen

  resize(columns: number, rows: number): void {
    this.columns = Math.max(30, columns);
    this.rows = Math.max(8, rows);
  }

  /** Rows of the text itself. */
  private get body(): number {
    return this.rows - 4;
  }

  /** The first column shown of a line that is wider than the screen. */
  private shift(width: number): number {
    const w = this.columns;
    if (width === 0 || width + 2 < w) return 0;
    return w > 8 ? width - 6 - ((width - 6) % (w - 8)) : width - 2;
  }

  get cursor(): { row: number; column: number } | null {
    if (this.help) return null;
    if (this.ask) return { row: this.rows - 3, column: Math.min(this.columns - 1, this.ask.label.length + (this.ask.kind === 'text' ? this.ask.value.length : 0)) };
    this.scroll();
    const w = this.width(this.line, this.col);
    return { row: 1 + this.line - this.top, column: w - this.shift(w) };
  }

  private scroll(): void {
    if (this.line < this.top) this.top = this.line;
    if (this.line >= this.top + this.body) this.top = this.line - this.body + 1;
  }

  private row(n: number): string {
    const text = this.buffer[n];
    if (text === undefined) return '';
    let flat = '';
    for (const ch of text) flat += ch === '\t' ? ' '.repeat(TAB - (flat.length % TAB)) : ch < ' ' ? `^${String.fromCharCode(ch.charCodeAt(0) + 64)}` : ch;
    const from = n === this.line ? this.shift(this.width(this.line, this.col)) : 0;
    const more = flat.length - from > this.columns;
    let s = flat.slice(from, from + this.columns);
    if (from > 0) s = `${INV}<${OFF}${s.slice(1)}`;
    if (more) s = `${s.slice(0, -1)}${INV}>${OFF}`;
    return s;
  }

  lines(): string[] {
    const W = this.columns;
    const inv = (s: string) => `${INV}${s.slice(0, W).padEnd(W)}${OFF}`;
    if (this.help) return this.helpText();
    this.scroll();
    const name = this.path ?? 'New Buffer';
    const at = Math.max(16, Math.ceil((W - name.length) / 2) + 2);
    const out = [inv(`${'  GNU nano 7.2'.padEnd(at)}${name}${this.modified ? ' *' : ''}`)];
    for (let i = 0; i < this.body; i++) out.push(this.row(this.top + i));
    if (this.ask) out.push(inv(this.ask.label + (this.ask.kind === 'text' ? this.ask.value : '')));
    else if (this.message) {
      const m = `[ ${this.message} ]`;
      out.push(`${' '.repeat(Math.max(0, Math.floor((W - m.length) / 2)))}${this.wrong ? RED : INV}${m.slice(0, W)}${OFF}`);
    } else out.push('');
    out.push(...this.keyList());
    return out;
  }

  private keyList(): string[] {
    const show = (keys: [string, string][], w: number) => keys.map(([k, t]) => `${INV}${k}${OFF} ${t.padEnd(Math.max(0, w - k.length - 1))}`).join('').trimEnd();
    const a = this.ask;
    if (a?.kind === 'yes') {
      return [show([[' Y', 'Yes'], ...(a.all ? [[' A', 'All'] as [string, string]] : [])], 16), show([[' N', 'No'], ['^C', 'Cancel']], 16)];
    }
    if (a) return [show([a.keys[0]!], 20), show(a.keys.slice(1), 20)];
    const w = Math.max(10, Math.min(16, Math.floor(this.columns / 6)));
    const n = Math.floor(this.columns / w);
    const top: [string, string][] = [['^G', 'Help'], ['^O', 'Write Out'], ['F6', 'Where Is'], ['^K', 'Cut'], ['M-U', 'Undo'], ['^C', 'Location']];
    const low: [string, string][] = [['^X', 'Exit'], ['^R', 'Read File'], ['^\\', 'Replace'], ['^U', 'Paste'], ['M-E', 'Redo'], ['^/', 'Go To Line']];
    return [show(top.slice(0, n), w), show(low.slice(0, n), w)];
  }

  private helpText(): string[] {
    const text = [
      ' nano is a small text editor. What you type goes in where the cursor stands.',
      '', ' The two lines at the bottom name the most useful keys. ^ is the Ctrl key,', ' M- is the Alt key: ^O means Ctrl+O, M-U means Alt+U.', '',
      ' ^O      write the file (then Enter to keep its name)', ' ^X      leave; nano asks if something isn’t written yet', ' ^K  ^U  cut a line, and paste it again', ' M-U M-E undo, and redo',
      ' F6      look for a word (in a real terminal also ^W; here ^W belongs to the browser)', ' ^\\      replace a word', ' ^R      put another file in here', ' ^/      go to a line by its number', ' ^A  ^E  to the beginning, or the end, of the line', ' ^C      where am I?',
      '', ' Any key goes back to your text.',
    ];
    const W = this.columns;
    const out = [`${INV}${'  nano help text'.padEnd(W)}${OFF}`, ...text.map((l) => l.slice(0, W))];
    while (out.length < this.rows) out.push('');
    return out.slice(0, this.rows);
  }
}
