/**
 * ssh, scp and ssh-keygen between NeonOS machines (src/sim/network). Everything happens inside the
 * simulation: "connecting" means looking the other Machine object up and opening a Session on it.
 * Messages match OpenSSH 9.6, checked against real machines: tests/unit/fixtures/network.json.
 *
 * Deliberate differences (docs/COMMANDS.md): NeonOS terminals can't answer questions, so a machine
 * met for the first time is accepted (ssh's own StrictHostKeyChecking=accept-new) and there are no
 * passwords, only keys; tunnels, forwarding and ssh's settings files are not simulated.
 */
import type { CommandContext, CommandSpec } from './types';
import { registryFor } from './index';
import { helpText } from './manpages';
import { cp, joinShown } from './files';
import { isSimError, STRERROR } from '../errors';
import { basename, dirname, parts } from '../path';
import { Vfs, byteLength, type Cred } from '../vfs';
import { Session, type Machine } from '../machine';
import { cSort, expandWord } from '../shell/expand';
import { run } from '../shell/exec';
import { formatIp, parseIp } from '../network/ipv4';
import { resolveHost } from '../network/hosts';
import { authorises, fingerprint, keyIn } from '../network/keys';

const MAX_DEPTH = 12;

interface Target {
  user: string;
  host: string;
  port: number;
  /** Key files given with -i. */
  keys: string[];
  quiet: boolean;
}

interface Connection {
  machine: Machine;
  uid: number;
  alive(): boolean;
}

const why = (e: unknown): string => {
  if (isSimError(e)) return STRERROR[e.code];
  throw e;
};

/** Where ssh keeps a user's keys: the home folder from the user list, whatever $HOME says. */
const sshDir = (sh: Session) => `${sh.user.home === '/' ? '' : sh.user.home}/.ssh`;

const BANNER = (text: string) => `${'@'.repeat(59)}\n${text}\n${'@'.repeat(59)}\n`;

/** Everything up to being logged in. Prints what ssh prints; null when it didn't work (exit 255). */
function connect(ctx: CommandContext, t: Target): Connection | null {
  const { sh } = ctx;
  const m = sh.machine;
  const say = (s: string) => !t.quiet && ctx.err(s);
  const keys = t.keys.filter((k) => {
    const there = m.vfs.exists(Vfs.abs(sh.cwd, k), sh.cred);
    if (!there) say(`Warning: Identity file ${k} not accessible: No such file or directory.\n`);
    return there;
  });

  const dst = resolveHost(m, t.host);
  if (!dst) {
    ctx.err(`ssh: Could not resolve hostname ${t.host.toLowerCase()}: Name or service not known\n`);
    return null;
  }
  const line = m.network ? m.network.dial(m, dst.ip, t.port) : { error: 'Network is unreachable' };
  if ('error' in line) {
    ctx.err(`ssh: connect to host ${t.host.toLowerCase()} port ${t.port}: ${line.error}\n`);
    return null;
  }
  const other = line.machine;
  if (!knownHost(ctx, t, other, say)) return null;

  const uid = login(ctx, t, other, keys, say);
  if (uid === null) {
    ctx.err(`${t.user}@${t.host.toLowerCase()}: Permission denied (publickey).\n`);
    return null;
  }
  return {
    machine: other, uid,
    alive: () => {
      const now = m.network!.dial(m, dst.ip, t.port);
      return 'machine' in now && now.machine === other;
    },
  };
}

/** Is it the machine it was last time? ~/.ssh/known_hosts remembers. */
function knownHost(ctx: CommandContext, t: Target, other: Machine, say: (s: string) => void): boolean {
  const { vfs } = ctx.sh.machine;
  const { cred } = ctx.sh;
  const dir = sshDir(ctx.sh);
  const file = `${dir}/known_hosts`;
  const name = t.port === 22 ? t.host.toLowerCase() : `[${t.host.toLowerCase()}]:${t.port}`;
  let lines: string[] = [];
  try {
    lines = vfs.readFile(file, cred).split('\n');
  } catch (e) {
    why(e); // none yet, or not readable: nobody is known
  }
  const mine = lines.map((l, i) => ({ n: i + 1, f: l.trim().split(/\s+/) })).filter((l) => l.f[0]?.split(',').includes(name));
  if (mine.some((l) => `${l.f[1]} ${l.f[2]}` === other.hostKey)) return true;
  if (mine.length) {
    ctx.err(
      `${BANNER('@    WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!     @')}IT IS POSSIBLE THAT SOMEONE IS DOING SOMETHING NASTY!\n` +
      'Someone could be eavesdropping on you right now (man-in-the-middle attack)!\nIt is also possible that a host key has just been changed.\n' +
      `The fingerprint for the ED25519 key sent by the remote host is\n${fingerprint(other.hostKey)}.\nPlease contact your system administrator.\n` +
      `Add correct host key in ${file} to get rid of this message.\nOffending ED25519 key in ${file}:${mine[0]!.n}\n  remove with:\n  ssh-keygen -f '${file}' -R '${name}'\n` +
      `Host key for ${name} has changed and you have requested strict checking.\nHost key verification failed.\n`,
    );
    return false;
  }
  try {
    if (!vfs.exists(dir, cred)) {
      vfs.mkdir(dir, cred);
      vfs.chmod(dir, 0o700, cred);
    }
    vfs.writeFile(file, `${name} ${other.hostKey}\n`, cred, { append: true });
    say(`Warning: Permanently added '${name}' (ED25519) to the list of known hosts.\n`);
  } catch (e) {
    why(e);
    say(`Failed to add the host to the list of known hosts (${file}).\n`);
  }
  return true;
}

/** Does one of my keys open that account? Returns its user id. */
function login(ctx: CommandContext, t: Target, other: Machine, given: string[], say: (s: string) => void): number | null {
  const { sh } = ctx;
  const { vfs } = sh.machine;
  const standard = ['id_rsa', 'id_ecdsa', 'id_ed25519'].map((n) => `${sshDir(sh)}/${n}`).filter((p) => vfs.exists(p, sh.cred));
  const user = other.users.userByName(t.user);
  const allowed = user ? authorizedKeys(other, user.uid, user.home) : '';
  let uid: number | null = null;
  for (const shown of given.length ? given : standard) {
    if (uid !== null) break;
    const abs = Vfs.abs(sh.cwd, shown);
    const load = (reason: string) => say(`Load key "${shown}": ${reason}\n`);
    try {
      const text = vfs.readFile(abs, sh.cred);
      const st = vfs.stat(abs, sh.cred);
      if (st.uid === sh.uid && (st.mode & 0o077) !== 0) {
        ctx.err(
          `${BANNER('@         WARNING: UNPROTECTED PRIVATE KEY FILE!          @')}Permissions 0${(st.mode & 0o777).toString(8).padStart(3, '0')} for '${shown}' are too open.\n` +
          'It is required that your private key files are NOT accessible by others.\nThis private key will be ignored.\n',
        );
        load('bad permissions');
        continue;
      }
      const k = keyIn(text);
      if (!k?.secret) load('invalid format');
      else if (user && authorises(allowed, k.key)) uid = user.uid;
    } catch (e) {
      load(why(e));
    }
  }
  return uid;
}

/** The keys an account accepts. ssh ignores the list if anyone but the owner could have changed it. */
function authorizedKeys(m: Machine, uid: number, home: string): string {
  const file = `${home === '/' ? '' : home}/.ssh/authorized_keys`;
  try {
    for (const p of [file, dirname(file), home]) {
      const st = m.vfs.stat(p);
      if ((st.uid !== uid && st.uid !== 0) || (st.mode & 0o022) !== 0) return '';
    }
    return m.vfs.readFile(file, m.cred(uid), { peek: true });
  } catch (e) {
    why(e);
    return '';
  }
}

function openSession(ctx: CommandContext, c: Connection): Session {
  const s = new Session(c.machine, c.uid);
  s.columns = ctx.sh.columns;
  if (s.cwd !== s.user.home) ctx.err(`Could not chdir to home directory ${s.user.home}: No such file or directory\n`);
  const src = resolveSource(ctx.sh.machine, c.machine);
  if (src) s.env.set('SSH_CLIENT', `${src} 50122 22`);
  return s;
}

function resolveSource(from: Machine, to: Machine): string | null {
  const dst = to.net?.ifaces.find((i) => i.up && i.addrs.length)?.addrs[0]?.ip;
  const hop = dst === undefined ? null : from.net?.lookup(dst);
  return hop ? formatIp(hop.src) : null;
}

interface Options {
  /** Letters that take a value, and what to do with it. */
  values: Record<string, (v: string) => string | void>;
  flags: Record<string, () => void>;
  /** Real options NeonOS leaves out. */
  others: string;
  /** Stop at the first operand after the host (ssh: the rest is the command). */
  operands: number;
}

/** OpenSSH's option parsing. Returns the operands, or the complaint. */
function options(args: string[], o: Options): { rest: string[] } | { bad: string; unknown: boolean } {
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (!a.startsWith('-') || a === '-') {
      rest.push(a);
      if (rest.length === o.operands) return { rest: [...rest, ...args.slice(i + 1)] };
      continue;
    }
    if (a === '--') return { rest: [...rest, ...args.slice(i + 1)] };
    for (let j = 1; j < a.length; j++) {
      const c = a[j]!;
      if (o.flags[c]) o.flags[c]();
      else if (o.values[c]) {
        const v = j + 1 < a.length ? a.slice(j + 1) : args[++i];
        if (v === undefined) return { bad: `option requires an argument -- ${c}`, unknown: true };
        const bad = o.values[c](v);
        if (bad) return { bad, unknown: false };
        break;
      } else if (o.others.includes(c)) return { bad: `NeonOS doesn't simulate -${c}`, unknown: false };
      else return { bad: `unknown option -- ${c}`, unknown: true };
    }
  }
  return { rest };
}

const nothing = () => undefined;
const port = (set: (n: number) => void) => (v: string) => {
  if (!/^\d+$/.test(v) || Number(v) < 1 || Number(v) > 65535) return `Bad port '${v}'`;
  set(Number(v));
};

// ------------------------------------------------------------------------------ ssh

const SSH_USAGE = 'usage: ssh [-qTt] [-i KEYFILE] [-l USER] [-p PORT] [USER@]HOST [COMMAND [ARGUMENT ...]]\n';

export const ssh: CommandSpec = {
  name: 'ssh',
  builtin: false,
  summary: 'work on another machine from here',
  usage: 'ssh [OPTION]... [USER@]HOST [COMMAND]',
  act: 4,
  run(ctx) {
    if (ctx.argv[1] === '--help') {
      ctx.out(helpText('ssh'));
      return 0;
    }
    const t: Target = { user: '', host: '', port: 22, keys: [], quiet: false };
    let tty: boolean | null = null;
    const o = options(ctx.argv.slice(1), {
      operands: 1,
      flags: { q: () => (t.quiet = true), t: () => (tty = true), T: () => (tty = false), n: nothing, x: nothing, a: nothing, C: nothing, 4: nothing },
      values: { i: (v) => void t.keys.push(v), l: (v) => void (t.user = v), p: port((n) => (t.port = n)), o: nothing },
      others: '6AfGgKkMNsVvXYyBbcDEeFIJLmOPQRSWw',
    });
    if ('bad' in o) {
      ctx.err(o.unknown ? `${o.bad}\n${SSH_USAGE}` : `ssh: ${o.bad}\n`);
      return 255;
    }
    const [where, ...words] = o.rest;
    if (!where) {
      ctx.err(SSH_USAGE);
      return 255;
    }
    const at = where.lastIndexOf('@');
    t.host = where.slice(at + 1);
    t.user = at > 0 ? where.slice(0, at) : t.user || ctx.sh.user.name;
    if (ctx.depth >= MAX_DEPTH) {
      ctx.err('ssh: too many machines inside each other\n');
      return 255;
    }

    const command = words.join(' ');
    const piped = ctx.stdin;
    if (!command && piped === null && !ctx.login) {
      ctx.err(`ssh: NeonOS can only open a session from the prompt. Here, say what to run: ssh ${where} COMMAND\n`);
      return 255;
    }
    if (piped !== null && (tty === true || (tty === null && !command)) && !t.quiet) ctx.err('Pseudo-terminal will not be allocated because stdin is not a terminal.\n');
    const c = connect(ctx, t);
    if (!c) return 255;
    const session = openSession(ctx, c);

    if (!command && piped === null) {
      const { vfs } = c.machine;
      if (vfs.exists('/etc/motd') && !vfs.isDir('/etc/motd')) ctx.out(vfs.readFile('/etc/motd'));
      ctx.login!({ session, name: t.host.toLowerCase(), alive: () => c.alive() });
      return 0;
    }
    let exit = 0;
    // one line given as arguments, or a list of lines through the pipe
    for (const [i, line] of (command ? [command] : piped!.split('\n')).entries()) {
      const r = run(line, session, registryFor(c.machine), { tty: false, depth: ctx.depth + 1, stdin: command ? piped : '' });
      for (const e of r.events) ctx[e.stream](e.text.replace(/^bash: /gm, `bash: line ${i + 1}: `));
      exit = r.exit;
      if (r.quit !== undefined) break;
    }
    if (tty && command && ctx.isTTY) ctx.err(`Connection to ${t.host.toLowerCase()} closed.\n`);
    return exit;
  },
};

// ------------------------------------------------------------------------------ ssh-keygen

export const sshKeygen: CommandSpec = {
  name: 'ssh-keygen',
  builtin: false,
  summary: 'show a key’s fingerprint, or forget a machine',
  usage: 'ssh-keygen -l -f FILE | -R HOST [-f FILE]',
  act: 4,
  run(ctx) {
    const { sh } = ctx;
    const { vfs } = sh.machine;
    if (ctx.argv[1] === '--help') {
      ctx.out(helpText('ssh-keygen'));
      return 0;
    }
    let file: string | null = null;
    let forget: string | null = null;
    let list = false;
    const o = options(ctx.argv.slice(1), {
      operands: Infinity,
      flags: { l: () => (list = true), q: nothing },
      values: { f: (v) => void (file = v), R: (v) => void (forget = v) },
      others: 'ABCDEFGHIKLMNOPQSTUVXYZabcdeghikmnoprstuvwyz',
    });
    if ('bad' in o || o.rest.length || (!list && forget === null)) {
      ctx.err('bad' in o ? `ssh-keygen: ${o.bad}\n` : 'ssh-keygen: NeonOS only simulates -l (show a fingerprint) and -R (forget a machine)\n');
      return 255;
    }
    if (forget !== null) {
      const f: string = file ?? `${sshDir(sh)}/known_hosts`;
      const abs = Vfs.abs(sh.cwd, f);
      try {
        const text = vfs.readFile(abs, sh.cred);
        const lines = text.split('\n');
        const hit = (l: string) => l.trim().split(/\s+/)[0]!.split(',').includes(forget!.toLowerCase());
        if (!lines.some(hit)) {
          ctx.err(`Host ${forget} not found in ${f}\n`);
          return 0;
        }
        lines.forEach((l, i) => hit(l) && ctx.out(`# Host ${forget} found: line ${i + 1}\n`));
        for (const [p, content] of [[`${abs}.old`, text], [abs, lines.filter((l) => !hit(l)).join('\n')]] as const) {
          vfs.writeFile(p, content, sh.cred);
          vfs.chmod(p, 0o600, sh.cred);
        }
        ctx.out(`${f} updated.\nOriginal contents retained as ${f}.old\n`);
        return 0;
      } catch (e) {
        ctx.err(`Cannot stat ${f}: ${why(e)}\n`);
        return 255;
      }
    }
    const f: string = file ?? `${sshDir(sh)}/id_ed25519`;
    try {
      const text = vfs.readFile(Vfs.abs(sh.cwd, f), sh.cred);
      const one = keyIn(text);
      const found = one ? [one] : text.split('\n').flatMap((l) => {
        // a line of known_hosts: the machine's name, then its key
        const m = /^(\S+) (ssh-ed25519 \S+)/.exec(l);
        const k = m && keyIn(m[2]!);
        return k ? [{ ...k, comment: m[1]! }] : [];
      });
      for (const k of found) ctx.out(`256 ${fingerprint(k.key)} ${k.comment} (ED25519)\n`);
      if (!found.length) ctx.err(`${f} is not a public key file.\n`);
      return found.length ? 0 : 255;
    } catch (e) {
      ctx.err(`ssh-keygen: ${f}: ${why(e)}\n`);
      return 255;
    }
  },
};

// ------------------------------------------------------------------------------ scp

const SCP_USAGE = 'usage: scp [-pqr] [-i KEYFILE] [-P PORT] SOURCE ... TARGET\n       (a file on another machine is written [USER@]HOST:PATH)\n';

/** One end of a copy: a machine's files as one of its users sees them. */
interface Place {
  vfs: Vfs;
  cred: Cred;
  cwd: string;
  session: Session;
  conn: Connection | null;
}

/** "[user@]host:path", unless a / comes before the colon. */
function remote(arg: string): { user: string; host: string; path: string } | null {
  const m = /^(?:([^/:]*)@)?([^/:@]+):(.*)$/s.exec(arg);
  return m ? { user: m[1] ?? '', host: m[2]!, path: m[3]! } : null;
}

export const scp: CommandSpec = {
  name: 'scp',
  builtin: false,
  summary: 'copy files to or from another machine',
  usage: 'scp [OPTION]... [[USER@]HOST:]SOURCE... [[USER@]HOST:]TARGET',
  act: 4,
  run(ctx) {
    const { sh } = ctx;
    if (ctx.argv[1] === '--help') {
      ctx.out(helpText('scp'));
      return 0;
    }
    let deep = false;
    const t: Target = { user: '', host: '', port: 22, keys: [], quiet: false };
    const o = options(ctx.argv.slice(1), {
      operands: Infinity,
      flags: { r: () => (deep = true), q: () => (t.quiet = true), p: nothing, C: nothing, B: nothing, 3: nothing, 4: nothing, s: nothing },
      values: { i: (v) => void t.keys.push(v), P: port((n) => (t.port = n)), o: nothing },
      others: '6AORTvcDFJlSX',
    });
    if ('bad' in o) {
      ctx.err(o.unknown ? `scp: ${o.bad}\n${SCP_USAGE}` : `scp: ${o.bad}\n`);
      return 1;
    }
    if (o.rest.length < 2) {
      ctx.err(SCP_USAGE);
      return 1;
    }
    const sources = o.rest.slice(0, -1);
    const to = remote(o.rest.at(-1)!);
    const here: Place = { vfs: sh.machine.vfs, cred: sh.cred, cwd: sh.cwd, session: sh, conn: null };
    const open = new Map<string, Place | null>();
    /** One connection for each account, however many files. */
    const place = (r: { user: string; host: string } | null): Place | null => {
      if (!r) return here;
      const user = r.user || sh.user.name;
      const id = `${user}@${r.host}`;
      if (!open.has(id)) {
        const conn = connect(ctx, { ...t, user, host: r.host });
        if (!conn) ctx.err('scp: Connection closed\n');
        const session = conn && new Session(conn.machine, conn.uid);
        open.set(id, session && { vfs: conn.machine.vfs, cred: session.cred, cwd: session.cwd, session, conn });
      }
      return open.get(id)!;
    };

    // between two names on this machine, scp simply runs cp
    if (!to && !sources.some(remote)) {
      const args = [...(deep ? ['-r'] : []), '--', ...sources, o.rest.at(-1)!];
      return cp.run({ ...ctx, argv: ['cp', ...args] });
    }
    const target = to ? to.path || '.' : o.rest.at(-1)!;
    if (!to && sources.length > 1 && !here.vfs.isDir(Vfs.abs(here.cwd, target), here.cred)) {
      ctx.err(`${target}: ${here.vfs.exists(Vfs.abs(here.cwd, target), here.cred) ? STRERROR.ENOTDIR : STRERROR.ENOENT}\n`);
      return 1;
    }
    let exit = 0;
    for (const s of sources) {
      const from = remote(s);
      if (!from) {
        // a local name that isn't there is noticed before connecting
        if (!here.vfs.exists(Vfs.abs(here.cwd, s), here.cred)) {
          ctx.err(`scp: stat local "${s}": No such file or directory\n`);
          exit = 255;
          continue;
        }
        const there = place(to);
        if (!there) return 255;
        if (exit === 255) continue; // after a missing file the real scp copies nothing more
        if (!upload(ctx, here, s, there, target, deep, t.quiet)) exit ||= 1;
        continue;
      }
      const there = place(to);
      const src = there && place(from);
      if (!there || !src) return 255;
      const names = globRemote(src, from.path || '.');
      if (!names.length) {
        ctx.err(`scp: ${from.path}: No such file or directory\n`);
        exit ||= 1;
      }
      for (const n of names) if (!download(ctx, src, n, there, target, deep, t.quiet)) exit ||= 1;
    }
    return exit;
  },
};

/** A name on the other machine may hold * and ?: that machine's files decide. */
function globRemote(p: Place, path: string): string[] {
  const found = /[*?[]/.test(path) ? expandWord([{ text: path, quote: 'none' }], p.session) : [path];
  return found.filter((f) => p.vfs.exists(Vfs.abs(p.cwd, f), p.cred));
}

/** Copies one file's bytes; the answer is null, or the side that refused and why. */
function copyFile(ctx: CommandContext, from: Place, src: string, to: Place, dst: string, shown: string, quiet: boolean): { side: 'read' | 'write'; why: string } | null {
  let text: string;
  let mode: number;
  try {
    text = from.vfs.readFile(src, from.cred);
    mode = from.vfs.stat(src, from.cred).mode & 0o777;
  } catch (e) {
    return { side: 'read', why: why(e) };
  }
  try {
    to.vfs.writeFile(dst, text, to.cred, { mode: mode & ~0o022 });
  } catch (e) {
    return { side: 'write', why: why(e) };
  }
  if (ctx.isTTY && !quiet) ctx.out(meter(ctx, shown, byteLength(text), from, to));
  return null;
}

/** scp's progress line, already at 100%. */
function meter(ctx: CommandContext, name: string, bytes: number, from: Place, to: Place): string {
  const conn = (from.conn ?? to.conn)!;
  const a = ctx.sh.machine;
  const dst = conn.machine.net?.ifaces.flatMap((i) => i.addrs)[0]?.ip ?? parseIp('127.0.0.1')!;
  const way = a.network?.roundTrip(a, dst);
  const ms = way?.ok ? Math.max(0.1, way.ms) : 1;
  const rate = Math.min(999.9, bytes / 1024 / (ms / 1000));
  const size = bytes < 10000 ? `${String(bytes).padStart(4)}  ` : `${String(Math.round(bytes / 1024)).padStart(4)}KB`;
  const width = Math.max(10, ctx.sh.columns - 35);
  return `${name.slice(0, width).padEnd(width)} 100% ${size} ${rate.toFixed(1).padStart(5)}KB/s   00:00    \n`;
}

const childNames = (p: Place, dir: string) => p.vfs.readdir(dir, p.cred).sort(cSort);

function upload(ctx: CommandContext, from: Place, src: string, to: Place, target: string, deep: boolean, quiet: boolean): boolean {
  const srcAbs = Vfs.abs(from.cwd, src);
  const dir = from.vfs.isDir(srcAbs, from.cred);
  const into = to.vfs.isDir(Vfs.abs(to.cwd, target), to.cred);
  const failed = (kind = 'file') => {
    ctx.err(`scp: failed to upload ${kind} ${src} to ${target}\n`);
    return false;
  };
  if (dir && !deep) {
    ctx.err(`scp: local "${src}" is not a regular file\n`);
    return failed();
  }
  if (!dir) {
    const shown = into ? (target === '.' ? basename(src) : joinShown(target, basename(src))) : target;
    if (!into && target.endsWith('/')) {
      ctx.err(`scp: dest open "${target}": Failure\n`);
      return failed();
    }
    const bad = copyFile(ctx, from, srcAbs, to, Vfs.abs(to.cwd, shown), basename(src), quiet);
    if (!bad) return true;
    ctx.err(bad.side === 'read' ? `scp: open local "${src}": ${bad.why}\n` : `scp: dest open "${shown}": ${bad.why}\n`);
    return failed();
  }
  const top = into ? joinShown(target, basename(src)) : target;
  const topAbs = Vfs.abs(to.cwd, top);
  if (!to.vfs.isDir(dirname(topAbs), to.cred)) {
    ctx.err(`scp: realpath ${top}: No such file\nscp: upload "${top}": path canonicalization failed\n`);
    return failed('directory');
  }
  const walk = (a: string, b: string): boolean => {
    if (to.vfs.exists(b, to.cred) && !to.vfs.isDir(b, to.cred)) {
      ctx.err(`scp: "${b}" exists but is not a directory\n`);
      return false;
    }
    let names: string[];
    try {
      names = childNames(from, a);
      if (!to.vfs.exists(b, to.cred)) to.vfs.mkdir(b, to.cred, 0o755);
    } catch (e) {
      ctx.err(`scp: local directory "${a}": ${why(e)}\n`);
      return false;
    }
    let ok = true;
    for (const n of names) {
      if (from.vfs.isDir(joinShown(a, n), from.cred)) ok = walk(joinShown(a, n), joinShown(b, n)) && ok;
      else {
        const bad = copyFile(ctx, from, joinShown(a, n), to, joinShown(b, n), n, quiet);
        if (bad) {
          ctx.err(bad.side === 'read' ? `scp: open local "${joinShown(a, n)}": ${bad.why}\n` : `scp: dest open "${joinShown(b, n)}": ${bad.why}\n`);
          ok = false;
        }
      }
    }
    return ok;
  };
  return walk(srcAbs, topAbs) || failed('directory');
}

function download(ctx: CommandContext, from: Place, src: string, to: Place, target: string, deep: boolean, quiet: boolean): boolean {
  const srcAbs = Vfs.abs(from.cwd, src);
  const into = to.vfs.isDir(Vfs.abs(to.cwd, target), to.cred);
  const last = parts(src).at(-1) ?? '.';
  const shown = into && last !== '.' ? joinShown(target, last) : target;
  if (!from.vfs.isDir(srcAbs, from.cred)) {
    const bad = copyFile(ctx, from, srcAbs, to, Vfs.abs(to.cwd, shown), last, quiet);
    if (bad) ctx.err(bad.side === 'read' ? `scp: remote open "${srcAbs}": ${bad.why}\n` : `scp: open local "${shown}": ${bad.why}\n`);
    return !bad;
  }
  if (!deep) {
    ctx.err(`scp: download ${src.replace(/\/*$/, '')}/: not a regular file\n`);
    return false;
  }
  const walk = (a: string, b: string): boolean => {
    const abs = Vfs.abs(to.cwd, b);
    const fresh = !to.vfs.exists(abs, to.cred);
    let names: string[];
    try {
      if (!to.vfs.exists(abs, to.cred)) to.vfs.mkdir(abs, to.cred, 0o755);
    } catch (e) {
      ctx.err(`scp: mkdir ${b}: ${why(e)}\n`);
      return false;
    }
    // the folder gets its own mode at the end, when nothing has to be written into it any more
    const done = (ok: boolean) => {
      if (fresh) to.vfs.chmod(abs, from.vfs.stat(a, from.cred).mode & 0o755, to.cred);
      return ok;
    };
    try {
      names = childNames(from, a);
    } catch (e) {
      ctx.err(`scp: remote readdir("${a}"): ${why(e)}\nscp: remote readdir "${a}" failed\n`);
      return done(false);
    }
    let ok = true;
    for (const n of names) {
      const [x, y] = [joinShown(a, n), joinShown(b, n)];
      if (from.vfs.isDir(x, from.cred)) ok = walk(x, y) && ok;
      else {
        const bad = copyFile(ctx, from, x, to, Vfs.abs(to.cwd, y), n, quiet);
        if (bad) {
          ctx.err(`${bad.side === 'read' ? `scp: remote open "${x}": ${bad.why}` : `scp: open local "${y}": ${bad.why}`}\nscp: Download of file ${x} to ${y} failed\n`);
          ok = false;
        }
      }
    }
    return done(ok);
  };
  return walk(srcAbs, shown);
}
