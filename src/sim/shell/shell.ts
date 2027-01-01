/**
 * What a terminal talks to: a login session, and any sessions opened from it with ssh, one inside the other.
 *
 * execute() runs a line. If that line has to wait (see wait.ts), the result says for what, and
 * the terminal goes on with answer(), wake() or interrupt() when the time comes.
 */
import type { Session } from '../machine';
import type { Effect } from '../commands/types';
import { registryFor, shownOn } from '../commands/index';
import { complete, type Completion } from './complete';
import { complain, makeCx, newRoot, runList, type OutputEvent, type Root } from './exec';
import { Exit, Flow } from './flow';
import { jobLine } from './jobs';
import { ShellSyntaxError } from './lexer';
import { parseAll, type List } from './parser';
import { Input, type Login, type Reply, type Run, type Wait } from './wait';

export interface RunResult {
  exit: number;
  events: OutputEvent[];
  effects: Effect[];
  /** The line isn't finished: it waits for this. */
  waiting?: Wait;
  /** What was typed isn't a whole command yet (an open quote, an `if` without `fi`): the prompt is "> ". */
  more?: boolean;
}

export interface RunOptions {
  /** Whether output goes to a terminal (default) or, like in a test, to a pipe. */
  tty?: boolean;
  /** Take an unfinished command as the beginning of one, as a prompt does; otherwise it is an error. */
  prompt?: boolean;
  /** Text for commands that read their input; default: the keyboard. */
  stdin?: string;
  /** Don't wait for time to pass (tests). */
  hurry?: boolean;
}

/** What the player, or time, does to a terminal. */
export type Move = { do: 'run'; line: string } | { do: 'answer'; text: string | null } | { do: 'wake' } | { do: 'stop' };

interface Frame {
  session: Session;
  /** Set for sessions opened from the one below. */
  login?: Login;
  /** The line that is running in it, if any. */
  line: { run: Run<End>; root: Root } | null;
}

/** How a line ended: its exit status, and whether it was the shell's last. */
interface End {
  exit: number;
  quit: boolean;
}

/** Breaths in one go when nobody watches (tests, checks): a loop that never ends must end. */
const MOST_BREATHS = 4000;

export class Shell {
  private readonly frames: Frame[];
  private events: OutputEvent[] = [];
  private effects: Effect[] = [];
  /** Lines of a command that isn't complete yet. */
  private pending: string[] = [];
  /** The last line came from a prompt: jobs and logouts are announced. */
  private talks = true;
  /** How many broadcasts of each machine this terminal has seen. Those from before it was opened are not for it. */
  private readonly heard = new WeakMap<Session['machine'], number>();
  /** What the running line waits for. */
  waiting: Wait | null = null;

  constructor(session: Session) {
    this.frames = [{ session, line: null }];
    this.heard.set(session.machine, session.machine.broadcasts.length);
  }

  /** The session the prompt is in now. */
  get session(): Session {
    return this.frames.at(-1)!.session;
  }

  /** The session on this terminal's own machine. */
  get base(): Session {
    return this.frames[0]!.session;
  }

  /** How many sessions deep the prompt is. */
  get hops(): number {
    return this.frames.length - 1;
  }

  /** A command is running or waiting: there is no prompt. */
  get busy(): boolean {
    return this.frames.at(-1)!.line !== null;
  }

  /** The prompt is "> ": a command was begun and not finished. */
  get unfinished(): boolean {
    return this.pending.length > 0;
  }

  /** Run one line as typed by the player. Non-empty lines go into history first, as in bash. */
  execute(line: string, opts: RunOptions = {}): RunResult {
    this.talks = opts.tty !== false;
    this.machines((m) => m.tick());
    // a connection whose way was cut breaks as soon as something is typed; the line is lost
    const broken = this.frames.findIndex((f) => f.login && !f.login.alive());
    if (broken > 0) {
      while (this.frames.length > broken) this.leave();
      this.print('err', 'client_loop: send disconnect: Broken pipe\n');
      return this.go(255, opts);
    }
    if (this.busy) this.interrupt(); // a terminal that was closed in the middle of something
    this.jobNews();
    const f = this.frames.at(-1)!;
    const source = [...this.pending, line].join('\n');
    let list: List | null = null;
    let wrong: ShellSyntaxError | null = null;
    try {
      if (opts.prompt && /(^|[^\\])(\\\\)*\\$/.test(line)) throw new ShellSyntaxError('', 1, true);
      list = parseAll(source);
    } catch (e) {
      if (!(e instanceof ShellSyntaxError)) throw e;
      if (opts.prompt && e.incomplete) {
        this.pending.push(line);
        return { exit: 0, ...this.drain(), more: true };
      }
      wrong = e;
    }
    this.pending = [];
    if (source.trim()) f.session.history.push(oneLine(source));
    if (wrong) {
      complain(wrong, source, (t) => this.print('err', t), null);
      f.session.lastExit = 2;
      return { exit: 2, ...this.drain() };
    }
    const root = newRoot({ effects: this.effects, login: true, interactive: opts.tty !== false });
    f.line = { run: this.run(list!, f.session, root, opts), root };
    return this.go(undefined, opts);
  }

  private *run(list: List, sh: Session, root: Root, opts: RunOptions): Run<End> {
    const io = { stdin: new Input(opts.stdin ?? null), out: (t: string) => this.print('out', t), err: (t: string) => this.print('err', t), isTTY: opts.tty !== false };
    const cx = makeCx(sh, io, registryFor(sh.machine), root);
    try {
      return { exit: yield* runList(list, cx), quit: false };
    } catch (e) {
      if (e instanceof Exit) {
        sh.lastExit = e.code;
        return { exit: e.code, quit: e.leave };
      }
      if (e instanceof Flow) return { exit: 0, quit: false };
      throw e;
    }
  }

  /** One step of a terminal with a prompt. */
  move(m: Move): RunResult {
    switch (m.do) {
      case 'run': return this.execute(m.line, { prompt: true });
      case 'answer': return this.answer(m.text, { prompt: true });
      case 'wake': return this.wake({ prompt: true });
      case 'stop': return this.interrupt();
    }
  }

  /** The answer to what the line waits for: a line from the keyboard (null: Ctrl+D), or nothing. */
  answer(reply: string | null, opts: RunOptions = {}): RunResult {
    return this.go(reply, opts);
  }

  /** Goes on with a line that waited for time to pass, for a program to close, or for nothing at all. */
  wake(opts: RunOptions = {}): RunResult {
    this.machines((m) => m.tick());
    const w = this.waiting;
    if (w?.kind === 'sleep' && this.session.machine.now() < w.until && !opts.hurry) return { exit: 0, ...this.drain(), waiting: w };
    if (w?.kind === 'until' && !w.ready()) return { exit: 0, ...this.drain(), waiting: w };
    if (w?.kind === 'line' && !(w.until !== undefined && this.session.machine.now() >= w.until)) return { exit: 0, ...this.drain(), waiting: w };
    return this.go(undefined, opts);
  }

  /** Ctrl+C: the running line ends, or an unfinished one is forgotten. */
  interrupt(): RunResult {
    this.pending = [];
    this.waiting = null;
    const f = this.frames.at(-1)!;
    const { line } = f;
    f.line = null;
    f.session.lastExit = 130;
    if (line) {
      line.run.return({ exit: 130, quit: false });
      line.root.sinks.forEach((s) => s());
    }
    return { exit: 130, ...this.drain() };
  }

  /** The terminal is left: what runs in it ends, sessions on other machines too. */
  hangUp(): void {
    if (this.busy) this.interrupt();
    this.pending = [];
  }

  /** Moves the top line on until it ends or waits; follows logins and exits until a prompt is waiting again. */
  private go(first: Reply, opts: RunOptions): RunResult {
    let reply = first;
    let breaths = 0;
    this.waiting = null;
    for (;;) {
      const f = this.frames.at(-1)!;
      if (!f.line) return { exit: f.session.lastExit, ...this.drain() };
      const r = f.line.run.next(reply);
      reply = undefined;
      f.line.root.sinks.forEach((s) => s());
      if (!r.done) {
        const w = r.value;
        if (w.kind === 'login') {
          this.frames.push({ session: w.login.session, login: w.login, line: null });
          this.heard.set(w.login.session.machine, w.login.session.machine.broadcasts.length);
          return { exit: 0, ...this.drain() };
        }
        this.machines((m) => m.tick());
        if (w.kind === 'tick' && !opts.prompt && ++breaths < MOST_BREATHS) continue;
        if (w.kind === 'sleep' && (opts.hurry || w.until <= f.session.machine.now())) continue;
        if (w.kind === 'until' && w.ready()) continue;
        this.waiting = w;
        return { exit: 0, ...this.drain(), waiting: w };
      }
      f.line = null;
      const { exit, quit } = r.value;
      this.jobNews();
      // kill -9 $$: the shell itself is gone
      if (!quit && !this.killed(f.session)) return { exit, ...this.drain() };
      if (!f.login) {
        if (this.talks) this.print('out', 'logout\n');
        this.effects.push('leave');
        return { exit, ...this.drain() };
      }
      // real ones print these two on stderr; here they are good news, so not in red
      this.print('out', f.login.name === null ? 'exit\n' : `logout\nConnection to ${f.login.name} closed.\n`);
      this.leave();
      reply = exit;
    }
  }

  private killed(s: Session): boolean {
    return !s.machine.procs.get(s.pid);
  }

  private leave(): void {
    const f = this.frames.pop()!;
    const p = f.session.machine.procs.get(f.session.pid);
    if (p) f.session.machine.procs.end(p, { code: 0, signal: null });
  }

  /** What jobs have printed, and (before a new prompt) which of them have ended. */
  private jobNews(ends = true): void {
    const { jobs, strays } = this.session;
    for (const j of strays) for (const o of j.output.splice(0)) this.print(o.stream, o.text);
    strays.splice(0, strays.length, ...strays.filter((j) => !j.ended));
    for (const j of jobs) for (const o of j.output.splice(0)) this.print(o.stream, o.text);
    if (!ends) return;
    if (this.talks) for (const j of jobs.filter((x) => x.ended)) this.print('out', jobLine(j, jobs));
    const left = jobs.filter((j) => !j.ended);
    jobs.splice(0, jobs.length, ...left);
  }

  /**
   * News from the background while the prompt waits: null if there is none. Output comes at once; that a
   * job has ended is only said with a new prompt (`enter`), as in bash.
   */
  news(enter = false): RunResult | null {
    if (this.busy) return null;
    this.machines((m) => m.tick());
    this.jobNews(enter);
    this.listen();
    if (!this.events.length) return null;
    return { exit: this.session.lastExit, ...this.drain() };
  }

  /** What was said to everybody on the machine the prompt is on. */
  private listen(): void {
    const { machine } = this.session;
    const from = this.heard.get(machine) ?? machine.broadcasts.length;
    for (const text of machine.broadcasts.slice(from)) this.print('out', text);
    this.heard.set(machine, machine.broadcasts.length);
  }

  private machines(f: (m: Session['machine']) => void): void {
    new Set(this.frames.map((x) => x.session.machine)).forEach(f);
  }

  private print(stream: 'out' | 'err', t: string): void {
    if (!t) return;
    const last = this.events.at(-1);
    if (last?.stream === stream) last.text += t;
    else this.events.push({ stream, text: t });
  }

  private drain(): { events: OutputEvent[]; effects: Effect[] } {
    if (this.talks) this.listen();
    const { events } = this;
    const effects = this.effects.splice(0);
    this.events = [];
    return { events, effects };
  }

  complete(line: string, cursor: number): Completion {
    return complete(line, cursor, this.session, registryFor(this.session.machine));
  }

  commandNames(): string[] {
    return [...registryFor(this.session.machine).values()].filter((s) => shownOn(this.session.machine, s)).map((s) => s.name);
  }
}

/** A command of several lines as history keeps it: in one, with ";" where the lines ended. */
function oneLine(source: string): string {
  if (!source.includes('\n') || /<<|['"][^'"]*\n/.test(source)) return source;
  return source
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .reduce((a, b) => (/(^|[\s;])(do|then|else|elif|if|while|until|\{)$|[|&;({]$|\\$/.test(a) ? `${a.replace(/\\$/, '')} ${b}` : `${a}; ${b}`));
}
