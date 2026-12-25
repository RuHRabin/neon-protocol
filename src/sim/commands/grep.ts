/**
 * grep: print lines that match a pattern (Data Center act).
 * Behaviour and wording match GNU grep 3.11 in C.UTF-8 (tests/unit/fixtures/coreutils.json).
 *
 * Deliberate differences (docs/COMMANDS.md): colour is on for the terminal by default, as with
 * Ubuntu's usual `alias grep='grep --color=auto'`; no context lines (-A/-B/-C) yet; files are
 * searched in name order (real grep -r follows disk order, which looks random).
 */
import { isSimError, STRERROR } from '../errors';
import { Vfs } from '../vfs';
import type { CommandSpec } from './types';
import { getopt } from './getopt';
import { helpText } from './manpages';
import { PatternError, posixRegex } from './patterns';
import { cSort } from '../shell/expand';
import { joinShown } from './files';

const USAGE = 'Usage: grep [OPTION]... PATTERNS [FILE]...\n';

/** GNU grep's default colours (GREP_COLORS): match bold red, file name magenta, line number green, separator cyan. */
const C = { match: '\x1b[01;31m', file: '\x1b[35m', line: '\x1b[32m', sep: '\x1b[36m', off: '\x1b[0m' };

export const grep: CommandSpec = {
  name: 'grep',
  builtin: false,
  summary: 'print lines that match a pattern',
  usage: 'grep [OPTION]... PATTERNS [FILE]...',
  act: 2,
  run(ctx) {
    // --color[=WHEN] / --colour[=WHEN]: auto (the default here), always, never
    let colourWhen = 'auto';
    const args = ctx.argv.slice(1).filter((a) => {
      const m = /^--colou?r(?:=(.*))?$/.exec(a);
      if (!m) return true;
      colourWhen = m[1] ?? 'auto';
      return false;
    });
    const opt = getopt('grep', args, {
      flags: 'ivnclLrRwxEFGoqsHhy',
      args: 'em',
      usageExit: 2,
      usageHint: USAGE,
      long: {
        'ignore-case': 'i', 'invert-match': 'v', 'line-number': 'n', count: 'c', 'files-with-matches': 'l',
        'files-without-match': 'L', recursive: 'r', 'dereference-recursive': 'R', 'word-regexp': 'w',
        'line-regexp': 'x', 'extended-regexp': 'E', 'fixed-strings': 'F', 'basic-regexp': 'G',
        'only-matching': 'o', quiet: 'q', silent: 'q', 'no-messages': 's', 'with-filename': 'H',
        'no-filename': 'h', regexp: 'e', 'max-count': 'm',
      },
    });
    if (!opt.ok) {
      ctx.err(opt.message);
      return opt.exit;
    }
    if (opt.help) {
      ctx.out(helpText('grep'));
      return 0;
    }
    const f = opt.flags;
    const operands = [...opt.operands];
    let patterns: string[];
    if (opt.values.has('e')) patterns = opt.values.get('e')!;
    else if (operands.length) patterns = [operands.shift()!];
    else {
      ctx.err(`${USAGE}Try 'grep --help' for more information.\n`);
      return 2;
    }
    patterns = patterns.flatMap((p) => p.split('\n'));

    let maxCount = Infinity;
    if (opt.values.has('m')) {
      const v = opt.values.get('m')!.at(-1)!;
      if (!/^\d+$/.test(v)) {
        ctx.err('grep: invalid max count\n');
        return 2;
      }
      maxCount = Number(v);
    }

    // ---- the pattern
    const extended = f.has('E');
    const sources: string[] = [];
    try {
      for (const p of patterns) {
        if (f.has('F')) sources.push(p.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&'));
        else {
          const r = posixRegex(p, extended);
          for (const w of r.warnings) ctx.err(`grep: warning: ${w}\n`);
          sources.push(r.source);
        }
      }
    } catch (e) {
      if (e instanceof PatternError) {
        ctx.err(`grep: ${e.message}\n`);
        return 2;
      }
      throw e;
    }
    let source = sources.map((s) => `(?:${s})`).join('|');
    if (f.has('x')) source = `^(?:${source})$`;
    else if (f.has('w')) source = `(?<![A-Za-z0-9_])(?:${source})(?![A-Za-z0-9_])`;
    const icase = f.has('i') || f.has('y');
    let test: RegExp;
    let all: RegExp;
    try {
      test = new RegExp(source, icase ? 'i' : '');
      all = new RegExp(source, icase ? 'gi' : 'g');
    } catch {
      ctx.err('grep: Invalid regular expression\n');
      return 2;
    }

    const invert = f.has('v');
    const quiet = f.has('q');
    const listMatching = f.has('l');
    const listOthers = f.has('L');
    const count = f.has('c') && !listMatching && !listOthers; // -l and -L win over -c
    const only = f.has('o');
    const numbers = f.has('n');
    const recursive = f.has('r') || f.has('R');
    const colour = colourWhen === 'always' || colourWhen === 'yes' || colourWhen === 'force' || ((colourWhen === 'auto' || colourWhen === 'tty' || colourWhen === 'if-tty') && ctx.isTTY);
    const paint = (code: string, s: string) => (colour && s ? `${code}${s}${C.off}` : s);
    const sep = paint(C.sep, ':');

    let matchedAny = false;
    let error = false;
    let stop = false; // -q: the first match ends everything
    const complain = (msg: string) => {
      error = true;
      if (!f.has('s')) ctx.err(`grep: ${msg}\n`);
    };

    /** Matches in a line as [start, end) pairs (non-empty), for -o and colour. */
    const spans = (line: string): [number, number][] => {
      const out: [number, number][] = [];
      all.lastIndex = 0;
      for (let m = all.exec(line); m; m = all.exec(line)) {
        if (m[0] === '') {
          all.lastIndex++;
          continue;
        }
        out.push([m.index, m.index + m[0].length]);
      }
      return out;
    };

    const search = (text: string, shown: string, withName: boolean) => {
      const lines = text === '' ? [] : text.split('\n');
      if (text.endsWith('\n')) lines.pop();
      const prefix = (n: number) => (withName ? paint(C.file, shown) + sep : '') + (numbers ? paint(C.line, String(n)) + sep : '');
      let hits = 0;
      for (let i = 0; i < lines.length && hits < maxCount; i++) {
        const line = lines[i]!;
        if (test.test(line) === invert) continue;
        hits++;
        matchedAny = true;
        if (quiet) {
          stop = true;
          return;
        }
        if (listMatching || listOthers) break;
        if (count) continue;
        if (only) {
          if (!invert) for (const [a, b] of spans(line)) ctx.out(`${prefix(i + 1)}${paint(C.match, line.slice(a, b))}\n`);
          continue;
        }
        let body = line;
        if (colour && !invert) {
          body = '';
          let at = 0;
          for (const [a, b] of spans(line)) {
            body += line.slice(at, a) + paint(C.match, line.slice(a, b));
            at = b;
          }
          body += line.slice(at);
        }
        ctx.out(`${prefix(i + 1)}${body}\n`);
      }
      if (count) ctx.out(`${withName ? paint(C.file, shown) + sep : ''}${hits}\n`);
      if (listMatching && hits > 0) {
        ctx.out(`${paint(C.file, shown)}\n`);
      }
      if (listOthers && hits === 0) {
        ctx.out(`${paint(C.file, shown)}\n`);
      }
    };

    const sh = ctx.sh;
    const vfs = sh.machine.vfs;
    const fileOperands = operands.length ? operands : recursive ? ['.'] : ['-'];
    const implicitDot = !operands.length && recursive;
    const forced = f.has('H') ? true : f.has('h') ? false : null;
    const manyFiles = fileOperands.length > 1;

    const walk = (shown: string, abs: string) => {
      let names: string[];
      try {
        names = vfs.readdir(abs, sh.cred).sort(cSort);
      } catch (e) {
        if (!isSimError(e)) throw e;
        complain(`${shown}: ${STRERROR[e.code]}`);
        return;
      }
      for (const n of names) {
        if (stop) return;
        const childShown = implicitDot && shown === '.' ? n : joinShown(shown, n);
        const childAbs = abs === '/' ? `/${n}` : `${abs}/${n}`;
        if (vfs.isDir(childAbs, sh.cred)) walk(childShown, childAbs);
        else readAndSearch(childShown, childAbs, forced ?? true);
      }
    };

    const readAndSearch = (shown: string, abs: string, withName: boolean) => {
      let text: string;
      try {
        text = vfs.readFile(abs, sh.cred);
      } catch (e) {
        if (!isSimError(e)) throw e;
        complain(`${shown}: ${STRERROR[e.code]}`);
        return;
      }
      search(text, shown, withName);
    };

    for (const op of fileOperands) {
      if (stop) break;
      if (op === '-') {
        if (ctx.stdin === null) {
          // Real grep would wait for keyboard input; NeonOS terminals have none (docs/COMMANDS.md).
          ctx.err("grep: reading from the keyboard isn't available here. Give a file name, e.g. grep relay notes.txt\n");
          error = true;
          continue;
        }
        search(ctx.stdin, '(standard input)', forced ?? manyFiles);
        continue;
      }
      const abs = Vfs.abs(sh.cwd, op);
      let isDir: boolean;
      try {
        isDir = vfs.stat(abs, sh.cred).type === 'dir';
      } catch (e) {
        if (!isSimError(e)) throw e;
        complain(`${op}: ${STRERROR[e.code]}`);
        continue;
      }
      if (isDir) {
        if (recursive) walk(op, abs);
        else complain(`${op}: ${STRERROR.EISDIR}`);
        continue;
      }
      readAndSearch(op, abs, forced ?? manyFiles);
    }

    if (quiet && matchedAny) return 0;
    if (error) return 2;
    // -L too: the status says whether a line matched, not whether a name was printed
    return matchedAny ? 0 : 1;
  },
};
