/**
 * ls — list directory contents (GNU coreutils behaviour, C.UTF-8 locale).
 * Supported: -a -A -l -h -1 -R -d, long forms, columns on a terminal, colour for
 * directories, one-per-line when piped or redirected.
 */
import { isSimError, SimError, STRERROR } from '../errors';
import { Vfs, type Stat } from '../vfs';
import { cSort } from '../shell/expand';
import type { CommandContext, CommandSpec } from './types';
import { getopt } from './getopt';
import { ANSI, blocksKiB, columns, humanSize, lsDate, modeString } from './format';
import { helpText } from './manpages';

interface Entry {
  name: string;
  /** null: the folder can be listed but not entered, so nothing more is known (shown as ?). */
  st: Stat | null;
  dir: boolean;
}

export const ls: CommandSpec = {
  name: 'ls',
  builtin: false,
  summary: 'list the files in a directory',
  usage: 'ls [OPTION]... [FILE]...',
  act: 1,
  run(ctx) {
    const opt = getopt('ls', ctx.argv.slice(1), {
      flags: 'aAlh1Rd',
      long: { all: 'a', 'almost-all': 'A', 'human-readable': 'h', recursive: 'R', directory: 'd' },
      usageExit: 2,
    });
    if (!opt.ok) {
      ctx.err(opt.message);
      return opt.exit;
    }
    if (opt.help) {
      ctx.out(helpText('ls'));
      return 0;
    }
    const f = opt.flags;
    const sh = ctx.sh;
    const vfs = sh.machine.vfs;
    const now = sh.machine.clock.now();
    const long = f.has('l');
    const showAll = f.has('a');
    const almostAll = f.has('A') && !showAll;
    const oneCol = f.has('1') || !ctx.isTTY;
    let status = 0;

    const colour = (e: Entry) => {
      if (!ctx.isTTY) return e.name;
      if (e.dir) return `${ANSI.dir}${e.name}${ANSI.reset}`;
      if (e.st && e.st.mode & 0o111) return `${ANSI.exec}${e.name}${ANSI.reset}`;
      return e.name;
    };

    const printEntries = (entries: Entry[], withTotal: boolean) => {
      if (long) {
        const owner = (st: Stat | null) => (st ? sh.machine.users.userName(st.uid) : '?');
        const group = (st: Stat | null) => (st ? sh.machine.users.groupName(st.gid) : '?');
        const size = (st: Stat | null) => (!st ? '?' : f.has('h') ? humanSize(st.size) : String(st.size));
        const wLink = Math.max(0, ...entries.map((e) => String(e.st?.nlink ?? '?').length));
        const wOwn = Math.max(0, ...entries.map((e) => owner(e.st).length));
        const wGrp = Math.max(0, ...entries.map((e) => group(e.st).length));
        const wSize = Math.max(0, ...entries.map((e) => size(e.st).length));
        if (withTotal) {
          const total = entries.reduce((a, e) => a + (e.st ? blocksKiB(e.st) : 0), 0);
          ctx.out(`total ${f.has('h') ? humanSize(total * 1024) : total}\n`);
        }
        for (const e of entries) {
          ctx.out(
            `${e.st ? modeString(e.st) : `${e.dir ? 'd' : '-'}?????????`} ${String(e.st?.nlink ?? '?').padStart(wLink)} ${owner(e.st).padEnd(wOwn)} ${group(e.st).padEnd(wGrp)} ` +
              `${size(e.st).padStart(wSize)} ${e.st ? lsDate(e.st.mtime, now) : '?'.padStart(12)} ${colour(e)}\n`,
          );
        }
      } else if (oneCol) {
        for (const e of entries) ctx.out(`${colour(e)}\n`);
      } else {
        ctx.out(columns(entries.map(colour), sh.columns));
      }
    };

    const listDir = (display: string, abs: string): Entry[] | null => {
      let names: string[];
      try {
        names = vfs.readdir(abs, sh.cred);
      } catch (e) {
        if (isSimError(e)) {
          ctx.err(`ls: cannot open directory '${display}': ${STRERROR[e.code]}\n`);
          status = 2;
          return null;
        }
        throw e;
      }
      const visible = names.filter((n) => showAll || almostAll || !n.startsWith('.')).sort(cSort);
      const all = showAll ? ['.', '..', ...visible] : visible;
      return all.map((name) => {
        const p = Vfs.abs(abs, name);
        try {
          // "." and ".." go through the folder too: without x on it they are as closed as the rest
          if (!vfs.canAccess(abs, sh.cred, 'x')) throw new SimError('EACCES', p);
          const st = vfs.stat(p, sh.cred);
          return { name, st, dir: st.type === 'dir' };
        } catch (e) {
          if (!isSimError(e)) throw e;
          if (long) {
            ctx.err(`ls: cannot access '${display.endsWith('/') ? display : `${display}/`}${name}': ${STRERROR[e.code]}\n`);
            status = Math.max(status, 1);
          }
          return { name, st: null, dir: vfs.isDir(p) };
        }
      });
    };

    const operands = opt.operands.length ? opt.operands : ['.'];
    const files: Entry[] = [];
    const dirs: { display: string; abs: string }[] = [];
    for (const op of operands) {
      const abs = vfs.locate(sh.cwd, op, sh.cred);
      try {
        if (op === '') throw new SimError('ENOENT');
        const st = vfs.stat(abs, sh.cred);
        if (st.type === 'dir' && !f.has('d')) dirs.push({ display: op, abs });
        else files.push({ name: op, st, dir: st.type === 'dir' });
      } catch (e) {
        if (isSimError(e)) {
          ctx.err(`ls: cannot access '${op}': ${STRERROR[e.code]}\n`);
          status = 2;
          continue;
        }
        throw e;
      }
    }
    files.sort((a, b) => cSort(a.name, b.name));
    dirs.sort((a, b) => cSort(a.display, b.display));

    if (files.length) printEntries(files, false);
    const showHeaders = operands.length > 1 || f.has('R');
    let first = files.length === 0;

    const visit = (display: string, abs: string) => {
      const entries = listDir(display, abs);
      if (!entries) return; // reported; like the real one, no heading for a folder that can't be opened
      if (!first) ctx.out('\n');
      first = false;
      if (showHeaders) ctx.out(`${display}:\n`);
      printEntries(entries, true);
      if (f.has('R')) {
        for (const e of entries) {
          if (!e.dir || e.name === '.' || e.name === '..') continue;
          visit(display.endsWith('/') ? display + e.name : `${display}/${e.name}`, Vfs.abs(abs, e.name));
        }
      }
    };
    for (const d of dirs) visit(d.display, d.abs);
    return status;
  },
};

export type { CommandContext };
