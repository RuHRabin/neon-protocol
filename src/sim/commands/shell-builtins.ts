/**
 * Builtins that belong to scripts and to the shell itself: test, read, break, shift, export, set, source …,
 * jobs in the background, kill, and bash as a program.
 */
import type { CommandContext, CommandSpec } from './types';
import { isSimError, STRERROR } from '../errors';
import { complain, derive, hear, launch, runScript, runText } from '../shell/exec';
import { LoopJump, Return } from '../shell/flow';
import { findJob, jobLine, type Job } from '../shell/jobs';
import { parseAll } from '../shell/parser';
import { ShellSyntaxError } from '../shell/lexer';
import { TestError, testExpr } from '../shell/test-expr';
import type { Run } from '../shell/wait';
import { signalName, signalOf, signalText } from '../proc/signals';
import { helpText } from './manpages';

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const ASSIGN = /^([A-Za-z_][A-Za-z0-9_]*)(\+?)=([^]*)$/;

// ------------------------------------------------------------------------------ questions

const ask = (name: string, args: string[], ctx: CommandContext): number => {
  try {
    return testExpr(args, ctx.sh) ? 0 : 1;
  } catch (e) {
    if (!(e instanceof TestError)) throw e;
    ctx.err(`bash: ${name}: ${e.message}\n`);
    return 2;
  }
};

export const test: CommandSpec = {
  name: 'test', builtin: true, act: 5,
  summary: 'ask a question: is it a file? are they equal?',
  usage: 'test EXPRESSION',
  run: (ctx) => ask('test', ctx.argv.slice(1), ctx),
};

export const bracket: CommandSpec = {
  name: '[', builtin: true, act: 5,
  summary: 'the same as test, with a ] at the end',
  usage: '[ EXPRESSION ]',
  run(ctx) {
    const args = ctx.argv.slice(1);
    if (args.pop() !== ']') {
      ctx.err("bash: [: missing `]'\n");
      return 2;
    }
    return ask('[', args, ctx);
  },
};

// ------------------------------------------------------------------------------ read

export const read: CommandSpec = {
  name: 'read', builtin: true, act: 5,
  summary: 'read one line into a variable',
  usage: 'read [-r] [-s] [-p PROMPT] [-n COUNT] [-t SECONDS] [NAME]...',
  *run(ctx): Run {
    const { sh } = ctx;
    const args = ctx.argv.slice(1);
    let raw = false;
    let prompt = '';
    let count: number | undefined;
    let time: number | undefined;
    let secret = false;
    let i = 0;
    for (; i < args.length && /^-./.test(args[i]!); i++) {
      if (args[i] === '--') {
        i++;
        break;
      }
      for (let k = 1; k < args[i]!.length; k++) {
        const c = args[i]![k]!;
        if (c === 'r') raw = true;
        else if (c === 's') secret = true;
        else if (c === 'e') continue;
        else if (c === 'p' || c === 'n' || c === 't' || c === 'N') {
          const v = args[i]!.slice(k + 1) || args[++i];
          if (v === undefined) {
            ctx.err(`bash: read: -${c}: option requires an argument\nread: usage: read [-ers] [-a array] [-d delim] [-i text] [-n nchars] [-N nchars] [-p prompt] [-t timeout] [-u fd] [name ...]\n`);
            return 2;
          }
          if (c === 'p') prompt = v;
          else if (c !== 't') count = Number(v) || undefined;
          else if (/^\d*\.?\d+$|^\d+\.$/.test(v)) time = Number(v);
          else {
            ctx.err(`bash: read: ${v}: invalid timeout specification\n`);
            return 1;
          }
          break;
        } else {
          ctx.err(`bash: read: -${c}: invalid option\nread: usage: read [-ers] [-a array] [-d delim] [-i text] [-n nchars] [-N nchars] [-p prompt] [-t timeout] [-u fd] [name ...]\n`);
          return 2;
        }
      }
    }
    const names = args.slice(i);
    const bad = names.find((n) => !NAME.test(n));
    if (bad !== undefined) {
      ctx.err(`bash: read: \`${bad}': not a valid identifier\n`);
      return 1;
    }
    if (time === 0) return ctx.input.keyboard ? 1 : 0; // only asks whether there is something to read
    if (prompt && ctx.input.keyboard) ctx.err(prompt);
    const until = time === undefined ? undefined : sh.machine.now() + time * 1000;
    let text = '';
    let whole = false;
    for (;;) {
      const l = yield* ctx.input.line({ ...(count ? { max: count } : {}), ...(secret ? { secret } : {}), ...(until === undefined ? {} : { until }) });
      if (ctx.input.late) {
        assign(sh.env, names, '', '', raw);
        return 142; // as if a clock had rung: 128 + SIGALRM
      }
      if (!l) break;
      text += l.text;
      whole = l.whole;
      // a backslash at the end of the line: it goes on with the next one
      if (!raw && whole && /(^|[^\\])(\\\\)*\\$/.test(l.text)) {
        text = text.slice(0, -1);
        whole = false;
        continue;
      }
      break;
    }
    assign(sh.env, names, text, sh.env.get('IFS') ?? ' \t\n', raw);
    return whole ? 0 : 1;
  },
};

/** Shares a line out over the names; the last one gets all that is left. */
function assign(env: Map<string, string>, names: string[], line: string, ifs: string, raw: boolean): void {
  // characters, with a mark for those a backslash made ordinary
  const cs: { c: string; plain: boolean }[] = [];
  for (let i = 0; i < line.length; i++) {
    if (!raw && line[i] === '\\' && i + 1 < line.length) cs.push({ c: line[++i]!, plain: true });
    else cs.push({ c: line[i]!, plain: false });
  }
  if (!names.length) {
    env.set('REPLY', cs.map((x) => x.c).join(''));
    return;
  }
  const sep = (x: { c: string; plain: boolean } | undefined) => !!x && !x.plain && ifs.includes(x.c);
  const blank = (x: { c: string; plain: boolean } | undefined) => sep(x) && /\s/.test(x!.c);
  let i = 0;
  let end = cs.length;
  while (blank(cs[i])) i++;
  while (end > i && blank(cs[end - 1])) end--;
  for (const [k, n] of names.entries()) {
    let v = '';
    if (k === names.length - 1) {
      let stop = end;
      // one separator at the very end belongs to the last field only if there are more of them
      const rest = cs.slice(i, end);
      if (rest.length && sep(rest.at(-1)) && !blank(rest.at(-1)) && !rest.slice(0, -1).some((x) => sep(x))) stop--;
      v = cs.slice(i, stop).map((x) => x.c).join('');
      i = end;
    } else {
      while (i < end && !sep(cs[i])) v += cs[i++]!.c;
      while (i < end && blank(cs[i])) i++;
      if (i < end && sep(cs[i])) i++;
      while (i < end && blank(cs[i])) i++;
    }
    env.set(n, v);
  }
}

// ------------------------------------------------------------------------------ control

const jump = (kind: 'break' | 'continue'): CommandSpec => ({
  name: kind, builtin: true, act: 5,
  summary: kind === 'break' ? 'leave a loop' : 'go on with the next round of a loop',
  usage: `${kind} [LEVELS]`,
  run(ctx) {
    const n = ctx.argv[1];
    if (!ctx.cx.loops) {
      ctx.err(`bash: ${kind}: only meaningful in a \`for', \`while', or \`until' loop\n`);
      return 0;
    }
    if (n !== undefined && !/^[-+]?\d+$/.test(n)) {
      ctx.err(`bash: ${kind}: ${n}: numeric argument required\n`);
      return ctx.quit(128, false);
    }
    if (n !== undefined && Number(n) < 1) {
      ctx.err(`bash: ${kind}: ${n}: loop count out of range\n`);
      throw new LoopJump('break', Infinity, 1); // the mistake ends every loop
    }
    throw new LoopJump(kind, Math.min(Number(n ?? 1), ctx.cx.loops));
  },
});

export const breakLoop = jump('break');
export const continueLoop = jump('continue');

export const returnFrom: CommandSpec = {
  name: 'return', builtin: true, act: 5,
  summary: 'leave a function',
  usage: 'return [STATUS]',
  run(ctx) {
    if (!ctx.cx.returns) {
      ctx.err("bash: return: can only `return' from a function or sourced script\n");
      return 2;
    }
    const n = ctx.argv[1];
    if (n !== undefined && !/^[-+]?\d+$/.test(n)) {
      ctx.err(`bash: return: ${n}: numeric argument required\n`);
      throw new Return(2);
    }
    throw new Return(n === undefined ? ctx.sh.lastExit : Number(n) & 255);
  },
};

export const colon: CommandSpec = {
  name: ':', builtin: true, act: 5,
  summary: 'do nothing, successfully',
  usage: ': [ARGUMENTS]',
  run: () => 0,
};

export const yes: CommandSpec = {
  name: 'true', builtin: true, act: 5,
  summary: 'do nothing, successfully: "while true" never ends',
  usage: 'true [ARGUMENTS]',
  run: () => 0,
};

export const no: CommandSpec = {
  name: 'false', builtin: true, act: 5,
  summary: 'do nothing, and fail',
  usage: 'false [ARGUMENTS]',
  run: () => 1,
};

export const shift: CommandSpec = {
  name: 'shift', builtin: true, act: 5,
  summary: 'throw away the first argument: $2 becomes $1',
  usage: 'shift [N]',
  run(ctx) {
    const { sh } = ctx;
    const n = ctx.argv[1] ?? '1';
    if (!/^-?\d+$/.test(n)) {
      ctx.err(`bash: shift: ${n}: numeric argument required\n`);
      return ctx.quit(1, false);
    }
    const have = (sh.args?.length ?? 1) - 1;
    if (Number(n) < 0) {
      ctx.err(`bash: shift: ${n}: shift count out of range\n`);
      return 1;
    }
    if (Number(n) > have) return 1;
    sh.args = [sh.args?.[0] ?? 'bash', ...(sh.args ?? []).slice(1 + Number(n))];
    return 0;
  },
};

// ------------------------------------------------------------------------------ variables

export const exportVars: CommandSpec = {
  name: 'export', builtin: true, act: 5,
  summary: 'let programs see a variable',
  usage: 'export [NAME[=VALUE]]...',
  run(ctx) {
    const { sh } = ctx;
    const args = ctx.argv.slice(1).filter((a) => a !== '-p' && a !== '--');
    if (!args.length) {
      for (const k of [...sh.exported].sort()) if (sh.env.has(k)) ctx.out(`declare -x ${k}="${sh.env.get(k)!.replace(/["\\$`]/g, '\\$&')}"\n`);
      return 0;
    }
    let status = 0;
    const off = args[0] === '-n';
    for (const a of off ? args.slice(1) : args) {
      const m = ASSIGN.exec(a);
      const name = m ? m[1]! : a;
      if (!NAME.test(name)) {
        ctx.err(`bash: export: \`${a}': not a valid identifier\n`);
        status = 1;
        continue;
      }
      if (m) sh.env.set(name, m[2] ? (sh.env.get(name) ?? '') + m[3]! : m[3]!);
      if (off) sh.exported.delete(name);
      else sh.exported.add(name);
    }
    return status;
  },
};

export const unset: CommandSpec = {
  name: 'unset', builtin: true, act: 5,
  summary: 'forget a variable or a function',
  usage: 'unset [-f] NAME...',
  run(ctx) {
    const { sh } = ctx;
    const [first, ...rest] = ctx.argv.slice(1);
    const only = first === '-f' || first === '-v' ? first : null;
    for (const n of only ? rest : ctx.argv.slice(1)) {
      if (only !== '-f' && sh.env.delete(n)) sh.exported.delete(n);
      else if (only !== '-v') sh.functions.delete(n);
    }
    return 0;
  },
};

export const local: CommandSpec = {
  name: 'local', builtin: true, act: 5,
  summary: 'a variable that lives only inside a function',
  usage: 'local NAME[=VALUE]...',
  run(ctx) {
    const { sh } = ctx;
    const scope = sh.locals.at(-1);
    if (!scope) {
      ctx.err('bash: local: can only be used in a function\n');
      return 1;
    }
    for (const a of ctx.argv.slice(1)) {
      const m = ASSIGN.exec(a);
      const name = m ? m[1]! : a;
      if (!NAME.test(name)) {
        ctx.err(`bash: local: \`${a}': not a valid identifier\n`);
        return 1;
      }
      if (!scope.has(name)) scope.set(name, sh.env.get(name));
      if (m) sh.env.set(name, m[3]!);
      else sh.env.delete(name);
    }
    return 0;
  },
};

const LONG: Record<string, string> = { errexit: 'e', nounset: 'u', xtrace: 'x', pipefail: 'pipefail' };

export const setOpts: CommandSpec = {
  name: 'set', builtin: true, act: 5,
  summary: 'switches of the shell: -e stop at a failure, -x show every command',
  usage: 'set [-eux] [-o OPTION] [--] [ARGUMENT]...',
  run(ctx) {
    const { sh } = ctx;
    const args = ctx.argv.slice(1);
    if (!args.length) {
      for (const [k, v] of [...sh.env].sort(([a], [b]) => (a < b ? -1 : 1))) ctx.out(`${k}=${/^[\w@%+:,./-]*$/.test(v) ? v : `'${v.replace(/'/g, `'\\''`)}'`}\n`);
      return 0;
    }
    let i = 0;
    for (; i < args.length && /^[-+]./.test(args[i]!); i++) {
      const a = args[i]!;
      if (a === '--') {
        i++;
        sh.args = [sh.args?.[0] ?? 'bash', ...args.slice(i)];
        return 0;
      }
      const on = a[0] === '-';
      for (const c of a.slice(1)) {
        let o: string | undefined = c;
        if (c === 'o') {
          const name = args[++i];
          o = LONG[name ?? ''];
          if (!o) {
            ctx.err(`bash: set: ${name ?? '-o'}: invalid option name\n`);
            return 2;
          }
        } else if (!'eux'.includes(c)) {
          ctx.err(`bash: set: ${a[0]}${c}: invalid option\nset: usage: set [-abefhkmnptuvxBCEHPT] [-o option-name] [--] [-] [arg ...]\n`);
          return 2;
        }
        if (on) sh.opts.add(o);
        else sh.opts.delete(o);
      }
    }
    if (i < args.length) sh.args = [sh.args?.[0] ?? 'bash', ...args.slice(i)];
    return 0;
  },
};

// ------------------------------------------------------------------------------ scripts

function readScript(ctx: CommandContext, name: string): { text: string } | { code: string } {
  const { vfs } = ctx.sh.machine;
  try {
    return { text: vfs.readFile(vfs.locate(ctx.sh.cwd, name, ctx.sh.cred), ctx.sh.cred) };
  } catch (e) {
    if (!isSimError(e)) throw e;
    return { code: e.code };
  }
}

const sourceAs = (name: string): CommandSpec => ({
  name, builtin: true, act: 5,
  summary: 'run a file’s commands in this shell',
  usage: `${name} FILE [ARGUMENT]...`,
  *run(ctx): Run {
    const [file, ...args] = ctx.argv.slice(1);
    if (file === undefined) {
      ctx.err(`bash: ${name}: filename argument required\n${name}: usage: ${name} filename [arguments]\n`);
      return 2;
    }
    const r = readScript(ctx, file);
    if ('code' in r) {
      ctx.err(`bash: ${r.code === 'EISDIR' ? `${name}: ` : ''}${file}: ${r.code === 'EISDIR' ? 'is a directory' : STRERROR[r.code as keyof typeof STRERROR]}\n`);
      return 1;
    }
    const { sh } = ctx;
    const before = sh.args;
    if (args.length) sh.args = [before?.[0] ?? 'bash', ...args];
    const cx = derive(ctx.cx, { place: { name: file, line: 1 }, returns: true, loops: 0 });
    try {
      return yield* runText(r.text, cx);
    } catch (e) {
      if (e instanceof Return) return e.code;
      throw e;
    } finally {
      if (args.length) sh.args = before;
    }
  },
});
export const source = sourceAs('source');
export const dot = sourceAs('.');

export const evaluate: CommandSpec = {
  name: 'eval', builtin: true, act: 5,
  summary: 'run a text as a command',
  usage: 'eval [TEXT]...',
  *run(ctx): Run {
    const text = ctx.argv.slice(1).join(' ');
    return text.trim() ? yield* runText(text, ctx.cx) : 0;
  },
};

export const exec: CommandSpec = {
  name: 'exec', builtin: true, act: 5,
  summary: 'put another program in the place of this shell',
  usage: 'exec COMMAND [ARGUMENT]...',
  *run(ctx): Run {
    const args = ctx.argv.slice(1);
    if (!args.length) return 0;
    const spec = args[0]!.includes('/') ? null : ctx.registry.get(args[0]!);
    if (!args[0]!.includes('/') && (!spec || spec.builtin)) {
      ctx.err(`bash: exec: ${args[0]}: not found\n`);
      return ctx.cx.place.name === null ? 127 : ctx.quit(127);
    }
    // the same process goes on under a new name
    const { proc } = ctx.cx;
    if (proc) {
      proc.command = args.join(' ');
      proc.name = args[0]!.split('/').at(-1)!.slice(0, 15);
    }
    return ctx.quit(yield* launch(args, ctx.cx));
  },
};

export const bash: CommandSpec = {
  name: 'bash', builtin: false, act: 5,
  summary: 'run a script, or start another shell',
  usage: 'bash [-xn] [FILE [ARGUMENT]...] | bash -c COMMANDS',
  *run(ctx): Run {
    const args = ctx.argv.slice(1);
    const opts: string[] = [];
    let command = false;
    let only = false;
    let i = 0;
    for (; i < args.length && /^-./.test(args[i]!); i++) {
      const a = args[i]!;
      if (a === '--help') {
        ctx.out(helpText('bash'));
        return 0;
      }
      if (a === '--') {
        i++;
        break;
      }
      if (a.startsWith('--')) {
        if (/^--(norc|noprofile|login|posix)$/.test(a)) continue;
        ctx.err(`bash: ${a}: invalid option\n${BASH_USAGE}`);
        return 2;
      }
      for (const c of a.slice(1)) {
        if (c === 'c') command = true;
        else if (c === 'n') only = true;
        else if ('eux'.includes(c)) opts.push(c);
        else if (!'ils'.includes(c)) {
          ctx.err(`bash: -${c}: invalid option\n${BASH_USAGE}`);
          return 2;
        }
      }
    }
    const rest = args.slice(i);
    const start = (text: string, argv: string[], name: string, syntaxName?: string) => (only ? check(text, syntaxName ?? name) : runScript(text, argv, ctx.cx, { name, syntaxName, opts, proc: ctx.proc }));
    const check = function* (text: string, name: string): Run {
      try {
        parseAll(text);
        return 0;
      } catch (e) {
        if (!(e instanceof ShellSyntaxError)) throw e;
        complain(e, text, ctx.err, name);
        return 2;
      }
    };
    if (command) {
      if (!rest.length) {
        ctx.err('bash: -c: option requires an argument\n');
        return 2;
      }
      const name = rest[1] ?? 'bash';
      return yield* start(rest[0]!, [name, ...rest.slice(2)], name, `${name}: -c`);
    }
    if (rest.length) {
      const r = readScript(ctx, rest[0]!);
      if ('text' in r) return yield* start(r.text, rest, rest[0]!);
      if (r.code === 'EISDIR') {
        ctx.err(`${rest[0]}: ${rest[0]}: ${STRERROR.EISDIR}\n`);
        return 126;
      }
      ctx.err(`bash: ${rest[0]}: ${STRERROR[r.code as keyof typeof STRERROR]}\n`);
      return r.code === 'ENOENT' ? 127 : 126;
    }
    const piped = ctx.stdin;
    if (piped !== null) return yield* start(piped, ['bash'], 'bash');
    if (!ctx.login) {
      ctx.err('bash: NeonOS can only start a shell from the prompt. Here, name a script: bash FILE\n');
      return 1;
    }
    const session = ctx.sh.child();
    session.history.push(...ctx.sh.history);
    session.pid = ctx.proc!.pid;
    const code = yield { kind: 'login', login: { session, name: null, alive: () => true } };
    return typeof code === 'number' ? code : 0;
  },
};
const BASH_USAGE = 'Usage:\tbash [GNU long option] [option] ...\n\tbash [GNU long option] [option] script-file ...\n';

// ------------------------------------------------------------------------------ jobs

export const jobs: CommandSpec = {
  name: 'jobs', builtin: true, act: 5,
  summary: 'list what runs in the background',
  usage: 'jobs [-l]',
  run(ctx) {
    const { sh } = ctx;
    sh.machine.tick();
    for (const j of sh.jobs) hear(j, ctx);
    for (const j of sh.jobs) ctx.out(jobLine(j, sh.jobs, ctx.argv.includes('-l')));
    sh.jobs.splice(0, sh.jobs.length, ...sh.jobs.filter((j) => !j.ended));
    return 0;
  },
};

/** Waits for a job, passing on what it prints. */
function* until(j: Job, ctx: CommandContext): Run<void> {
  for (;;) {
    hear(j, ctx);
    if (j.ended) return;
    yield { kind: 'until', ready: () => !!j.ended || j.output.length > 0 };
  }
}

export const wait: CommandSpec = {
  name: 'wait', builtin: true, act: 5,
  summary: 'wait for background jobs to end',
  usage: 'wait [%JOB | PID]...',
  *run(ctx): Run {
    const { sh } = ctx;
    const args = ctx.argv.slice(1);
    if (!args.length) {
      for (const j of [...sh.jobs]) yield* until(j, ctx);
      if (!ctx.cx.root.interactive) sh.jobs.length = 0;
      return 0;
    }
    let status = 0;
    for (const a of args) {
      const j = findJob(sh.jobs, a);
      if (!j) {
        ctx.err(a.startsWith('%') ? `bash: wait: ${a}: no such job\n` : /^\d+$/.test(a) ? `bash: wait: pid ${a} is not a child of this shell\n` : `bash: wait: \`${a}': not a pid or valid job spec\n`);
        status = a.startsWith('%') || /^\d+$/.test(a) ? 127 : 1;
        continue;
      }
      yield* until(j, ctx);
      status = j.ended!.code;
    }
    return status;
  },
};

export const fg: CommandSpec = {
  name: 'fg', builtin: true, act: 5,
  summary: 'bring a background job back to the front',
  usage: 'fg [%JOB]',
  *run(ctx): Run {
    const { sh } = ctx;
    if (!ctx.cx.root.interactive) {
      ctx.err('bash: fg: no job control\n');
      return 1;
    }
    const j = findJob(sh.jobs, ctx.argv[1] ?? '%%');
    if (!j) {
      ctx.err(`bash: fg: ${ctx.argv[1] ?? 'current'}: no such job\n`);
      return 1;
    }
    ctx.out(`${j.text}\n`);
    if (j.proc.state === 'T') sh.machine.procs.signal(j.pid, 18, sh.cred);
    try {
      yield* until(j, ctx);
    } finally {
      // Ctrl+C reaches the job in front
      if (!j.ended) sh.machine.procs.end(j.proc, { code: 130, signal: 2 });
      sh.jobs.splice(sh.jobs.indexOf(j), 1);
    }
    if (j.ended!.signal) ctx.err(`${signalText(j.ended!.signal)}\n`);
    return j.ended!.code;
  },
};

export const bg: CommandSpec = {
  name: 'bg', builtin: true, act: 5,
  summary: 'let a stopped job go on in the background',
  usage: 'bg [%JOB]',
  run(ctx) {
    const { sh } = ctx;
    if (!ctx.cx.root.interactive) {
      ctx.err('bash: bg: no job control\n');
      return 1;
    }
    const j = findJob(sh.jobs, ctx.argv[1] ?? '%%');
    if (!j) {
      ctx.err(`bash: bg: ${ctx.argv[1] ?? 'current'}: no such job\n`);
      return 1;
    }
    if (j.proc.state !== 'T') {
      ctx.err(`bash: bg: job ${j.id} already in background\n`);
      return 0;
    }
    sh.machine.procs.signal(j.pid, 18, sh.cred);
    ctx.out(`[${j.id}]${j === sh.jobs.at(-1) ? '+' : ' '} ${j.text} &\n`);
    return 0;
  },
};

// ------------------------------------------------------------------------------ kill

const KILL_USAGE = 'kill: usage: kill [-s sigspec | -n signum | -sigspec] pid | jobspec ... or kill -l [sigspec]\n';

export const kill: CommandSpec = {
  name: 'kill', builtin: true, act: 5,
  summary: 'send a signal to a process: TERM asks it to end, KILL ends it',
  usage: 'kill [-SIGNAL] PID | %JOB...',
  run(ctx) {
    const { sh } = ctx;
    const args = ctx.argv.slice(1);
    let sig = 15;
    let i = 0;
    const a = args[0];
    if (a === '-l' || a === '-L') return list(ctx, args.slice(1));
    if (a === '-s' || a === '-n') {
      if (args[1] === undefined) {
        ctx.err(`bash: kill: ${a}: option requires an argument\n`);
        return 1;
      }
      const s = signalOf(args[1]);
      if (s === null) {
        ctx.err(`bash: kill: ${args[1]}: invalid signal specification\n`);
        return 1;
      }
      sig = s;
      i = 2;
    } else if (a !== undefined && /^-./.test(a) && a !== '--') {
      const s = signalOf(a.slice(1));
      if (s === null) {
        ctx.err(`bash: kill: ${a.slice(1)}: invalid signal specification\n`);
        return 1;
      }
      sig = s;
      i = 1;
    }
    if (args[i] === '--') i++;
    const targets = args.slice(i);
    if (!targets.length) {
      ctx.err(KILL_USAGE);
      return 2;
    }
    let fine = 0;
    for (const t of targets) {
      let pid = Number(t);
      if (t.startsWith('%')) {
        const j = findJob(sh.jobs, t);
        if (!j) {
          ctx.err(`bash: kill: ${t}: no such job\n`);
          continue;
        }
        pid = j.pid;
      } else if (!/^-?\d+$/.test(t)) {
        ctx.err(`bash: kill: ${t}: arguments must be process or job IDs\n`);
        continue;
      }
      const why = sh.machine.procs.signal(pid, sig, sh.cred);
      if (!why) fine++;
      else ctx.err(`bash: kill: (${pid}) - ${why === 'ESRCH' ? 'No such process' : 'Operation not permitted'}\n`);
    }
    return fine ? 0 : 1;
  },
};

function list(ctx: CommandContext, which: string[]): number {
  if (!which.length) {
    // the real-time signals have no names of their own
    const names = Array.from({ length: 31 }, (_, k) => [k + 1, `SIG${signalName(k + 1)}`] as const);
    const rt = Array.from({ length: 31 }, (_, k) => [k + 34, k === 0 ? 'SIGRTMIN' : k <= 15 ? `SIGRTMIN+${k}` : k === 30 ? 'SIGRTMAX' : `SIGRTMAX-${30 - k}`] as const);
    const all = [...names, ...rt].map(([n, s]) => `${String(n).padStart(2)}) ${s}`);
    for (let i = 0; i < all.length; i += 5) ctx.out(`${all.slice(i, i + 5).join('\t')}${i + 5 > all.length ? '\t' : ''}\n`);
    return 0;
  }
  let status = 0;
  for (const w of which) {
    const n = /^\d+$/.test(w) ? (Number(w) > 128 ? Number(w) - 128 : Number(w)) : null;
    const s = signalOf(n === null ? w : String(n));
    if (s === null) {
      ctx.err(`bash: kill: ${w}: invalid signal specification\n`);
      status = 1;
    } else ctx.out(`${n === null ? s : signalName(s)}\n`);
  }
  return status;
}
