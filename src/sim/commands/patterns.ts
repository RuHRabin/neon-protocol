/**
 * Pattern languages used by find and grep, translated to JavaScript regular expressions.
 *
 * - fnmatch(): shell wildcards as find's -name and -path use them (* ? [abc] [!a-z] [[:digit:]]).
 *   Unlike the shell, find's * also matches a leading dot; with -path, * also matches "/".
 * - posixRegex(): POSIX basic (grep) and extended (grep -E) regular expressions, with the GNU
 *   extensions grep supports: \+ \? \| in basic syntax, \< \> \b \B \w \W \s \S, back-references.
 *
 * POSIX picks the longest match where JavaScript picks the first alternative that works; this
 * only changes which part of a line -o prints or colours, never whether a line matches.
 */

const CLASSES: Record<string, string> = {
  alpha: 'a-zA-Z',
  digit: '0-9',
  alnum: 'a-zA-Z0-9',
  upper: 'A-Z',
  lower: 'a-z',
  space: ' \\t\\n\\r\\f\\v',
  blank: ' \\t',
  punct: '!-\\/:-@\\[-`{-~',
  xdigit: '0-9A-Fa-f',
  cntrl: '\\x00-\\x1f\\x7f',
  print: '\\x20-\\x7e',
  graph: '\\x21-\\x7e',
};

export class PatternError extends Error {}

/**
 * Read a bracket expression starting at text[i] === '['. Returns the JS class and the index
 * after the closing ']', or null if it never closes.
 */
function bracket(text: string, i: number): { re: string; end: number } | null {
  let j = i + 1;
  let neg = false;
  if (text[j] === '!' || text[j] === '^') {
    neg = true;
    j++;
  }
  let body = '';
  // inside a POSIX bracket, a backslash is an ordinary character
  const escape = (ch: string) => ('\\][^-'.includes(ch) ? `\\${ch}` : ch);
  let first = true;
  while (j < text.length) {
    const c = text[j]!;
    if (c === ']' && !first) return { re: `[${neg ? '^' : ''}${body}]`, end: j + 1 };
    const to = text[j + 2];
    if (text[j + 1] === '-' && to !== undefined && to !== ']' && !(to === '[' && text[j + 3] === ':')) {
      // a range has to go up: [a-z], not [z-a]
      if (c > to) throw new PatternError('Invalid range end');
      body += `${escape(c)}-${escape(to)}`;
      first = false;
      j += 3;
      continue;
    }
    first = false;
    if (c === '[' && text[j + 1] === ':') {
      const close = text.indexOf(':]', j + 2);
      if (close < 0) throw new PatternError('Unmatched [, [^, [:, [., or [=');
      const name = text.slice(j + 2, close);
      const cls = CLASSES[name];
      if (cls === undefined) throw new PatternError('Invalid character class name');
      body += cls;
      j = close + 2;
      continue;
    }
    body += escape(c);
    j++;
  }
  return null;
}

/** Shell-style wildcard → RegExp source (anchored). `slash`: whether * and ? may match "/". */
export function fnmatchSource(pattern: string, slash: boolean): string {
  const any = slash ? '[\\s\\S]' : '[^/]';
  let re = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]!;
    if (c === '*') re += `${any}*`;
    else if (c === '?') re += any;
    else if (c === '[') {
      const b = bracket(pattern, i);
      if (b) {
        re += b.re;
        i = b.end - 1;
      } else re += '\\[';
    } else if (c === '\\' && i + 1 < pattern.length) {
      re += pattern[++i]!.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
    } else re += c.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  }
  return `^${re}$`;
}

export function fnmatch(pattern: string, name: string, opts: { icase?: boolean; slash?: boolean } = {}): boolean {
  let source: string;
  try {
    source = fnmatchSource(pattern, opts.slash === true);
  } catch {
    return false; // a broken class name never matches (find says nothing either)
  }
  return new RegExp(source, opts.icase ? 'i' : '').test(name);
}

export interface RegexResult {
  source: string;
  /** grep 3.11 warnings, e.g. "* at start of expression" (grep -E). */
  warnings: string[];
}

/**
 * POSIX regular expression → JavaScript RegExp source.
 * Throws PatternError with GNU grep's message for broken expressions.
 */
export function posixRegex(pattern: string, extended: boolean): RegexResult {
  const warnings: string[] = [];
  let out = '';
  let depth = 0;
  /** Whether the last thing emitted can take a quantifier (false at the start, after ( or |). */
  let atom = false;
  /** Position in `out` where the current branch started (for ^ meaning "anchor"). */
  let branchStart = true;

  const lit = (c: string) => {
    out += c.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
    atom = true;
    branchStart = false;
  };
  const quant = (q: string, raw: string) => {
    if (!atom) {
      // a quantifier with nothing before it is an ordinary character (GNU; grep -E warns)
      if (extended && (raw === '*' || raw === '+' || raw === '?')) warnings.push(`${raw} at start of expression`);
      lit(raw);
      return;
    }
    out += q;
    branchStart = false;
  };
  const open = () => {
    out += '(';
    depth++;
    atom = false;
    branchStart = true;
  };
  const close = (raw: string) => {
    if (depth === 0) {
      if (extended) {
        lit(raw); // GNU ERE: an unmatched ) is an ordinary character
        return;
      }
      throw new PatternError('Unmatched ) or \\)');
    }
    out += ')';
    depth--;
    atom = true;
    branchStart = false;
  };
  const alt = () => {
    out += '|';
    atom = false;
    branchStart = true;
  };
  /** "{m,n}" at text[i] (after the brace); returns the interval text and where it ends, or null. */
  const interval = (i: number, closer: string): { q: string; end: number } | null => {
    const end = pattern.indexOf(closer, i);
    if (end < 0) return null;
    const body = pattern.slice(i, end);
    if (!/^\d*(,\d*)?$/.test(body) || body === '' || body === ',') return null;
    const [min, max] = body.split(',');
    if (max && Number(min) > Number(max)) throw new PatternError('Invalid content of \\{\\}');
    return { q: `{${body.startsWith(',') ? '0' + body : body}}`, end: end + closer.length };
  };

  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]!;
    const atEnd = (k: number) => k >= pattern.length || (extended ? pattern[k] === '|' || pattern[k] === ')' : pattern.startsWith('\\|', k) || pattern.startsWith('\\)', k));

    if (c === '\\') {
      if (i + 1 >= pattern.length) throw new PatternError('Trailing backslash');
      const n = pattern[++i]!;
      if (!extended && n === '(') open();
      else if (!extended && n === ')') close('\\)');
      else if (!extended && n === '|') alt();
      else if (!extended && (n === '+' || n === '?')) quant(n, n);
      else if (!extended && n === '{') {
        const iv = interval(i + 1, '\\}');
        if (!iv) throw new PatternError('Unmatched \\{');
        quant(iv.q, '{');
        i = iv.end - 1;
      } else if (n >= '1' && n <= '9') {
        out += `\\${n}`;
        atom = true;
        branchStart = false;
      } else if (n === '<') {
        out += '\\b(?=\\w)';
        branchStart = false;
      } else if (n === '>') {
        out += '\\b(?<=\\w)';
        branchStart = false;
      } else if (n === '`') {
        out += '^';
      } else if (n === "'") {
        out += '$';
      } else if ('wWsSbB'.includes(n)) {
        out += `\\${n}`;
        atom = !'bB'.includes(n);
        branchStart = false;
      } else {
        lit(n); // grep 3.11 as shipped accepts any other escaped character as itself, silently
      }
      continue;
    }
    if (c === '[') {
      // the usual slip: [:digit:] without the second pair of brackets
      if (/^\[:[^\]]*:\]/.test(pattern.slice(i))) throw new PatternError('character class syntax is [[:space:]], not [:space:]');
      const b = bracket(pattern, i);
      if (!b) throw new PatternError(i === pattern.length - 1 ? 'Invalid regular expression' : 'Unmatched [, [^, [:, [., or [=');
      out += b.re;
      atom = true;
      branchStart = false;
      i = b.end - 1;
      continue;
    }
    if (c === '.') {
      out += '.';
      atom = true;
      branchStart = false;
      continue;
    }
    if (c === '*') {
      quant('*', '*');
      continue;
    }
    if (c === '^') {
      if (extended || branchStart) {
        out += '^';
        // in basic syntax a * right after a leading ^ is an ordinary character
        atom = false;
      } else lit('^');
      continue;
    }
    if (c === '$') {
      if (extended || atEnd(i + 1)) {
        out += '$';
        atom = false;
        branchStart = false;
      } else lit('$');
      continue;
    }
    if (extended) {
      if (c === '(') {
        open();
        continue;
      }
      if (c === ')') {
        close(')');
        continue;
      }
      if (c === '|') {
        alt();
        continue;
      }
      if (c === '+' || c === '?') {
        quant(c, c);
        continue;
      }
      if (c === '{') {
        const iv = interval(i + 1, '}');
        if (iv) {
          quant(iv.q, '{');
          i = iv.end - 1;
        } else lit('{'); // GNU ERE: a brace that doesn't start an interval is ordinary
        continue;
      }
    }
    lit(c);
  }
  if (depth > 0) throw new PatternError('Unmatched ( or \\(');
  return { source: out, warnings };
}
