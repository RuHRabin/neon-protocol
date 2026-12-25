/**
 * echo -e: backslash escapes.
 * Expected output recorded from real bash 5.2.21 (C.UTF-8).
 */
import { describe, expect, it } from 'vitest';
import { Machine, Session, Shell, UserDb, fixedClock } from '../../src/sim/index';

/** What was typed, then stdout. */
const CASES: [string, string][] = [
  [String.raw`echo -e 'a\nb\\c'`, 'a\nb\\c\n'],
  [String.raw`echo -e 'C:\\code'`, 'C:\\code\n'],
  [String.raw`echo -e 'x\cy'`, 'x'],
  [String.raw`echo -e 'x\\\cy'`, 'x\\'],
  [String.raw`echo -e '\\c \c end'`, '\\c '],
  [String.raw`echo -e 'one\ntwo\tthree'`, 'one\ntwo\tthree\n'],
];

describe('echo -e', () => {
  for (const [cmd, stdout] of CASES) {
    it(cmd, () => {
      const shell = new Shell(new Session(new Machine('test', new UserDb(), fixedClock(0)), 0));
      const r = shell.execute(cmd, { tty: false });
      expect(r.events.map((e) => e.text).join('')).toBe(stdout);
    });
  }
});
