/**
 * Word expansion, in bash's order: tilde → $variables, $(commands) and $((arithmetic)) → field splitting → wildcards.
 * Quoting decides what expands: single quotes stop everything, double quotes keep a result in one
 * piece, unquoted text gets all of it.
 */
import type { Session } from '../machine';
import { Vfs } from '../vfs';
import { arith, ArithError, type Vars } from './arith';
import type { Expansion, WordPart } from './lexer';
import type { List } from './parser';
import type { Run } from './wait';

/** What expansion needs from the shell that runs it. */
export interface Expander {
  sh: Session;
  /** Runs commands and returns what they print, without the line ends at its end. */
  capture(body: List): Run<string>;
  /** Reports an error and gives up the line (a script ends). */
  fail(message: string, code?: number): never;
}

export interface Field {
  text: string;
  /** true where the character may act as a wildcard (came from unquoted text). */
  active: boolean[];
  quoted: boolean;
}

/** A stretch of an expanded word. */
interface Piece {
  text: string;
  quoted: boolean;
  /** An unquoted result: it is split into fields at spaces. */
  split: boolean;
  /** "$@": what follows is a new field. */
  next?: boolean;
}

// -------------------------------------------------------------------- variables

/** Numbers for $RANDOM: the same story every time, but not the same number twice in a row. */
let seed = 20891102;

export function lookup(sh: Session, name: string): string | undefined {
  switch (name) {
    case '?': return String(sh.lastExit);
    case '$': return String(sh.pid);
    case '!': return sh.lastJob === null ? undefined : String(sh.lastJob);
    case '-': return `${sh.args ? '' : 'i'}${[...sh.opts].filter((o) => o.length === 1).join('')}`;
    case '0': return sh.args?.[0] ?? 'bash';
    case '#': return String(Math.max(0, (sh.args?.length ?? 0) - 1));
    case '@':
    case '*': return sh.args && sh.args.length > 1 ? sh.args.slice(1).join(' ') : undefined;
    case 'PWD': return sh.cwd;
    case 'RANDOM':
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return String(Math.floor(seed / 65536) % 32768);
    default:
      return /^\d+$/.test(name) ? sh.args?.[Number(name)] : sh.env.get(name);
  }
}

export const varsOf = (sh: Session): Vars => ({ get: (n) => lookup(sh, n), set: (n, v) => void sh.env.set(n, v) });

// -------------------------------------------------------------------- expansions

function* param(e: Extract<Expansion, { kind: 'param' }>, x: Expander, inQuotes: boolean): Run<Piece[]> {
  const { sh } = x;
  const { name, op } = e;
  const one = (text: string): Piece[] => [{ text, quoted: inQuotes, split: !inQuotes }];
  const all = name === '@' || name === '*';
  if (op === 'len') return one(String(all ? Math.max(0, (sh.args?.length ?? 0) - 1) : [...(lookup(sh, name) ?? '')].length));
  const value = lookup(sh, name);
  if (op && /^:?[-=?+]$/.test(op)) {
    const empty = value === undefined || (op[0] === ':' && value === '');
    if (op.endsWith('+') ? empty : !empty) return one(op.endsWith('+') ? '' : value!);
    if (op.endsWith('?')) x.fail(`${name}: ${(yield* text(e.arg!, x)) || 'parameter null or not set'}`, 127);
    if (op.endsWith('=')) {
      const v = yield* text(e.arg!, x);
      sh.env.set(name, v);
      return one(v);
    }
    const parts: Piece[] = [];
    for (const [i, p] of e.arg!.entries()) parts.push(...(yield* pieces(p, x, i === 0)).map((q) => (inQuotes ? { ...q, quoted: true, split: false } : q.quoted ? q : { ...q, split: true })));
    return parts.length ? parts : one('');
  }
  if (value === undefined && sh.opts.has('u') && !all) x.fail(`${name}: unbound variable`);
  if (all && !op) {
    const args = sh.args?.slice(1) ?? [];
    if (inQuotes && name === '*') return one(args.join((sh.env.get('IFS') ?? ' ')[0] ?? ''));
    return args.map((a, i) => ({ text: a, quoted: inQuotes, split: !inQuotes, next: i < args.length - 1 }));
  }
  const v = value ?? '';
  if (!op) return one(v);
  if (op === '^' || op === '^^') return one(op === '^' ? v.slice(0, 1).toUpperCase() + v.slice(1) : v.toUpperCase());
  if (op === ',' || op === ',,') return one(op === ',' ? v.slice(0, 1).toLowerCase() + v.slice(1) : v.toLowerCase());
  if (op === ':') {
    const [from, len] = (yield* text(e.arg!, x)).split(':');
    const num = (s: string) => calc(s, x);
    let start = num(from!);
    if (start < 0) start = Math.max(0, v.length + start);
    if (len === undefined) return one(v.slice(start));
    const n = num(len);
    return one(n < 0 ? v.slice(start, v.length + n) : v.slice(start, start + n));
  }
  const pat = yield* field(e.arg!, x);
  if (op === '#' || op === '##') {
    for (let k = 0; k <= v.length; k++) {
      const n = op === '#' ? k : v.length - k;
      if (matches(pat, v.slice(0, n))) return one(v.slice(n));
    }
    return one(v);
  }
  if (op === '%' || op === '%%') {
    for (let k = 0; k <= v.length; k++) {
      const n = op === '%' ? v.length - k : k;
      if (matches(pat, v.slice(n))) return one(v.slice(0, n));
    }
    return one(v);
  }
  if (!pat.text) return one(v);
  const to = yield* text(e.with!, x);
  const re = globSource(pat.text, pat.active, '[^]');
  const anchored = op === '/#' ? `^(?:${re})` : op === '/%' ? `(?:${re})$` : re;
  return one(v.replace(new RegExp(anchored, op === '//' ? 'g' : ''), () => to));
}

/** Arithmetic with bash's errors. */
export function calc(expr: string, x: Expander, label = ''): number {
  try {
    return arith(expr, varsOf(x.sh));
  } catch (e) {
    if (e instanceof ArithError) x.fail(`${label}${e.message}`);
    throw e;
  }
}

/** One part of a word, expanded. */
function* pieces(part: WordPart, x: Expander, first: boolean): Run<Piece[]> {
  const e = part.exp;
  if (!e) {
    // tilde: "~" or "~/..." at the very start of an unquoted word
    if (first && part.quote === 'none' && (part.text === '~' || part.text.startsWith('~/'))) {
      return [{ text: x.sh.home, quoted: true, split: false }, { text: part.text.slice(1), quoted: false, split: false }];
    }
    return [{ text: part.text, quoted: part.quote !== 'none', split: false }];
  }
  const inQuotes = part.quote === 'double';
  switch (e.kind) {
    case 'param':
      return yield* param(e, x, inQuotes);
    case 'command':
      return [{ text: yield* x.capture(e.body), quoted: inQuotes, split: !inQuotes }];
    case 'arith':
      return [{ text: String(calc(yield* text(e.expr, x), x)), quoted: inQuotes, split: !inQuotes }];
    default:
      return x.fail(`${part.text}: bad substitution`);
  }
}

/** A word as one piece: no splitting, no file names. For assignments, case, [[ ]] and here-documents. */
export function* field(parts: WordPart[], x: Expander): Run<Field> {
  const f: Field = { text: '', active: [], quoted: false };
  for (const [i, part] of parts.entries()) {
    for (const p of yield* pieces(part, x, i === 0)) {
      f.text += p.text;
      for (let k = 0; k < p.text.length; k++) f.active.push(!p.quoted);
      if (p.next) {
        f.text += ' ';
        f.active.push(false);
      }
      f.quoted ||= p.quoted;
    }
  }
  return f;
}

export function* text(parts: WordPart[], x: Expander): Run<string> {
  return (yield* field(parts, x)).text;
}

/** Expand one word into zero or more argument strings. */
export function* expandWord(parts: WordPart[], x: Expander): Run<string[]> {
  const { sh } = x;
  const fields: Field[] = [];
  let cur: Field | null = null;
  const start = () => (cur ??= { text: '', active: [], quoted: false });
  const push = (s: string, active: boolean) => {
    const f = start();
    f.text += s;
    for (let k = 0; k < s.length; k++) f.active.push(active);
  };
  const cut = () => {
    if (cur) fields.push(cur);
    cur = null;
  };
  for (const [i, part] of parts.entries()) {
    const list = yield* pieces(part, x, i === 0);
    // "$@" with no arguments makes no field at all
    const nothing = part.exp?.kind === 'param' && part.exp.name === '@' && !list.length;
    if (part.quote !== 'none' && !nothing) start().quoted = true;
    for (const p of list) {
      if (p.quoted) start().quoted = true;
      if (!p.split) push(p.text, !p.quoted);
      else {
        for (const bit of splitFields(p.text, sh.env.get('IFS'))) {
          if (bit.cut) cut();
          if (bit.text !== null) push(bit.text, true);
        }
      }
      if (p.next) cut();
    }
  }
  cut();

  const out: string[] = [];
  for (const f of fields) {
    if (f.text === '' && !f.quoted) continue; // unquoted empty expansion disappears, as in bash
    if (hasWildcard(f)) {
      const found = glob(f, sh);
      if (found.length) {
        out.push(...found);
        continue;
      }
    }
    out.push(f.text);
  }
  return out;
}

/** Splits a result at IFS (spaces, tabs and new lines unless the script says otherwise). */
function splitFields(s: string, ifs = ' \t\n'): { text: string | null; cut: boolean }[] {
  const out: { text: string | null; cut: boolean }[] = [];
  let buf = '';
  let cut = false;
  const isBlank = (c: string) => /\s/.test(c);
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (!ifs.includes(c)) {
      buf += c;
      continue;
    }
    const hard = !isBlank(c);
    if (buf || hard) out.push({ text: buf || (hard ? '' : null), cut });
    buf = '';
    cut = true;
    // spaces around another separator belong to it
    while (i + 1 < s.length && ifs.includes(s[i + 1]!) && isBlank(s[i + 1]!)) i++;
  }
  if (buf) out.push({ text: buf, cut });
  else if (cut) out.push({ text: null, cut: true });
  return out;
}

// -------------------------------------------------------------------- wildcards

function hasWildcard(f: Field): boolean {
  for (let i = 0; i < f.text.length; i++) if (f.active[i] && '*?['.includes(f.text[i]!)) return true;
  return false;
}

const CLASSES: Record<string, string> = {
  digit: '0-9', alpha: 'A-Za-z', alnum: 'A-Za-z0-9', upper: 'A-Z', lower: 'a-z', space: '\\s', blank: ' \\t', punct: '!-\\/:-@\\[-`{-~', xdigit: '0-9A-Fa-f',
};

/** A pattern as regular-expression source. `any`: what * and ? stand for. */
function globSource(s: string, active: boolean[], any: string): string {
  let re = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (active[i] && c === '*') re += `${any}*`;
    else if (active[i] && c === '?') re += any;
    else if (active[i] && c === '[') {
      let close = s.indexOf(']', i + (/[!^]/.test(s[i + 1] ?? '') ? 3 : 2));
      while (close > 0 && /\[:\w+:$/.test(s.slice(i + 1, close))) close = s.indexOf(']', close + 1);
      if (close > 0) {
        let body = s.slice(i + 1, close);
        const neg = body[0] === '!' || body[0] === '^';
        if (neg) body = body.slice(1);
        body = body.replace(/\[:(\w+):\]|[\\\][]/g, (m, cls: string) => (cls ? (CLASSES[cls] ?? '') : `\\${m}`));
        re += `[${neg ? '^' : ''}${body}]`;
        i = close;
      } else re += '\\[';
    } else re += c.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  }
  return re;
}

/** Does a text match a pattern from start to end (case, [[ == ]], ${x#…})? */
export function matches(pattern: Field, s: string): boolean {
  return new RegExp(`^(?:${globSource(pattern.text, pattern.active, '[^]')})$`).test(s);
}

/** Turn one path component of a field into a RegExp (null if it has no active wildcard). */
function componentRegex(s: string, active: boolean[]): RegExp | null {
  if (!hasWildcard({ text: s, active, quoted: false })) return null;
  const re = globSource(s, active, '[^/]');
  if (!/[*?]|\[(?!\\)/.test([...s].filter((_, i) => active[i]).join(''))) return null;
  // names starting with "." only match a pattern that starts with a literal "."
  return new RegExp(`^${s.startsWith('.') ? '' : '(?!\\.)'}${re}$`);
}

/** C-locale sort (byte order), matching LANG=C.UTF-8. */
export function cSort(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** File names for a pattern that isn't part of a command line. */
export function globText(pattern: string, sh: Session): string[] {
  return glob({ text: pattern, active: [...pattern].map(() => true), quoted: false }, sh);
}

function glob(f: Field, sh: Session): string[] {
  const abs = f.text.startsWith('/');
  // split text and mask into components at "/"
  const comps: { text: string; active: boolean[] }[] = [];
  let t = '';
  let m: boolean[] = [];
  for (let i = 0; i < f.text.length; i++) {
    if (f.text[i] === '/') {
      if (t) comps.push({ text: t, active: m });
      t = '';
      m = [];
    } else {
      t += f.text[i];
      m.push(f.active[i]!);
    }
  }
  if (t) comps.push({ text: t, active: m });
  const trailingSlash = f.text.endsWith('/');

  // candidates: [display path, absolute path]
  let cands: [string, string][] = [[abs ? '/' : '', abs ? '/' : sh.cwd]];
  for (const comp of comps) {
    const re = componentRegex(comp.text, comp.active);
    const next: [string, string][] = [];
    for (const [disp, real] of cands) {
      const join = (base: string, name: string) => (base === '' ? name : base.endsWith('/') ? base + name : `${base}/${name}`);
      if (!re) {
        next.push([join(disp, comp.text), Vfs.abs(real, comp.text)]);
        continue;
      }
      let names: string[];
      try {
        names = sh.machine.vfs.readdir(real, sh.cred);
      } catch {
        continue;
      }
      for (const name of names.filter((n) => re.test(n)).sort(cSort)) next.push([join(disp, name), Vfs.abs(real, name)]);
    }
    cands = next;
  }
  return cands
    .filter(([, real]) => sh.machine.vfs.exists(real, sh.cred) && (!trailingSlash || sh.machine.vfs.isDir(real, sh.cred)))
    .map(([disp]) => (trailingSlash ? `${disp}/` : disp));
}
