/**
 * A NeonOS machine (hostname, filesystem, users, clock) and a login session on it
 * (current user, working directory, environment, history, last exit status).
 * Each terminal in the game world logs into one machine.
 */
import { UserDb } from './users';
import { Vfs, type Cred } from './vfs';
import { tildify } from './path';
import type { Network, NetStack } from './network/network';
import { Processes } from './proc/processes';
import type { Services } from './service/services';
import type { Command } from './shell/parser';
import type { Job } from './shell/jobs';
import { playKey } from './network/keys';

export interface Clock {
  /** Simulated time, ms since the Unix epoch. */
  now(): number;
}

/** Simulated clock: starts at `start` and advances with real elapsed time (injectable for tests). */
export function runningClock(start: number, realNow: () => number): Clock {
  const t0 = realNow();
  return { now: () => start + (realNow() - t0) };
}

export function fixedClock(at: number): Clock & { set(t: number): void; advance(ms: number): void } {
  let t = at;
  return { now: () => t, set: (v) => (t = v), advance: (ms) => (t += ms) };
}

/** One line of /etc/sudoers: who may run what, as whom. */
export interface SudoRule {
  /** A user name, or "%group". */
  who: string;
  /** Users it may run as ("ALL" for anyone). Default: root only. */
  as?: string[];
  /** Commands with full paths, optionally with arguments (wildcards allowed), or "ALL". */
  run: string[];
}

export class Machine {
  /** Who may use sudo, and for what. Empty: nobody. Part of the machine's image, not of a save. */
  sudoers: readonly SudoRule[] = [];
  readonly vfs: Vfs;
  readonly procs: Processes;
  /** Its services and their journal; null: a machine without a service manager. */
  services: Services | null = null;
  /**
   * Programs installed on this machine (shell builtins are always there). null = every NeonOS
   * command. Each act's machines carry the commands that act teaches: the Hideout's ops
   * terminal has no rm, so no mission file can be deleted by accident.
   */
  installed: ReadonlySet<string> | null = null;
  /** Its interfaces, addresses and routes; null: no network card (Network.connect gives it one). */
  net: NetStack | null = null;
  /** The network it is plugged into. */
  network: Network | null = null;
  /** When it was switched on. */
  booted: number;
  /** Processors and memory (KB), for ps and top. */
  hardware = { processors: 4, memory: 8_216_166 };
  /** The public key it proves its identity with when someone connects with ssh. */
  hostKey: string;

  constructor(
    readonly hostname: string,
    readonly users: UserDb,
    readonly clock: Clock,
  ) {
    this.procs = new Processes(() => clock.now(), 800 + ([...hostname].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 4093, 7)));
    this.vfs = new Vfs(() => this.now());
    this.hostKey = playKey(`host ${hostname}`);
    this.booted = clock.now() - 3 * 3_600_000;
    this.procs.get(1)!.started = this.booted;
  }

  /** The machine's time. A task that catches up lives in its own hour (see Processes). */
  now(): number {
    return this.procs.now();
  }

  /** What has been said to everybody logged in here, oldest first (see `wall`). Not saved. */
  readonly broadcasts: string[] = [];

  /** Says something on every terminal of this machine, as the command wall does. */
  wall(from: string, text: string): void {
    const d = new Date(this.now());
    const day = `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()]} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2)}`;
    this.broadcasts.push(`\nBroadcast message from ${from}@${this.hostname} (somewhere) (${day} ${d.toISOString().slice(11, 19)} ${d.getUTCFullYear()}):\n\n${text}\n\n`);
  }

  /** Lets everything that runs by itself catch up with the clock. */
  tick(): void {
    this.procs.run();
  }

  cred(uid: number): Cred {
    return { uid, gids: this.users.groupsOf(uid) };
  }
}

export interface SessionSnapshot {
  uid: number;
  cwd: string;
  env: [string, string][];
  history: string[];
  lastExit: number;
}

export class Session {
  cwd: string;
  readonly env = new Map<string, string>();
  readonly history: string[] = [];
  lastExit = 0;
  /** A script's own name and arguments ($0, $1 …); null at the prompt. */
  args: string[] | null = null;
  /** Primary group chosen with sudo -g; null: the user's own. */
  gid: number | null = null;
  /** Terminal width in characters (ls lays out columns to fit). */
  columns = 80;
  /** Names that programs started from here get to see. */
  readonly exported = new Set<string>();
  readonly functions = new Map<string, Command>();
  /** Switches of the shell: e (stop at the first failure), u (unknown variables are errors), x (show every command). */
  readonly opts = new Set<string>();
  /** Values that `local` put aside, one map for each function that runs. */
  readonly locals: Map<string, string | undefined>[] = [];
  /** Commands running in the background. */
  readonly jobs: Job[] = [];
  /** Jobs of scripts that have ended: they go on, and may still print. */
  readonly strays: Job[] = [];
  /** Process number of the last one: $!. */
  lastJob: number | null = null;
  /** The terminal this session sits at; '' for a service, which has none. */
  tty = 'tty1';
  private ownPid: number | null = null;
  private from: Session | null = null;

  constructor(readonly machine: Machine, public uid: number) {
    const user = machine.users.user(uid);
    if (!user) throw new Error(`NeonOS: no user with uid ${uid} on ${machine.hostname}`);
    this.cwd = machine.vfs.isDir(user.home) ? user.home : '/';
    this.env.set('HOME', user.home);
    this.env.set('USER', user.name);
    this.env.set('LOGNAME', user.name);
    this.env.set('SHELL', user.shell);
    this.env.set('PATH', '/usr/local/bin:/usr/bin:/bin');
    this.env.set('PWD', this.cwd);
    this.env.set('HOSTNAME', machine.hostname);
    this.env.set('LANG', 'C.UTF-8');
    this.env.set('TERM', 'xterm-256color');
    for (const k of this.env.keys()) this.exported.add(k);
  }

  /** The number of the shell's process: $$. A shell started for one part of a line has its parent's. */
  get pid(): number {
    if (this.from) return this.from.pid;
    return (this.ownPid ??= this.machine.procs.add({ command: '-bash', name: 'bash', uid: this.uid, tty: this.tty, ppid: 1, marks: 's', rss: 5312, vsz: 9264, deaf: [2, 3, 15, 20] }).pid);
  }

  set pid(n: number) {
    this.from = null;
    this.ownPid = n;
  }

  /** Plain JSON for save files (history is capped at the last 500 lines). */
  snapshot(): SessionSnapshot {
    return { uid: this.uid, cwd: this.cwd, env: [...this.env], history: this.history.slice(-500), lastExit: this.lastExit };
  }

  /** Restore from a snapshot; anything invalid keeps its current value. */
  restore(s: unknown): void {
    const o = (s ?? {}) as Partial<SessionSnapshot>;
    if (typeof o.uid === 'number' && this.machine.users.user(o.uid)) this.uid = o.uid;
    if (typeof o.cwd === 'string' && this.machine.vfs.isDir(o.cwd)) this.cwd = o.cwd;
    if (Array.isArray(o.env)) {
      for (const pair of o.env) if (Array.isArray(pair) && typeof pair[0] === 'string' && typeof pair[1] === 'string') this.env.set(pair[0], pair[1]);
    }
    this.env.set('PWD', this.cwd);
    if (Array.isArray(o.history)) {
      this.history.length = 0;
      this.history.push(...o.history.filter((h): h is string => typeof h === 'string').slice(-500));
    }
    if (typeof o.lastExit === 'number') this.lastExit = o.lastExit;
  }

  get user() {
    return this.machine.users.user(this.uid)!;
  }

  get cred(): Cred {
    const c = this.machine.cred(this.uid);
    return this.gid === null ? c : { uid: c.uid, gids: [this.gid, ...c.gids.filter((g) => g !== this.gid)] };
  }

  /** A child process's view: same place, its own copy of the variables, optionally another user (sudo). */
  child(opts: { uid?: number; gid?: number | null; args?: string[] } = {}): Session {
    const s = new Session(this.machine, opts.uid ?? this.uid);
    s.from = this;
    s.tty = this.tty;
    if (opts.uid === undefined) {
      s.env.clear();
      s.exported.clear();
      for (const k of this.exported) {
        const v = this.env.get(k);
        if (v !== undefined) s.env.set(k, v);
        s.exported.add(k);
      }
    }
    else {
      s.env.set('SUDO_USER', this.user.name);
      s.env.set('SUDO_UID', String(this.uid));
      s.exported.add('SUDO_USER').add('SUDO_UID');
    }
    s.gid = opts.gid !== undefined ? opts.gid : opts.uid === undefined ? this.gid : null;
    s.cwd = this.cwd;
    s.env.set('PWD', this.cwd);
    s.columns = this.columns;
    s.args = opts.args ?? null;
    return s;
  }

  /** A copy of this shell for one part of a pipe: it starts out the same, and what it changes stays in it. */
  subshell(): Session {
    const s = this.child({ args: this.args ?? undefined });
    s.env.clear();
    for (const [k, v] of this.env) s.env.set(k, v);
    for (const [k, f] of this.functions) s.functions.set(k, f);
    for (const o of this.opts) s.opts.add(o);
    s.lastJob = this.lastJob;
    s.history.push(...this.history);
    s.lastExit = this.lastExit;
    return s;
  }

  get home(): string {
    return this.env.get('HOME') ?? '/';
  }

  /** Bash-style prompt text: user@host:~/dir$ (root gets #). */
  prompt(): { user: string; host: string; path: string; symbol: string } {
    return {
      user: this.user.name,
      host: this.machine.hostname,
      path: tildify(this.cwd, this.home),
      symbol: this.uid === 0 ? '#' : '$',
    };
  }
}
