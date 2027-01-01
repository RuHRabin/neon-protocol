/**
 * The interface every NeonOS command implements.
 */
import type { Session } from '../machine';
import type { Proc } from '../proc/processes';
import type { Cx } from '../shell/exec';
import type { Input, Run } from '../shell/wait';

/** clear: empty the screen. leave: the player typed exit at the terminal itself. */
export type Effect = 'clear' | 'leave';

export interface CommandContext {
  /** argv[0] is the command name as typed. */
  argv: string[];
  sh: Session;
  /** All that is left of piped or redirected input; null when it would come from the keyboard (see `input`). */
  readonly stdin: string | null;
  /** Input line by line, from the keyboard too. */
  input: Input;
  /** True when stdout goes to the terminal (not a pipe or a file): enables columns and colour. */
  isTTY: boolean;
  out(text: string): void;
  err(text: string): void;
  effect(e: Effect): void;
  /** Every command of this machine (sudo looks programs up). */
  registry: ReadonlyMap<string, CommandSpec>;
  /** Runs another command with the same input and output, as `as` (sudo). */
  exec(argv: string[], as: Session): Run;
  /** The shell this command runs in: for commands that are part of the shell itself. */
  cx: Cx;
  /** Its own process; null for shell builtins. */
  proc: Proc | null;
  /** How many scripts, sudos and ssh commands deep this runs (0 at the prompt). */
  depth: number;
  /** Ends the shell (exit), or with `leave` false only gives up the rest of the line. */
  quit(code: number, leave?: boolean): never;
  /** May this command move the prompt into another session? Not in scripts and pipes. */
  login: boolean;
}

export interface CommandSpec {
  name: string;
  /** Shell builtins report errors as "bash: name: …", programs as "name: …". */
  builtin: boolean;
  /** One line for `help` and the codex. */
  summary: string;
  /** Usage line for --help and man. */
  usage: string;
  /** Act in which the command is introduced. */
  act: number;
  /** The exit status; or, for a command that waits for something, a generator that ends with it. */
  run(ctx: CommandContext): number | Run;
}

/** Error-message prefix for a command: "bash: cd: " or "ls: ". */
export function prefix(spec: Pick<CommandSpec, 'name' | 'builtin'>): string {
  return spec.builtin ? `bash: ${spec.name}: ` : `${spec.name}: `;
}
