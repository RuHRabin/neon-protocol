/**
 * GNU-style option parsing: combined short flags (-la), long options (--all),
 * options after operands (ls dir -l), "--" to stop, and GNU's exact error messages.
 */

export interface OptSpec {
  /** Short flags without arguments, e.g. "aAl1hRd". */
  flags: string;
  /** Long name → short flag it stands for. */
  long?: Record<string, string>;
  /** Exit status for usage errors (ls: 2, most others: 1). */
  usageExit?: number;
  /** Builtins (cd, echo) don't take --help and report differently. */
  builtin?: boolean;
  /** Short options that take a value ("-e PATTERN", "-ePATTERN"); long names mapped to them take "--name=V" or "--name V". */
  args?: string;
  /** A line printed before "Try '… --help'" in usage errors (grep prints its Usage line there). */
  usageHint?: string;
}

export type OptResult =
  | { ok: true; flags: Set<string>; operands: string[]; help: boolean; values: Map<string, string[]> }
  | { ok: false; message: string; exit: number };

export function getopt(name: string, args: string[], spec: OptSpec): OptResult {
  const flags = new Set<string>();
  const operands: string[] = [];
  const usageExit = spec.usageExit ?? 1;
  const tryHelp = `${spec.usageHint ?? ''}Try '${name} --help' for more information.\n`;
  const takes = spec.args ?? '';
  const values = new Map<string, string[]>();
  const put = (c: string, v: string) => values.set(c, [...(values.get(c) ?? []), v]);
  let help = false;
  let done = false;

  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (done || a === '-' || !a.startsWith('-')) {
      operands.push(a);
      continue;
    }
    if (a === '--') {
      done = true;
      continue;
    }
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      const long = eq > 0 ? a.slice(2, eq) : a.slice(2);
      const shown = eq > 0 ? a.slice(0, eq) : a;
      if (long === 'help' && !spec.builtin) {
        help = true;
        continue;
      }
      // GNU accepts unambiguous prefixes of long options (--al for --all)
      const names = Object.keys(spec.long ?? {});
      const exact = names.find((n) => n === long);
      const matches = exact ? [exact] : names.filter((n) => n.startsWith(long));
      if (matches.length === 1) {
        const c = spec.long![matches[0]!]!;
        if (takes.includes(c)) {
          const v = eq > 0 ? a.slice(eq + 1) : args[++i];
          if (v === undefined) return { ok: false, message: `${name}: option '--${matches[0]}' requires an argument\n${tryHelp}`, exit: usageExit };
          put(c, v);
        } else if (eq > 0) {
          return { ok: false, message: `${name}: option '--${matches[0]}' doesn't allow an argument\n${tryHelp}`, exit: usageExit };
        }
        flags.add(c);
        continue;
      }
      const why =
        matches.length > 1
          ? `option '${shown}' is ambiguous; possibilities: ${matches.map((m) => `'--${m}'`).join(' ')}`
          : `unrecognized option '${shown}'`;
      return { ok: false, message: `${name}: ${why}\n${tryHelp}`, exit: usageExit };
    }
    for (let j = 1; j < a.length; j++) {
      const c = a[j]!;
      if (takes.includes(c)) {
        // the rest of this word is the value ("-m1"), or else the next word ("-m 1")
        const v = j + 1 < a.length ? a.slice(j + 1) : args[++i];
        if (v === undefined) return { ok: false, message: `${name}: option requires an argument -- '${c}'\n${tryHelp}`, exit: usageExit };
        put(c, v);
        flags.add(c);
        break;
      }
      if (!spec.flags.includes(c)) {
        const message = spec.builtin
          ? `bash: ${name}: -${c}: invalid option\n`
          : `${name}: invalid option -- '${c}'\n${tryHelp}`;
        return { ok: false, message, exit: spec.builtin ? 2 : usageExit };
      }
      flags.add(c);
    }
  }
  return { ok: true, flags, operands, help, values };
}
