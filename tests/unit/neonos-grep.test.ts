/**
 * grep: exit status of -L, -l with -c, and mistakes in patterns.
 * Expected output recorded from real bash 5.2.21, GNU coreutils 9.4 and GNU grep 3.11 (C.UTF-8).
 */
import { describe, expect, it } from 'vitest';
import { Machine, Session, Shell, UserDb, fixedClock } from '../../src/sim/index';

const SETUP = 'mkdir -p logs ops; echo one > notes.txt; echo two > alpha; echo x > logs/cascade.log';

function build(): Shell {
  const m = new Machine('test', new UserDb(), fixedClock(0));
  m.vfs.mkdir('/home');
  m.vfs.mkdir('/home/op');
  const sh = new Session(m, 0);
  sh.env.set('HOME', '/home/op');
  sh.cwd = '/home/op';
  sh.env.set('PWD', '/home/op');
  sh.env.delete('OLDPWD');
  const shell = new Shell(sh);
  shell.execute(SETUP);
  return shell;
}

/** What was typed, then stdout, stderr and the exit status. */
const CASES: [string, string, string, number][] = [
  ['grep -L o notes.txt alpha; echo $?', '0\n', '', 0],
  ['grep -L zzz notes.txt alpha; echo $?', 'notes.txt\nalpha\n1\n', '', 0],
  ['grep -L n notes.txt alpha; echo $?', 'alpha\n0\n', '', 0],
  ['grep -lc o notes.txt alpha', 'notes.txt\nalpha\n', '', 0],
  ['grep -Lc n notes.txt alpha', 'alpha\n', '', 0],
  ['grep -c o notes.txt alpha', 'notes.txt:1\nalpha:1\n', '', 0],
  ["grep '[:digit:]' notes.txt", '', 'grep: character class syntax is [[:space:]], not [:space:]\n', 2],
  ["grep '[:alpha:]*x' notes.txt", '', 'grep: character class syntax is [[:space:]], not [:space:]\n', 2],
  ["grep '[[:alpha:]]' notes.txt", 'one\n', '', 0],
  ["grep '[z-a]' notes.txt", '', 'grep: Invalid range end\n', 2],
  ["grep -E '[9-0]+' notes.txt", '', 'grep: Invalid range end\n', 2],
  ["grep '[a-z]' notes.txt", 'one\n', '', 0],
  ["grep '[n-]' notes.txt", 'one\n', '', 0],
  ["grep '[]-a]' notes.txt", '', '', 1],
  ["grep '[a-a]' notes.txt", '', '', 1],
  ["grep '[^z-a]' notes.txt", '', 'grep: Invalid range end\n', 2],
  ["grep -E 'n{2,1}' notes.txt", '', 'grep: Invalid content of \\{\\}\n', 2],
  ["grep 'n\\{2,1\\}' notes.txt", '', 'grep: Invalid content of \\{\\}\n', 2],
  ["grep -E 'n{1,2}' notes.txt", 'one\n', '', 0],
  ["grep '[:x]' notes.txt; echo $?", '1\n', '', 0],
];

describe('grep', () => {
  for (const [cmd, stdout, stderr, exit] of CASES) {
    it(cmd, () => {
      const r = build().execute(cmd, { tty: false });
      const text = (stream: 'out' | 'err') => r.events.filter((e) => e.stream === stream).map((e) => e.text).join('');
      expect({ stdout: text('out'), stderr: text('err'), exit: r.exit }).toEqual({ stdout, stderr, exit });
    });
  }
});
