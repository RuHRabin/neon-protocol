/**
 * Paths that go through a file, through a folder that isn't there, or are empty.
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
  ['ls notes.txt/', '', "ls: cannot access 'notes.txt/': Not a directory\n", 2],
  ['ls logs/', 'cascade.log\n', '', 0],
  ['ls logs/../ops/../notes.txt', 'logs/../ops/../notes.txt\n', '', 0],
  ['ls nope/../logs', '', "ls: cannot access 'nope/../logs': No such file or directory\n", 2],
  ['ls notes.txt/..', '', "ls: cannot access 'notes.txt/..': Not a directory\n", 2],
  ['ls notes.txt/.', '', "ls: cannot access 'notes.txt/.': Not a directory\n", 2],
  ['cat notes.txt/', '', 'cat: notes.txt/: Not a directory\n', 1],
  ['cat ./notes.txt', 'one\n', '', 0],
  ['cat logs/../notes.txt', 'one\n', '', 0],
  ['cat nope/../notes.txt', '', 'cat: nope/../notes.txt: No such file or directory\n', 1],
  ['cat logs/./cascade.log', 'x\n', '', 0],
  ['cd nope/..', '', 'bash: cd: nope/..: No such file or directory\n', 1],
  ['cd notes.txt/..', '', 'bash: cd: notes.txt/..: Not a directory\n', 1],
  ['cd logs/.. && pwd', '/home/op\n', '', 0],
  ['cd logs/ && pwd', '/home/op/logs\n', '', 0],
  ['touch new/', '', "touch: setting times of 'new/': No such file or directory\n", 1],
  ['touch new/; ls', 'alpha\nlogs\nnotes.txt\nops\n', "touch: setting times of 'new/': No such file or directory\n", 0],
  ['touch alpha/', '', "touch: setting times of 'alpha/': Not a directory\n", 1],
  ['touch logs/ && echo ok', 'ok\n', '', 0],
  ['touch ""', '', "touch: cannot touch '': No such file or directory\n", 1],
  ['touch nope/../x', '', "touch: cannot touch 'nope/../x': No such file or directory\n", 1],
  ['mkdir a/ && ls', 'a\nalpha\nlogs\nnotes.txt\nops\n', '', 0],
  ['mkdir ""', '', 'mkdir: cannot create directory ‘’: No such file or directory\n', 1],
  ['mkdir -p ""', '', 'mkdir: cannot create directory ‘’: No such file or directory\n', 1],
  ['mkdir nope/../x', '', 'mkdir: cannot create directory ‘nope/../x’: No such file or directory\n', 1],
  ['mkdir notes.txt/', '', 'mkdir: cannot create directory ‘notes.txt/’: File exists\n', 1],
  ['cp notes.txt new/', '', "cp: cannot create regular file 'new/': Not a directory\n", 1],
  ['cp notes.txt new/; ls', 'alpha\nlogs\nnotes.txt\nops\n', "cp: cannot create regular file 'new/': Not a directory\n", 0],
  ['cp notes.txt alpha/; cat alpha', 'two\n', "cp: cannot stat 'alpha/': Not a directory\n", 0],
  ['cp notes.txt/ x', '', "cp: cannot stat 'notes.txt/': Not a directory\n", 1],
  ['cp notes.txt ops/ && ls ops', 'notes.txt\n', '', 0],
  ['cp -r logs new/ && ls new', 'cascade.log\n', '', 0],
  ['cp "" x', '', "cp: cannot stat '': No such file or directory\n", 1],
  ['cp notes.txt ""', '', "cp: cannot create regular file '': No such file or directory\n", 1],
  ['cp nope/../notes.txt x', '', "cp: cannot stat 'nope/../notes.txt': No such file or directory\n", 1],
  ['mv notes.txt new/', '', "mv: cannot move 'notes.txt' to 'new/': Not a directory\n", 1],
  ['mv notes.txt new/; ls', 'alpha\nlogs\nnotes.txt\nops\n', "mv: cannot move 'notes.txt' to 'new/': Not a directory\n", 0],
  ['mv notes.txt alpha/', '', "mv: cannot stat 'alpha/': Not a directory\n", 1],
  ['mv notes.txt/ x', '', "mv: cannot stat 'notes.txt/': Not a directory\n", 1],
  ['mv logs new/ && ls', 'alpha\nnew\nnotes.txt\nops\n', '', 0],
  ['mv "" x', '', "mv: cannot stat '': No such file or directory\n", 1],
  ['rm notes.txt/; ls', 'alpha\nlogs\nnotes.txt\nops\n', "rm: cannot remove 'notes.txt/': Not a directory\n", 0],
  ['rm -r notes.txt/', '', "rm: cannot remove 'notes.txt/': Not a directory\n", 1],
  ['rm -f notes.txt/; echo $?; ls', '0\nalpha\nlogs\nnotes.txt\nops\n', '', 0],
  ['rm nope/../notes.txt', '', "rm: cannot remove 'nope/../notes.txt': No such file or directory\n", 1],
  ['rm logs/../notes.txt && ls', 'alpha\nlogs\nops\n', '', 0],
  ['grep one notes.txt/', '', 'grep: notes.txt/: Not a directory\n', 2],
  ['grep one logs/../notes.txt', 'one\n', '', 0],
  ['echo hi > new/', '', 'bash: new/: Is a directory\n', 1],
  ['echo hi > alpha/', '', 'bash: alpha/: Is a directory\n', 1],
  ['echo hi > nope/../x', '', 'bash: nope/../x: No such file or directory\n', 1],
  ['echo hi > logs/../x; cat x', 'hi\n', '', 0],
  ['cat < notes.txt/', '', 'bash: notes.txt/: Not a directory\n', 1],
  ['chmod 600 notes.txt/', '', "chmod: cannot access 'notes.txt/': Not a directory\n", 1],
  ['chmod 600 nope/../notes.txt', '', "chmod: cannot access 'nope/../notes.txt': No such file or directory\n", 1],
];

describe('paths', () => {
  for (const [cmd, stdout, stderr, exit] of CASES) {
    it(cmd, () => {
      const r = build().execute(cmd, { tty: false });
      const text = (stream: 'out' | 'err') => r.events.filter((e) => e.stream === stream).map((e) => e.text).join('');
      expect({ stdout: text('out'), stderr: text('err'), exit: r.exit }).toEqual({ stdout, stderr, exit });
    });
  }
});
