/**
 * rmdir: the wording of its errors.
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
  ['rmdir ops && ls', 'alpha\nlogs\nnotes.txt\n', '', 0],
  ['rmdir logs', '', "rmdir: failed to remove 'logs': Directory not empty\n", 1],
  ['rmdir nope', '', "rmdir: failed to remove 'nope': No such file or directory\n", 1],
  ['rmdir notes.txt', '', "rmdir: failed to remove 'notes.txt': Not a directory\n", 1],
  ['rmdir ops logs; ls', 'alpha\nlogs\nnotes.txt\n', "rmdir: failed to remove 'logs': Directory not empty\n", 0],
  ['rmdir ""', '', "rmdir: failed to remove '': No such file or directory\n", 1],
  ['rmdir .', '', "rmdir: failed to remove '.': Invalid argument\n", 1],
  ['rmdir ops/..', '', "rmdir: failed to remove 'ops/..': Directory not empty\n", 1],
  ['rmdir -v ops', "rmdir: removing directory, 'ops'\n", '', 0],
  ['rmdir', '', "rmdir: missing operand\nTry 'rmdir --help' for more information.\n", 1],
  ['mkdir logs', '', 'mkdir: cannot create directory ‘logs’: File exists\n', 1],
];

describe('rmdir', () => {
  for (const [cmd, stdout, stderr, exit] of CASES) {
    it(cmd, () => {
      const r = build().execute(cmd, { tty: false });
      const text = (stream: 'out' | 'err') => r.events.filter((e) => e.stream === stream).map((e) => e.text).join('');
      expect({ stdout: text('out'), stderr: text('err'), exit: r.exit }).toEqual({ stdout, stderr, exit });
    });
  }
});
