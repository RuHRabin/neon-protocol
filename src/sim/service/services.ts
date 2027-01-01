/**
 * systemd: starts and stops a machine's services, brings back those that shall always run, and writes down
 * what happens. Units are read from the machine's own files, so changing a file changes the service (after
 * "systemctl daemon-reload", as on a real machine). A service's program really runs: a script through the
 * NeonOS shell, a command as at the prompt, and the machine's special programs as its image describes them.
 */
import { Session, type Machine } from '../machine';
import { ROOT } from '../vfs';
import type { Ending, Proc } from '../proc/processes';
import { signalName } from '../proc/signals';
import { registryFor } from '../commands/index';
import { launch, makeCx, newRoot, programAt, runScript, type Io } from '../shell/exec';
import { Flow, Exit } from '../shell/flow';
import { Input, type Run } from '../shell/wait';
import { Journal, type JournalEntry } from './journal';
import { parseUnit, splitWords, type Unit } from './unit-file';

/** What one of the machine's own programs does. It is a generator, like everything that runs (see wait.ts). */
export type Program = (p: { machine: Machine; args: string[]; proc: Proc; say(text: string, prio?: number): void }) => Run;

export interface UnitState {
  active: 'inactive' | 'active' | 'activating' | 'deactivating' | 'failed';
  sub: string;
  since: number;
  main: number | null;
  /** Its last main process: how it was started and how it ended. */
  last: { command: string; pid: number; ending: Ending | null; from: number; to: number } | null;
  result: string;
  restarts: number;
  /** Start times, to notice when it is started again and again. */
  starts: number[];
  run: number;
  /** Somebody asked for it to stop: Restart= doesn't count. */
  stopping: boolean;
}

export interface ServicesSnapshot {
  enabled: string[];
  units: Record<string, Omit<UnitState, 'starts' | 'stopping'>>;
  journal: JournalEntry[];
  lastPid: number;
  /** Processes of the image that are gone. */
  gone: number[];
}

/** What `start` and the others tell systemctl. */
export type Answer = { error: string } | { unit: Unit } | { failed: 'exit' | 'dependency' | 'signal' | 'limit'; unit: Unit };

const FOLDERS = ['/etc/systemd/system', '/run/systemd/system', '/usr/lib/systemd/system'];
const EXITS: Record<number, string> = { 0: 'SUCCESS', 1: 'FAILURE', 2: 'INVALIDARGUMENT', 3: 'NOTIMPLEMENTED', 4: 'NOPERMISSION', 5: 'NOTINSTALLED', 6: 'NOTCONFIGURED', 7: 'NOTRUNNING', 200: 'CHDIR', 203: 'EXEC', 217: 'USER' };
/** Signals that mean "please end": ending by them is no failure. */
const POLITE = new Set([1, 2, 13, 15]);

/** "code=exited, status=1/FAILURE". systemctl leaves out the names of codes 2 to 7. */
export function endingText(e: Ending, inJournal: boolean): string {
  if (e.signal) return inJournal ? `code=killed, status=${e.signal}/${signalName(e.signal)}` : `code=killed, signal=${signalName(e.signal)}`;
  const name = inJournal || e.code < 2 || e.code > 199 ? EXITS[e.code] : undefined;
  return `code=exited, status=${e.code}${name ? `/${name}` : inJournal ? '/n/a' : ''}`;
}

export class Services {
  readonly journal = new Journal();
  readonly enabled = new Set<string>();
  /** Special programs of this machine, by path. */
  programs: Readonly<Record<string, Program>> = {};
  private readonly units = new Map<string, Unit>();
  readonly states = new Map<string, UnitState>();
  /** While services go on after a load, their first words were said already. */
  private quiet = false;
  private readonly imagePids = new Set<number>();
  /** Units that were asked to end and are still at it. */
  private readonly slow = new Set<string>();

  constructor(private readonly machine: Machine) {}

  // ---------------------------------------------------------------- units

  /** "pump" and "pump.service" mean the same. */
  static full(name: string): string {
    return /\.(service|target|socket|timer|mount|slice|path|scope|device)$/.test(name) ? name : `${name}.service`;
  }

  private read(name: string): Unit | null {
    for (const dir of FOLDERS) {
      const path = `${dir}/${name}`;
      if (this.machine.vfs.exists(path) && !this.machine.vfs.isDir(path)) return parseUnit(name, path, this.machine.vfs.readFile(path, ROOT, { peek: true }));
    }
    return null;
  }

  /** A unit as systemd knows it: read once, then kept until daemon-reload. */
  unit(name: string): Unit | null {
    let u = this.units.get(name) ?? null;
    if (!u) {
      u = this.read(name);
      if (u) {
        this.units.set(name, u);
        for (const o of u.odd) this.note(null, o, 4);
        if (u.bad) this.note(name, u.bad, 3);
      }
    }
    return u;
  }

  /** Has its file changed since systemd read it? */
  changed(u: Unit): boolean {
    const now = this.read(u.name);
    return now === null || now.text !== u.text;
  }

  reload(): void {
    this.units.clear();
    this.note(null, 'Reloading requested from client PID 1 (unit init.scope)...', 6);
    this.note(null, 'Reloading...', 6);
  }

  /** Every unit file there is. */
  files(): Unit[] {
    const names = new Set<string>();
    for (const dir of FOLDERS) {
      if (!this.machine.vfs.isDir(dir)) continue;
      for (const n of this.machine.vfs.readdir(dir, ROOT)) if (n.endsWith('.service') && !this.machine.vfs.isDir(`${dir}/${n}`)) names.add(n);
    }
    // only looking: systemd reads a unit for good when somebody uses it
    return [...names].sort().map((n) => this.units.get(n) ?? this.read(n)!).filter(Boolean);
  }

  state(name: string): UnitState {
    let s = this.states.get(name);
    if (!s) this.states.set(name, (s = { active: 'inactive', sub: 'dead', since: 0, main: null, last: null, result: 'success', restarts: 0, starts: [], run: 0, stopping: false }));
    return s;
  }

  processes(name: string): Proc[] {
    return this.machine.procs.all().filter((p) => p.unit === name);
  }

  title(u: Unit): string {
    return u.description ? `${u.name} - ${u.description}` : u.name;
  }

  // ---------------------------------------------------------------- journal

  /** systemd itself says something, about a unit or in general. */
  note(unit: string | null, text: string, prio = 6): void {
    this.write(unit, 'systemd', 1, text, prio);
  }

  write(unit: string | null, ident: string, pid: number, text: string, prio = 6): void {
    if (this.quiet) return;
    this.journal.add({ t: this.machine.now(), ident, pid, text, prio, unit, boot: 0, run: unit ? this.state(unit).run : 0 });
  }

  // ---------------------------------------------------------------- start

  start(name: string): Answer {
    const u = this.unit(name);
    if (!u) return { error: `Unit ${name} not found.` };
    if (u.bad) {
      this.note(name, u.bad, 3);
      return { error: `Unit ${name} has a bad unit file setting.\nSee system logs and 'systemctl status ${name}' for details.` };
    }
    const s = this.state(name);
    if (s.active === 'active' || (s.active === 'activating' && s.sub === 'start')) return { unit: u };
    for (const need of [...u.requires, ...u.wants]) {
      if (!need.endsWith('.service')) continue;
      const strict = u.requires.includes(need);
      if (this.state(need).active === 'active') continue;
      const r = this.start(need);
      if (!strict) continue;
      if ('error' in r) return { error: r.error };
      if ('failed' in r || this.state(need).active === 'failed') {
        this.note(name, `Dependency failed for ${this.title(u)}.`, 6);
        this.note(name, `${name}: Job ${name}/start failed with result 'dependency'.`, 5);
        return { failed: 'dependency', unit: u };
      }
    }
    const now = this.machine.now();
    s.starts = s.starts.filter((t) => now - t < u.interval);
    if (s.starts.length >= u.burst) {
      this.note(name, `${name}: Start request repeated too quickly.`, 4);
      if (s.result === 'success') s.result = 'start-limit-hit';
      this.note(name, `${name}: Failed with result '${s.result}'.`, 4);
      this.note(name, `Failed to start ${this.title(u)}.`, 3);
      Object.assign(s, { active: 'failed', sub: 'failed', since: now });
      return { failed: 'limit', unit: u };
    }
    s.starts.push(now);
    this.begin(u, s);
    return s.active === 'failed' && u.type === 'oneshot' ? { failed: 'exit', unit: u } : { unit: u };
  }

  /** A new run: the program starts. */
  private begin(u: Unit, s: UnitState, keep?: { pid: number; since: number }): void {
    s.stopping = false;
    s.result = 'success';
    if (!keep) s.run++;
    const now = keep?.since ?? this.machine.now();
    if (u.type === 'oneshot') {
      Object.assign(s, { active: 'activating', sub: 'start', since: now });
      this.note(u.name, `Starting ${this.title(u)}...`);
      this.exec(u, s, 0, now, keep?.pid);
    } else {
      Object.assign(s, { active: 'active', sub: 'running', since: now });
      this.note(u.name, `Started ${this.title(u)}.`);
      this.exec(u, s, 0, now, keep?.pid);
    }
    // it runs up to its first pause at once, so what it says at the start is there when somebody looks
    this.machine.tick();
    // one that has been at it for a while has used the processor for as long
    const p = keep && s.main !== null ? this.machine.procs.get(s.main) : undefined;
    if (p) this.machine.procs.busySince(p, now);
  }

  /** Starts the program of an ExecStart= line as a process of its own. */
  private exec(u: Unit, s: UnitState, index: number, started: number, pid?: number): void {
    const { machine } = this;
    const { vfs, procs, users } = machine;
    const line = u.start[index]!.replace(/^[-@+!:]+/, '');
    const words = splitWords(line);
    const program = words[0] ?? '';
    const path = program.startsWith('/') ? program : (['/usr/local/bin', '/usr/bin', '/bin'].map((d) => `${d}/${program}`).find((p) => vfs.exists(p) || programAt(p, registryFor(machine))) ?? program);
    const who = u.user === null ? users.user(0)! : (users.userByName(u.user) ?? users.user(Number(u.user)));
    const ident = program.split('/').at(-1)!;
    const special = this.programs[path];
    const registry = registryFor(machine);
    const command = programAt(path, registry);
    const file = vfs.exists(path) && !vfs.isDir(path);
    const cred = who ? machine.cred(who.uid) : ROOT;
    const runs = command !== null || (file && vfs.canAccess(path, cred, 'x'));
    const script = !special && !command && file ? vfs.readFile(path, ROOT, { peek: true }) : null;
    const p: Proc = procs.add({
      command: script !== null && runs ? `/bin/bash ${[path, ...words.slice(1)].join(' ')}` : words.join(' '), name: ident, uid: who?.uid ?? 0, ppid: 1, marks: 's', started, unit: u.name, rss: 3712, vsz: 9120,
      onEnd: (e, q) => this.ended(u.name, q, e, index),
    }, pid);
    s.main = p.pid;
    s.last = { command: u.start[index]!, pid: p.pid, ending: null, from: started, to: started };
    const say = (prio: number) => {
      let rest = '';
      return (t: string) => {
        const lines = (rest + t).split('\n');
        rest = lines.pop()!;
        for (const l of lines) this.write(u.name, ident, p.pid, l, prio);
      };
    };
    const io: Io = { stdin: new Input(''), out: say(6), err: say(6), isTTY: false };
    p.task = (function* (): Run {
      if (!who) return 217;
      if (!runs) return 203;
      if (u.folder && !vfs.isDir(u.folder)) return 200;
      if (special) return yield* special({ machine, args: words.slice(1), proc: p, say: (t, prio = 6) => t.split('\n').forEach((l) => machine.services!.write(u.name, ident, p.pid, l, prio)) });
      const sh = new Session(machine, who.uid);
      sh.tty = ''; // a service has no terminal
      sh.cwd = u.folder ?? '/';
      sh.env.set('PWD', sh.cwd);
      for (const k of ['TERM', 'HOSTNAME']) sh.env.delete(k);
      for (const [k, v] of u.environment) {
        sh.env.set(k, v);
        sh.exported.add(k);
      }
      sh.pid = p.pid;
      const cx = makeCx(sh, io, registry, newRoot({ behind: true }), { proc: p, depth: 1 });
      try {
        return script !== null ? yield* runScript(script, [path, ...words.slice(1)], cx, { proc: p }) : yield* launch([program.includes('/') ? path : program, ...words.slice(1)], cx);
      } catch (e) {
        if (e instanceof Exit) return e.code;
        if (e instanceof Flow) return 0;
        throw e;
      } finally {
        cx.root.sinks.forEach((f) => f());
      }
    })();
  }

  // ---------------------------------------------------------------- end

  /** A unit's main process is gone. */
  private ended(name: string, p: Proc, e: Ending, index: number): void {
    const s = this.state(name);
    if (s.main !== p.pid) return;
    const u = this.unit(name);
    const now = this.machine.now();
    s.main = null;
    if (s.last) {
      s.last.ending = e;
      s.last.to = now;
    }
    // its helpers go with it
    for (const c of this.processes(name)) this.machine.procs.end(c, { code: 143, signal: 15 });
    const fine = e.signal ? POLITE.has(e.signal) : e.code === 0;
    if (u && u.type === 'oneshot' && fine && !s.stopping && index + 1 < u.start.length) {
      this.exec(u, s, index + 1, now);
      return;
    }
    if (u && u.type === 'oneshot' && fine && !e.signal && !s.stopping) {
      if (u.remain) Object.assign(s, { active: 'active', sub: 'exited', since: now });
      else {
        Object.assign(s, { active: 'inactive', sub: 'dead', since: now });
        this.note(name, `${name}: Deactivated successfully.`);
      }
      this.note(name, `Finished ${this.title(u)}.`);
      return;
    }
    s.result = fine ? 'success' : e.signal ? 'signal' : 'exit-code';
    if (fine) this.note(name, `${name}: Deactivated successfully.`);
    else {
      this.note(name, `${name}: Main process exited, ${endingText(e, true)}`, 5);
      this.note(name, `${name}: Failed with result '${s.result}'.`, 4);
      if (u?.type === 'oneshot') this.note(name, `Failed to start ${this.title(u)}.`, 3);
    }
    const again = u && !s.stopping && (u.restart === 'always' || (u.restart === 'on-failure' && !fine) || (u.restart === 'on-success' && fine) || (/^on-ab/.test(u.restart) && !fine && e.signal !== null));
    if (again) {
      Object.assign(s, { active: 'activating', sub: 'auto-restart', since: now });
      this.machine.procs.later(now + u.restartAfter, () => this.comeBack(name));
      return;
    }
    const failed = !fine && !(s.stopping && e.signal);
    const late = s.stopping && this.slow.delete(name); // it took its time, and ended by itself
    Object.assign(s, { active: failed ? 'failed' : 'inactive', sub: failed ? 'failed' : 'dead', since: now });
    if (late) this.note(name, `Stopped ${u ? this.title(u) : name}.`);
  }

  private comeBack(name: string): void {
    const s = this.state(name);
    if (s.sub !== 'auto-restart') return;
    s.restarts++;
    s.run++;
    this.note(name, `${name}: Scheduled restart job, restart counter is at ${s.restarts}.`);
    s.run--;
    this.start(name);
  }

  /** Units that can't be without this one, or shall follow it. */
  private dependents(name: string): string[] {
    return [...this.states.keys()].filter((n) => {
      const st = this.state(n);
      const u = st.active === 'inactive' || st.active === 'failed' ? null : this.unit(n);
      return u && (u.requires.includes(name) || u.partOf.includes(name));
    });
  }

  /** Asks a unit to end. It may take a moment: `state` says when it has. */
  stop(name: string): { stopped: string[] } {
    const s = this.state(name);
    const u = this.unit(name);
    if (s.active === 'inactive' || s.active === 'failed') return { stopped: [] };
    const others = this.dependents(name).flatMap((n) => this.stop(n).stopped);
    const title = u ? this.title(u) : name;
    s.stopping = true;
    s.restarts = 0;
    if (s.sub === 'auto-restart') {
      Object.assign(s, { active: 'inactive', sub: 'dead', since: this.machine.now() });
      this.note(name, `Stopped ${title}.`);
      return { stopped: [...others, name] };
    }
    if (s.sub === 'exited') {
      Object.assign(s, { active: 'inactive', sub: 'dead', since: this.machine.now() });
      this.note(name, `${name}: Deactivated successfully.`);
      this.note(name, `Stopped ${title}.`);
      return { stopped: [...others, name] };
    }
    this.note(name, `Stopping ${title}...`);
    Object.assign(s, { active: 'deactivating', sub: 'stop-sigterm', since: this.machine.now() });
    const done = () => {
      if (s.sub !== 'stop-sigterm' && s.sub !== 'dead' && s.sub !== 'failed') return;
      this.note(name, `Stopped ${title}.`);
    };
    for (const p of this.processes(name)) this.machine.procs.signal(p.pid, 15, ROOT);
    if (!this.processes(name).length) done();
    else {
      // it doesn't listen: systemd is patient for a while, then it isn't
      this.slow.add(name);
      this.machine.procs.later(this.machine.now() + (u?.patience ?? 90_000), () => {
        const left = this.processes(name);
        if (!left.length || !s.stopping) return;
        this.slow.delete(name);
        this.note(name, `${name}: State 'stop-sigterm' timed out. Killing.`, 4);
        for (const p of left) {
          this.note(name, `${name}: Killing process ${p.pid} (${p.name}) with signal SIGKILL.`, 5);
          this.machine.procs.signal(p.pid, 9, ROOT);
        }
        s.result = 'timeout';
        Object.assign(s, { active: 'failed', sub: 'failed', since: this.machine.now() });
        done();
      });
    }
    return { stopped: [...others, name] };
  }

  /** Stop and start; what depended on it comes back, too. */
  *restart(name: string): Run<Answer> {
    const { stopped } = this.stop(name);
    yield { kind: 'until', ready: () => !['deactivating'].includes(this.state(name).active) };
    this.state(name).starts = this.state(name).starts.slice(-1);
    const a = this.start(name);
    if (!('error' in a)) for (const n of stopped.reverse()) if (n !== name) this.start(n);
    return a;
  }

  resetFailed(name: string): void {
    const s = this.state(name);
    s.starts = [];
    s.restarts = 0;
    if (s.active !== 'failed') return;
    Object.assign(s, { active: 'inactive', sub: 'dead', result: 'success' });
  }

  // ---------------------------------------------------------------- image and saves

  /** Services that already run when the story reaches this machine. `since`: from when, `pid`: its process number. */
  already(name: string, since: number, pid?: number): void {
    const u = this.unit(name);
    if (!u) throw new Error(`${this.machine.hostname}: no unit ${name}`);
    this.quiet = true;
    try {
      this.state(name).run = 1; // the run the image's journal speaks of
      this.begin(u, this.state(name), { since, pid: pid ?? this.machine.procs.next() });
    } finally {
      this.quiet = false;
    }
  }

  /** Everything up to here is how the machine was made. */
  settle(): void {
    this.journal.settle();
    for (const p of this.machine.procs.all()) if (!p.unit && !p.tty) this.imagePids.add(p.pid);
  }

  snapshot(): ServicesSnapshot {
    return {
      enabled: [...this.enabled].sort(),
      units: Object.fromEntries([...this.states].filter(([, s]) => s.run || s.active !== 'inactive').sort(([a], [b]) => (a < b ? -1 : 1)).map(([n, s]) => [n, { ...s, starts: undefined, stopping: undefined }])),
      journal: this.journal.news(),
      lastPid: this.machine.procs.last,
      gone: [...this.imagePids].filter((p) => !this.machine.procs.get(p)),
    };
  }

  /** Throws if the snapshot can't be one. */
  restore(o: unknown): void {
    const s = o as ServicesSnapshot;
    const fine = s && Array.isArray(s.enabled) && Array.isArray(s.journal) && Array.isArray(s.gone) && typeof s.lastPid === 'number' && typeof s.units === 'object' && s.units !== null;
    if (!fine || !s.journal.every((e) => typeof e?.t === 'number' && typeof e.text === 'string' && typeof e.ident === 'string')) throw new Error('not a services snapshot');
    const { procs } = this.machine;
    this.quiet = true;
    try {
      for (const p of procs.all()) if (p.unit) {
        this.state(p.unit).main = null;
        procs.end(p, { code: 0, signal: null });
      }
      for (const pid of s.gone) {
        const p = procs.get(pid);
        if (p) procs.end(p, { code: 0, signal: null });
      }
      this.units.clear();
      this.states.clear();
      this.enabled.clear();
      s.enabled.forEach((n) => this.enabled.add(String(n)));
      procs.last = Math.max(procs.last, s.lastPid);
      for (const [name, kept] of Object.entries(s.units)) {
        const st = this.state(name);
        Object.assign(st, kept, { starts: [], stopping: false, main: null });
        const u = this.unit(name);
        if (!u || u.bad) continue;
        if (kept.active === 'active' && kept.sub === 'running' && kept.main) {
          this.begin(u, st, { since: kept.since, pid: procs.get(kept.main) ? procs.next() : kept.main });
        } else if (kept.sub === 'auto-restart' || kept.active === 'activating') {
          Object.assign(st, { active: 'activating', sub: 'auto-restart' });
          procs.later(this.machine.now() + u.restartAfter, () => this.comeBack(name));
        } else if (kept.active === 'deactivating') Object.assign(st, { active: 'inactive', sub: 'dead' });
      }
      this.journal.restore(s.journal);
    } finally {
      this.quiet = false;
    }
  }
}
