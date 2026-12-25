/**
 * The other ways to write a redirection: 1> &> >| >&2 |&.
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
  ['echo a 1>o.txt; cat o.txt', 'a\n', '', 0],
  ['echo a 1>>notes.txt; cat notes.txt', 'one\na\n', '', 0],
  ['echo a1>o.txt; cat o.txt', 'a1\n', '', 0],
  ['echo 1 >o.txt; cat o.txt', '1\n', '', 0],
  ['echo 2 1>o.txt; cat o.txt', '2\n', '', 0],
  ['cat notes.txt nope &> o.txt; cat o.txt', 'one\ncat: nope: No such file or directory\n', '', 0],
  ['cat nope &>> notes.txt; cat notes.txt', 'one\ncat: nope: No such file or directory\n', '', 0],
  ['cat notes.txt nope &>/dev/null; echo $?', '1\n', '', 0],
  ['cat notes.txt >| alpha; cat alpha', 'one\n', '', 0],
  ['echo oops >&2', '', 'oops\n', 0],
  ['echo oops 1>&2', '', 'oops\n', 0],
  ['echo oops >&2 2>/dev/null', '', 'oops\n', 0],
  ['echo oops 2>e.txt >&2; cat e.txt', 'oops\n', '', 0],
  ['cat nope |& cat -n', '     1\tcat: nope: No such file or directory\n', '', 0],
  ['cat notes.txt nope | cat -n', '     1\tone\n', 'cat: nope: No such file or directory\n', 0],
  ['cat nope 2>&1 | cat -n', '     1\tcat: nope: No such file or directory\n', '', 0],
  ['cat nope |& cat |& cat -n', '     1\tcat: nope: No such file or directory\n', '', 0],
  ['echo a &>', '', "bash: syntax error near unexpected token `newline'\n", 2],
  ['echo a |&', '', 'bash: syntax error: unexpected end of file\n', 2],
  ['echo a&&echo b', 'a\nb\n', '', 0],
];

describe('redirections in all their spellings', () => {
  for (const [cmd, stdout, stderr, exit] of CASES) {
    it(cmd, () => {
      const r = build().execute(cmd, { tty: false });
      const text = (stream: 'out' | 'err') => r.events.filter((e) => e.stream === stream).map((e) => e.text).join('');
      expect({ stdout: text('out'), stderr: text('err'), exit: r.exit }).toEqual({ stdout, stderr, exit });
    });
  }
});
