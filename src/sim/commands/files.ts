/**
 * The Data Center act's file commands: cp mv rm.
 * Wording of every message matches GNU coreutils 9.4 in C.UTF-8
 * (checked against the real tools: tests/unit/fixtures/coreutils.json).
 *
 * Deliberate differences (docs/COMMANDS.md): -i is refused, because NeonOS terminals can't
 * answer questions; rm doesn't ask before removing write-protected files; a folder you are
 * standing in (or one above it) can't be removed.
 */
import { isSimError, STRERROR, type ErrCode } from '../errors';
import { basename, parts } from '../path';
import type { Stat } from '../vfs';
import type { CommandContext, CommandSpec } from './types';
import type { Run } from '../shell/wait';
import { getopt } from './getopt';
import { helpText } from './manpages';
import { cSort } from '../shell/expand';

const q = (s: string) => `'${s}'`;

/** "logs" + "a" → "logs/a"; "logs/" + "a" → "logs/a" (how GNU shows paths it builds). */
export function joinShown(dir: string, name: string): string {
  return dir.endsWith('/') ? dir + name : `${dir}/${name}`;
}

const lastPart = (op: string) => parts(op).at(-1) ?? '';

/** Error code from a filesystem call, or rethrow if it was a bug. */
function code(e: unknown): ErrCode {
  if (isSimError(e)) return e.code;
  throw e;
}

function statOrNull(ctx: CommandContext, abs: string): { st: Stat | null; err: ErrCode | null } {
  try {
    return { st: ctx.sh.machine.vfs.stat(abs, ctx.sh.cred), err: null };
  } catch (e) {
    return { st: null, err: code(e) };
  }
}

/** True when the session's working directory is `abs` or somewhere inside it. */
function standsIn(ctx: CommandContext, abs: string): boolean {
  const cwd = ctx.sh.cwd;
  return cwd === abs || abs === '/' || cwd.startsWith(abs + '/');
}

/** Which of several flags came last on the command line (short letters or their long names). */
function lastOf(args: string[], names: Record<string, string>): string | null {
  let last: string | null = null;
  for (const a of args) {
    if (a === '--') break;
    if (a.startsWith('--')) {
      for (const [c, long] of Object.entries(names)) if (long.startsWith(a.slice(2)) && a.length > 2) last = c;
    } else if (a.startsWith('-')) {
      for (const ch of a.slice(1)) if (ch in names) last = ch;
    }
  }
  return last;
}

/** -i: asks on the error stream, and takes any answer that begins with y for a yes. */
function* sure(ctx: CommandContext, question: string): Run<boolean> {
  ctx.err(question);
  const a = yield* ctx.input.line();
  return /^[yY]/.test(a?.text ?? '');
}

/** Shared start of cp and mv: options checked, operands split into sources and a target. */
function sourcesAndTarget(ctx: CommandContext, name: string, operands: string[]): { sources: string[]; target: string; intoDir: boolean } | number {
  if (!operands.length) {
    ctx.err(`${name}: missing file operand\nTry '${name} --help' for more information.\n`);
    return 1;
  }
  if (operands.length === 1) {
    ctx.err(`${name}: missing destination file operand after ${q(operands[0]!)}\nTry '${name} --help' for more information.\n`);
    return 1;
  }
  const target = operands.at(-1)!;
  const sources = operands.slice(0, -1);
  const tAbs = ctx.sh.machine.vfs.locate(ctx.sh.cwd, target, ctx.sh.cred);
  const intoDir = ctx.sh.machine.vfs.isDir(tAbs, ctx.sh.cred);
  if (sources.length > 1 && !intoDir) {
    const { err } = statOrNull(ctx, tAbs);
    ctx.err(`${name}: target ${q(target)}: ${STRERROR[err ?? 'ENOTDIR']}\n`);
    return 1;
  }
  return { sources, target, intoDir };
}

export const cp: CommandSpec = {
  name: 'cp',
  builtin: false,
  summary: 'copy files and directories',
  usage: 'cp [OPTION]... SOURCE... DEST',
  act: 2,
  *run(ctx): Run {
    const opt = getopt('cp', ctx.argv.slice(1), {
      flags: 'rRnvfi',
      long: { recursive: 'r', 'no-clobber': 'n', verbose: 'v', force: 'f', interactive: 'i' },
    });
    if (!opt.ok) {
      ctx.err(opt.message);
      return opt.exit;
    }
    if (opt.help) {
      ctx.out(helpText('cp'));
      return 0;
    }
    const plan = sourcesAndTarget(ctx, 'cp', opt.operands);
    if (typeof plan === 'number') return plan;

    const recursive = opt.flags.has('r') || opt.flags.has('R');
    const noClobber = opt.flags.has('n'); // GNU cp: -n wins even over a later -f
    const verbose = opt.flags.has('v');
    if (opt.flags.has('n')) ctx.err('cp: warning: behavior of -n is non-portable and may change in future; use --update=none instead\n');
    const sh = ctx.sh;
    const vfs = sh.machine.vfs;
    const created = new Set<string>();
    const fail = (msg: string) => {
      ctx.err(`cp: ${msg}\n`);
      return false;
    };

    const ask = opt.flags.has('i');
    const copy = function* (src: string, dst: string): Run<boolean> {
      const sAbs = vfs.locate(sh.cwd, src, sh.cred);
      const dAbs = vfs.locate(sh.cwd, dst, sh.cred);
      const s = statOrNull(ctx, sAbs);
      if (!s.st) return fail(`cannot stat ${q(src)}: ${STRERROR[s.err!]}`);
      if (s.st.type === 'dir' && !recursive) return fail(`-r not specified; omitting directory ${q(src)}`);
      const d = statOrNull(ctx, dAbs);
      if (d.err && d.err !== 'ENOENT') return fail(`cannot stat ${q(dst)}: ${STRERROR[d.err]}`);
      if (d.st && d.st.id === s.st.id) return fail(`${q(src)} and ${q(dst)} are the same file`);

      if (s.st.type === 'dir') {
        if (dAbs === sAbs || dAbs.startsWith(sAbs + '/')) return fail(`cannot copy a directory, ${q(src)}, into itself, ${q(dst)}`);
        if (d.st && d.st.type !== 'dir') return fail(`cannot overwrite non-directory ${q(dst)} with directory ${q(src)}`);
        if (!d.st) {
          try {
            // made writable for its owner while it fills up, then given the source's mode
            vfs.mkdir(dAbs, sh.cred, (s.st.mode & 0o777) | 0o700);
          } catch (e) {
            return fail(`cannot create directory ${q(dst)}: ${STRERROR[code(e)]}`);
          }
          created.add(dAbs);
          if (verbose) ctx.out(`${q(src)} -> ${q(dst)}\n`);
        }
        let names: string[];
        try {
          names = vfs.readdir(sAbs, sh.cred).sort(cSort);
        } catch (e) {
          return fail(`cannot access ${q(src)}: ${STRERROR[code(e)]}`);
        }
        let ok = true;
        for (const n of names) ok = (yield* copy(joinShown(src, n), joinShown(dst, n))) && ok;
        if (!d.st) vfs.setAttrs(dAbs, { mode: (s.st.mode & 0o777 & ~vfs.umask) | (vfs.stat(dAbs).mode & 0o2000) });
        return ok;
      }

      if (d.st && d.st.type === 'dir') return fail(`cannot overwrite directory ${q(dst)} with non-directory`);
      if (d.st && created.has(dAbs)) return fail(`will not overwrite just-created ${q(dst)} with ${q(src)}`);
      if (!d.st && dst.endsWith('/')) return fail(`cannot create regular file ${q(dst)}: ${STRERROR.ENOTDIR}`);
      if (d.st && noClobber) return true;
      // a no counts as a file that wasn't copied
      if (d.st && ask && !(yield* sure(ctx, `cp: overwrite ${q(dst)}? `))) return false;
      let content: string;
      try {
        content = vfs.readFile(sAbs, sh.cred);
      } catch (e) {
        return fail(`cannot open ${q(src)} for reading: ${STRERROR[code(e)]}`);
      }
      try {
        vfs.writeFile(dAbs, content, sh.cred, { mode: s.st.mode & 0o777 });
      } catch (e) {
        return fail(`cannot create regular file ${q(dst)}: ${STRERROR[code(e)]}`);
      }
      created.add(dAbs);
      if (verbose) ctx.out(`${q(src)} -> ${q(dst)}\n`);
      return true;
    };

    let ok = true;
    for (const src of plan.sources) ok = (yield* copy(src, plan.intoDir ? joinShown(plan.target, basename(src)) : plan.target)) && ok;
    return ok ? 0 : 1;
  },
};

export const mv: CommandSpec = {
  name: 'mv',
  builtin: false,
  summary: 'move or rename files and directories',
  usage: 'mv [OPTION]... SOURCE... DEST',
  act: 2,
  *run(ctx): Run {
    const opt = getopt('mv', ctx.argv.slice(1), {
      flags: 'nvfi',
      long: { 'no-clobber': 'n', verbose: 'v', force: 'f', interactive: 'i' },
    });
    if (!opt.ok) {
      ctx.err(opt.message);
      return opt.exit;
    }
    if (opt.help) {
      ctx.out(helpText('mv'));
      return 0;
    }
    const plan = sourcesAndTarget(ctx, 'mv', opt.operands);
    if (typeof plan === 'number') return plan;

    const last = lastOf(ctx.argv.slice(1), { n: 'no-clobber', f: 'force', i: 'interactive' }); // GNU mv: the last of -f, -n and -i wins
    const noClobber = last === 'n';
    const sh = ctx.sh;
    const vfs = sh.machine.vfs;
    let status = 0;
    const fail = (msg: string) => {
      ctx.err(`mv: ${msg}\n`);
      status = 1;
    };

    for (const src of plan.sources) {
      const dst = plan.intoDir ? joinShown(plan.target, basename(src)) : plan.target;
      const end = lastPart(src);
      if (end === '.' || end === '..') {
        fail(`cannot move ${q(src)} to ${q(dst)}: ${STRERROR.EBUSY}`);
        continue;
      }
      const sAbs = vfs.locate(sh.cwd, src, sh.cred);
      const dAbs = vfs.locate(sh.cwd, dst, sh.cred);
      const s = statOrNull(ctx, sAbs);
      if (!s.st) {
        fail(`cannot stat ${q(src)}: ${STRERROR[s.err!]}`);
        continue;
      }
      const d = statOrNull(ctx, dAbs);
      if (d.err && d.err !== 'ENOENT') {
        fail(`cannot stat ${q(dst)}: ${STRERROR[d.err]}`);
        continue;
      }
      if (d.st && d.st.id === s.st.id) {
        fail(`${q(src)} and ${q(dst)} are the same file`);
        continue;
      }
      if (s.st.type === 'dir' && (dAbs === sAbs || dAbs.startsWith(sAbs + '/'))) {
        fail(`cannot move ${q(src)} to a subdirectory of itself, ${q(dst)}`);
        continue;
      }
      if (d.st && s.st.type === 'dir' && d.st.type !== 'dir') {
        fail(`cannot overwrite non-directory ${q(dst)} with directory ${q(src)}`);
        continue;
      }
      if (d.st && s.st.type !== 'dir' && d.st.type === 'dir') {
        fail(`cannot overwrite directory ${q(dst)} with non-directory`);
        continue;
      }
      if (!d.st && s.st.type !== 'dir' && dst.endsWith('/')) {
        fail(`cannot move ${q(src)} to ${q(dst)}: ${STRERROR.ENOTDIR}`);
        continue;
      }
      if (d.st && noClobber) {
        fail(`not replacing ${q(dst)}`);
        continue;
      }
      if (d.st && last === 'i' && !(yield* sure(ctx, `mv: overwrite ${q(dst)}? `))) {
        status = 1;
        continue;
      }
      try {
        vfs.rename(sAbs, dAbs, sh.cred);
      } catch (e) {
        fail(`cannot move ${q(src)} to ${q(dst)}: ${STRERROR[code(e)]}`);
        continue;
      }
      if (opt.flags.has('v')) ctx.out(`renamed ${q(src)} -> ${q(dst)}\n`);
      // the folder you stand in moved with it: follow it, as Linux does
      if (standsIn(ctx, sAbs) && sAbs !== '/') {
        sh.cwd = dAbs + sh.cwd.slice(sAbs.length);
        sh.env.set('PWD', sh.cwd);
      }
    }
    return status;
  },
};

export const rm: CommandSpec = {
  name: 'rm',
  builtin: false,
  summary: 'remove files (and, with -r, directories)',
  usage: 'rm [OPTION]... FILE...',
  act: 2,
  *run(ctx): Run {
    const opt = getopt('rm', ctx.argv.slice(1), {
      flags: 'rRfvdi',
      long: { recursive: 'r', force: 'f', verbose: 'v', dir: 'd', interactive: 'i', 'preserve-root': 'P' },
    });
    if (!opt.ok) {
      ctx.err(opt.message);
      return opt.exit;
    }
    if (opt.help) {
      ctx.out(helpText('rm'));
      return 0;
    }
    const how = lastOf(ctx.argv.slice(1), { f: 'force', i: 'interactive' });
    const force = how === 'f';
    const ask = how === 'i';
    const recursive = opt.flags.has('r') || opt.flags.has('R');
    const dirs = opt.flags.has('d');
    const verbose = opt.flags.has('v');
    if (!opt.operands.length) {
      if (force) return 0;
      ctx.err("rm: missing operand\nTry 'rm --help' for more information.\n");
      return 1;
    }
    const sh = ctx.sh;
    const vfs = sh.machine.vfs;
    const fail = (msg: string) => {
      ctx.err(`rm: ${msg}\n`);
      return false;
    };

    const remove = function* (shown: string, abs: string): Run<boolean> {
      const s = statOrNull(ctx, abs);
      if (!s.st) {
        if (force && (s.err === 'ENOENT' || s.err === 'ENOTDIR')) return true;
        return fail(`cannot remove ${q(shown)}: ${STRERROR[s.err!]}`);
      }
      if (s.st.type !== 'dir') {
        if (ask && !(yield* sure(ctx, `rm: remove regular ${s.st.size ? '' : 'empty '}file ${q(shown)}? `))) return true;
        try {
          vfs.unlink(abs, sh.cred);
        } catch (e) {
          return fail(`cannot remove ${q(shown)}: ${STRERROR[code(e)]}`);
        }
        if (verbose) ctx.out(`removed ${q(shown)}\n`);
        return true;
      }
      if (!recursive && !dirs) return fail(`cannot remove ${q(shown)}: ${STRERROR.EISDIR}`);
      // NeonOS keeps you out of a deleted folder: the one you stand in (or one above it) can't go.
      if (standsIn(ctx, abs)) return fail(`cannot remove ${q(shown)}: ${STRERROR.EBUSY}`);
      if (recursive) {
        let names: string[];
        try {
          names = vfs.readdir(abs, sh.cred).sort(cSort);
        } catch (e) {
          return fail(`cannot remove ${q(shown)}: ${STRERROR[code(e)]}`);
        }
        if (ask && names.length && !(yield* sure(ctx, `rm: descend into directory ${q(shown)}? `))) return true;
        let ok = true;
        for (const n of names) ok = (yield* remove(joinShown(shown, n), abs === '/' ? `/${n}` : `${abs}/${n}`)) && ok;
        if (!ok) return false; // something inside stayed, so the folder stays too (already reported)
      }
      if (ask && !(yield* sure(ctx, `rm: remove directory ${q(shown)}? `))) return true;
      try {
        vfs.rmdir(abs, sh.cred);
      } catch (e) {
        return fail(`cannot remove ${q(shown)}: ${STRERROR[code(e)]}`);
      }
      if (verbose) ctx.out(`removed directory ${q(shown)}\n`);
      return true;
    };

    let ok = true;
    for (const op of opt.operands) {
      if (op === '') {
        if (!force) ok = fail(`cannot remove '': ${STRERROR.ENOENT}`);
        continue;
      }
      const last = lastPart(op);
      if ((recursive || dirs) && (last === '.' || last === '..')) {
        ok = fail(`refusing to remove '.' or '..' directory: skipping ${q(op)}`);
        continue;
      }
      const abs = vfs.locate(sh.cwd, op, sh.cred);
      if (recursive && abs === '/') {
        ok = fail(`it is dangerous to operate recursively on ${q(op)}\nrm: use --no-preserve-root to override this failsafe`);
        continue;
      }
      ok = (yield* remove(op, abs)) && ok;
    }
    return ok ? 0 : 1;
  },
};
