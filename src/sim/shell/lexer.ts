/**
 * Shell lexer: turns shell text into words and operators, one at a time, because what a character means can
 * depend on what the parser has seen. Each word remembers which parts were quoted, and carries its expansions
 * ($NAME, ${…}, $(…), $((…)) and `…`) already taken apart. Follows bash for the subset NeonOS supports;
 * anything else is a clear error, not a guess.
 */
import type { List } from './parser';

export type QuoteKind = 'none' | 'single' | 'double';

/** What stands behind a dollar sign or between backquotes. */
export type Expansion =
  /** $NAME, ${NAME}, ${#NAME} (op "len") and ${NAME op ARG}. */
  | { kind: 'param'; name: string; op?: ParamOp; arg?: WordPart[]; with?: WordPart[] }
  | { kind: 'command'; body: List }
  | { kind: 'arith'; expr: WordPart[]; raw: string }
  /** Something in ${…} that bash wouldn't understand either. */
  | { kind: 'bad' };

export type ParamOp =
  | 'len' | ':-' | '-' | ':=' | '=' | ':?' | '?' | ':+' | '+' | '#' | '##' | '%' | '%%' | '/' | '//' | '/#' | '/%' | ':' | '^' | '^^' | ',' | ',,';

export interface WordPart {
  /** The text; for an expansion, the way it was written. */
  text: string;
  quote: QuoteKind;
  exp?: Expansion;
}

export type Operator =
  | '|' | '|&' | '||' | '&&' | ';' | ';;' | ';&' | ';;&' | '&' | '(' | ')' | 'newline'
  | '>' | '>>' | '>|' | '<' | '<<' | '<<-' | '<<<' | '1>' | '1>>' | '2>' | '2>>' | '&>' | '&>>' | '2>&1' | '>&2' | '1>&2';

export type Token = ({ kind: 'word'; parts: WordPart[] } | { kind: 'op'; op: Operator } | { kind: 'end' }) & { line: number };

export class ShellSyntaxError extends Error {
  constructor(
    message: string,
    /** Line of the text it was found on, from 1. */
    readonly line = 1,
    /** The text simply stops too early: at a prompt, more lines may still complete it. */
    readonly incomplete = false,
    /** bash shows the offending line again after "near unexpected token". */
    readonly showLine = false,
  ) {
    super(message);
    this.name = 'ShellSyntaxError';
  }
}

/** Longer ones first: "&>>" must not be read as "&" and ">>". */
const OPERATORS: Operator[] = [
  '2>&1', '1>&2', '1>>', '2>>', '&>>', '>&2', '<<<', '<<-', ';;&', '|&', '||', '&&', '&>', ';;', ';&', '>>', '>|', '<<', '1>', '2>', '|', ';', '>', '<', '&', '(', ')',
];
const ENDS_WORD = new Set([' ', '\t', '\n', '|', '&', ';', '(', ')', '<', '>']);
const NAME = /[A-Za-z_][A-Za-z0-9_]*/y;

const eofLooking = (c: string, line: number) => new ShellSyntaxError(`unexpected EOF while looking for matching \`${c}'`, line, true);

/** Reads the commands inside $( … ) and says where they end. Set by the parser, which needs the lexer itself. */
type CommandReader = (text: string, start: number, line: number) => { body: List; end: number };
type ScriptReader = (text: string, line: number) => List;
let readCommands: CommandReader;
let readScript: ScriptReader;
export function connectParser(commands: CommandReader, script: ScriptReader): void {
  readCommands = commands;
  readScript = script;
}

export interface PendingDoc {
  end: string;
  /** <<- takes leading tabs away. */
  tabs: boolean;
  /** 'EOF' in quotes: the text is taken as it is. */
  literal: boolean;
  fill(body: WordPart[]): void;
}

export class Lexer {
  i: number;
  line: number;
  /** Where the last token began. */
  at = 0;
  private docs: PendingDoc[] = [];

  constructor(readonly text: string, start = 0, line = 1) {
    this.i = start;
    this.line = line;
  }

  /** A here-document whose text starts on the next line. */
  expectDoc(d: PendingDoc): void {
    this.docs.push(d);
  }

  /** Spaces, comments and continued lines before the next token. */
  private skipBlanks(): void {
    const { text } = this;
    for (;;) {
      const c = text[this.i];
      if (c === ' ' || c === '\t') this.i++;
      else if (c === '\\' && text[this.i + 1] === '\n') {
        this.i += 2;
        this.line++;
      } else if (c === '#') while (this.i < text.length && text[this.i] !== '\n') this.i++;
      else return;
    }
  }

  next(): Token {
    this.skipBlanks();
    const { text } = this;
    const line = this.line;
    this.at = this.i;
    if (this.i >= text.length) {
      this.readDocs();
      return { kind: 'end', line };
    }
    if (text[this.i] === '\n') {
      this.i++;
      this.line++;
      this.readDocs();
      return { kind: 'op', op: 'newline', line };
    }
    const op = OPERATORS.find((o) => text.startsWith(o, this.i));
    if (op) {
      this.i += op.length;
      return { kind: 'op', op, line };
    }
    return { kind: 'word', parts: this.word((c) => ENDS_WORD.has(c)), line };
  }

  /** The pattern after =~: everything up to a space, brackets and bars included. */
  regex(): Token {
    this.skipBlanks();
    const line = this.line;
    let depth = 0;
    const parts = this.word((c) => {
      if (c === '(') depth++;
      if (c === ')' && depth-- === 0) return true;
      return c === ' ' || c === '\t' || c === '\n';
    });
    return parts.length ? { kind: 'word', parts, line } : { kind: 'end', line };
  }

  /** The inside of (( … )), when `((` really closes with `))`; else null and nothing is read. */
  arith(): string | null {
    const end = arithEnd(this.text, this.i);
    if (end === null) return null;
    const inner = this.text.slice(this.i, end);
    this.line += inner.split('\n').length - 1;
    this.i = end + 2;
    return inner;
  }

  /** The line a position is on, for bash's second line of a syntax error. */
  lineText(line: number): string {
    return this.text.split('\n')[line - 1] ?? '';
  }

  private readDocs(): void {
    for (const d of this.docs.splice(0)) {
      const lines: string[] = [];
      for (;;) {
        if (this.i >= this.text.length) throw new ShellSyntaxError(`here-document delimited by end-of-file (wanted \`${d.end}')`, this.line, true);
        const nl = this.text.indexOf('\n', this.i);
        const stop = nl < 0 ? this.text.length : nl;
        let l = this.text.slice(this.i, stop);
        this.i = nl < 0 ? stop : stop + 1;
        if (nl >= 0) this.line++;
        if (d.tabs) l = l.replace(/^\t+/, '');
        if (l === d.end) break;
        lines.push(l);
        if (nl < 0) throw new ShellSyntaxError(`here-document delimited by end-of-file (wanted \`${d.end}')`, this.line, true);
      }
      const body = lines.map((l) => `${l}\n`).join('');
      d.fill(d.literal ? [{ text: body, quote: 'single' }] : quotedParts(body, this.line, false));
    }
  }

  /** The whole text as one word, spaces included (the part after ":-" in ${x:-some words}). */
  all(): WordPart[] {
    return this.word(() => false);
  }

  /** One word, up to a character that ends it. */
  private word(ends: (c: string) => boolean): WordPart[] {
    const { text } = this;
    const parts: WordPart[] = [];
    let buf = '';
    const flush = (quote: QuoteKind) => {
      if (buf.length > 0 || quote !== 'none') parts.push({ text: buf, quote });
      buf = '';
    };
    const plain = () => {
      if (buf.length > 0) flush('none');
    };
    while (this.i < text.length) {
      const c = text[this.i]!;
      if (c === '\\') {
        // backslash: the next character is literal (a trailing backslash is kept; one before a new line joins the lines)
        if (this.i + 1 >= text.length) {
          buf += '\\';
          this.i++;
        } else {
          if (text[this.i + 1] === '\n') this.line++;
          else {
            plain();
            buf = text[this.i + 1]!;
            flush('single');
          }
          this.i += 2;
        }
        continue;
      }
      if (c === "'") {
        const end = text.indexOf("'", this.i + 1);
        if (end < 0) throw eofLooking("'", this.line);
        plain();
        buf = text.slice(this.i + 1, end);
        this.line += buf.split('\n').length - 1;
        flush('single');
        this.i = end + 1;
        continue;
      }
      if (c === '"') {
        plain();
        const start = this.line;
        const end = doubleEnd(text, this.i + 1, this.line);
        if (end === null) throw eofLooking('"', start);
        const inner = quotedParts(text.slice(this.i + 1, end), this.line, true);
        parts.push(...(inner.length ? inner : [{ text: '', quote: 'double' as const }]));
        this.line += text.slice(this.i, end).split('\n').length - 1;
        this.i = end + 1;
        continue;
      }
      if (c === '$' && text[this.i + 1] === "'") {
        // $'…': like single quotes, with \n and \t inside
        let end = this.i + 2;
        while (end < text.length && text[end] !== "'") end += text[end] === '\\' ? 2 : 1;
        if (end >= text.length) throw eofLooking("'", this.line);
        plain();
        buf = ansiC(text.slice(this.i + 2, end));
        flush('single');
        this.i = end + 1;
        continue;
      }
      if (c === '$' || c === '`') {
        const e = readExpansion(text, this.i, this.line);
        if (e) {
          plain();
          const raw = text.slice(this.i, e.end);
          parts.push({ text: raw, quote: 'none', exp: e.exp });
          this.line += raw.split('\n').length - 1;
          this.i = e.end;
          continue;
        }
      }
      if (ends(c)) break;
      buf += c;
      this.i++;
    }
    plain();
    return parts;
  }
}

function ansiC(s: string): string {
  const map: Record<string, string> = { n: '\n', t: '\t', r: '\r', a: '\x07', b: '\b', e: '\x1b', E: '\x1b', f: '\f', v: '\v', '\\': '\\', "'": "'", '"': '"', '?': '?' };
  return s.replace(/\\(?:x([0-9a-fA-F]{1,2})|([0-7]{1,3})|(.))/g, (all, hex: string, oct: string, c: string) =>
    hex ? String.fromCharCode(parseInt(hex, 16)) : oct ? String.fromCharCode(parseInt(oct, 8)) : (map[c] ?? all));
}

/** Where the double-quoted text that starts at `i` ends. */
function doubleEnd(text: string, i: number, line: number): number | null {
  while (i < text.length) {
    const c = text[i]!;
    if (c === '"') return i;
    if (c === '\\') i += 2;
    else if (c === '$' || c === '`') i = readExpansion(text, i, line)?.end ?? i + 1;
    else i++;
  }
  return null;
}

/**
 * The inside of double quotes, or a here-document's text: only $ and ` are special, and a backslash
 * only before those, a backslash or a new line (and, inside quotes, before a quote).
 */
export function quotedParts(text: string, line: number, inQuotes: boolean): WordPart[] {
  const parts: WordPart[] = [];
  let buf = '';
  const flush = () => {
    if (buf) parts.push({ text: buf, quote: 'double' });
    buf = '';
  };
  const escapable = inQuotes ? '$`"\\\n' : '$`\\\n';
  for (let i = 0; i < text.length; ) {
    const c = text[i]!;
    if (c === '\\' && i + 1 < text.length && escapable.includes(text[i + 1]!)) {
      // "\$X" is the text $X: kept apart as if it were in single quotes, so it isn't expanded later
      flush();
      if (text[i + 1] !== '\n') parts.push({ text: text[i + 1]!, quote: 'single' });
      i += 2;
      continue;
    }
    if (c === '$' || c === '`') {
      const e = readExpansion(text, i, line);
      if (e) {
        flush();
        parts.push({ text: text.slice(i, e.end), quote: 'double', exp: e.exp });
        i = e.end;
        continue;
      }
    }
    buf += c;
    i++;
  }
  flush();
  return parts;
}

/** Position of the `))` that ends an arithmetic expression starting at `i`; null if there is none. */
function arithEnd(text: string, i: number): number | null {
  let depth = 0;
  for (; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')') {
      if (depth > 0) depth--;
      else return text[i + 1] === ')' ? i : null;
    }
  }
  return null;
}

/** The expansion that starts at text[i] ($ or `), or null if the character stands for itself. */
function readExpansion(text: string, i: number, line: number): { exp: Expansion; end: number } | null {
  if (text[i] === '`') {
    let j = i + 1;
    let inner = '';
    for (; j < text.length && text[j] !== '`'; j++) {
      if (text[j] === '\\' && '`$\\'.includes(text[j + 1] ?? ' ')) j++;
      inner += text[j];
    }
    if (j >= text.length) throw eofLooking('`', line);
    return { exp: { kind: 'command', body: readScript(inner, line) }, end: j + 1 };
  }
  const n = text[i + 1];
  if (n === undefined) return null;
  if (n === '(') {
    if (text[i + 2] === '(') {
      const end = arithEnd(text, i + 3);
      if (end !== null) {
        const raw = text.slice(i + 3, end);
        return { exp: { kind: 'arith', expr: quotedParts(raw, line, true), raw }, end: end + 2 };
      }
    }
    const { body, end } = readCommands(text, i + 2, line);
    return { exp: { kind: 'command', body }, end };
  }
  if (n === '{') {
    const end = braceEnd(text, i + 2, line);
    return { exp: param(text.slice(i + 2, end), line), end: end + 1 };
  }
  if (/[?$#@*!0-9-]/.test(n)) return { exp: { kind: 'param', name: n }, end: i + 2 };
  NAME.lastIndex = i + 1;
  const m = NAME.exec(text);
  return m ? { exp: { kind: 'param', name: m[0] }, end: i + 1 + m[0].length } : null;
}

function braceEnd(text: string, i: number, line: number): number {
  while (i < text.length) {
    const c = text[i]!;
    if (c === '}') return i;
    if (c === '\\') i += 2;
    else if (c === "'") {
      const e = text.indexOf("'", i + 1);
      i = e < 0 ? text.length : e + 1;
    } else if (c === '"') i = (doubleEnd(text, i + 1, line) ?? text.length) + 1;
    else if (c === '$' || c === '`') i = readExpansion(text, i, line)?.end ?? i + 1;
    else i++;
  }
  throw eofLooking('}', line);
}

/** What ${…} asks for. */
function param(inner: string, line: number): Expansion {
  const len = /^#([A-Za-z_]\w*|[@*0-9])$/.exec(inner);
  if (len) return { kind: 'param', name: len[1]!, op: 'len' };
  const m = /^([A-Za-z_]\w*|\d+|[?$#@*!-])([^]*)$/.exec(inner);
  if (!m) return { kind: 'bad' };
  const [, name, rest] = m as unknown as [string, string, string];
  if (!rest) return { kind: 'param', name };
  const op = /^(:[-=?+]|[-=?+]|##?|%%?|\/[/#%]?|\^\^?|,,?|:)/.exec(rest)?.[1] as ParamOp | undefined;
  if (!op) return { kind: 'bad' };
  const parts = (s: string) => new Lexer(s, 0, line).all();
  const arg = rest.slice(op.length);
  if (op[0] === '/') {
    const cut = slash(arg);
    return { kind: 'param', name, op, arg: parts(arg.slice(0, cut)), with: parts(arg.slice(cut + 1)) };
  }
  return { kind: 'param', name, op, arg: op === ':' ? quotedParts(arg, line, true) : parts(arg) };
}

/** Where the pattern of ${x/PATTERN/TEXT} ends. */
function slash(s: string): number {
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\') i++;
    else if (s[i] === '/') return i;
  }
  return s.length;
}

/** All tokens of a text (used where only the words matter). */
export function lex(text: string): Token[] {
  const lx = new Lexer(text);
  const out: Token[] = [];
  for (let t = lx.next(); t.kind !== 'end'; t = lx.next()) out.push(t);
  return out;
}

/** A word's text with quoting removed, expansions as they were written. */
export function wordText(parts: WordPart[]): string {
  return parts.map((p) => p.text).join('');
}
