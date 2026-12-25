/**
 * Shell parser: tokens → a small syntax tree.
 *   script   := and_or ( ';' and_or )*
 *   and_or   := pipeline ( ('&&' | '||') pipeline )*
 *   pipeline := command ( ( '|' | '|&' ) command )*
 *   command  := ( word | redirect )+
 * Syntax errors use bash's wording.
 */
import { lex, ShellSyntaxError, type Operator, type Token, type WordPart } from './lexer';

export type RedirectOp = '>' | '>>' | '<' | '2>' | '2>>' | '2>&1' | '>&2';

export interface Redirect {
  op: RedirectOp;
  /** Missing only for 2>&1 and >&2. */
  target?: WordPart[];
}

export interface SimpleCommand {
  words: WordPart[][];
  redirects: Redirect[];
}

export interface Pipeline {
  commands: SimpleCommand[];
}

export interface AndOr {
  first: Pipeline;
  rest: { op: '&&' | '||'; pipeline: Pipeline }[];
}

export type Script = AndOr[];

/** Every way to write a redirection → what it does, in order. "&> f" is "> f 2>&1". */
const REDIRECTS: Partial<Record<Operator, RedirectOp[]>> = {
  '>': ['>'], '1>': ['>'], '>|': ['>'], '>>': ['>>'], '1>>': ['>>'], '<': ['<'], '2>': ['2>'], '2>>': ['2>>'],
  '&>': ['>', '2>&1'], '&>>': ['>>', '2>&1'], '2>&1': ['2>&1'], '>&2': ['>&2'], '1>&2': ['>&2'],
};

function near(t: Token | undefined): ShellSyntaxError {
  const what = !t ? 'newline' : t.kind === 'op' ? t.op : t.parts.map((p) => p.text).join('');
  return new ShellSyntaxError(`syntax error near unexpected token \`${what}'`);
}

export function parse(line: string): Script {
  const tokens = lex(line);
  let i = 0;
  const peek = () => tokens[i];

  const command = (): SimpleCommand => {
    const cmd: SimpleCommand = { words: [], redirects: [] };
    for (;;) {
      const t = peek();
      if (!t) break;
      if (t.kind === 'word') {
        cmd.words.push(t.parts);
        i++;
        continue;
      }
      const ops = REDIRECTS[t.op];
      if (!ops) break;
      i++;
      for (const op of ops) {
        if (op === '2>&1' || op === '>&2') {
          cmd.redirects.push({ op });
          continue;
        }
        const target = peek();
        if (!target || target.kind !== 'word') throw near(target);
        cmd.redirects.push({ op, target: target.parts });
        i++;
      }
    }
    if (cmd.words.length === 0 && cmd.redirects.length === 0) {
      // "ls |" with nothing after: interactive bash waits for more, then reports end of file
      if (!peek()) throw new ShellSyntaxError('syntax error: unexpected end of file');
      throw near(peek());
    }
    return cmd;
  };

  const pipeline = (): Pipeline => {
    const p: Pipeline = { commands: [command()] };
    for (let t = peek(); t?.kind === 'op' && (t.op === '|' || t.op === '|&'); t = peek()) {
      // "a |& b" also sends a's errors into the pipe, like "a 2>&1 | b"
      if (t.op === '|&') p.commands.at(-1)!.redirects.push({ op: '2>&1' });
      i++;
      p.commands.push(command());
    }
    return p;
  };

  const andOr = (): AndOr => {
    const a: AndOr = { first: pipeline(), rest: [] };
    for (;;) {
      const t = peek();
      if (t?.kind === 'op' && (t.op === '&&' || t.op === '||')) {
        i++;
        a.rest.push({ op: t.op, pipeline: pipeline() });
      } else {
        break;
      }
    }
    return a;
  };

  const script: Script = [];
  let needCommand = true; // a leading or doubled ';' is a syntax error in bash; a trailing one is fine
  while (i < tokens.length) {
    const t = peek();
    if (t?.kind === 'op' && t.op === ';') {
      if (needCommand) throw near(t);
      i++;
      needCommand = true;
      continue;
    }
    if (t?.kind === 'op' && t.op === '&') {
      throw new ShellSyntaxError('background jobs (&) are not supported in NeonOS yet');
    }
    script.push(andOr());
    needCommand = false;
    const after = peek();
    if (after && !(after.kind === 'op' && (after.op === ';' || after.op === '&'))) throw near(after);
  }
  return script;
}
