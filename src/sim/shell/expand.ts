/**
 * Word expansion, in bash's order: tilde → $variables → field splitting → wildcards.
 * Quoting decides what expands: single quotes stop everything, double quotes allow
 * $variables only, unquoted text gets all of it.
 */
import type { Session } from '../machine';
import { Vfs } from '../vfs';
import type { WordPart } from './lexer';

interface Field {
  text: string;
  /** true where the character may act as a wildcard (came from unquoted text). */
  active: boolean[];
  quoted: boolean;
}

const NAME = /^[A-Za-z_][A-Za-z0-9_]*/;

function lookup(sh: Session, name: string): string {
  if (name === '?') return String(sh.lastExit);
  if (name === '$') return '4242';
  if (name === '0') return sh.args?.[0] ?? 'bash';
  if (name === '#') return String(Math.max(0, (sh.args?.length ?? 0) - 1));
  if (name === '@' || name === '*') return sh.args?.slice(1).join(' ') ?? '';
  if (/^[1-9]$/.test(name)) return sh.args?.[Number(name)] ?? '';
  if (name === 'PWD') return sh.cwd;
  return sh.env.get(name) ?? '';
}

/** Expand $NAME, ${NAME}, $?, $$, $0, and a script's $1 … $9, $# and $@ inside text. Returns pieces: literal text or expansion results. */
function params(text: string, sh: Session): { text: string; expanded: boolean }[] {
  const out: { text: string; expanded: boolean }[] = [];
  let lit = '';
  let i = 0;
  while (i < text.length) {
    if (text[i] === '$' && i + 1 < text.length) {
      const rest = text.slice(i + 1);
      let name: string | null = null;
      let len = 0;
      if (rest[0] === '{') {
        const close = rest.indexOf('}');
        const inner = close > 0 ? rest.slice(1, close) : '';
        if (close > 0 && (NAME.test(inner) && NAME.exec(inner)![0] === inner || /^[?$#@*0-9]$/.test(inner))) {
          name = inner;
          len = close + 2;
        }
      } else if (/[?$#@*0-9]/.test(rest[0]!)) {
        name = rest[0]!;
        len = 2;
      } else {
        const m = NAME.exec(rest);
        if (m) {
          name = m[0];
          len = m[0].length + 1;
        }
      }
      if (name !== null) {
        if (lit) out.push({ text: lit, expanded: false });
        lit = '';
        out.push({ text: lookup(sh, name), expanded: true });
        i += len;
        continue;
      }
    }
    lit += text[i];
    i++;
  }
  if (lit) out.push({ text: lit, expanded: false });
  return out;
}

/** Expand one word into zero or more argument strings. */
export function expandWord(parts: WordPart[], sh: Session, opts: { glob?: boolean } = {}): string[] {
  const fields: Field[] = [];
  let cur: Field | null = null;
  const start = () => (cur ??= { text: '', active: [], quoted: false });
  const push = (text: string, active: boolean) => {
    const f = start();
    f.text += text;
    for (let k = 0; k < text.length; k++) f.active.push(active);
  };

  parts.forEach((part, idx) => {
    let text = part.text;
    // tilde: "~" or "~/..." at the very start of an unquoted word
    if (idx === 0 && part.quote === 'none' && (text === '~' || text.startsWith('~/'))) {
      push(sh.home, false);
      text = text.slice(1);
    }
    if (part.quote === 'single') {
      start().quoted = true;
      push(text, false);
      return;
    }
    if (part.quote === 'double') {
      start().quoted = true;
      for (const piece of params(text, sh)) push(piece.text, false);
      return;
    }
    for (const piece of params(text, sh)) {
      if (!piece.expanded) {
        push(piece.text, true);
        continue;
      }
      // unquoted expansion: split on whitespace into separate fields
      const bits = piece.text.split(/[ \t\n]+/);
      bits.forEach((bit, k) => {
        if (k > 0) {
          if (cur) fields.push(cur);
          cur = null;
        }
        if (bit) push(bit, true);
      });
    }
  });
  if (cur) fields.push(cur);

  const out: string[] = [];
  for (const f of fields) {
    if (f.text === '' && !f.quoted) continue; // unquoted empty expansion disappears, as in bash
    if (opts.glob !== false && hasWildcard(f)) {
      const matches = glob(f, sh);
      if (matches.length) {
        out.push(...matches);
        continue;
      }
    }
    out.push(f.text);
  }
  return out;
}

function hasWildcard(f: Field): boolean {
  for (let i = 0; i < f.text.length; i++) if (f.active[i] && '*?['.includes(f.text[i]!)) return true;
  return false;
}

/** Turn one path component of a field into a RegExp (null if it has no active wildcard). */
function componentRegex(text: string, active: boolean[]): RegExp | null {
  let re = '';
  let wild = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (active[i] && c === '*') {
      re += '[^/]*';
      wild = true;
    } else if (active[i] && c === '?') {
      re += '[^/]';
      wild = true;
    } else if (active[i] && c === '[') {
      const close = text.indexOf(']', i + 2);
      if (close > 0) {
        let body = text.slice(i + 1, close);
        let neg = false;
        if (body[0] === '!' || body[0] === '^') {
          neg = true;
          body = body.slice(1);
        }
        re += `[${neg ? '^' : ''}${body.replace(/[\\\]]/g, '\\$&')}]`;
        wild = true;
        i = close;
      } else {
        re += '\\[';
      }
    } else {
      re += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
  }
  if (!wild) return null;
  // names starting with "." only match a pattern that starts with a literal "."
  const dotOk = text.startsWith('.');
  return new RegExp(`^${dotOk ? '' : '(?!\\.)'}${re}$`);
}

/** C-locale sort (byte order), matching LANG=C.UTF-8. */
export function cSort(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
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
