/**
 * Shell parser: words and operators → a syntax tree.
 *
 *   list      := and_or ( ( ';' | '&' | newline ) and_or )*
 *   and_or    := pipeline ( ( '&&' | '||' ) pipeline )*
 *   pipeline  := [ '!' ] command ( ( '|' | '|&' ) command )*
 *   command   := simple | compound redirect* | function
 *   compound  := if | for | while | until | case | { list } | ( list ) | [[ … ]] | (( … ))
 *
 * A script is read the way bash reads it: one line of commands at a time, so what comes before a
 * mistake still runs. Syntax errors use bash's wording.
 */
import { connectParser, Lexer, ShellSyntaxError, wordText, type Operator, type Token, type WordPart } from './lexer';

export type Word = WordPart[];

export interface Redirect {
  op: '>' | '>>' | '<' | '2>' | '2>>' | '2>&1' | '>&2' | '<<' | '<<<';
  /** Missing only for 2>&1 and >&2. For "<<" it is the text itself. */
  target?: Word;
}

export interface SimpleCommand {
  kind: 'simple';
  words: Word[];
  redirects: Redirect[];
  line: number;
}

/** A test inside [[ … ]]. */
export type Cond =
  | { op: 'word'; word: Word }
  | { op: 'unary'; name: string; word: Word }
  | { op: 'binary'; name: string; left: Word; right: Word }
  | { op: 'and' | 'or'; left: Cond; right: Cond }
  | { op: 'not'; of: Cond };

export interface CaseItem {
  patterns: Word[];
  body: List;
  /** ;; stops, ;& runs the next one too, ;;& goes on testing. */
  end: ';;' | ';&' | ';;&';
}

export type Compound = { redirects: Redirect[]; line: number } & (
  | { kind: 'if'; branches: { test: List; body: List }[]; otherwise: List | null }
  /** words null: "for x; do" goes through the script's own arguments. */
  | { kind: 'for'; name: string; words: Word[] | null; body: List }
  | { kind: 'count'; first: Word; test: Word; step: Word; raw: [string, string, string]; body: List }
  | { kind: 'while'; until: boolean; test: List; body: List }
  | { kind: 'case'; word: Word; items: CaseItem[] }
  | { kind: 'group'; body: List }
  | { kind: 'subshell'; body: List }
  | { kind: 'cond'; test: Cond; raw: string }
  | { kind: 'arith'; expr: Word; raw: string }
  | { kind: 'function'; name: string; body: Command }
);

export type Command = SimpleCommand | Compound;

export interface Pipeline {
  commands: Command[];
  /** "! cmd" turns success into failure and back. */
  not: boolean;
}

export interface AndOr {
  first: Pipeline;
  rest: { op: '&&' | '||'; pipeline: Pipeline }[];
  /** Ended with &: runs in the background. `text`: how it was typed, for jobs. */
  background?: string;
}

export type List = AndOr[];

/** Every way to write a redirection → what it does, in order. "&> f" is "> f 2>&1". */
const REDIRECTS: Partial<Record<Operator, Redirect['op'][]>> = {
  '>': ['>'], '1>': ['>'], '>|': ['>'], '>>': ['>>'], '1>>': ['>>'], '<': ['<'], '2>': ['2>'], '2>>': ['2>>'],
  '&>': ['>', '2>&1'], '&>>': ['>>', '2>&1'], '2>&1': ['2>&1'], '>&2': ['>&2'], '1>&2': ['>&2'], '<<': ['<<'], '<<-': ['<<'], '<<<': ['<<<'],
};

/** Words that open, continue or close a construct when a command could start there. */
const CLOSERS = new Set(['then', 'elif', 'else', 'fi', 'do', 'done', 'esac', '}']);
const UNARY = /^-[efdrwxszhLOGNbcgkpStuv]$/;
const BINARY = new Set(['=', '==', '!=', '=~', '<', '>', '-eq', '-ne', '-lt', '-le', '-gt', '-ge', '-nt', '-ot', '-ef']);

export class Parser {
  private readonly lx: Lexer;
  private tok: Token | null = null;

  constructor(readonly text: string, start = 0, line = 1) {
    this.lx = new Lexer(text, start, line);
  }

  // ---------------------------------------------------------------- tokens

  private peek(): Token {
    return (this.tok ??= this.lx.next());
  }

  private take(): Token {
    const t = this.peek();
    this.tok = null;
    return t;
  }

  private isOp(...ops: Operator[]): boolean {
    const t = this.peek();
    return t.kind === 'op' && ops.includes(t.op);
  }

  /** The next word if nothing in it is quoted or expanded: only such words can be keywords. */
  private keyword(): string | null {
    const t = this.peek();
    return t.kind === 'word' && t.parts.length === 1 && t.parts[0]!.quote === 'none' && !t.parts[0]!.exp ? t.parts[0]!.text : null;
  }

  private fail(t = this.peek()): never {
    if (t.kind === 'end') throw new ShellSyntaxError('syntax error: unexpected end of file', this.text.split('\n').length, true);
    const what = t.kind === 'word' ? wordText(t.parts) : t.op;
    throw new ShellSyntaxError(`syntax error near unexpected token \`${what}'`, t.line, false, true);
  }

  private expect(word: string): void {
    if (this.keyword() !== word) this.fail();
    this.take();
  }

  private newlines(): void {
    while (this.isOp('newline')) this.take();
  }

  // ---------------------------------------------------------------- lists

  /** The next line of commands; null at the end of the text. */
  line(): List | null {
    this.newlines();
    if (this.peek().kind === 'end') return null;
    const list: List = [];
    for (;;) {
      this.item(list);
      const t = this.peek();
      if (t.kind === 'end') return list;
      if (this.isOp('newline')) {
        this.take();
        return list;
      }
      // after ";" or "&" the same line may go on
      if (this.ended) continue;
      this.fail();
    }
  }

  /** The last command was closed with ; or &. */
  private ended = false;

  private item(list: List): void {
    this.peek();
    const from = this.lx.at;
    const a = this.andOr();
    this.ended = false;
    if (this.isOp('&')) {
      a.background = this.text.slice(from, this.lx.at).trim();
      this.take();
      this.ended = true;
    } else if (this.isOp(';')) {
      this.take();
      this.ended = true;
    }
    list.push(a);
  }

  /** Commands up to a word or operator that `stop` recognises; at least one is needed. */
  private list(stop: () => boolean): List {
    const out: List = [];
    this.newlines();
    while (!stop()) {
      this.item(out);
      if (this.isOp('newline')) this.newlines();
      else if (!this.ended && !stop()) this.fail();
    }
    if (!out.length) this.fail();
    return out;
  }

  private until(...words: string[]): List {
    return this.list(() => words.includes(this.keyword() ?? ''));
  }

  private andOr(): AndOr {
    const a: AndOr = { first: this.pipeline(), rest: [] };
    while (this.isOp('&&', '||')) {
      const op = (this.take() as { op: '&&' | '||' }).op;
      this.newlines();
      a.rest.push({ op, pipeline: this.pipeline() });
    }
    return a;
  }

  private pipeline(): Pipeline {
    let not = false;
    while (this.keyword() === '!') {
      this.take();
      not = !not;
    }
    const p: Pipeline = { commands: [this.command()], not };
    while (this.isOp('|', '|&')) {
      // "a |& b" also sends a's errors into the pipe, like "a 2>&1 | b"
      if ((this.take() as { op: Operator }).op === '|&') p.commands.at(-1)!.redirects.push({ op: '2>&1' });
      this.newlines();
      p.commands.push(this.command());
    }
    return p;
  }

  // ---------------------------------------------------------------- commands

  private command(): Command {
    const { line } = this.peek();
    const c = this.compound(line);
    if (!c) return this.simple(line);
    if (c.kind !== 'function') while (this.redirect(c.redirects));
    return c;
  }

  private redirect(into: Redirect[]): boolean {
    const t = this.peek();
    const ops = t.kind === 'op' ? REDIRECTS[t.op] : undefined;
    if (!ops) return false;
    this.take();
    for (const op of ops) {
      if (op === '2>&1' || op === '>&2') {
        into.push({ op });
        continue;
      }
      const target = this.peek();
      if (target.kind === 'end') throw new ShellSyntaxError("syntax error near unexpected token `newline'", target.line, false, true);
      if (target.kind !== 'word') this.fail();
      const r: Redirect = { op, target: target.parts };
      if (op === '<<') {
        // its text begins on the next line; the lexer fills it in when it gets there
        r.target = [];
        this.lx.expectDoc({
          end: wordText(target.parts), tabs: (t as { op: Operator }).op === '<<-', literal: target.parts.some((p) => p.quote !== 'none'),
          fill: (body) => (r.target = body),
        });
      }
      this.take();
      into.push(r);
    }
    return true;
  }

  private simple(line: number): Command {
    const cmd: SimpleCommand = { kind: 'simple', words: [], redirects: [], line };
    for (;;) {
      const t = this.peek();
      if (t.kind === 'word') {
        cmd.words.push(t.parts);
        this.take();
      } else if (cmd.words.length === 1 && !cmd.redirects.length && this.isOp('(')) {
        // name() { …; }
        this.take();
        if (!this.isOp(')')) this.fail();
        this.take();
        return this.functionBody(wordText(cmd.words[0]!), line);
      } else if (!this.redirect(cmd.redirects)) break;
    }
    if (!cmd.words.length && !cmd.redirects.length) this.fail();
    return cmd;
  }

  private functionBody(name: string, line: number): Command {
    this.newlines();
    const body = this.compound(this.peek().line);
    if (!body || body.kind === 'function') this.fail();
    while (this.redirect(body.redirects));
    return { kind: 'function', name, body, redirects: [], line };
  }

  private compound(line: number): Compound | null {
    const base = { redirects: [] as Redirect[], line };
    if (this.isOp('(')) {
      this.take();
      // "((" right after each other: arithmetic
      if (this.text[this.lx.i] === '(') {
        this.lx.i++;
        const raw = this.lx.arith();
        if (raw !== null) return { kind: 'arith', raw, expr: arithWord(raw, line), ...base };
        this.lx.i--;
      }
      const body = this.list(() => this.isOp(')'));
      this.take();
      return { kind: 'subshell', body, ...base };
    }
    const k = this.keyword();
    if (k === null) return null;
    if (CLOSERS.has(k)) this.fail();
    switch (k) {
      case '{': {
        this.take();
        const body = this.until('}');
        this.take();
        return { kind: 'group', body, ...base };
      }
      case 'if': {
        const branches: { test: List; body: List }[] = [];
        let otherwise: List | null = null;
        do {
          this.take();
          const test = this.until('then');
          this.take();
          branches.push({ test, body: this.until('elif', 'else', 'fi') });
        } while (this.keyword() === 'elif');
        if (this.keyword() === 'else') {
          this.take();
          otherwise = this.until('fi');
        }
        this.take();
        return { kind: 'if', branches, otherwise, ...base };
      }
      case 'while':
      case 'until': {
        this.take();
        const test = this.until('do');
        return { kind: 'while', until: k === 'until', test, body: this.loopBody(), ...base };
      }
      case 'for':
        this.take();
        return this.forLoop(base);
      case 'case':
        this.take();
        return this.caseOf(base);
      case 'function': {
        this.take();
        const t = this.take();
        if (t.kind !== 'word') this.fail(t);
        if (this.isOp('(')) {
          this.take();
          if (!this.isOp(')')) this.fail();
          this.take();
        }
        return this.functionBody(wordText(t.parts), line) as Compound;
      }
      case '[[': {
        const from = this.lx.i;
        this.take();
        const test = this.condOr();
        this.peek();
        const raw = this.text.slice(from, this.lx.at).trim();
        this.expect(']]');
        return { kind: 'cond', test, raw, ...base };
      }
      default:
        return null;
    }
  }

  private loopBody(): List {
    this.newlines();
    this.expect('do');
    const body = this.until('done');
    this.take();
    return body;
  }

  private forLoop(base: { redirects: Redirect[]; line: number }): Compound {
    if (this.isOp('(')) {
      const t = this.take();
      if (this.text[this.lx.i] !== '(') this.fail(t);
      this.lx.i++;
      const inner = this.lx.arith();
      const parts = inner?.split(';');
      if (!parts || parts.length !== 3) this.fail(t);
      if (this.isOp(';')) this.take();
      const raw = parts.map((p) => p.trim()) as [string, string, string];
      const [first, test, step] = raw.map((p) => arithWord(p, base.line)) as [Word, Word, Word];
      return { kind: 'count', first, test, step, raw, body: this.loopBody(), ...base };
    }
    const t = this.take();
    if (t.kind !== 'word') this.fail(t);
    const name = wordText(t.parts);
    this.newlines();
    let words: Word[] | null = null;
    if (this.keyword() === 'in') {
      this.take();
      words = [];
      for (let w = this.peek(); w.kind === 'word'; w = this.peek()) {
        words.push(w.parts);
        this.take();
      }
      if (!this.isOp(';', 'newline')) this.fail();
      this.take();
    } else if (this.isOp(';')) this.take();
    return { kind: 'for', name, words, body: this.loopBody(), ...base };
  }

  private caseOf(base: { redirects: Redirect[]; line: number }): Compound {
    const t = this.take();
    if (t.kind !== 'word') this.fail(t);
    this.newlines();
    this.expect('in');
    this.newlines();
    const items: CaseItem[] = [];
    while (this.keyword() !== 'esac') {
      if (this.isOp('(')) this.take();
      const patterns: Word[] = [];
      for (;;) {
        const p = this.take();
        if (p.kind !== 'word') this.fail(p);
        patterns.push(p.parts);
        if (!this.isOp('|')) break;
        this.take();
      }
      if (!this.isOp(')')) this.fail();
      this.take();
      this.newlines();
      const stop = () => this.isOp(';;', ';&', ';;&') || this.keyword() === 'esac';
      const body = stop() ? [] : this.list(stop);
      let end: CaseItem['end'] = ';;';
      if (this.keyword() !== 'esac') end = (this.take() as { op: CaseItem['end'] }).op;
      this.newlines();
      items.push({ patterns, body, end });
    }
    this.take();
    return { kind: 'case', word: t.parts, items, ...base };
  }

  // ---------------------------------------------------------------- [[ … ]]

  private condOr(): Cond {
    let left = this.condAnd();
    while (this.isOp('||')) {
      this.take();
      this.newlines();
      left = { op: 'or', left, right: this.condAnd() };
    }
    return left;
  }

  private condAnd(): Cond {
    let left = this.condOne();
    while (this.isOp('&&')) {
      this.take();
      this.newlines();
      left = { op: 'and', left, right: this.condOne() };
    }
    return left;
  }

  private condOne(): Cond {
    if (this.keyword() === '!') {
      this.take();
      return { op: 'not', of: this.condOne() };
    }
    if (this.isOp('(')) {
      this.take();
      const c = this.condOr();
      if (!this.isOp(')')) this.fail();
      this.take();
      return c;
    }
    const k = this.keyword();
    const t = this.take();
    if (t.kind !== 'word' || k === ']]') throw this.condError(t);
    if (k !== null && UNARY.test(k) && this.peek().kind === 'word' && this.keyword() !== ']]') {
      const w = this.take() as { parts: Word };
      return { op: 'unary', name: k, word: w.parts };
    }
    const next = this.peek();
    const name = next.kind === 'op' && (next.op === '<' || next.op === '>') ? next.op : this.keyword();
    if (name === null || !BINARY.has(name)) return { op: 'word', word: t.parts };
    this.take();
    const right = name === '=~' ? this.lx.regex() : this.take();
    if (right.kind !== 'word') throw this.condError(right);
    return { op: 'binary', name, left: t.parts, right: right.parts };
  }

  private condError(t: Token): ShellSyntaxError {
    if (t.kind === 'end') return new ShellSyntaxError('syntax error: unexpected end of file', this.text.split('\n').length, true);
    return new ShellSyntaxError('syntax error in conditional expression', t.line, false, true);
  }

  // ---------------------------------------------------------------- $( … )

  /** Commands up to the ")" that closes a $( … ); returns them and the position after it. */
  untilParen(): { body: List; end: number } {
    const body: List = [];
    this.newlines();
    try {
      while (!this.isOp(')')) {
        this.item(body);
        if (this.isOp('newline')) this.newlines();
        else if (!this.ended && !this.isOp(')')) this.fail();
      }
    } catch (e) {
      if (e instanceof ShellSyntaxError && e.incomplete && /end of file/.test(e.message)) throw new ShellSyntaxError("unexpected EOF while looking for matching `)'", e.line, true);
      throw e;
    }
    return { body, end: this.lx.i };
  }
}

/** Arithmetic text with its $-expansions taken apart: like the inside of double quotes. */
function arithWord(raw: string, line: number): Word {
  return new Lexer(`"${raw.replace(/"/g, '')}"`, 0, line).all();
}

connectParser(
  (text, start, line) => new Parser(text, start, line).untilParen(),
  (text, line) => parseAll(text, line),
);

/** The whole text at once; throws if any of it is wrong. */
export function parseAll(text: string, line = 1): List {
  const p = new Parser(text, 0, line);
  const out: List = [];
  for (let l = p.line(); l; l = p.line()) out.push(...l);
  return out;
}

/** One command line, as typed at a prompt. */
export const parse = (line: string): List => parseAll(line);
