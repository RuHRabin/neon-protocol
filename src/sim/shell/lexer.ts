/**
 * Shell lexer: turns a command line into words and operators, remembering which parts of
 * each word were quoted (quoting controls variable expansion, ~ and wildcards later).
 * Follows bash for the subset NeonOS supports; anything else is a clear error, not a guess.
 */

export type QuoteKind = 'none' | 'single' | 'double';

export interface WordPart {
  text: string;
  quote: QuoteKind;
}

export type Operator =
  | '|' | '|&' | '||' | '&&' | ';' | ';;' | '&'
  | '>' | '>>' | '>|' | '<' | '1>' | '1>>' | '2>' | '2>>' | '&>' | '&>>' | '2>&1' | '>&2' | '1>&2';

export type Token = { kind: 'word'; parts: WordPart[] } | { kind: 'op'; op: Operator };

export class ShellSyntaxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ShellSyntaxError';
  }
}

/** Longer ones first: "&>>" must not be read as "&" and ">>". */
const OPERATORS: Operator[] = [
  '2>&1', '1>&2', '1>>', '2>>', '&>>', '>&2', '|&', '||', '&&', '&>', ';;', '>>', '>|', '1>', '2>', '|', ';', '>', '<', '&',
];

export function lex(line: string): Token[] {
  const tokens: Token[] = [];
  let parts: WordPart[] | null = null;
  let buf = '';
  let i = 0;

  const flushText = (quote: QuoteKind) => {
    if (!parts) parts = [];
    if (buf.length > 0 || quote !== 'none') parts.push({ text: buf, quote });
    buf = '';
  };
  const endWord = () => {
    if (buf.length > 0) flushText('none');
    if (parts) tokens.push({ kind: 'word', parts });
    parts = null;
  };

  while (i < line.length) {
    const c = line[i]!;

    // whitespace ends a word
    if (c === ' ' || c === '\t') {
      endWord();
      i++;
      continue;
    }
    if (c === '\n') {
      endWord();
      tokens.push({ kind: 'op', op: ';' });
      i++;
      continue;
    }
    // comment: only at the start of a word
    if (c === '#' && parts === null && buf.length === 0) break;

    // operators (only outside a word, or they end it); "1>" and "2>" only when the number starts a word
    if (!((c === '1' || c === '2') && (parts !== null || buf.length > 0))) {
      const op = OPERATORS.find((o) => line.startsWith(o, i));
      if (op) {
        endWord();
        tokens.push({ kind: 'op', op });
        i += op.length;
        continue;
      }
    }

    if (c === '\\') {
      // backslash: the next character is literal (a trailing backslash is kept)
      if (i + 1 < line.length) {
        if (buf.length > 0) flushText('none');
        buf = line[i + 1]!;
        flushText('single');
        i += 2;
      } else {
        buf += '\\';
        i++;
      }
      continue;
    }
    if (c === "'") {
      const end = line.indexOf("'", i + 1);
      if (end < 0) throw new ShellSyntaxError("unexpected EOF while looking for matching `''");
      if (buf.length > 0) flushText('none');
      buf = line.slice(i + 1, end);
      flushText('single');
      i = end + 1;
      continue;
    }
    if (c === '"') {
      if (buf.length > 0) flushText('none');
      let j = i + 1;
      let text = '';
      while (j < line.length && line[j] !== '"') {
        // inside double quotes a backslash only escapes $ ` " \ and newline
        if (line[j] === '\\' && j + 1 < line.length && '$`"\\\n'.includes(line[j + 1]!)) {
          // "\$X" is the text $X: kept apart as if it were in single quotes, so it isn't expanded later
          buf = text;
          flushText('double');
          buf = line[j + 1]!;
          flushText('single');
          text = '';
          j += 2;
        } else {
          text += line[j];
          j++;
        }
      }
      if (j >= line.length) throw new ShellSyntaxError('unexpected EOF while looking for matching `"\'');
      buf = text;
      flushText('double');
      i = j + 1;
      continue;
    }
    if (parts === null) parts = [];
    buf += c;
    i++;
  }
  endWord();
  return tokens;
}

/** The literal text of a word with quoting removed (no expansion). */
export function wordText(parts: WordPart[]): string {
  return parts.map((p) => p.text).join('');
}
