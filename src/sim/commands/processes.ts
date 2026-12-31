/** Commands about processes: ps, pgrep, pkill, sleep. (kill and jobs belong to the shell; top is in screen/top.ts.) */
import type { CommandContext, CommandSpec } from './types';
import type { Machine } from '../machine';
import type { Proc } from '../proc/processes';
import { signalOf } from '../proc/signals';
import type { Run } from '../shell/wait';
import { getopt } from './getopt';
import { helpText } from './manpages';
import { cSort } from '../shell/expand';

const DAY = 86_400_000;
const pad = (n: number) => String(n).padStart(2, '0');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** A name that is too long for its column: "nexus-core" → "nexus-c+". */
export const fit = (s: string, w: number): string => (s.length > w ? `${s.slice(0, w - 1)}+` : s);

/** How a process shows up: S asleep, R running …, then < N s l +. */
const stat = (p: Proc) => {
  const m = p.marks;
  return p.state + (p.nice < 0 ? '<' : p.nice > 0 ? 'N' : '') + (m.includes('s') ? 's' : '') + (m.includes('l') ? 'l' : '') + (m.includes('+') ? '+' : '');
};

/** Processor time as ps -e shows it: 00:00:02, 1-02:03:04. */
function hms(ms: number): string {
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  return `${d ? `${d}-` : ''}${pad(Math.floor(s / 3600) % 24)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
}

function elapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor(s / 3600) % 24;
  return `${d ? `${d}-` : ''}${d || h ? `${pad(h)}:` : ''}${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
}

/** 17:57 today, Dec31 before that, 2088 in another year. */
export function startTime(at: number, now: number): string {
  const a = new Date(at);
  const n = new Date(now);
  if (a.getUTCFullYear() !== n.getUTCFullYear()) return String(a.getUTCFullYear());
  if (Math.floor(at / DAY) !== Math.floor(now / DAY)) return `${MONTHS[a.getUTCMonth()]}${pad(a.getUTCDate())}`;
  return `${pad(a.getUTCHours())}:${pad(a.getUTCMinutes())}`;
}

function longDate(at: number): string {
  const a = new Date(at);
  return `${DAYS[a.getUTCDay()]} ${MONTHS[a.getUTCMonth()]} ${String(a.getUTCDate()).padStart(2)} ${pad(a.getUTCHours())}:${pad(a.getUTCMinutes())}:${pad(a.getUTCSeconds())} ${a.getUTCFullYear()}`;
}

interface Column {
  head: string;
  width: number;
  left?: boolean;
  value(p: Proc, m: Machine): string;
  /** What --sort compares; default: the text. */
  key?(p: Proc, m: Machine): number;
}

/** Share of a processor over its whole life, in thousandths: that is what ps means by %CPU. */
const perMille = (p: Proc, m: Machine) => {
  const life = Math.max(1000, m.now() - p.started);
  return Math.floor((m.procs.usedBy(p) * 1000) / life);
};
const tenth = (n: number) => `${Math.floor(n / 10)}.${n % 10}`;
const memory = (p: Proc, m: Machine) => Math.floor((p.rss * 1000) / m.hardware.memory);

const COLUMNS: Record<string, Column> = {
  pid: { head: 'PID', width: 7, value: (p) => String(p.pid), key: (p) => p.pid },
  ppid: { head: 'PPID', width: 7, value: (p) => String(p.ppid), key: (p) => p.ppid },
  user: { head: 'USER', width: 8, left: true, value: (p, m) => fit(m.users.userName(p.uid), 8) },
  uid: { head: 'UID', width: 5, value: (p) => String(p.uid), key: (p) => p.uid },
  group: { head: 'GROUP', width: 8, left: true, value: (p, m) => fit(m.users.groupName(m.users.user(p.uid)?.gid ?? 0), 8) },
  tname: { head: 'TTY', width: 8, left: true, value: (p) => p.tty ?? '?' },
  tty: { head: 'TT', width: 8, left: true, value: (p) => p.tty ?? '?' },
  time: { head: 'TIME', width: 8, value: (p, m) => hms(m.procs.usedBy(p)), key: (p, m) => m.procs.usedBy(p) },
  bsdtime: { head: 'TIME', width: 6, value: (p, m) => `${Math.floor(m.procs.usedBy(p) / 60_000)}:${pad(Math.floor(m.procs.usedBy(p) / 1000) % 60)}`, key: (p, m) => m.procs.usedBy(p) },
  comm: { head: 'COMMAND', width: 15, left: true, value: (p) => p.name },
  args: { head: 'COMMAND', width: 27, left: true, value: (p) => p.command },
  c: { head: 'C', width: 2, value: (p, m) => String(Math.min(99, Math.floor(perMille(p, m) / 10))), key: perMille },
  start_time: { head: 'START', width: 5, value: (p, m) => startTime(p.started, m.now()), key: (p) => p.started },
  lstart: { head: 'STARTED', width: 24, value: (p) => longDate(p.started), key: (p) => p.started },
  etime: { head: 'ELAPSED', width: 11, value: (p, m) => elapsed(m.now() - p.started), key: (p) => -p.started },
  etimes: { head: 'ELAPSED', width: 7, value: (p, m) => String(Math.floor((m.now() - p.started) / 1000)), key: (p) => -p.started },
  pcpu: { head: '%CPU', width: 4, value: (p, m) => tenth(perMille(p, m)), key: perMille },
  pmem: { head: '%MEM', width: 4, value: (p, m) => tenth(memory(p, m)), key: (p) => p.rss },
  vsz: { head: 'VSZ', width: 6, value: (p) => String(p.vsz), key: (p) => p.vsz },
  rss: { head: 'RSS', width: 5, value: (p) => String(p.rss), key: (p) => p.rss },
  space: { head: 'ADDR SZ', width: 7, value: (p) => `- ${String(Math.floor(p.vsz / 4)).padStart(5)}`, key: (p) => p.vsz },
  sz: { head: 'SZ', width: 5, value: (p) => String(Math.floor(p.vsz / 4)), key: (p) => p.vsz },
  stat: { head: 'STAT', width: 4, left: true, value: stat },
  s: { head: 'S', width: 1, left: true, value: (p) => p.state },
  ni: { head: 'NI', width: 3, value: (p) => (p.command.startsWith('[') && p.nice === -20 ? '-20' : String(p.nice)), key: (p) => p.nice },
  pri: { head: 'PRI', width: 3, value: (p) => String(19 - p.nice), key: (p) => p.nice },
  opri: { head: 'PRI', width: 3, value: (p) => String(80 + p.nice), key: (p) => p.nice },
  psr: { head: 'PSR', width: 3, value: (p, m) => String(p.pid % m.hardware.processors) },
  f: { head: 'F', width: 1, value: () => '4' },
  wchan: { head: 'WCHAN', width: 6, left: true, value: (p) => (p.state === 'R' ? '-' : p.state === 'T' ? 'do_sig' : 'hrtime') },
  unit: { head: 'UNIT', width: 31, left: true, value: (p) => p.unit ?? '-' },
};
const SAME: Record<string, string> = {
  cmd: 'args', command: 'args', ucmd: 'comm', ucomm: 'comm', fname: 'comm', '%cpu': 'pcpu', '%mem': 'pmem', cputime: 'time', euser: 'user', uname: 'user', ruser: 'user', euid: 'uid', ruid: 'uid', tt: 'tty', state: 's', nice: 'ni', rssize: 'rss', rsz: 'rss', vsize: 'vsz', start: 'start_time', stime: 'start_time', size: 'vsz', egroup: 'group', tid: 'pid', lwp: 'pid',
};
const HEADS: Record<string, string> = { cmd: 'CMD', ucmd: 'CMD', stime: 'STIME', ruser: 'RUSER', euser: 'EUSER', state: 'S', cputime: 'TIME', euid: 'EUID', ruid: 'RUID', nice: 'NI', rssize: 'RSS', size: 'SIZE', egroup: 'EGROUP', tid: 'TID', lwp: 'LWP' };

type Shown = Column & { id: string };
const col = (name: string, head?: string): Shown | null => {
  const id = SAME[name] ?? name;
  const c = Object.hasOwn(COLUMNS, id) ? COLUMNS[id]! : null;
  return c ? { ...c, id, head: head ?? HEADS[name] ?? c.head } : null;
};
const cols = (spec: string): Shown[] => spec.split(' ').map((s) => col(...(s.split('=') as [string, string?]))!);

const SIMPLE = cols('pid tname time comm=CMD');
const FULL = cols('user=UID pid ppid c stime tname time cmd');
const EXTRA = cols('user=UID pid ppid c sz rss psr stime tname time cmd');
const LONG = cols('f s uid pid ppid c opri ni space wchan tname time comm=CMD');
const BSD = cols('pid tname stat bsdtime args');
const USER = cols('user pid pcpu pmem vsz rss tname stat start_time bsdtime args');

const PS_USAGE = `
Usage:
 ps [options]

 Try 'ps --help <simple|list|output|threads|misc|all>'
  or 'ps --help <s|l|o|t|m|a>'
 for additional help text.

For more details see ps(1).
`;

class Wrong extends Error {}

export const ps: CommandSpec = {
  name: 'ps', builtin: false, act: 5,
  summary: 'show what is running',
  usage: 'ps [aux] [-ef] [-u USER] [-p PID]... [-o COLUMNS]',
  run(ctx) {
    try {
      return list(ctx);
    } catch (e) {
      if (!(e instanceof Wrong)) throw e;
      ctx.err(`error: ${e.message}\n${PS_USAGE}`);
      return 1;
    }
  },
};

function list(ctx: CommandContext): number {
  const { sh } = ctx;
  const m = sh.machine;
  const args = ctx.argv.slice(1);
  let columns: Shown[] | null = null;
  const own: Shown[] = [];
  const picks: ((p: Proc) => boolean)[] = [];
  let all = false;
  let not = false;
  let heads = true;
  let forest = false;
  let bsd = '';
  let wide = false;
  let sort: { c: Shown; down: boolean }[] = [];

  const words = (s: string) => s.split(/[,\s]+/).filter(Boolean);
  const numbers = (s: string) => words(s).map((w) => {
    if (!/^\d+$/.test(w)) throw new Wrong('process ID list syntax error');
    return Number(w);
  });
  const pids = (s: string) => {
    const n = numbers(s);
    picks.push((p) => n.includes(p.pid));
  };
  const users = (s: string) => {
    const ids = words(s).map((w) => {
      const u = /^\d+$/.test(w) ? Number(w) : m.users.userByName(w)?.uid;
      if (u === undefined) throw new Wrong('user name does not exist');
      return u;
    });
    picks.push((p) => ids.includes(p.uid));
  };
  const format = (s: string) => {
    for (const w of words(s)) {
      const eq = w.indexOf('=');
      const name = eq < 0 ? w : w.slice(0, eq);
      const c = col(name, eq < 0 ? undefined : w.slice(eq + 1));
      if (!c) throw new Wrong(`unknown user-defined format specifier "${name}"`);
      own.push(c);
    }
  };
  const order = (s: string) => {
    sort = words(s).map((w) => {
      const c = col(w.replace(/^[-+]/, ''));
      if (!c) throw new Wrong('unknown sort specifier');
      return { c, down: w.startsWith('-') };
    });
  };
  const value = (rest: string, i: number, what: string): [string, number] => {
    if (rest) return [rest, i];
    const v = args[i + 1];
    if (v === undefined) throw new Wrong(what);
    return [v, i + 1];
  };

  for (let i = 0; i < args.length; i++) {
    let a = args[i]!;
    if (a === '-aux' || a === '-auxf' || a === '-auxw' || a === '-auxww') a = a.slice(1); // what everybody types; ps understands it too
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      const name = eq < 0 ? a.slice(2) : a.slice(2, eq);
      const take = (what: string) => {
        if (eq >= 0) return a.slice(eq + 1);
        let v: string;
        [v, i] = value('', i, what);
        return v;
      };
      if (name === 'help') {
        ctx.out(PS_USAGE);
        return 0;
      }
      if (name === 'pid') pids(take('list of process IDs must follow --pid'));
      else if (name === 'ppid') {
        const n = numbers(take('list of process IDs must follow --ppid'));
        picks.push((p) => n.includes(p.ppid));
      } else if (name === 'user' || name === 'User') users(take('list of users must follow --user'));
      else if (name === 'format') format(take('format specification must follow --format'));
      else if (name === 'sort') order(take('long sort specification must follow \'--sort\''));
      else if (/^no-?head(er|ers|ing|ings)$/.test(name)) heads = false;
      else if (name === 'headers' || name === 'cols' || name === 'columns' || name === 'width') void (eq < 0 && name !== 'headers' && i++);
      else if (name === 'forest') forest = true;
      else if (name === 'deselect') not = true;
      else throw new Wrong('unknown gnu long option');
    } else if (a.startsWith('-') && a.length > 1) {
      for (let k = 1; k < a.length; k++) {
        const c = a[k]!;
        const rest = a.slice(k + 1);
        const take = (what: string): string => {
          let v: string;
          [v, i] = value(rest, i, what);
          k = a.length;
          return v;
        };
        if (c === 'e' || c === 'A') all = true;
        else if (c === 'a') picks.push((p) => p.tty !== null && !p.marks.includes('s'));
        else if (c === 'd') picks.push((p) => !p.marks.includes('s'));
        else if (c === 'f') columns = FULL;
        else if (c === 'F') columns = EXTRA;
        else if (c === 'l') columns = LONG;
        else if (c === 'N') not = true;
        else if (c === 'H') forest = true;
        else if (c === 'w' || c === 'L' || c === 'T') wide ||= c === 'w';
        else if (c === 'p' || c === 'q') pids(take('list of process IDs must follow -p'));
        else if (c === 'u' || c === 'U') users(take(`list of users must follow -${c}`));
        else if (c === 'C') {
          const names = words(take('list of command names must follow -C')).map((n) => n.slice(0, 15));
          picks.push((p) => names.includes(p.name));
        } else if (c === 't') {
          const ts = words(take('list of terminals (pty, tty...) must follow -t'));
          picks.push((p) => ts.some((t) => p.tty === t || p.tty === `tty${t}` || p.tty === `pts/${t}`));
        } else if (c === 'o') format(take('format specification must follow -o'));
        else throw new Wrong('unsupported SysV option');
      }
    } else if (/^\d/.test(a)) {
      pids(a);
      bsd ||= ' ';
    } else {
      for (let k = 0; k < a.length; k++) {
        const c = a[k]!;
        const rest = a.slice(k + 1);
        if (c === 'p' || c === 'o' || c === 'O' || c === 'U') {
          let v: string;
          [v, i] = value(rest, i, c === 'p' ? 'list of process IDs must follow p' : 'format specification must follow o');
          if (c === 'p') pids(v);
          else if (c === 'U') users(v);
          else format(v);
          bsd += ' ';
          break;
        }
        if (c === 'f') forest = true;
        else if (c === 'w') wide = true;
        else if (!'axuerlhS'.includes(c)) throw new Wrong('unsupported option (BSD syntax)');
        bsd += c;
      }
    }
  }
  if (bsd.includes('h')) heads = false;
  if (bsd.includes('u')) columns = USER;
  else if (bsd && !columns) columns = BSD;
  const mine = m.procs.all();
  // "ps" alone: what this user runs at this terminal; a: at any terminal; x: without one, too
  const a = bsd.includes('a');
  const x = bsd.includes('x');
  let pick = (p: Proc) => all || picks.some((f) => f(p));
  if (!all && !picks.length) {
    if (a || x) pick = (p) => (a || p.uid === sh.uid) && (x || p.tty !== null);
    else if (bsd) pick = (p) => p.uid === sh.uid && p.tty !== null;
    else pick = (p) => p.uid === sh.uid && p.tty === sh.tty;
  } else if (a && x) pick = () => true;
  let shown = mine.filter((p) => pick(p) !== not);
  if (bsd.includes('r')) shown = shown.filter((p) => p.state === 'R');

  const by = (c: Shown) => (p: Proc, q: Proc) => (c.key ? c.key(p, m) - c.key(q, m) : cSort(c.value(p, m), c.value(q, m)));
  for (const s of [...sort].reverse()) shown.sort((p, q) => (s.down ? by(s.c)(q, p) : by(s.c)(p, q)));

  // ---- a family tree: children under their parents, except those of process 1
  const branch = new Map<Proc, string>();
  if (forest) {
    const set = new Set(shown);
    const out: Proc[] = [];
    const add = (p: Proc, lead: string, own: string) => {
      out.push(p);
      branch.set(p, own);
      const kids = shown.filter((c) => c.ppid === p.pid && c !== p && set.has(c));
      kids.forEach((c, i) => {
        if (p.pid === 1) add(c, '', '');
        else add(c, lead + (i === kids.length - 1 ? '    ' : ' |  '), `${lead} \\_ `);
      });
    };
    for (const p of [...shown]) if (!shown.some((q) => q.pid === p.ppid) && !branch.has(p)) add(p, '', '');
    shown = out;
  }

  const use = own.length ? own : (columns ?? SIMPLE);
  const line = (cells: string[]) =>
    cells.map((c, i) => (i === cells.length - 1 && use[i]!.left ? c : use[i]!.left ? c.padEnd(use[i]!.width) : c.padStart(use[i]!.width))).join(' ');
  const cut = (s: string) => (ctx.isTTY && !wide ? s.slice(0, sh.columns) : s);
  if (heads && use.some((c) => c.head)) ctx.out(`${cut(line(use.map((c) => c.head)).trimEnd())}\n`);
  for (const p of shown) ctx.out(`${cut(line(use.map((c) => (c.id === 'args' || c.id === 'comm' ? (branch.get(p) ?? '') : '') + c.value(p, m))))}\n`);
  return shown.length ? 0 : 1;
}

// ------------------------------------------------------------------------------ pgrep, pkill

function seek(ctx: CommandContext, name: 'pgrep' | 'pkill'): { found: Proc[]; flags: Set<string>; signal: number; values: Map<string, string[]> } | number {
  const { sh } = ctx;
  const m = sh.machine;
  let signal = 15;
  const args = ctx.argv.slice(1).filter((a, i) => {
    // pkill -9, pkill -KILL
    if (name !== 'pkill' || i > 0 || !/^-./.test(a)) return true;
    const s = signalOf(a.slice(1));
    if (s === null || /^-[a-z]$/i.test(a)) return true;
    signal = s;
    return false;
  });
  const opt = getopt(name, args, {
    flags: name === 'pgrep' ? 'lavcfinox' : 'ecfinoxv', args: name === 'pgrep' ? 'dPutUGs' : 'PutUGs',
    long: { 'list-name': 'l', 'list-full': 'a', inverse: 'v', count: 'c', full: 'f', 'ignore-case': 'i', newest: 'n', oldest: 'o', exact: 'x', delimiter: 'd', parent: 'P', euid: 'u', uid: 'U', terminal: 't', echo: 'e', signal: 's' },
    usageExit: 2,
  });
  if (!opt.ok) {
    ctx.err(opt.message.replace(/Try [^]*$/, `\nUsage:\n ${name} [options] <pattern>\n\nTry "man ${name}" for the options NeonOS knows.\n`));
    return 2;
  }
  if (opt.help) {
    ctx.out(helpText(name));
    return 0;
  }
  const { flags, values, operands } = opt;
  if (values.has('s') && name === 'pkill') {
    const s = signalOf(values.get('s')!.at(-1)!);
    if (s === null) {
      ctx.err(`pkill: Unknown signal "${values.get('s')!.at(-1)!}".\n`);
      return 2;
    }
    signal = s;
  }
  const lists = (k: string) => (values.get(k) ?? []).flatMap((v) => v.split(','));
  const tests: ((p: Proc) => boolean)[] = [];
  for (const k of ['u', 'U']) {
    const ids: number[] = [];
    for (const w of lists(k)) {
      const u = /^\d+$/.test(w) ? Number(w) : m.users.userByName(w)?.uid;
      if (u === undefined) {
        ctx.err(`${name}: invalid user name: ${w}\n`);
        return 2;
      }
      ids.push(u);
    }
    if (ids.length) tests.push((p) => ids.includes(p.uid));
  }
  if (values.has('P')) tests.push((p) => lists('P').includes(String(p.ppid)));
  if (values.has('t')) tests.push((p) => lists('t').includes(p.tty ?? '-'));
  if (operands.length > 1) {
    ctx.err(`${name}: only one pattern can be provided\nTry \`${name} --help' for more information.\n`);
    return 2;
  }
  const [pattern] = operands;
  if (pattern === undefined && !tests.length) {
    ctx.err(`${name}: no matching criteria specified\nTry \`${name} --help' for more information.\n`);
    return 2;
  }
  const full = flags.has('f');
  if (pattern !== undefined && !full && pattern.length > 15 && !/[[\]().*+?|\\^$]/.test(pattern)) {
    ctx.err(`${name}: pattern that searches for process name longer than 15 characters will result in zero matches\nTry \`${name} -f' option to match against the complete command line.\n`);
    return 1;
  }
  if (pattern !== undefined) {
    let re: RegExp;
    try {
      re = new RegExp(flags.has('x') ? `^(?:${pattern})$` : pattern, flags.has('i') ? 'i' : '');
    } catch {
      ctx.err(`${name}: Invalid regular expression\n`);
      return 2;
    }
    tests.push((p) => re.test(full ? p.command : p.name));
  }
  let found = m.procs.all().filter((p) => p !== ctx.proc && tests.every((t) => t(p)) !== flags.has('v'));
  const byAge = (p: Proc, q: Proc) => p.started - q.started || p.pid - q.pid;
  if (flags.has('n')) found = [...found].sort(byAge).slice(-1);
  if (flags.has('o')) found = [...found].sort(byAge).slice(0, 1);
  return { found, flags, signal, values };
}

export const pgrep: CommandSpec = {
  name: 'pgrep', builtin: false, act: 5,
  summary: 'find process numbers by name',
  usage: 'pgrep [-la] [-f] [-u USER] PATTERN',
  run(ctx) {
    const r = seek(ctx, 'pgrep');
    if (typeof r === 'number') return r;
    if (r.flags.has('c')) ctx.out(`${r.found.length}\n`);
    else if (r.found.length) {
      const sep = r.values.get('d')?.at(-1) ?? '\n';
      ctx.out(`${r.found.map((p) => (r.flags.has('a') ? `${p.pid} ${p.command}` : r.flags.has('l') ? `${p.pid} ${p.name}` : p.pid)).join(sep)}\n`);
    }
    return r.found.length ? 0 : 1;
  },
};

export const pkill: CommandSpec = {
  name: 'pkill', builtin: false, act: 5,
  summary: 'send a signal to processes by name',
  usage: 'pkill [-SIGNAL] [-f] [-u USER] PATTERN',
  run(ctx) {
    const r = seek(ctx, 'pkill');
    if (typeof r === 'number') return r;
    let hit = 0;
    for (const p of r.found) {
      const why = ctx.sh.machine.procs.signal(p.pid, r.signal, ctx.sh.cred);
      if (why === 'EPERM') ctx.err(`pkill: killing pid ${p.pid} failed: Operation not permitted\n`);
      else {
        hit++;
        if (r.flags.has('e')) ctx.out(`${p.name} killed (pid ${p.pid})\n`);
      }
    }
    if (r.flags.has('c')) ctx.out(`${r.found.length}\n`);
    return hit ? 0 : 1;
  },
};

// ------------------------------------------------------------------------------ sleep

export const sleep: CommandSpec = {
  name: 'sleep', builtin: false, act: 5,
  summary: 'wait for some time',
  usage: 'sleep NUMBER[smhd]...',
  *run(ctx): Run {
    const opt = getopt('sleep', ctx.argv.slice(1), { flags: '' });
    if (!opt.ok) {
      ctx.err(opt.message);
      return opt.exit;
    }
    if (opt.help) {
      ctx.out(helpText('sleep'));
      return 0;
    }
    if (!opt.operands.length) {
      ctx.err("sleep: missing operand\nTry 'sleep --help' for more information.\n");
      return 1;
    }
    let ms = 0;
    let bad = false;
    for (const o of opt.operands) {
      const m = /^(\d+\.?\d*|\.\d+)([smhd]?)$/.exec(o);
      if (o === 'infinity' || o === 'inf') ms = Infinity;
      else if (!m) {
        ctx.err(`sleep: invalid time interval ‘${o}’\n`);
        bad = true;
      } else ms += Number(m[1]) * { '': 1000, s: 1000, m: 60_000, h: 3_600_000, d: DAY }[m[2] as '' | 's' | 'm' | 'h' | 'd'];
    }
    if (bad) {
      ctx.err("Try 'sleep --help' for more information.\n");
      return 1;
    }
    if (ms > 0) yield { kind: 'sleep', until: ctx.sh.machine.now() + ms };
    return 0;
  },
};
