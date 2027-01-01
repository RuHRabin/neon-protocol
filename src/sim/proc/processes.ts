/**
 * The processes of a machine: who runs what, since when, and what happens when one gets a signal.
 * Some only stand in the list (a machine's own programs, as its image describes them); others really
 * run: scripts in the background and services. Those are generators, moved on whenever somebody
 * looks at the machine, up to the machine's present time.
 */
import type { Cred } from '../vfs';
import type { Run, Wait } from '../shell/wait';
import { effectOf } from './signals';

/** How a process ended: with an exit status, or by a signal. */
export interface Ending {
  code: number;
  signal: number | null;
}

export interface ProcSpec {
  /** The whole command line, as ps shows it. Kernel threads stand in [brackets]. */
  command: string;
  /** Its short name; default: the program's file name. */
  name?: string;
  uid?: number;
  ppid?: number;
  /** The terminal it belongs to, e.g. "pts/0"; default: none. */
  tty?: string | null;
  started?: number;
  /** S asleep, R running, T stopped, I idle kernel thread. */
  state?: string;
  /** What ps puts behind the state: s leads a session, l has threads, < high priority, N low, + in the foreground. */
  marks?: string;
  nice?: number;
  /** Per cent of one processor it uses. */
  cpu?: number;
  /** Processor time it had used when it was put here, in ms. */
  used?: number;
  /** Memory in KB. */
  rss?: number;
  vsz?: number;
  /** Memory it shares with others, in KB. */
  shr?: number;
  /** The service it belongs to. */
  unit?: string;
  /** Signals it doesn't listen to (never KILL or STOP). */
  deaf?: number[];
  /** What it does. */
  task?: Run;
  onEnd?: (e: Ending, p: Proc) => void;
}

export interface Proc extends Required<Omit<ProcSpec, 'task' | 'onEnd' | 'unit'>> {
  pid: number;
  unit: string | null;
  task: Run | null;
  wait: Wait | null;
  onEnd: ((e: Ending, p: Proc) => void) | null;
  ended: Ending | null;
  /** When it last got a signal it doesn't listen to. */
  refused: number | null;
  /** When its use of the processor last changed. */
  since: number;
}

/** How often tasks may be moved on in one go: catching up on hours must not take seconds. */
const MOVES = 3000;
/** Breaths of work without a pause that one task gets each time somebody looks. */
const BREATHS = 3;

export class Processes {
  private readonly byPid = new Map<number, Proc>();
  /** The last number given away. */
  last = 0;
  /** Things that happen at a certain time: a service that is started again … */
  private timers: { at: number; run(): void }[] = [];
  /** While a task runs, its own "now": a sleeper that wakes late still wakes at its hour. */
  private present: number | null = null;
  private running = false;
  /** The one whose task is running at this moment. */
  private current: Proc | null = null;

  constructor(private readonly clock: () => number, firstPid = 1200) {
    this.add({ command: '/sbin/init', name: 'systemd', ppid: 0, marks: 's', rss: 12940, vsz: 168_120, used: 4200 }, 1);
    this.last = firstPid;
  }

  now(): number {
    return this.present ?? this.clock();
  }

  all(): Proc[] {
    return [...this.byPid.values()].sort((a, b) => a.pid - b.pid);
  }

  get(pid: number): Proc | undefined {
    return this.byPid.get(pid);
  }

  next(): number {
    do this.last = this.last >= 4_194_303 ? 300 : this.last + 1;
    while (this.byPid.has(this.last));
    return this.last;
  }

  add(s: ProcSpec, pid = this.next()): Proc {
    const now = this.now();
    const program = s.command.startsWith('[') ? s.command.slice(1, -1) : s.command.split(' ')[0]!.split('/').at(-1)!;
    const p: Proc = {
      pid, command: s.command, name: (s.name ?? program).slice(0, 15), uid: s.uid ?? 0, ppid: s.ppid ?? 1, tty: s.tty ?? null, started: s.started ?? now, state: s.state ?? 'S', marks: s.marks ?? '',
      nice: s.nice ?? 0, cpu: s.cpu ?? 0, used: s.used ?? 0, rss: s.rss ?? 3400, vsz: s.vsz ?? 7400, shr: s.shr ?? 3020, unit: s.unit ?? null, deaf: s.deaf ?? [], task: s.task ?? null, wait: null,
      onEnd: s.onEnd ?? null, ended: null, refused: null, since: now,
    };
    this.byPid.set(pid, p);
    if (pid > this.last) this.last = pid;
    return p;
  }

  /** Processor time used so far, in ms. */
  usedBy(p: Proc): number {
    return p.used + ((this.now() - p.since) * p.cpu) / 100;
  }

  setCpu(p: Proc, cpu: number): void {
    if (p.cpu === cpu) return;
    p.used = this.usedBy(p);
    p.since = this.now();
    p.cpu = cpu;
  }

  /** It has been this busy since `t`. */
  busySince(p: Proc, t: number): void {
    p.used = Math.max(p.used, ((this.now() - t) * p.cpu) / 100);
    p.since = this.now();
  }

  children(pid: number): Proc[] {
    return this.all().filter((p) => p.ppid === pid);
  }

  /** Takes a process out of the list. Its children go to process 1. */
  end(p: Proc, e: Ending): void {
    if (p.ended) return;
    p.ended = e;
    this.byPid.delete(p.pid);
    for (const c of this.byPid.values()) if (c.ppid === p.pid) c.ppid = 1;
    const { task } = p;
    p.task = null;
    // one that ends itself stops at its next command
    if (this.current !== p) task?.return(e.code);
    p.onEnd?.(e, p);
  }

  /** Sends a signal, as somebody. Null when it was delivered. */
  signal(pid: number, sig: number, cred: Cred): 'ESRCH' | 'EPERM' | null {
    const p = this.byPid.get(pid);
    if (!p) return 'ESRCH';
    if (cred.uid !== 0 && cred.uid !== p.uid) return 'EPERM';
    if (sig === 0) return null;
    const what = effectOf(sig);
    const deaf = sig !== 9 && sig !== 19 && (p.deaf.includes(sig) || p.command.startsWith('['));
    // the kernel's own threads and process 1 can't be ended like this at all
    if (p.command.startsWith('[') || (p.pid === 1 && what !== 'none')) return null;
    if (what === 'go') {
      if (p.state === 'T') p.state = 'S';
    } else if (deaf || what === 'none') {
      if (deaf) {
        p.refused = this.now();
        if (p.task && p.wait?.kind === 'sleep') p.wait = { kind: 'sleep', until: p.refused }; // it heard it, all the same
      }
      return null;
    } else if (what === 'stop') {
      p.state = 'T';
      this.setCpu(p, 0);
    } else this.end(p, { code: 128 + sig, signal: sig });
    return null;
  }

  later(at: number, run: () => void): void {
    if (at < Infinity) this.timers.push({ at, run });
  }

  /** Moves every task on that is due by now. */
  run(): void {
    if (this.running) return; // a task that looks at the machine it runs on
    this.running = true;
    try {
      const now = this.clock();
      // long work gets a few breaths each time somebody looks; one that sleeps in between may catch up
      const busy = new Map<Proc, number>();
      for (let moves = 0; moves < MOVES; moves++) {
        // the one that woke first goes first
        let first: Proc | null = null;
        let at = Infinity;
        for (const p of this.byPid.values()) {
          if (!p.task || p.state === 'T' || (busy.get(p) ?? 0) >= BREATHS) continue;
          const w = this.due(p, now);
          if (w !== null && w < at) {
            first = p;
            at = w;
          }
        }
        const timer = this.timers.reduce<{ at: number; run(): void } | null>((a, b) => (b.at <= now && (!a || b.at < a.at) ? b : a), null);
        if (timer && timer.at <= at) {
          this.timers.splice(this.timers.indexOf(timer), 1);
          this.present = timer.at;
          timer.run();
          continue;
        }
        if (!first) return;
        this.present = Math.min(at, now);
        this.step(first, busy);
      }
    } finally {
      this.running = false;
      this.present = null;
    }
  }

  /** When a waiting task can go on; null if not yet. */
  private due(p: Proc, now: number): number | null {
    const w = p.wait;
    if (!w || w.kind === 'tick') return Math.max(p.since, p.started);
    if (w.kind === 'sleep') return w.until <= now ? w.until : null;
    if (w.kind === 'until') return w.ready() ? now : null;
    return now;
  }

  private step(p: Proc, busy: Map<Proc, number>): void {
    // nobody sits at a background task's keyboard: questions get "end of input"
    const reply = p.wait?.kind === 'line' ? null : p.wait?.kind === 'login' ? 0 : undefined;
    p.wait = null;
    const task = p.task!;
    this.current = p;
    let r: IteratorResult<Wait, number>;
    try {
      r = task.next(reply);
    } finally {
      this.current = null;
    }
    if (p.ended) {
      task.return(0);
      return;
    }
    if (r.done) {
      p.task = null;
      this.end(p, { code: r.value, signal: null });
      return;
    }
    p.wait = r.value;
    busy.set(p, r.value.kind === 'tick' ? (busy.get(p) ?? 0) + 1 : 0);
    this.setCpu(p, r.value.kind === 'tick' ? 99 : r.value.kind === 'sleep' && p.cpu === 99 ? 0 : p.cpu);
    p.state = r.value.kind === 'tick' ? 'R' : 'S';
  }
}
