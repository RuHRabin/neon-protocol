/** The questions [ … ], test and [[ … ]] can ask, with bash's error messages. */
import type { Session } from '../machine';
import type { Stat } from '../vfs';

const FILE = /^-[efdrwxszhLOGNbcgkpStuv]$/;
const COMPARE = new Set(['=', '==', '!=', '<', '>', '-eq', '-ne', '-lt', '-le', '-gt', '-ge', '-nt', '-ot', '-ef']);

/** -f FILE and friends; -z and -n ask about the text itself. */
export function fileTest(op: string, s: string, sh: Session): boolean {
  if (op === '-z') return s === '';
  if (op === '-n') return s !== '';
  if (op === '-t') return true;
  if (op === '-v') return sh.env.has(s);
  const { vfs } = sh.machine;
  if (s === '/dev/null') return /^-[ecrw]$/.test(op);
  let st: Stat;
  const abs = vfs.locate(sh.cwd, s, sh.cred);
  try {
    if (!s) return false;
    st = vfs.stat(abs, sh.cred);
  } catch {
    return false;
  }
  switch (op) {
    case '-e': return true;
    case '-f': return st.type === 'file';
    case '-d': return st.type === 'dir';
    case '-s': return st.size > 0;
    case '-r':
    case '-w':
    case '-x': return vfs.canAccess(abs, sh.cred, op[1] as 'r' | 'w' | 'x');
    case '-O': return st.uid === sh.uid;
    case '-G': return st.gid === sh.cred.gids[0];
    case '-u': return (st.mode & 0o4000) !== 0;
    case '-g': return (st.mode & 0o2000) !== 0;
    case '-k': return (st.mode & 0o1000) !== 0;
    case '-N': return st.mtime > st.atime;
    default: return false; // links, pipes, sockets and devices don't exist here
  }
}

export function compare(op: string, a: string | number, b: string | number, sh?: Session): boolean {
  switch (op) {
    case '=':
    case '==': return a === b;
    case '!=': return a !== b;
    case '<': return a < b;
    case '>': return a > b;
    case '-eq': return Number(a) === Number(b);
    case '-ne': return Number(a) !== Number(b);
    case '-lt': return Number(a) < Number(b);
    case '-le': return Number(a) <= Number(b);
    case '-gt': return Number(a) > Number(b);
    case '-ge': return Number(a) >= Number(b);
    default: {
      const time = (s: string | number) => {
        try {
          return sh!.machine.vfs.stat(sh!.machine.vfs.locate(sh!.cwd, String(s), sh!.cred), sh!.cred);
        } catch {
          return null;
        }
      };
      const x = time(a);
      const y = time(b);
      if (op === '-ef') return x !== null && x.id === y?.id;
      if (op === '-nt') return x !== null && (y === null || x.mtime > y.mtime);
      return y !== null && (x === null || x.mtime < y.mtime);
    }
  }
}

export class TestError extends Error {}

/** What stands between [ and ]. Throws TestError with bash's words when it makes no sense. */
export function testExpr(args: string[], sh: Session): boolean {
  const int = (s: string) => {
    if (!/^\s*[-+]?\d+\s*$/.test(s)) throw new TestError(`${s}: integer expression expected`);
    return s.trim();
  };
  const two = (op: string, a: string, b: string) => compare(op, /^-(eq|ne|lt|le|gt|ge)$/.test(op) ? int(a) : a, /^-(eq|ne|lt|le|gt|ge)$/.test(op) ? int(b) : b, sh);
  const unary = (op: string, s: string) => {
    if (!FILE.test(op) && op !== '-n') throw new TestError(`${op}: unary operator expected`);
    return fileTest(op, s, sh);
  };

  // up to four words, how many there are decides what they mean (that is what POSIX says, too)
  const small = (a: string[]): boolean | null => {
    if (!a.length) return false;
    if (a.length === 1) return a[0] !== '';
    if (a.length === 2) return a[0] === '!' ? a[1] === '' : unary(a[0]!, a[1]!);
    if (a.length === 3) {
      if (COMPARE.has(a[1]!)) return two(a[1]!, a[0]!, a[2]!);
      if (a[1] === '-a') return a[0] !== '' && a[2] !== '';
      if (a[1] === '-o') return a[0] !== '' || a[2] !== '';
      if (a[0] === '!') return !small(a.slice(1));
      if (a[0] === '(' && a[2] === ')') return a[1] !== '';
      throw new TestError(a[1]!.startsWith('-') ? `${a[1]}: binary operator expected` : `${a[1]}: binary operator expected`);
    }
    if (a.length === 4 && a[0] === '!') return !small(a.slice(1));
    if (a.length === 4 && a[0] === '(' && a[3] === ')') return small(a.slice(1, 3));
    return null;
  };
  const quick = small(args);
  if (quick !== null) return quick;

  let i = 0;
  const or = (): boolean => {
    let v = and();
    while (args[i] === '-o') {
      i++;
      const w = and();
      v = v || w;
    }
    return v;
  };
  const and = (): boolean => {
    let v = one();
    while (args[i] === '-a') {
      i++;
      const w = one();
      v = v && w;
    }
    return v;
  };
  const one = (): boolean => {
    const a = args[i];
    if (a === undefined) throw new TestError('argument expected');
    if (a === '!') {
      i++;
      return !one();
    }
    if (a === '(') {
      i++;
      const v = or();
      if (args[i] !== ')') throw new TestError(args[i] === undefined ? "`)' expected" : `\`)' expected, found ${args[i]}`);
      i++;
      return v;
    }
    if (COMPARE.has(args[i + 1] ?? '') && args[i + 2] !== undefined) {
      i += 3;
      return two(args[i - 2]!, a, args[i - 1]!);
    }
    if ((FILE.test(a) || a === '-n') && args[i + 1] !== undefined) {
      i += 2;
      return fileTest(a, args[i - 1]!, sh);
    }
    i++;
    return a !== '';
  };
  const v = or();
  if (i < args.length) throw new TestError('too many arguments');
  return v;
}
