/**
 * Shell executor: runs parsed commands in a session.
 *
 * Everything here is a generator (see wait.ts), so any command, however deep inside a script, can
 * wait for time, for a line from the keyboard or for a full-screen program.
 */
import type { Session } from '../machine';
import { isSimError, SimError, STRERROR } from '../errors';
import { Vfs } from '../vfs';
import type { CommandSpec, Effect } from '../commands/types';
import type { Proc } from '../proc/processes';
import { expandBraces } from './braces';
import { calc, expandWord, field, matches, text, type Expander } from './expand';
import { Exit, Flow, LoopJump, Return } from './flow';
import type { Job } from './jobs';
import { ShellSyntaxError, wordText } from './lexer';
import { Parser, type AndOr, type Command, type Compound, type Cond, type List, type Pipeline, type Redirect, type SimpleCommand } from './parser';
import { compare, fileTest } from './test-expr';
import { Input, TICK, type Run } from './wait';

export interface OutputEvent {
  stream: 'out' | 'err';
  text: string;
}

export type Registry = ReadonlyMap<string, CommandSpec>;

/** What all commands of one line share. */
export interface Root {
  effects: Effect[];
  /** Files being written to: what a command printed is put there before anything else happens. */
  sinks: Set<() => void>;
  /** May ssh (or bash) move this prompt into another session? */
  login: boolean;
  /** At a prompt: jobs are announced, Ctrl+Z and friends make sense. */
  interactive: boolean;
  /** Part of a job started with &: nothing in it is in the foreground. */
  behind: boolean;
  steps: number;
}

export const newRoot = (o: Partial<Root> = {}): Root => ({ effects: [], sinks: new Set(), login: false, interactive: false, behind: false, steps: 0, ...o });

/** Where commands read from and write to. */
export interface Io {
  stdin: Input;
  out(text: string): void;
  err(text: string): void;
  /** Output goes to a terminal: columns and colours. */
  isTTY: boolean;
}

/** The shell that runs a command: its session, its input and output, and where it is in a script. */
export interface Cx extends Expander {
  sh: Session;
  io: Io;
  root: Root;
  registry: Registry;
  /** Scripts, sudos and ssh commands inside each other (0 at the prompt). */
  depth: number;
  /** The script's name, for its messages; null at the prompt. `line`: the one being run. */
  place: { name: string | null; line: number };
  /** Loops around this command, in this function. */
  loops: number;
  /** Inside a function or a sourced file: `return` works. */
  returns: boolean;
  inFunction: number;
  /** A failure here is looked at (if, &&, !), so "set -e" lets it pass. */
  calm: boolean;
  /** $(…) inside $(…), for "set -x". */
  level: number;
  /** The process of the script being run. */
  proc: Proc | null;
  /** Exit status of the last $(…) in this command: an assignment takes it over. */
  subExit: number;
}

/** Scripts starting scripts starting scripts, functions calling themselves: enough is enough. */
const MAX_DEPTH = 12;
const MAX_CALLS = 100;
/** Commands between two breaths of the screen. */
const BREATH = 48;

export const prefixOf = (cx: Pick<Cx, 'place'>): string => (cx.place.name === null ? 'bash: ' : `${cx.place.name}: line ${cx.place.line}: `);

export function makeCx(sh: Session, io: Io, registry: Registry, root: Root, more: Partial<Cx> = {}): Cx {
  const cx: Cx = {
    sh, io, root, registry, depth: 0, place: { name: null, line: 1 }, loops: 0, returns: false, inFunction: 0, calm: false, level: 0, proc: null, subExit: 0,
    capture: () => {
      throw new Error('not connected');
    },
    fail: () => {
      throw new Error('not connected');
    },
    ...more,
  };
  return connect(cx);
}

/** A changed copy of a context: the functions it brings must work on the copy. */
export function derive(cx: Cx, change: Partial<Cx>): Cx {
  return connect({ ...cx, ...change });
}

function connect(cx: Cx): Cx {
  cx.fail = (message, code = 1) => {
    cx.io.err(`${prefixOf(cx)}${message}\n`);
    throw new Exit(code, false);
  };
  cx.capture = function* (body) {
    let out = '';
    // "$(< file)" is the file itself
    const only = body.length === 1 && !body[0]!.rest.length && body[0]!.first.commands.length === 1 ? body[0]!.first.commands[0]! : null;
    if (only?.kind === 'simple' && !only.words.length && only.redirects.length === 1 && only.redirects[0]!.op === '<') {
      const name = yield* text(only.redirects[0]!.target!, cx);
      try {
        out = cx.sh.machine.vfs.readFile(cx.sh.machine.vfs.locate(cx.sh.cwd, name, cx.sh.cred), cx.sh.cred);
        cx.subExit = 0;
      } catch (e) {
        if (!isSimError(e)) throw e;
        cx.io.err(`${prefixOf(cx)}${name}: ${STRERROR[e.code]}\n`);
        cx.subExit = 1;
      }
    } else {
      cx.subExit = yield* subshell(body, derive(cx, { io: { ...cx.io, out: (t) => void (out += t), isTTY: false }, level: cx.level + 1 }));
      cx.sh.lastExit = cx.subExit;
    }
    return out.replace(/\n+$/, '');
  };
  return cx;
}

// ---------------------------------------------------------------------------- lists

/** Runs commands in a shell of their own: what they change stays there, and exit ends only them. */
function* subshell(body: List, cx: Cx): Run {
  const own = derive(cx, { sh: cx.sh.subshell(), loops: 0, returns: cx.returns, root: { ...cx.root, login: false, interactive: false } });
  try {
    return yield* runList(body, own);
  } catch (e) {
    if (e instanceof Exit || e instanceof Return) return e.code;
    if (e instanceof LoopJump) return 0;
    throw e;
  }
}

export function* runList(list: List, cx: Cx): Run {
  let exit = 0;
  for (const a of list) exit = yield* andOr(a, cx);
  return exit;
}

function* andOr(a: AndOr, cx: Cx): Run {
  if (a.background !== undefined) return background(a, cx);
  const steps = [{ op: null as '&&' | '||' | null, pipeline: a.first }, ...a.rest];
  let exit = 0;
  for (const [i, { op, pipeline }] of steps.entries()) {
    if ((op === '&&' && exit !== 0) || (op === '||' && exit === 0)) continue;
    const last = i === steps.length - 1;
    exit = yield* runPipeline(pipeline, last ? cx : derive(cx, { calm: true }));
    if (exit !== 0 && last && !pipeline.not && !cx.calm && cx.sh.opts.has('e')) throw new Exit(exit);
  }
  return exit;
}

/** cmd &: a process of its own, moved on while the terminal does other things. */
function background(a: AndOr, cx: Cx): number {
  const { sh, root } = cx;
  const { procs } = sh.machine;
  const own = sh.subshell();
  own.args = sh.args;
  const only = !a.rest.length && a.first.commands.length === 1 && a.first.commands[0]!.kind === 'simple';
  const job: Job = { id: (sh.jobs.at(-1)?.id ?? 0) + 1, pid: 0, proc: null!, text: a.background!, ended: null, output: [] };
  const write = (stream: 'out' | 'err') => (t: string) => {
    const last = job.output.at(-1);
    if (last?.stream === stream) last.text += t;
    else job.output.push({ stream, text: t });
  };
  const io: Io = { stdin: new Input(''), out: write('out'), err: write('err'), isTTY: cx.io.isTTY };
  const inner = makeCx(own, io, cx.registry, newRoot({ behind: true }), { depth: cx.depth, place: { ...cx.place }, returns: cx.returns, inFunction: cx.inFunction });
  const { background: text, ...now } = a;
  const task = (function* (): Run {
    try {
      return yield* andOr(now, inner);
    } catch (e) {
      if (e instanceof Exit || e instanceof Return) return e.code;
      if (e instanceof LoopJump) return 0;
      throw e;
    } finally {
      inner.root.sinks.forEach((f) => f());
    }
  })();
  job.proc = procs.add({
    command: only ? text! : sh.args ? `/bin/bash ${sh.args.join(' ')}` : '-bash', name: only ? undefined : 'bash', uid: sh.uid, ppid: sh.pid, tty: sh.tty, task,
    onEnd: (e) => (job.ended = e),
  });
  job.pid = job.proc.pid;
  // the job itself is this process: what it starts first takes its place
  inner.proc = job.proc;
  own.pid = sh.pid;
  sh.jobs.push(job);
  sh.lastJob = job.pid;
  if (root.interactive) cx.io.out(`[${job.id}] ${job.pid}\n`);
  sh.lastExit = 0;
  return 0;
}

/** Passes on what a background job has printed. */
export function hear(j: Job, io: Pick<Io, 'out' | 'err'>): void {
  for (const o of j.output.splice(0)) io[o.stream](o.text);
}

function* runPipeline(p: Pipeline, cx: Cx): Run {
  let exit: number;
  const inner = p.not ? derive(cx, { calm: true }) : cx;
  if (p.commands.length === 1) exit = yield* command(p.commands[0]!, inner);
  else {
    exit = 0;
    let input = cx.io.stdin;
    let failed = 0;
    const mates = yield* announce(p, inner);
    try {
      for (const [i, cmd] of p.commands.entries()) {
        const last = i === p.commands.length - 1;
        let piped = '';
        const io: Io = { stdin: input, out: last ? cx.io.out : (t) => void (piped += t), err: cx.io.err, isTTY: last && cx.io.isTTY };
        // in a pipe, every part is a shell of its own: a cd or a variable set there doesn't reach the prompt
        exit = yield* subshellOf(cmd, derive(inner, { io, proc: mates[i] ?? inner.proc }));
        input = new Input(piped);
        if (exit !== 0) failed = exit;
      }
      if (cx.sh.opts.has('pipefail')) exit = failed;
    } finally {
      for (const m of mates) if (m) cx.sh.machine.procs.end(m, { code: 0, signal: null });
    }
  }
  if (p.not) exit = exit === 0 ? 1 : 0;
  cx.sh.lastExit = exit;
  return exit;
}

function* subshellOf(cmd: Command, cx: Cx): Run {
  const own = derive(cx, { sh: cx.sh.subshell(), loops: 0, root: { ...cx.root, login: false, interactive: false } });
  try {
    return yield* command(cmd, own);
  } catch (e) {
    if (e instanceof Exit || e instanceof Return) return e.code;
    if (e instanceof LoopJump) return 0;
    throw e;
  }
}

/**
 * All parts of a real pipe run at the same time, so "ps aux | grep x" also finds the grep. Here they
 * run one after another; if one of them lists processes, its neighbours are put in the list first.
 */
function* announce(p: Pipeline, cx: Cx): Run<(Proc | null)[]> {
  const first = (c: Command) => (c.kind === 'simple' && c.words.length ? wordText(c.words[0]!) : '');
  const names = p.commands.map((c) => (first(c) === 'sudo' && c.kind === 'simple' && c.words[1] ? wordText(c.words[1]) : first(c)));
  if (!names.some((n) => /^(ps|pgrep|pkill|top)$/.test(n))) return p.commands.map(() => null);
  const out: (Proc | null)[] = [];
  for (const c of p.commands) {
    const spec = cx.registry.get(first(c));
    if (c.kind !== 'simple' || !spec || spec.builtin || c.words.some((w) => w.some((x) => x.exp?.kind === 'command' || x.exp?.kind === 'bad'))) {
      out.push(null);
      continue;
    }
    const argv: string[] = [];
    for (const w of c.words.flatMap(expandBraces)) argv.push(...(yield* expandWord(w, cx)));
    out.push(processFor(argv, cx));
  }
  return out;
}

function processFor(argv: string[], cx: Cx): Proc {
  const { sh } = cx;
  return sh.machine.procs.add({ command: argv.join(' '), uid: sh.uid, ppid: cx.proc?.pid ?? sh.pid, tty: sh.tty || null, marks: cx.root.behind ? '' : '+', unit: cx.proc?.unit ?? undefined, state: /^(ps|top)$/.test(argv[0]!) ? 'R' : 'S', rss: 3712, vsz: 9400 });
}

// ---------------------------------------------------------------------------- commands

function* command(c: Command, cx: Cx): Run {
  if (++cx.root.steps % BREATH === 0) {
    flush(cx);
    yield TICK;
  }
  // somebody ended this script's process: it stops here
  const gone = cx.proc?.ended ?? null;
  if (gone) throw new Exit(gone.code);
  cx.place.line = c.line;
  cx.subExit = 0;
  if (cx.sh.jobs.length) for (const j of cx.sh.jobs) hear(j, cx.io);
  if (c.kind === 'simple') return yield* simple(c, cx);
  if (!c.redirects.length) return yield* compound(c, cx);
  const r = yield* redirect(c.redirects, cx);
  if (!r) return (cx.sh.lastExit = 1);
  try {
    return yield* compound(c, derive(cx, { io: r.io }));
  } finally {
    r.done();
  }
}

const flush = (cx: Cx) => cx.root.sinks.forEach((f) => f());

function* compound(c: Compound, cx: Cx): Run {
  const { sh } = cx;
  const trace = (s: string) => {
    if (sh.opts.has('x')) cx.io.err(`${'+'.repeat(cx.level + 1)} ${s}\n`);
  };
  const test = (list: List) => runList(list, derive(cx, { calm: true }));
  switch (c.kind) {
    case 'group':
      return yield* runList(c.body, cx);
    case 'subshell': {
      flush(cx);
      return (sh.lastExit = yield* subshell(c.body, cx));
    }
    case 'function':
      sh.functions.set(c.name, c.body);
      return (sh.lastExit = 0);
    case 'if': {
      for (const b of c.branches) if ((yield* test(b.test)) === 0) return yield* runList(b.body, cx);
      if (c.otherwise) return yield* runList(c.otherwise, cx);
      return (sh.lastExit = 0);
    }
    case 'while':
      return yield* loop(cx, function* () {
        return ((yield* test(c.test)) === 0) !== c.until;
      }, c.body);
    case 'for': {
      if (!/^[A-Za-z_]\w*$/.test(c.name)) {
        cx.io.err(`${prefixOf(cx)}\`${c.name}': not a valid identifier\n`);
        return (sh.lastExit = 1);
      }
      let items: string[] = sh.args?.slice(1) ?? [];
      if (c.words) {
        items = [];
        for (const w of c.words.flatMap(expandBraces)) items.push(...(yield* expandWord(w, cx)));
      }
      let i = 0;
      return yield* loop(cx, function* () {
        if (i >= items.length) return false;
        trace(`for ${c.name} in ${c.words ? c.words.map(wordText).join(' ') : '"$@"'}`);
        sh.env.set(c.name, items[i++]!);
        return true;
      }, c.body);
    }
    case 'count': {
      const sum = function* (w: typeof c.first, empty: number): Run {
        return w.length ? calc(yield* text(w, cx), cx, '((: ') : empty;
      };
      yield* sum(c.first, 0);
      let started = false;
      return yield* loop(cx, function* () {
        if (started) yield* sum(c.step, 0);
        started = true;
        return (yield* sum(c.test, 1)) !== 0;
      }, c.body);
    }
    case 'case': {
      const value = yield* text(c.word, cx);
      trace(`case ${wordText(c.word)} in`);
      let exit = 0;
      let through = false;
      for (const item of c.items) {
        if (!through) {
          let hit = false;
          for (const p of item.patterns) if (!hit) hit = matches(yield* field(p, cx), value);
          if (!hit) continue;
        }
        exit = item.body.length ? yield* runList(item.body, cx) : 0;
        if (item.end === ';;') break;
        through = item.end === ';&';
      }
      return (sh.lastExit = exit);
    }
    case 'cond': {
      trace(`[[ ${c.raw} ]]`);
      return (sh.lastExit = (yield* condition(c.test, cx)) ? 0 : 1);
    }
    case 'arith': {
      trace(`(( ${c.raw.trim()} ))`);
      return (sh.lastExit = calc(yield* text(c.expr, cx), cx, '((: ') !== 0 ? 0 : 1);
    }
  }
}

function* loop(cx: Cx, more: () => Run<boolean>, body: List): Run {
  const inner = derive(cx, { loops: cx.loops + 1 });
  let exit = 0;
  for (;;) {
    try {
      if (!(yield* more())) break;
      exit = yield* runList(body, inner);
    } catch (e) {
      if (!(e instanceof LoopJump)) throw e;
      if (--e.levels > 0 && cx.loops > 0) throw e;
      exit = e.code;
      if (e.kind === 'break') break;
    }
  }
  return (cx.sh.lastExit = exit);
}

function* condition(c: Cond, cx: Cx): Run<boolean> {
  const { sh } = cx;
  switch (c.op) {
    case 'not': return !(yield* condition(c.of, cx));
    case 'and': return (yield* condition(c.left, cx)) && (yield* condition(c.right, cx));
    case 'or': return (yield* condition(c.left, cx)) || (yield* condition(c.right, cx));
    case 'word': return (yield* text(c.word, cx)) !== '';
    case 'unary': return fileTest(c.name, yield* text(c.word, cx), sh);
    case 'binary': {
      const left = yield* text(c.left, cx);
      const right = yield* field(c.right, cx);
      if (c.name === '=' || c.name === '==' || c.name === '!=') return matches(right, left) === (c.name !== '!=');
      if (c.name === '=~') {
        // quoted parts of the expression stand for themselves
        const src = [...right.text].map((ch, i) => (right.active[i] ? ch : ch.replace(/[.*+?^${}()|[\]\\]/, '\\$&'))).join('');
        try {
          return new RegExp(src).test(left);
        } catch {
          return cx.fail(`invalid regular expression \`${right.text}'`, 2);
        }
      }
      if (/^-(eq|ne|lt|le|gt|ge)$/.test(c.name)) return compare(c.name, calc(left, cx, '[[: '), calc(right.text, cx, '[[: '));
      return compare(c.name, left, right.text, sh);
    }
  }
}

/** A word as "set -x" shows it: quoted when it needs to be. */
export function quoted(s: string): string {
  if (s === '') return "''";
  if (/^[\w@%+:,./=-]+$/.test(s)) return s;
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

const ASSIGN = /^([A-Za-z_][A-Za-z0-9_]*)(\+?)=/;

function* simple(cmd: SimpleCommand, cx: Cx): Run {
  const { sh } = cx;
  // ---- leading NAME=value assignments
  const words = [...cmd.words];
  const assigns: { name: string; add: boolean; value: typeof words[number] }[] = [];
  while (words.length && words[0]![0]?.quote === 'none' && !words[0]![0]!.exp && ASSIGN.test(words[0]![0]!.text)) {
    const w = words.shift()!;
    const m = ASSIGN.exec(w[0]!.text)!;
    const rest = w[0]!.text.slice(m[0].length);
    assigns.push({ name: m[1]!, add: m[2] === '+', value: rest ? [{ ...w[0]!, text: rest }, ...w.slice(1)] : w.slice(1) });
  }
  const argv: string[] = [];
  // export x=$y and local x=$y take the value whole, as x=$y does
  const declares = /^(export|local|readonly)$/.test(words[0] ? wordText(words[0]) : '');
  for (const w of words.flatMap(expandBraces)) {
    if (declares && argv.length && w[0]!.quote === 'none' && !w[0]!.exp && ASSIGN.test(w[0]!.text)) argv.push(yield* text(w, cx));
    else argv.push(...(yield* expandWord(w, cx)));
  }

  flush(cx);
  const r = cmd.redirects.length ? yield* redirect(cmd.redirects, cx) : null;
  if (cmd.redirects.length && !r) return (sh.lastExit = 1);
  const io = r ? r.io : cx.io;
  try {
    const set = function* (a: (typeof assigns)[number]): Run<void> {
      const v = yield* text(a.value, cx);
      const value = a.add ? (sh.env.get(a.name) ?? '') + v : v;
      if (sh.opts.has('x')) cx.io.err(`${'+'.repeat(cx.level + 1)} ${a.name}=${quoted(value)}\n`);
      sh.env.set(a.name, value);
    };
    // ---- assignments only: set shell variables; the last $(…) decides about success
    if (!argv.length) {
      for (const a of assigns) yield* set(a);
      return (sh.lastExit = cx.subExit);
    }
    // prefix assignments apply to this command only
    const before = assigns.map((a) => [a.name, sh.env.get(a.name), sh.exported.has(a.name)] as const);
    for (const a of assigns) {
      yield* set(a);
      sh.exported.add(a.name);
    }
    if (sh.opts.has('x')) cx.io.err(`${'+'.repeat(cx.level + 1)} ${argv.map(quoted).join(' ')}\n`);
    try {
      return (sh.lastExit = yield* launch(argv, r ? derive(cx, { io }) : cx));
    } finally {
      for (const [k, v, exported] of before) {
        if (v === undefined) sh.env.delete(k);
        else sh.env.set(k, v);
        if (!exported) sh.exported.delete(k);
      }
    }
  } finally {
    r?.done();
  }
}

/** Opens what a command's redirections name. Null: one of them failed, and bash has said so. */
function* redirect(list: Redirect[], cx: Cx): Run<{ io: Io; done(): void } | null> {
  const { sh } = cx;
  const { vfs } = sh.machine;
  const io: Io = { ...cx.io };
  const opened: (() => void)[] = [];
  const done = () => {
    for (const f of opened) {
      f();
      cx.root.sinks.delete(f);
    }
  };
  const nowhere = () => undefined;
  for (const r of list) {
    if (r.op === '2>&1') {
      io.err = io.out;
      continue;
    }
    if (r.op === '>&2') {
      io.out = io.err;
      continue;
    }
    if (r.op === '<<' || r.op === '<<<') {
      io.stdin = new Input(`${yield* text(r.target!, cx)}${r.op === '<<<' ? '\n' : ''}`);
      continue;
    }
    const targets = yield* expandWord(r.target!, cx);
    if (targets.length !== 1) {
      cx.io.err(`${prefixOf(cx)}${wordText(r.target!)}: ambiguous redirect\n`);
      done();
      return null;
    }
    const target = targets[0]!;
    const abs = vfs.locate(sh.cwd, target, sh.cred);
    if (abs === '/dev/null') {
      // the place for output nobody wants; reading it gives nothing
      if (r.op === '<') io.stdin = new Input('');
      else if (r.op === '>' || r.op === '>>') {
        io.out = nowhere;
        io.isTTY = false;
      } else io.err = nowhere;
      continue;
    }
    try {
      if (r.op === '<') {
        io.stdin = new Input(vfs.readFile(abs, sh.cred));
        continue;
      }
      if (target.endsWith('/') && !vfs.exists(abs, sh.cred)) throw new SimError('EISDIR', abs);
      vfs.writeFile(abs, '', sh.cred, { append: true }); // create now, as bash does, so errors show before the command runs
      if (r.op === '>' || r.op === '2>') vfs.writeFile(abs, '', sh.cred);
      let buf = '';
      const { cred } = sh;
      const put = () => {
        if (!buf) return;
        const t = buf;
        buf = '';
        vfs.writeFile(abs, t, cred, { append: true });
      };
      opened.push(put);
      cx.root.sinks.add(put);
      const sink = (t: string) => void (buf += t);
      if (r.op === '>' || r.op === '>>') {
        io.out = sink;
        io.isTTY = false;
      } else io.err = sink;
    } catch (e) {
      if (!isSimError(e)) throw e;
      cx.io.err(`${prefixOf(cx)}${target}: ${STRERROR[e.code]}\n`);
      done();
      return null;
    }
  }
  return { io, done };
}

// ---------------------------------------------------------------------------- programs

/** Folders whose programs are the NeonOS commands themselves: /usr/bin/ls is ls. */
const BIN = /^\/(?:usr\/(?:local\/)?)?bin\/([^/]+)$/;
/** Shell builtins that real systems also have as programs, so sudo and full paths can run them. */
const PROGRAM_TOO = new Set(['echo', 'pwd', 'kill', 'test', '[']);

/** The program a path in /usr/bin names, if it is installed. */
export function programAt(abs: string, registry: Registry): CommandSpec | null {
  const spec = registry.get(BIN.exec(abs)?.[1] ?? '');
  return spec && (!spec.builtin || PROGRAM_TOO.has(spec.name)) ? spec : null;
}

/** Runs a command that is ready to go: a function, a NeonOS command by name, a program by path, or a script. */
export function* launch(argv: string[], cx: Cx): Run {
  const { sh, io } = cx;
  const name = argv[0]!;
  const { vfs, procs } = sh.machine;
  const bash = (why: string) => io.err(`${prefixOf(cx)}${name}: ${why}\n`);
  const fn = sh.functions.get(name);
  if (fn) return yield* callFunction(fn, argv, cx);
  const abs = Vfs.abs(sh.cwd, name);
  const spec = name.includes('/') ? programAt(abs, cx.registry) : cx.registry.get(name);
  if (spec) {
    // a builtin is the shell itself; a program is a process, listed while it runs
    const mine = cx.proc && !cx.proc.ended && cx.proc.command === argv.join(' ') ? cx.proc : null;
    const proc = spec.builtin ? null : (mine ?? processFor(argv, cx));
    // in a script, "bash: cd: …" is "./x.sh: line 3: cd: …"
    const err = cx.place.name === null || !spec.builtin ? io.err : (t: string) => io.err(t.replace(/^bash: /gm, prefixOf(cx)));
    try {
      const run = spec.run({
        argv, sh, isTTY: io.isTTY, out: io.out, err, effect: (e) => cx.root.effects.push(e), registry: cx.registry, input: io.stdin,
        get stdin() {
          return io.stdin.rest();
        },
        depth: cx.depth,
        cx,
        proc,
        quit: (code, leave = true) => {
          throw new Exit(code, leave);
        },
        login: cx.root.login && cx.depth === 0 && io.isTTY && io.stdin.keyboard,
        exec: (args, as) => (cx.depth >= MAX_DEPTH ? stuck() : launch(args, derive(cx, { sh: as, depth: cx.depth + 1, proc: null, place: { name: null, line: 1 } }))),
      });
      const code = typeof run === 'number' ? run : yield* run;
      return proc?.ended?.signal ? proc.ended.code : code;
    } catch (e) {
      if (e instanceof Flow || e instanceof ShellSyntaxError) throw e;
      // A bug in a command must never take the game down: report it and carry on.
      io.err(`${name}: internal error in NeonOS (${e instanceof Error ? e.message : String(e)})\n`);
      return 1;
    } finally {
      if (proc && proc !== mine) procs.end(proc, { code: 0, signal: null });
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
    io.err(`/bin/bash: ${name}: ${STRERROR.EACCES}\n`);
    return 126;
  }
  if (cx.depth >= MAX_DEPTH) {
    bash('too many scripts inside each other');
    return 126;
  }
  return yield* runScript(vfs.readFile(abs, sh.cred), argv, cx);
}

function* stuck(): Run {
  return 126;
}

function* callFunction(body: Command, argv: string[], cx: Cx): Run {
  const { sh } = cx;
  if (cx.inFunction >= MAX_CALLS) return cx.fail(`${argv[0]}: maximum function nesting level exceeded (${MAX_CALLS})`);
  const args = sh.args;
  sh.args = [args?.[0] ?? 'bash', ...argv.slice(1)];
  const locals = new Map<string, string | undefined>();
  sh.locals.push(locals);
  try {
    return yield* command(body, derive(cx, { loops: 0, returns: true, inFunction: cx.inFunction + 1 }));
  } catch (e) {
    if (e instanceof Return) return e.code;
    throw e;
  } finally {
    sh.locals.pop();
    for (const [k, v] of locals) {
      if (v === undefined) sh.env.delete(k);
      else sh.env.set(k, v);
    }
    sh.args = args;
  }
}

export interface ScriptOptions {
  /** What its messages start with; default: the name it was started by. */
  name?: string;
  /** What "syntax error" messages start with, if that is something else ("bash: -c"). */
  syntaxName?: string;
  /** Its own shell options, e.g. x for "bash -x". */
  opts?: string[];
  /** The process it runs in; default: a new one. */
  proc?: Proc | null;
}

/**
 * A script: its commands, one line after another, in a process and a session of its own, so a cd or a
 * variable inside it doesn't reach the prompt.
 */
export function* runScript(source: string, argv: string[], cx: Cx, o: ScriptOptions = {}): Run {
  const sh = cx.sh.child({ args: argv });
  const { procs } = sh.machine;
  sh.opts.clear();
  for (const f of o.opts ?? []) sh.opts.add(f);
  const reuse = o.proc ?? (cx.proc && !cx.proc.ended && cx.proc.command === argv.join(' ') ? cx.proc : null);
  const proc = reuse ?? procs.add({ command: `/bin/bash ${argv.join(' ')}`, name: argv[0]!.split('/').at(-1), uid: sh.uid, ppid: cx.proc?.pid ?? cx.sh.pid, tty: sh.tty || null, marks: cx.root.behind ? '' : '+', unit: cx.proc?.unit ?? undefined, rss: 3584, vsz: 7888 });
  sh.pid = proc.pid;
  const own = derive(cx, { sh, depth: cx.depth + 1, place: { name: o.name ?? argv[0]!, line: 1 }, loops: 0, returns: false, inFunction: 0, calm: false, level: 0, proc, root: { ...cx.root, login: false, interactive: false } });
  try {
    return yield* runText(source, own, o.syntaxName);
  } catch (e) {
    if (e instanceof Exit) return e.code;
    if (e instanceof LoopJump) return 0;
    throw e;
  } finally {
    // what it left running in the background goes on by itself, and may still print
    cx.sh.strays.push(...sh.jobs.filter((j) => !j.ended || j.output.length), ...sh.strays);
    if (!reuse) procs.end(proc, { code: 0, signal: null });
  }
}

/** Runs text in another session, as ssh and services do: no prompt, no terminal, `name` in front of the messages. */
export function* runIn(sh: Session, source: string, io: Io, registry: Registry, depth: number, name: string, proc: Proc | null = null): Run {
  const cx = makeCx(sh, io, registry, newRoot(), { depth, place: { name, line: 1 }, proc });
  try {
    return yield* runText(source, cx);
  } catch (e) {
    if (e instanceof Exit) return e.code;
    if (e instanceof LoopJump) return 0;
    throw e;
  } finally {
    flush(cx);
  }
}

/** Reads and runs text line by line, so what comes before a syntax error still happens. */
export function* runText(source: string, cx: Cx, syntaxName?: string): Run {
  const { sh, io, place } = cx;
  sh.lastExit = 0;
  const p = new Parser(source);
  for (;;) {
    let list: List | null;
    try {
      list = p.line();
    } catch (e) {
      if (!(e instanceof ShellSyntaxError)) throw e;
      complain(e, source, io.err, syntaxName ?? place.name);
      return (sh.lastExit = 2);
    }
    if (!list) return sh.lastExit;
    yield* runList(list, cx);
  }
}

/** A syntax error as bash reports it: in a script with the line it is on, and the line itself. */
export function complain(e: ShellSyntaxError, source: string, err: (t: string) => void, name: string | null): void {
  const at = name === null ? 'bash: ' : `${name}: line ${e.line}: `;
  err(`${at}${e.message}\n`);
  if (e.showLine && name !== null) err(`${at}\`${source.split('\n')[e.line - 1] ?? ''}'\n`);
}
