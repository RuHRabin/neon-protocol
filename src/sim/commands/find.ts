/**
 * find: search for files in a directory tree (Data Center act).
 * Behaviour and wording match GNU findutils 4.9 in C.UTF-8 (tests/unit/fixtures/coreutils.json).
 *
 * Supported expression: tests -name -iname -path -ipath -type -empty -size -newer, and -user
 * -group -perm -readable -writable -executable;
 * actions -print -delete; options -maxdepth -mindepth -depth; operators ( ) ! -not -a -and -o -or.
 * Deliberate difference (docs/COMMANDS.md): entries are visited in name order (real find follows
 * disk order, which looks random); there is no -exec yet.
 */
import { isSimError, STRERROR, type ErrCode } from '../errors';
import { basename } from '../path';
import { Vfs, type Stat } from '../vfs';
import type { CommandSpec } from './types';
import { helpText } from './manpages';
import { fnmatch } from './patterns';
import { applyMode, parseMode } from './modes';
import { cSort } from '../shell/expand';
import { joinShown } from './files';

/** GNU quotes names with ‘curly’ quotes in UTF-8 locales. */
const curly = (s: string) => `‘${s}’`;

interface Entry {
  shown: string;
  abs: string;
  dir: boolean;
  /** Everything about it; throws Closed when the folder it is in can't be entered. */
  st: Stat;
  depth: number;
}

type Node =
  | { k: 'and' | 'or'; a: Node; b: Node }
  | { k: 'not'; a: Node }
  | { k: 'test'; fn: (e: Entry) => boolean; byName?: boolean }
  | { k: 'print' }
  | { k: 'delete' };

class FindError extends Error {}
/** A test needed to look at an entry it isn't allowed to look at. */
class Closed extends Error {}

/** Only tests inside: find may try a cheap name test first without changing the result. */
const pure = (n: Node): boolean => (n.k === 'and' || n.k === 'or' ? pure(n.a) && pure(n.b) : n.k === 'not' ? pure(n.a) : n.k === 'test');

const SIZE_UNITS: Record<string, number> = { b: 512, c: 1, w: 2, k: 1024, M: 1024 ** 2, G: 1024 ** 3 };

export const find: CommandSpec = {
  name: 'find',
  builtin: false,
  summary: 'search for files in a directory tree',
  usage: 'find [PATH...] [EXPRESSION]',
  act: 2,
  run(ctx) {
    const args = ctx.argv.slice(1);
    if (args[0] === '--help') {
      ctx.out(helpText('find'));
      return 0;
    }
    const sh = ctx.sh;
    const vfs = sh.machine.vfs;

    // ---- starting points: every argument before the expression
    let i = 0;
    const isExprStart = (a: string) => (a.startsWith('-') && a.length > 1) || a === '(' || a === ')' || a === '!' || a === ',';
    const paths: string[] = [];
    while (i < args.length && !isExprStart(args[i]!)) paths.push(args[i++]!);
    if (!paths.length) paths.push('.');
    const toks = args.slice(i);

    // ---- the expression
    let maxDepth = Infinity;
    let minDepth = 0;
    let depthFirst = false;
    let hasAction = false;
    let pos = 0;
    const peek = () => toks[pos];
    const value = (name: string): string => {
      const v = toks[pos];
      if (v === undefined) throw new FindError(`missing argument to \`${name}'`);
      pos++;
      return v;
    };
    const depthArg = (name: string): number => {
      const v = value(name);
      if (!/^\d+$/.test(v)) throw new FindError(`Expected a positive decimal integer argument to ${name}, but got ${curly(v)}`);
      return Number(v);
    };
    const TRUE: Node = { k: 'test', fn: () => true };

    const primary = (): Node => {
      const t = peek();
      if (t === undefined) throw new FindError('expected an expression');
      if (t === '(') {
        pos++;
        const inner = orExpr();
        if (peek() !== ')') throw new FindError("invalid expression; I was expecting to find a ')' somewhere but did not see one.");
        pos++;
        return inner;
      }
      if (t === '!' || t === '-not') {
        pos++;
        if (peek() === undefined || peek() === ')' || peek() === '-o' || peek() === '-or') throw new FindError(`expected an expression after '${t}'`);
        return { k: 'not', a: primary() };
      }
      if (t === '-a' || t === '-and' || t === '-o' || t === '-or') {
        throw new FindError(`invalid expression; you have used a binary operator '${t}' with nothing before it.`);
      }
      pos++;
      switch (t) {
        case '-name':
        case '-iname': {
          const p = value(t);
          return { k: 'test', byName: true, fn: (e) => fnmatch(p, basename(e.shown), { icase: t === '-iname' }) };
        }
        case '-path':
        case '-ipath':
        case '-wholename': {
          const p = value(t);
          return { k: 'test', byName: true, fn: (e) => fnmatch(p, e.shown, { icase: t === '-ipath', slash: true }) };
        }
        case '-type': {
          const v = value(t);
          if (v === '') throw new FindError('Arguments to -type should contain at least one letter');
          const kinds = v.split(',');
          for (const kd of kinds) if (!/^[bcdpflsD]$/.test(kd)) throw new FindError(`Unknown argument to -type: ${kd}`);
          return { k: 'test', fn: (e) => kinds.includes(e.dir ? 'd' : 'f') };
        }
        case '-empty':
          return {
            k: 'test',
            fn: (e) => {
              if (!e.dir) return e.st.size === 0;
              try {
                return vfs.readdir(e.abs, sh.cred).length === 0;
              } catch {
                return false;
              }
            },
          };
        case '-size': {
          const v = value(t);
          const m = /^([+-]?)(\d+)(.?)$/.exec(v);
          if (!m) throw new FindError(`invalid -size type \`${v.replace(/^[+-]?\d*/, '').charAt(0) || v}'`);
          const unit = SIZE_UNITS[m[3] || 'b'];
          if (unit === undefined) throw new FindError(`invalid -size type \`${m[3]}'`);
          const n = Number(m[2]);
          return {
            k: 'test',
            fn: (e) => {
              const size = Math.ceil(e.st.size / unit); // sizes are rounded up to whole units
              return m[1] === '+' ? size > n : m[1] === '-' ? size < n : size === n;
            },
          };
        }
        case '-newer': {
          const ref = value(t);
          let mtime: number;
          try {
            mtime = vfs.stat(Vfs.abs(sh.cwd, ref), sh.cred).mtime;
          } catch (e) {
            if (!isSimError(e)) throw e;
            throw new FindError(`${curly(ref)}: ${STRERROR[e.code]}`);
          }
          return { k: 'test', fn: (e) => e.st.mtime > mtime };
        }
        case '-user':
        case '-group': {
          const v = value(t);
          const db = sh.machine.users;
          const id = t === '-user' ? db.userByName(v)?.uid : db.groupByName(v)?.gid;
          if (id === undefined && !/^\d+$/.test(v)) throw new FindError(`${curly(v)} is not the name of ${t === '-user' ? 'a known user' : 'an existing group'}`);
          const want = id ?? Number(v);
          return { k: 'test', fn: (e) => (t === '-user' ? e.st.uid : e.st.gid) === want };
        }
        case '-perm': {
          const v = value(t);
          const how = v[0] === '-' || v[0] === '/' ? v[0] : '';
          const changes = parseMode(v.slice(how.length));
          if (!changes) throw new FindError(`invalid mode ${curly(v)}`);
          const want = applyMode(changes, 0, false, 0);
          if (how === '/' && want === 0) {
            ctx.err(`find: warning: you have specified a mode pattern ${v} (which is equivalent to /000). The meaning of -perm /000 has now been changed to be consistent with -perm -000; that is, while it used to match no files, it now matches all files.\n`);
          }
          return { k: 'test', fn: (e) => (how === '-' ? (e.st.mode & want) === want : how === '/' ? want === 0 || (e.st.mode & want) !== 0 : e.st.mode === want) };
        }
        case '-readable':
        case '-writable':
        case '-executable':
          return { k: 'test', fn: (e) => vfs.canAccess(e.abs, sh.cred, t === '-readable' ? 'r' : t === '-writable' ? 'w' : 'x') };
        case '-maxdepth':
          maxDepth = depthArg(t);
          return TRUE;
        case '-mindepth':
          minDepth = depthArg(t);
          return TRUE;
        case '-depth':
          depthFirst = true;
          return TRUE;
        case '-true':
          return TRUE;
        case '-false':
          return { k: 'test', fn: () => false };
        case '-print':
          hasAction = true;
          return { k: 'print' };
        case '-delete':
          hasAction = true;
          depthFirst = true; // -delete implies -depth: a folder's contents go before the folder
          return { k: 'delete' };
        default:
          if (t.startsWith('-')) throw new FindError(`unknown predicate \`${t}'`);
          throw new FindError(`paths must precede expression: \`${t}'`);
      }
    };
    const andExpr = (): Node => {
      let left = primary();
      for (;;) {
        const t = peek();
        if (t === undefined || t === ')' || t === '-o' || t === '-or') return left;
        if (t === '-a' || t === '-and') {
          pos++;
          if (peek() === undefined) throw new FindError(`expected an expression after '${t}'`);
        }
        const right = primary();
        // like the real one: names are checked before anything that has to look at the file
        left = right.k === 'test' && right.byName && pure(left) ? { k: 'and', a: right, b: left } : { k: 'and', a: left, b: right };
      }
    };
    const orExpr = (): Node => {
      let left = andExpr();
      while (peek() === '-o' || peek() === '-or') {
        const t = toks[pos++]!;
        if (peek() === undefined || peek() === ')') throw new FindError(`expected an expression after '${t}'`);
        left = { k: 'or', a: left, b: andExpr() };
      }
      return left;
    };

    let expr: Node = TRUE;
    try {
      if (toks.length) {
        expr = orExpr();
        if (pos < toks.length) {
          // a stray ")" (the only token that can stop the parse early)
          throw new FindError("invalid expression; I was expecting to find a ')' somewhere but did not see one.");
        }
      }
    } catch (e) {
      if (e instanceof FindError) {
        ctx.err(`find: ${e.message}\n`);
        return 1;
      }
      throw e;
    }
    if (!hasAction) expr = { k: 'and', a: expr, b: { k: 'print' } };

    // ---- the walk
    let status = 0;
    const eval_ = (n: Node, e: Entry): boolean => {
      switch (n.k) {
        case 'and':
          return eval_(n.a, e) && eval_(n.b, e);
        case 'or':
          return eval_(n.a, e) || eval_(n.b, e);
        case 'not':
          return !eval_(n.a, e);
        case 'test':
          try {
            return n.fn(e);
          } catch (err) {
            if (err instanceof Closed) return false; // reported once, when it was looked at
            throw err;
          }
        case 'print':
          ctx.out(`${e.shown}\n`);
          return true;
        case 'delete': {
          if (e.depth === 0 && (e.shown === '.' || basename(e.shown) === '.')) return true; // find never deletes "."
          try {
            if (e.dir) vfs.rmdir(e.abs, sh.cred);
            else vfs.unlink(e.abs, sh.cred);
            return true;
          } catch (err) {
            if (!isSimError(err)) throw err;
            ctx.err(`find: cannot delete ${curly(e.shown)}: ${STRERROR[err.code]}\n`);
            status = 1;
            return false;
          }
        }
      }
    };
    const report = (shown: string, why: ErrCode) => {
      ctx.err(`find: ${curly(shown)}: ${STRERROR[why]}\n`);
      status = 1;
    };
    const visit = (shown: string, abs: string, depth: number) => {
      let st: Stat | null = null;
      let why: ErrCode | null = null;
      try {
        st = vfs.stat(abs, sh.cred);
      } catch (e) {
        if (!isSimError(e)) throw e;
        why = e.code;
        if (depth === 0) return report(shown, why);
      }
      // listed in a folder we can read but not enter: its name and kind are known, nothing else
      const isDir = st ? st.type === 'dir' : vfs.isDir(abs);
      const entry: Entry = {
        shown, abs, depth, dir: isDir,
        get st(): Stat {
          if (st) return st;
          if (why) report(shown, why);
          why = null;
          throw new Closed();
        },
      };
      const here = () => {
        if (depth >= minDepth) eval_(expr, entry);
      };
      if (!depthFirst) here();
      if (isDir && depth < maxDepth) {
        let names: string[] | null = null;
        try {
          names = vfs.readdir(abs, sh.cred).sort(cSort);
        } catch (e) {
          if (!isSimError(e)) throw e;
          ctx.err(`find: ${curly(shown)}: ${STRERROR[e.code]}\n`);
          status = 1;
        }
        for (const n of names ?? []) visit(joinShown(shown, n), abs === '/' ? `/${n}` : `${abs}/${n}`, depth + 1);
      }
      if (depthFirst) here();
    };
    for (const p of paths) {
      if (p === '') {
        ctx.err(`find: ${curly('')}: ${STRERROR.ENOENT}\n`);
        status = 1;
        continue;
      }
      visit(p, vfs.locate(sh.cwd, p, sh.cred), 0);
    }
    return status;
  },
};
