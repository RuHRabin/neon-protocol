/**
 * Brace expansion: {a,b} and {1..3}, bash's first step, before variables and wildcards.
 * It works on the text alone: the names it makes don't have to exist. Quoted characters are
 * never special, and a brace that doesn't form a list or a range stays as typed.
 */
import type { QuoteKind, WordPart } from './lexer';

interface Char {
  c: string;
  quote: QuoteKind;
  /** Which part of the word it came from, so the parts can be put together again. */
  part: number;
  /** An expansion ($NAME, $(…)): one piece, whatever is in it. */
  exp?: WordPart['exp'];
}

/** Enough for any lesson; {1..99999999} must not freeze the game. */
const MAX_RANGE = 10_000;

export function expandBraces(word: WordPart[]): WordPart[][] {
  if (!word.some((p) => p.quote === 'none' && !p.exp && p.text.includes('{'))) return [word];
  // an empty quoted part ('') has no characters of its own, but still makes a word: keep it as one
  const chars = word.flatMap((p, part): Char[] =>
    p.text === '' || p.exp ? [{ c: p.text, quote: p.quote, part, exp: p.exp }] : [...p.text].map((c) => ({ c, quote: p.quote, part })));
  return expand(chars).filter((w) => w.length > 0).map(toParts);
}

const is = (ch: Char | undefined, c: string) => ch?.quote === 'none' && !ch.exp && ch.c === c;

function expand(chars: Char[]): Char[][] {
  for (let i = 0; i < chars.length; i++) {
    if (!is(chars[i], '{')) continue;
    const group = readGroup(chars, i);
    if (!group) continue;
    const before = chars.slice(0, i);
    const after = expand(chars.slice(group.end));
    return group.items.flatMap((item) => after.map((rest) => [...before, ...item, ...rest]));
  }
  return [chars];
}

/** The words a group starting at `open` stands for, and where it ends; null if it isn't one. */
function readGroup(chars: Char[], open: number): { items: Char[][]; end: number } | null {
  const commas: number[] = [];
  let depth = 0;
  for (let i = open + 1; i < chars.length; i++) {
    if (is(chars[i], '{')) depth++;
    else if (is(chars[i], '}') && depth > 0) depth--;
    else if (is(chars[i], ',') && depth === 0) commas.push(i);
    else if (is(chars[i], '}')) {
      if (commas.length) {
        const edges = [open, ...commas, i];
        return { items: edges.slice(1).flatMap((to, k) => expand(chars.slice(edges[k]! + 1, to))), end: i + 1 };
      }
      const inside = chars.slice(open + 1, i);
      const items = inside.every((ch) => ch.quote === 'none' && !ch.exp) ? range(inside.map((ch) => ch.c).join('')) : null;
      if (items) return { items: items.map((s) => [...s].map((c) => ({ ...chars[open]!, c }))), end: i + 1 };
      // neither: this "}" is an ordinary character, a list may still follow, as in {a},b}
    }
  }
  return null;
}

/** {1..5}, {05..10}, {a..e}, each with an optional step: {1..9..2}. */
function range(text: string): string[] | null {
  const m = /^(?:(-?\d+)\.\.(-?\d+)|([A-Za-z])\.\.([A-Za-z]))(?:\.\.(-?\d+))?$/.exec(text);
  if (!m) return null;
  const letters = m[3] !== undefined;
  const from = letters ? m[3]!.charCodeAt(0) : Number(m[1]);
  const to = letters ? m[4]!.charCodeAt(0) : Number(m[2]);
  const step = Math.abs(Number(m[5] ?? 1)) || 1;
  const count = Math.floor(Math.abs(to - from) / step) + 1;
  if (!(count <= MAX_RANGE)) return null;
  // a leading zero on either end pads every number to the wider one
  const padded = !letters && [m[1]!, m[2]!].some((n) => /^-?0\d/.test(n));
  const width = padded ? Math.max(m[1]!.length, m[2]!.length) : 0;
  return Array.from({ length: count }, (_, k) => {
    const n = from + (to < from ? -1 : 1) * k * step;
    if (letters) return String.fromCharCode(n);
    return n < 0 ? `-${String(-n).padStart(width - 1, '0')}` : String(n).padStart(width, '0');
  });
}

function toParts(chars: Char[]): WordPart[] {
  const out: WordPart[] = [];
  let last = -1;
  for (const { c, quote, part, exp } of chars) {
    if (part === last && !exp) out[out.length - 1]!.text += c;
    else out.push({ text: c, quote, ...(exp ? { exp } : {}) });
    last = part;
  }
  return out;
}
