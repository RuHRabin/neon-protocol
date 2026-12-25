/**
 * Brace expansion: {a,b} and {1..3}.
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
  ['echo {a,b,c}', 'a b c\n', '', 0],
  ['echo pre{a,b}post', 'preapost prebpost\n', '', 0],
  ['mkdir -p site/{css,js} && ls site', 'css\njs\n', '', 0],
  ['touch log{1..3}.txt && ls', 'alpha\nlog1.txt\nlog2.txt\nlog3.txt\nlogs\nnotes.txt\nops\n', '', 0],
  ['ls {logs,nope}', 'logs:\ncascade.log\n', "ls: cannot access 'nope': No such file or directory\n", 2],
  ['echo {a,b}{1,2}', 'a1 a2 b1 b2\n', '', 0],
  ['echo {a,{b,c}d}e', 'ae bde cde\n', '', 0],
  ['echo {1..5}', '1 2 3 4 5\n', '', 0],
  ['echo {5..1}', '5 4 3 2 1\n', '', 0],
  ['echo {01..10..3}', '01 04 07 10\n', '', 0],
  ['echo {-2..2}', '-2 -1 0 1 2\n', '', 0],
  ['echo {a..e..2}', 'a c e\n', '', 0],
  ['echo {a}', '{a}\n', '', 0],
  ['echo {}', '{}\n', '', 0],
  ['echo {a,b', '{a,b\n', '', 0],
  ['echo a,b}', 'a,b}\n', '', 0],
  ['echo {a,}x', 'ax x\n', '', 0],
  ['echo {,.bak}', '.bak\n', '', 0],
  ['cp notes.txt{,.bak} && ls', 'alpha\nlogs\nnotes.txt\nnotes.txt.bak\nops\n', '', 0],
  ['echo \'{a,b}\' "{a,b}" \\{a,b}', '{a,b} {a,b} {a,b}\n', '', 0],
  ["echo {'a b',c}", 'a b c\n', '', 0],
  ['echo {"$HOME",x}', '/home/op x\n', '', 0],
  ['echo ${HOME}{1,2}', '/home/op1 /home/op2\n', '', 0],
  ['echo {*.txt,logs/*}', 'notes.txt logs/cascade.log\n', '', 0],
  ['echo {1..a}', '{1..a}\n', '', 0],
  ['echo {1.5..3}', '{1.5..3}\n', '', 0],
  ['X={a,b}; echo $X', '{a,b}\n', '', 0],
  ['echo "x"{1,2}"y"', 'x1y x2y\n', '', 0],
];

describe('brace expansion', () => {
  for (const [cmd, stdout, stderr, exit] of CASES) {
    it(cmd, () => {
      const r = build().execute(cmd, { tty: false });
      const text = (stream: 'out' | 'err') => r.events.filter((e) => e.stream === stream).map((e) => e.text).join('');
      expect({ stdout: text('out'), stderr: text('err'), exit: r.exit }).toEqual({ stdout, stderr, exit });
    });
  }
});
