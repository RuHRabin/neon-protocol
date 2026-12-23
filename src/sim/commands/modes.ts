/**
 * Permission modes as chmod and find -perm read them: octal ("755", "1777") and symbolic
 * ("u+x", "go-rwx", "a=rX", "g=u,o="). Follows gnulib's modechange.c, including its small print:
 * without u, g, o or a the umask applies; on folders, setuid and setgid stay unless named.
 */
interface Change {
  op: '+' | '-' | '=';
  /** Bits u, g, o or a reach; 0 when none was given. */
  affected: number;
  value: number;
  mentioned: number;
  /** "g=u": take the bits the file has there now. X: x only for folders or if someone has x. */
  copy?: boolean;
  xIfAny?: boolean;
}

export type Mode = readonly Change[];

const WHO: Record<string, number> = { u: 0o4700, g: 0o2070, o: 0o1007, a: 0o7777 };
const PERM: Record<string, number> = { r: 0o444, w: 0o222, x: 0o111, s: 0o6000, t: 0o1000 };

/** Null: not a mode. */
export function parseMode(text: string): Mode | null {
  if (/^[0-7]+$/.test(text)) {
    const value = parseInt(text, 8);
    if (value > 0o7777) return null;
    // "755" leaves a folder's setgid bit alone; "00755" says all of it
    return [{ op: '=', affected: 0o7777, value, mentioned: text.length < 5 ? (value & 0o6000) | 0o1777 : 0o7777 }];
  }
  const out: Change[] = [];
  for (const clause of text.split(',')) {
    const m = /^([ugoa]*)((?:[-+=](?:[ugo]|[rwxXst]*))+)$/.exec(clause);
    if (!m) return null;
    let affected = 0;
    for (const c of m[1]!) affected |= WHO[c]!;
    for (const [, op, perms] of m[2]!.matchAll(/([-+=])([ugo]|[rwxXst]*)/g)) {
      const copy = /^[ugo]$/.test(perms!);
      let value = 0;
      if (copy) value = WHO[perms!]! & 0o777;
      else for (const c of perms!) value |= PERM[c] ?? 0;
      out.push({ op: op as Change['op'], affected, value, mentioned: affected ? affected & value : value, copy, xIfAny: perms!.includes('X') });
    }
  }
  return out;
}

/** The mode after applying `changes` to `old`. */
export function applyMode(changes: Mode, old: number, isDir: boolean, umask: number): number {
  let mode = old;
  for (const c of changes) {
    let value = c.value;
    if (c.copy) {
      value &= mode;
      value |= (value & 0o444 ? 0o444 : 0) | (value & 0o222 ? 0o222 : 0) | (value & 0o111 ? 0o111 : 0);
    }
    if (c.xIfAny && (isDir || mode & 0o111)) value |= 0o111;
    const omit = (isDir ? 0o6000 : 0) & ~c.mentioned;
    value &= (c.affected || ~umask) & ~omit;
    if (c.op === '+') mode |= value;
    else if (c.op === '-') mode &= ~value;
    else mode = (mode & ((c.affected ? ~c.affected : 0) | omit)) | value;
    mode &= 0o7777;
  }
  return mode;
}
