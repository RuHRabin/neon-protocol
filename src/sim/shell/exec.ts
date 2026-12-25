/**
 * Shell executor: runs a parsed command line against a session.
 * Output is returned as an ordered list of events, so the terminal can show stdout and
 * stderr interleaved exactly as they happened.
 */
import type { Session } from '../machine';
import { isSimError, SimError, STRERROR } from '../errors';
import { Vfs } from '../vfs';
import type { CommandSpec, Effect, Login } from '../commands/types';
import { expandBraces } from './braces';
import { expandWord } from './expand';
import { parse, type Pipeline, type SimpleCommand } from './parser';
import { ShellSyntaxError, wordText } from './lexer';

export interface OutputEvent {
  stream: 'out' | 'err';
  text: string;
}

export interface RunResult {
  exit: number;
  events: OutputEvent[];
  effects: Effect[];
  /** The line ran `exit`: this shell is over. */
  quit?: boolean;
  /** The line opened an ssh session. `resume` runs the rest of the line once that session ends. */
  login?: Login;
  resume?: (exit: number) => RunResult;
}

export type Registry = ReadonlyMap<string, CommandSpec>;

const ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*=/;

export interface RunOptions {
  /** Whether final output goes to a terminal (default) or, like in a test harness, to a pipe. */
  tty?: boolean;
  /** How many scripts deep this line runs (0 at the prompt). */
  depth?: number;
  /** Text waiting to be read: the first command that reads its input takes it all. */
  stdin?: string | null;
  /** Whether ssh may move this prompt to another machine. */
  login?: boolean;
}

/** What a command can do to the line it is part of. */
interface Line {
  stdin: string | null;
  mayLogin: boolean;
  stop: { code: number; leave: boolean } | null;
  login: Login | null;
}

export function run(line: string, sh: Session, registry: Registry, opts: RunOptions = {}): RunResult {
  const tty = opts.tty ?? true;
  let events: OutputEvent[] = [];
  let effects: Effect[] = [];
  const term = (stream: 'out' | 'err') => (text: string) => {
    if (!text) return;
    const last = events[events.length - 1];
    if (last && last.stream === stream) last.text += text;
    else events.push({ stream, text });
  };

  let script;
  try {
    script = parse(line);
  } catch (e) {
    if (e instanceof ShellSyntaxError) {
      term('err')(`bash: ${e.message}\n`);
      sh.lastExit = 2;
      return { exit: 2, events, effects };
    }
    throw e;
  }

  // a; b && c || d → a list of steps, each run or skipped by the exit status so far
  const steps = script.flatMap((s) => [{ op: null as '&&' | '||' | null, pipeline: s.first }, ...s.rest]);
  const state: Line = { stdin: opts.stdin ?? null, mayLogin: opts.login ?? false, stop: null, login: null };
  const from = (start: number, before: number): RunResult => {
    let exit = before;
    for (let i = start; i < steps.length; i++) {
      const { op, pipeline } = steps[i]!;
      if ((op === '&&' && exit !== 0) || (op === '||' && exit === 0)) continue;
      exit = runPipeline(pipeline, sh, registry, term, effects, tty, opts.depth ?? 0, state);
      if (state.stop) return { exit: state.stop.code, events, effects, quit: state.stop.leave };
      if (state.login) {
        const login = state.login;
        state.login = null;
        const resume = (code: number): RunResult => {
          events = [];
          effects = [];
          sh.lastExit = code;
          return from(i + 1, code);
        };
        return { exit, events, effects, login, resume };
      }
    }
    return { exit, events, effects };
  };
  return from(0, sh.lastExit);
}

function runPipeline(
  p: Pipeline,
  sh: Session,
  registry: Registry,
  term: (s: 'out' | 'err') => (t: string) => void,
  effects: Effect[],
  tty: boolean,
  depth: number,
  line: Line,
): number {
  let input: string | null = null;
  let exit = 0;
  p.commands.forEach((cmd, idx) => {
    const last = idx === p.commands.length - 1;
    let piped = '';
    // in a pipe, every part is a shell of its own: a cd or a variable set there doesn't reach the prompt
    exit = runSimple(cmd, p.commands.length === 1 ? sh : sh.subshell(), registry, {
      stdin: idx === 0 ? shared(line) : fixed(input),
      stdout: last ? term('out') : (t) => (piped += t),
      stdoutIsTerm: last && tty,
      stderr: term('err'),
      effects,
      // for the same reason exit ends only that part
      line: p.commands.length === 1 ? line : null,
    }, depth);
    input = last ? null : piped;
  });
  sh.lastExit = exit;
  return exit;
}

/** Input is read when a command asks for it, so a command that doesn't read leaves it for the next. */
type Input = () => string | null;

const fixed = (text: string | null): Input => () => text;

function shared(line: Line): Input {
  let taken: string | null | undefined;
  return () => {
    if (taken === undefined) {
      taken = line.stdin;
      if (taken !== null) line.stdin = '';
    }
    return taken;
  };
}

interface Io {
  stdin: Input;
  stdout: (t: string) => void;
  stdoutIsTerm: boolean;
  stderr: (t: string) => void;
  effects: Effect[];
  line: Line | null;
}

function runSimple(cmd: SimpleCommand, sh: Session, registry: Registry, io: Io, depth: number): number {
  const vfs = sh.machine.vfs;

  // ---- leading NAME=value assignments
  const words = [...cmd.words];
  const assigns: [string, string][] = [];
  while (words.length && words[0]![0]?.quote === 'none' && ASSIGN.test(words[0]![0]!.text)) {
    const w = words.shift()!;
    const raw = wordText(w);
    const eq = raw.indexOf('=');
    const valueParts = [{ ...w[0]!, text: w[0]!.text.slice(eq + 1) }, ...w.slice(1)];
    assigns.push([raw.slice(0, eq), expandWord(valueParts, sh, { glob: false }).join(' ')]);
  }

  const argv = words.flatMap(expandBraces).flatMap((w) => expandWord(w, sh));

  // ---- redirections
  let stdin = io.stdin;
  let stdout = io.stdout;
  let stdoutIsTerm = io.stdoutIsTerm;
  let stderr = io.stderr;
  const flushes: (() => void)[] = [];
  for (const r of cmd.redirects) {
    if (r.op === '2>&1') {
      stderr = stdout;
      continue;
    }
    if (r.op === '>&2') {
      stdout = stderr;
      continue;
    }
    const targets = expandWord(r.target!, sh);
    if (targets.length !== 1) {
      io.stderr(`bash: ${wordText(r.target!)}: ambiguous redirect\n`);
      return 1;
    }
    const target = targets[0]!;
    const abs = vfs.locate(sh.cwd, target, sh.cred);
    if (abs === '/dev/null') {
      // the place for output nobody wants; reading it gives nothing
      if (r.op === '<') stdin = fixed('');
      else if (r.op === '>' || r.op === '>>') {
        stdout = () => undefined;
        stdoutIsTerm = false;
      } else stderr = () => undefined;
      continue;
    }
    try {
      if (r.op === '<') {
        stdin = fixed(vfs.readFile(abs, sh.cred));
      } else {
        if (target.endsWith('/') && !vfs.exists(abs, sh.cred)) throw new SimError('EISDIR', abs);
        const append = r.op === '>>' || r.op === '2>>';
        vfs.writeFile(abs, '', sh.cred, { append: true }); // create now, as bash does, so errors show before the command runs
        if (!append) vfs.writeFile(abs, '', sh.cred);
        let buf = '';
        const sink = (t: string) => (buf += t);
        flushes.push(() => vfs.writeFile(abs, buf, sh.cred, { append: true }));
        if (r.op === '>' || r.op === '>>') {
          stdout = sink;
          stdoutIsTerm = false;
        } else {
          stderr = sink;
        }
      }
    } catch (e) {
      if (isSimError(e)) {
        io.stderr(`bash: ${target}: ${STRERROR[e.code]}\n`);
        return 1;
      }
      throw e;
    }
  }

  // ---- assignments only: set shell variables
  if (argv.length === 0) {
    for (const [k, v] of assigns) sh.env.set(k, v);
    flushes.forEach((f) => f());
    return 0;
  }

  // prefix assignments apply to this command only
  const saved = assigns.map(([k]) => [k, sh.env.get(k)] as const);
  for (const [k, v] of assigns) sh.env.set(k, v);
  let code: number;
  try {
    code = launch(argv, sh, registry, { ...io, stdin, stdout, stdoutIsTerm, stderr }, depth);
  } finally {
    for (const [k, v] of saved) {
      if (v === undefined) sh.env.delete(k);
      else sh.env.set(k, v);
    }
  }
  flushes.forEach((f) => f());
  return code;
}

/** Folders whose programs are the NeonOS commands themselves: /usr/bin/ls is ls. */
const BIN = /^\/(?:usr\/(?:local\/)?)?bin\/([^/]+)$/;
/** Shell builtins that real systems also have as programs, so sudo and full paths can run them. */
const PROGRAM_TOO = new Set(['echo', 'pwd']);

/** The program a path in /usr/bin names, if it is installed. */
export function programAt(abs: string, registry: Registry): CommandSpec | null {
  const spec = registry.get(BIN.exec(abs)?.[1] ?? '');
  return spec && (!spec.builtin || PROGRAM_TOO.has(spec.name)) ? spec : null;
}

/** Scripts starting scripts starting scripts: enough is enough. */
const MAX_DEPTH = 12;

/** Runs a command that is ready to go: a NeonOS command by name, a program by path, or a script. */
function launch(argv: string[], sh: Session, registry: Registry, io: Io, depth = 0): number {
  const name = argv[0]!;
  const vfs = sh.machine.vfs;
  const bash = (why: string) => io.stderr(`bash: ${name}: ${why}\n`);
  const abs = Vfs.abs(sh.cwd, name);
  const spec = name.includes('/') ? programAt(abs, registry) : registry.get(name);
  if (spec) {
    try {
      return spec.run({
        argv, sh, isTTY: io.stdoutIsTerm, out: io.stdout, err: io.stderr, effect: (e) => io.effects.push(e), registry,
        get stdin() {
          return io.stdin();
        },
        depth,
        quit: (code, leave = true) => {
          if (io.line) io.line.stop = { code, leave };
        },
        login: io.line?.mayLogin && depth === 0 && io.stdoutIsTerm ? (l) => (io.line!.login = l) : null,
        exec: (args, as) => (depth >= MAX_DEPTH ? 126 : launch(args, as, registry, io, depth + 1)),
      });
    } catch (e) {
      // A bug in a command must never take the game down: report it and carry on.
      io.stderr(`${name}: internal error in NeonOS (${e instanceof Error ? e.message : String(e)})\n`);
      return 1;
    }
  }
  if (!name.includes('/')) {
    bash('command not found');
    return 127;
  }
  try {
    if (vfs.stat(abs, sh.cred).type === 'dir') {
      bash(STRERROR.EISDIR);
      return 126;
    }
  } catch (e) {
    if (!isSimError(e)) throw e;
    bash(STRERROR[e.code]);
    return e.code === 'ENOENT' ? 127 : 126;
  }
  // running a file needs its x bit; a script must also be readable, because bash has to read it
  if (!vfs.canAccess(abs, sh.cred, 'x')) {
    bash(STRERROR.EACCES);
    return 126;
  }
  if (!vfs.canAccess(abs, sh.cred, 'r')) {
    io.stderr(`/bin/bash: ${name}: ${STRERROR.EACCES}\n`);
    return 126;
  }
  if (depth >= MAX_DEPTH) {
    bash('too many scripts inside each other');
    return 126;
  }
  return runScript(vfs.readFile(abs, sh.cred), sh.child({ args: argv }), registry, io, depth + 1);
}

/**
 * A script: its lines, one after another, in a child of the session, so a cd or a variable inside
 * it doesn't reach the prompt. No loops or if yet (they come with the act that teaches them).
 */
function runScript(text: string, sh: Session, registry: Registry, io: Io, depth: number): number {
  const name = sh.args![0]!;
  let exit = 0;
  sh.lastExit = 0;
  for (const [i, line] of text.split('\n').entries()) {
    const r = run(line, sh, registry, { tty: io.stdoutIsTerm, depth });
    for (const e of r.events) {
      if (e.stream === 'out') io.stdout(e.text);
      else io.stderr(e.text.replace(/^bash: /gm, `${name}: line ${i + 1}: `));
    }
    io.effects.push(...r.effects);
    exit = r.exit;
    if (r.quit !== undefined) break;
  }
  return exit;
}
