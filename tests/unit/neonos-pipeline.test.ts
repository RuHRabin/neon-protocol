/**
 * Pipes: what a part of one does to its shell stays there.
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
  ['cd logs | cat; pwd', '/home/op\n', '', 0],
  ['pwd | cd logs; pwd', '/home/op\n', '', 0],
  ['cd logs | pwd', '/home/op\n', '', 0],
  ['X=1 | cat; echo "[$X]"', '[]\n', '', 0],
  ['echo a | X=2; echo "[$X]"', '[]\n', '', 0],
  ['X=3; echo $X | cat', '3\n', '', 0],
  ['cd logs; echo a | cat; pwd', 'a\n/home/op/logs\n', '', 0],
  ['ls nope | cat; echo $?', '0\n', "ls: cannot access 'nope': No such file or directory\n", 0],
  ['cat notes.txt | cd nope; echo $?', '1\n', 'bash: cd: nope: No such file or directory\n', 0],
  ['exit 3 | cat; echo $?', '0\n', '', 0],
];

describe('each part of a pipe is its own shell', () => {
  for (const [cmd, stdout, stderr, exit] of CASES) {
    it(cmd, () => {
      const r = build().execute(cmd, { tty: false });
      const text = (stream: 'out' | 'err') => r.events.filter((e) => e.stream === stream).map((e) => e.text).join('');
      expect({ stdout: text('out'), stderr: text('err'), exit: r.exit }).toEqual({ stdout, stderr, exit });
    });
  }
});
