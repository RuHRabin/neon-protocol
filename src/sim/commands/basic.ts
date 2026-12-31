/**
 * The Hideout act's commands besides ls: pwd cd cat echo mkdir rmdir touch clear history.
 * Wording of every message matches bash 5.2 / GNU coreutils 9.4 in C.UTF-8
 * (checked against the real tools: tests/unit/fixtures/coreutils.json).
 */
import { isSimError, SimError, STRERROR } from '../errors';
import { parts } from '../path';
import { Vfs } from '../vfs';
import type { CommandSpec } from './types';
import type { Run } from '../shell/wait';
import { getopt } from './getopt';
import { helpText } from './manpages';
import { quotef } from './format';

/** GNU quotes file names in some messages with ‘curly’ quotes in UTF-8 locales. */
const curly = (s: string) => `‘${s}’`;

export const pwd: CommandSpec = {
  name: 'pwd',
  builtin: true,
  summary: 'print the directory you are in',
  usage: 'pwd [-LP]',
  act: 1,
  run(ctx) {
    const opt = getopt('pwd', ctx.argv.slice(1), { flags: 'LP', builtin: true });
    if (!opt.ok) {
      ctx.err(opt.message + 'pwd: usage: pwd [-LP]\n');
      return 2;
    }
    ctx.out(`${ctx.sh.cwd}\n`);
    return 0;
  },
};

export const cd: CommandSpec = {
  name: 'cd',
  builtin: true,
  summary: 'change the directory you are in',
  usage: 'cd [DIR]',
  act: 1,
  run(ctx) {
    const sh = ctx.sh;
    const args = ctx.argv.slice(1).filter((a, i) => !(i === 0 && a === '--'));
    if (args.length > 1) {
      ctx.err('bash: cd: too many arguments\n');
      return 1;
    }
    let target: string;
    let announce = false;
    if (args[0] === undefined) {
      const home = sh.env.get('HOME');
      if (!home) {
        ctx.err('bash: cd: HOME not set\n');
        return 1;
      }
      target = home;
    } else if (args[0] === '-') {
      const old = sh.env.get('OLDPWD');
      if (!old) {
        ctx.err('bash: cd: OLDPWD not set\n');
        return 1;
      }
      target = old;
      announce = true;
    } else if (args[0] === '') {
      return 0; // bash: cd "" stays put
    } else {
      target = args[0];
    }
    const abs = sh.machine.vfs.locate(sh.cwd, target, sh.cred);
    try {
      const st = sh.machine.vfs.stat(abs, sh.cred);
      if (st.type !== 'dir') {
        ctx.err(`bash: cd: ${target}: ${STRERROR.ENOTDIR}\n`);
        return 1;
      }
      // entering a directory needs search (x) permission on it
      if (!sh.machine.vfs.canAccess(abs, sh.cred, 'x')) {
        ctx.err(`bash: cd: ${target}: ${STRERROR.EACCES}\n`);
        return 1;
      }
    } catch (e) {
      if (isSimError(e)) {
        ctx.err(`bash: cd: ${target}: ${STRERROR[e.code]}\n`);
        return 1;
      }
      throw e;
    }
    sh.env.set('OLDPWD', sh.cwd);
    sh.cwd = abs;
    sh.env.set('PWD', abs);
    if (announce) ctx.out(`${abs}\n`);
    return 0;
  },
};

export const cat: CommandSpec = {
  name: 'cat',
  builtin: false,
  summary: 'show what is inside files',
  usage: 'cat [OPTION]... [FILE]...',
  act: 1,
  *run(ctx): Run {
    const opt = getopt('cat', ctx.argv.slice(1), { flags: 'n', long: { number: 'n' } });
    if (!opt.ok) {
      ctx.err(opt.message);
      return opt.exit;
    }
    if (opt.help) {
      ctx.out(helpText('cat'));
      return 0;
    }
    const sh = ctx.sh;
    const operands = opt.operands.length ? opt.operands : ['-'];
    let status = 0;
    let text = '';
    for (const op of operands) {
      if (op === '-') {
        if (!ctx.input.keyboard) {
          text += ctx.stdin;
          continue;
        }
        // from the keyboard: every line comes straight back, until Ctrl+D
        if (text) ctx.out(number(text, opt.flags.has('n')));
        text = '';
        for (let l = yield* ctx.input.line(), n = 1; l; l = yield* ctx.input.line()) ctx.out(number(`${l.text}\n`, opt.flags.has('n'), n++));
        continue;
      }
      try {
        if (op === '') throw new SimError('ENOENT');
        text += sh.machine.vfs.readFile(sh.machine.vfs.locate(sh.cwd, op, sh.cred), sh.cred);
      } catch (e) {
        if (isSimError(e)) {
          // flush what we have so far so output and errors keep their order
          ctx.out(number(text, opt.flags.has('n')));
          text = '';
          ctx.err(`cat: ${quotef(op)}: ${STRERROR[e.code]}\n`);
          status = 1;
          continue;
        }
        throw e;
      }
    }
    ctx.out(number(text, opt.flags.has('n')));
    return status;
  },
};

/** cat -n: every line numbered, right-aligned in 6 columns, then a tab. */
function number(text: string, on: boolean, from = 1): string {
  if (!on || !text) return text;
  const lines = text.split('\n');
  const trailing = text.endsWith('\n');
  if (trailing) lines.pop();
  return lines.map((l, i) => `${String(from + i).padStart(6)}\t${l}`).join('\n') + (trailing ? '\n' : '');
}

export const echo: CommandSpec = {
  name: 'echo',
  builtin: true,
  summary: 'print text',
  usage: 'echo [-neE] [TEXT]...',
  act: 1,
  run(ctx) {
    const args = ctx.argv.slice(1);
    let newline = true;
    let escapes = false;
    // options are only recognised while every argument is a valid -n/-e/-E combination
    while (args.length && /^-[neE]+$/.test(args[0]!)) {
      for (const c of args.shift()!.slice(1)) {
        if (c === 'n') newline = false;
        else if (c === 'e') escapes = true;
        else escapes = false;
      }
    }
    let text = args.join(' ');
    if (escapes) {
      // \c ends the output, but in \\c the first backslash belongs to the second one
      const cut = /^(?:[^\\]|\\[^c])*?\\c/.exec(text);
      if (cut) {
        text = cut[0].slice(0, -2);
        newline = false;
      }
      text = text.replace(/\\(0[0-7]{0,3}|x[0-9a-fA-F]{1,2}|[abefnrtv\\])/g, (_, s: string) => {
        if (s[0] === '0') return String.fromCharCode(parseInt(s.slice(1) || '0', 8));
        if (s[0] === 'x') return String.fromCharCode(parseInt(s.slice(1), 16));
        return ({ a: '\x07', b: '\b', e: '\x1b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v', '\\': '\\' } as Record<string, string>)[s]!;
      });
    }
    ctx.out(text + (newline ? '\n' : ''));
    return 0;
  },
};

export const mkdir: CommandSpec = {
  name: 'mkdir',
  builtin: false,
  summary: 'make new directories',
  usage: 'mkdir [OPTION]... DIRECTORY...',
  act: 1,
  run(ctx) {
    const opt = getopt('mkdir', ctx.argv.slice(1), { flags: 'pv', long: { parents: 'p', verbose: 'v' } });
    if (!opt.ok) {
      ctx.err(opt.message);
      return opt.exit;
    }
    if (opt.help) {
      ctx.out(helpText('mkdir'));
      return 0;
    }
    if (!opt.operands.length) {
      ctx.err("mkdir: missing operand\nTry 'mkdir --help' for more information.\n");
      return 1;
    }
    const sh = ctx.sh;
    const vfs = sh.machine.vfs;
    const verbose = opt.flags.has('v');
    let status = 0;
    for (const op of opt.operands) {
      const abs = vfs.locate(sh.cwd, op.replace(/\/+$/, '') || op, sh.cred); // mkdir doesn't mind a "/" at the end
      try {
        if (opt.flags.has('p') && op !== '') {
          // create each missing level, reporting it with -v
          const rel = op.startsWith('/');
          const comps = parts(op);
          let shown = rel ? '/' : '';
          for (const c of comps) {
            shown = shown === '' ? c : shown.endsWith('/') ? shown + c : `${shown}/${c}`;
            const a = Vfs.abs(sh.cwd, shown);
            if (vfs.isDir(a, sh.cred)) continue;
            vfs.mkdir(a, sh.cred);
            if (verbose) ctx.out(`mkdir: created directory '${shown}'\n`);
          }
        } else {
          vfs.mkdir(abs, sh.cred);
          if (verbose) ctx.out(`mkdir: created directory '${op}'\n`);
        }
      } catch (e) {
        if (isSimError(e)) {
          ctx.err(`mkdir: cannot create directory ${curly(op)}: ${STRERROR[e.code]}\n`);
          status = 1;
          continue;
        }
        throw e;
      }
    }
    return status;
  },
};

export const rmdir: CommandSpec = {
  name: 'rmdir',
  builtin: false,
  summary: 'remove empty directories',
  usage: 'rmdir [OPTION]... DIRECTORY...',
  act: 1,
  run(ctx) {
    const opt = getopt('rmdir', ctx.argv.slice(1), { flags: 'v', long: { verbose: 'v' } });
    if (!opt.ok) {
      ctx.err(opt.message);
      return opt.exit;
    }
    if (opt.help) {
      ctx.out(helpText('rmdir'));
      return 0;
    }
    if (!opt.operands.length) {
      ctx.err("rmdir: missing operand\nTry 'rmdir --help' for more information.\n");
      return 1;
    }
    const sh = ctx.sh;
    let status = 0;
    for (const op of opt.operands) {
      const last = parts(op).at(-1) ?? '';
      const abs = sh.machine.vfs.locate(sh.cwd, op, sh.cred);
      try {
        if (op === '') throw new SimError('ENOENT', abs);
        if (last === '.') throw new SimError('EINVAL', abs);
        if (last === '..') throw new SimError('ENOTEMPTY', abs); // it holds at least the folder named before it
        // NeonOS keeps you out of a deleted folder: the one you stand in (or one above it) can't go.
        if (sh.cwd === abs || sh.cwd.startsWith(abs === '/' ? '/' : abs + '/')) throw new SimError('EBUSY', abs);
        sh.machine.vfs.rmdir(abs, sh.cred);
        if (opt.flags.has('v')) ctx.out(`rmdir: removing directory, '${op}'\n`);
      } catch (e) {
        if (isSimError(e)) {
          ctx.err(`rmdir: failed to remove '${op}': ${STRERROR[e.code]}\n`);
          status = 1;
          continue;
        }
        throw e;
      }
    }
    return status;
  },
};

export const touch: CommandSpec = {
  name: 'touch',
  builtin: false,
  summary: 'create empty files, or update their time',
  usage: 'touch [OPTION]... FILE...',
  act: 1,
  run(ctx) {
    const opt = getopt('touch', ctx.argv.slice(1), { flags: 'c', long: { 'no-create': 'c' } });
    if (!opt.ok) {
      ctx.err(opt.message);
      return opt.exit;
    }
    if (opt.help) {
      ctx.out(helpText('touch'));
      return 0;
    }
    if (!opt.operands.length) {
      ctx.err("touch: missing file operand\nTry 'touch --help' for more information.\n");
      return 1;
    }
    const sh = ctx.sh;
    let status = 0;
    for (const op of opt.operands) {
      const abs = sh.machine.vfs.locate(sh.cwd, op, sh.cred);
      if (opt.flags.has('c') && !sh.machine.vfs.exists(abs, sh.cred)) continue;
      try {
        if (op.endsWith('/') && !abs.endsWith('/.') && !sh.machine.vfs.exists(abs, sh.cred)) throw new SimError('ENOENT', abs); // touch makes files, not folders
        sh.machine.vfs.touch(abs, sh.cred);
      } catch (e) {
        if (isSimError(e)) {
          const what = op.endsWith('/') ? 'setting times of' : 'cannot touch';
          ctx.err(`touch: ${what} '${op}': ${STRERROR[e.code]}\n`);
          status = 1;
          continue;
        }
        throw e;
      }
    }
    return status;
  },
};

export const clear: CommandSpec = {
  name: 'clear',
  builtin: false,
  summary: 'clear the terminal screen',
  usage: 'clear',
  act: 1,
  run(ctx) {
    ctx.effect('clear');
    return 0;
  },
};

export const history: CommandSpec = {
  name: 'history',
  builtin: true,
  summary: 'show the commands you have typed',
  usage: 'history [-c] [N]',
  act: 1,
  run(ctx) {
    const args = ctx.argv.slice(1);
    const h = ctx.sh.history;
    if (args[0] === '-c') {
      h.length = 0;
      return 0;
    }
    if (args[0] !== undefined && !/^\d+$/.test(args[0])) {
      ctx.err(`bash: history: ${args[0]}: numeric argument required\n`);
      return 1;
    }
    const n = args[0] === undefined ? h.length : Math.min(h.length, Number(args[0]));
    // bash prints each entry as "%5d  %s"
    h.slice(h.length - n).forEach((cmd, i) => ctx.out(`${String(h.length - n + i + 1).padStart(5)}  ${cmd}\n`));
    return 0;
  },
};

