/**
 * The interface every NeonOS command implements.
 */
import type { Session } from '../machine';

/** clear: empty the screen. leave: the player typed exit at the terminal itself. */
export type Effect = 'clear' | 'leave';

/** An ssh session the prompt moves into. */
export interface Login {
  session: Session;
  /** The other machine's name as typed, for "Connection to … closed." */
  name: string;
  /** Is the way there still open? */
  alive(): boolean;
}

export interface CommandContext {
  /** argv[0] is the command name as typed. */
  argv: string[];
  sh: Session;
  /** Piped or redirected input; null when reading from the terminal (no input in NeonOS). */
  stdin: string | null;
  /** True when stdout goes to the terminal (not a pipe or a file): enables columns and colour. */
  isTTY: boolean;
  out(text: string): void;
  err(text: string): void;
  effect(e: Effect): void;
  /** Every command of this machine (sudo looks programs up). */
  registry: ReadonlyMap<string, CommandSpec>;
  /** Runs another command with the same input and output, as `as` (sudo). Returns its exit status. */
  exec(argv: string[], as: Session): number;
  /** How many scripts, sudos and ssh commands deep this runs (0 at the prompt). */
  depth: number;
  /** Ends the shell (exit), or with `leave` false only gives up the rest of the line. */
  quit(code: number, leave?: boolean): void;
  /** Moves the prompt into another session; null where that can't be done (scripts, pipes). */
  login: ((l: Login) => void) | null;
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
  run(ctx: CommandContext): number;
}

/** Error-message prefix for a command: "bash: cd: " or "ls: ". */
export function prefix(spec: Pick<CommandSpec, 'name' | 'builtin'>): string {
  return spec.builtin ? `bash: ${spec.name}: ` : `${spec.name}: `;
}
