/**
 * A NeonOS machine (hostname, filesystem, users, clock) and a login session on it
 * (current user, working directory, environment, history, last exit status).
 * Each terminal in the game world logs into one machine.
 */
import { UserDb } from './users';
import { Vfs, type Cred } from './vfs';
import { tildify } from './path';
import type { Network, NetStack } from './network/network';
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
  /** The public key it proves its identity with when someone connects with ssh. */
  hostKey: string;

  constructor(
    readonly hostname: string,
    readonly users: UserDb,
    readonly clock: Clock,
  ) {
    this.vfs = new Vfs(() => clock.now());
    this.hostKey = playKey(`host ${hostname}`);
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
    if (opts.uid === undefined) for (const [k, v] of this.env) s.env.set(k, v);
    else {
      s.env.set('SUDO_USER', this.user.name);
      s.env.set('SUDO_UID', String(this.uid));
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
