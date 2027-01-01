/**
 * NeonOS behaviour the real-Linux fixtures can't cover: non-root permissions, history,
 * help/man, completion, terminal colour, safety and the path helpers.
 */
import { describe, expect, it } from 'vitest';
import { Machine, Session, Shell, UserDb, fixedClock, REGISTRY } from '../../src/sim/index';
import { basename, dirname, resolve, tildify } from '../../src/sim/path';
import { lex } from '../../src/sim/shell/lexer';
import { parse } from '../../src/sim/shell/parser';
import { columns, humanSize, lsDate, modeString } from '../../src/sim/commands/format';
import { SimError } from '../../src/sim/errors';

const T0 = Date.UTC(2089, 10, 3, 2, 14);

function world() {
  const clock = fixedClock(T0);
  const users = new UserDb(
    [
      { uid: 1000, name: 'operator', gid: 1000, home: '/home/operator', shell: '/bin/bash' },
      { uid: 1001, name: 'kestrel', gid: 1001, home: '/home/kestrel', shell: '/bin/bash' },
    ],
    [
      { gid: 1000, name: 'operator', members: [] },
      { gid: 1001, name: 'kestrel', members: [] },
    ],
  );
  const m = new Machine('null-ops', users, clock);
  m.vfs.mkdir('/home');
  m.vfs.mkdir('/home/operator');
  m.vfs.setAttrs('/home/operator', { uid: 1000, gid: 1000 });
  m.vfs.mkdir('/home/kestrel');
  m.vfs.setAttrs('/home/kestrel', { uid: 1001, gid: 1001, mode: 0o700 });
  m.vfs.writeFile('/home/kestrel/secret.txt', 'hatch code\n');
  m.vfs.setAttrs('/home/kestrel/secret.txt', { uid: 1001, gid: 1001, mode: 0o600 });
  m.vfs.mkdir('/etc');
  m.vfs.writeFile('/etc/motd', 'welcome\n');
  m.vfs.mkdir('/srv');
  m.vfs.setAttrs('/srv', { mode: 0o755 });
  return { m, clock, shell: new Shell(new Session(m, 1000)) };
}

const run = (shell: Shell, line: string, tty = false) => {
  const r = shell.execute(line, { tty });
  return {
    out: r.events.filter((e) => e.stream === 'out').map((e) => e.text).join(''),
    err: r.events.filter((e) => e.stream === 'err').map((e) => e.text).join(''),
    exit: r.exit,
    effects: r.effects,
  };
};

describe('paths', () => {
  it('resolves relative paths, . and .., and stops at /', () => {
    expect(resolve('/home/op', 'logs/../notes')).toBe('/home/op/notes');
    expect(resolve('/home/op', '../../../..')).toBe('/');
    expect(resolve('/a', '/b//c/./')).toBe('/b/c');
    expect(basename('/a/b/')).toBe('b');
    expect(dirname('/a/b')).toBe('/a');
    expect(dirname('b')).toBe('.');
    expect(tildify('/home/op/logs', '/home/op')).toBe('~/logs');
    expect(tildify('/home/opx', '/home/op')).toBe('/home/opx');
  });
});

describe('session and prompt', () => {
  it('starts in the home directory with a bash-style prompt', () => {
    const { shell } = world();
    expect(shell.session.cwd).toBe('/home/operator');
    expect(shell.session.prompt()).toEqual({ user: 'operator', host: 'null-ops', path: '~', symbol: '$' });
    run(shell, 'cd /etc');
    expect(shell.session.prompt().path).toBe('/etc');
  });
});

describe('permissions (non-root user)', () => {
  it('cannot enter, list or read another user’s private files', () => {
    const { shell } = world();
    expect(run(shell, 'cd /home/kestrel')).toEqual({ out: '', err: 'bash: cd: /home/kestrel: Permission denied\n', exit: 1, effects: [] });
    expect(run(shell, 'ls /home/kestrel').err).toBe("ls: cannot open directory '/home/kestrel': Permission denied\n");
    expect(run(shell, 'cat /home/kestrel/secret.txt').err).toBe('cat: /home/kestrel/secret.txt: Permission denied\n');
  });
  it('cannot create files in a directory it does not own', () => {
    const { shell } = world();
    expect(run(shell, 'mkdir /srv/x').err).toBe('mkdir: cannot create directory ‘/srv/x’: Permission denied\n');
    expect(run(shell, 'touch /etc/new').err).toBe("touch: cannot touch '/etc/new': Permission denied\n");
    expect(run(shell, 'echo hi > /etc/motd').err).toBe('bash: /etc/motd: Permission denied\n');
  });
  it('new files belong to the user and respect umask 022', () => {
    const { m, shell } = world();
    run(shell, 'mkdir d && touch f');
    expect(m.vfs.stat('/home/operator/d')).toMatchObject({ uid: 1000, gid: 1000, mode: 0o755 });
    expect(m.vfs.stat('/home/operator/f')).toMatchObject({ uid: 1000, mode: 0o644 });
    expect(run(shell, 'ls -l').out).toContain('drwxr-xr-x 2 operator operator 4096 Nov  3 02:14 d');
  });
});

describe('builtins and game commands', () => {
  it('history numbers entries like bash, and -c clears', () => {
    const { shell } = world();
    run(shell, 'pwd');
    run(shell, 'ls');
    expect(run(shell, 'history').out).toBe('    1  pwd\n    2  ls\n    3  history\n');
    expect(run(shell, 'history 1').out).toBe('    4  history 1\n');
    run(shell, 'history -c');
    expect(shell.session.history).toEqual([]);
    expect(run(shell, 'history x').err).toBe('bash: history: x: numeric argument required\n');
  });
  it('clear asks the terminal to clear', () => {
    const { shell } = world();
    expect(run(shell, 'clear').effects).toEqual(['clear']);
  });
  it('help lists every command with a summary', () => {
    const { shell } = world();
    const out = run(shell, 'help').out;
    for (const name of REGISTRY.keys()) expect(out).toContain(name);
    expect(run(shell, 'help nope').exit).toBe(1);
  });
  it('man has a page for every command, with the options the command really accepts', () => {
    const { shell } = world();
    for (const name of REGISTRY.keys()) {
      const r = run(shell, `man ${name}`);
      expect(r.exit, name).toBe(0);
      expect(r.out).toMatch(/NAME\n[\s\S]*SYNOPSIS\n[\s\S]*DESCRIPTION\n/);
    }
    expect(run(shell, 'man frob')).toMatchObject({ err: 'No manual entry for frob\n', exit: 16 });
    expect(run(shell, 'man').exit).toBe(1);
  });
  it('--help works for programs', () => {
    const { shell } = world();
    for (const c of ['ls', 'cat', 'mkdir', 'touch']) {
      expect(run(shell, `${c} --help`)).toMatchObject({ exit: 0 });
      expect(run(shell, `${c} --help`).out).toMatch(/^Usage: /);
    }
  });
  it('cat with no file and no pipe repeats what is typed, until Ctrl+D', () => {
    const { shell } = world();
    expect(shell.execute('cat').waiting).toEqual({ kind: 'line' });
    expect(shell.answer('hello').events).toEqual([{ stream: 'out', text: 'hello\n' }]);
    expect(shell.busy).toBe(true);
    expect(shell.answer(null)).toMatchObject({ exit: 0, events: [] });
    expect(shell.busy).toBe(false);
  });
  it('a variable set on its own line persists; a prefix assignment does not', () => {
    const { shell } = world();
    run(shell, 'SECTOR=9');
    expect(run(shell, 'echo $SECTOR').out).toBe('9\n');
    run(shell, 'ZONE=hub pwd');
    expect(run(shell, 'echo "[$ZONE]"').out).toBe('[]\n');
  });
});

describe('terminal output', () => {
  it('colours directories in a terminal, never in a pipe', () => {
    const { shell } = world();
    run(shell, 'mkdir ops && touch notes.txt');
    expect(run(shell, 'ls', true).out).toBe('notes.txt  \x1b[01;34mops\x1b[0m\n');
    expect(run(shell, 'ls', false).out).toBe('notes.txt\nops\n');
  });
  it('column layout fits the terminal width', () => {
    const names = Array.from({ length: 12 }, (_, i) => `file-${String(i).padStart(2, '0')}`);
    for (const line of columns(names, 40).trimEnd().split('\n')) expect(line.length).toBeLessThan(40);
    expect(columns(['a'], 80)).toBe('a\n');
  });
  it('formats modes, dates and human sizes like GNU', () => {
    expect(modeString({ type: 'dir', mode: 0o755 })).toBe('drwxr-xr-x');
    expect(modeString({ type: 'file', mode: 0o640 })).toBe('-rw-r-----');
    expect(lsDate(T0, T0)).toBe('Nov  3 02:14');
    expect(lsDate(T0 - 400 * 86400_000, T0)).toBe('Sep 29  2088');
    expect([0, 1023, 1024, 4096, 15564, 1_500_000, 12 * 1024 * 1024].map(humanSize)).toEqual(['0', '1023', '1.0K', '4.0K', '16K', '1.5M', '12M']);
  });
});

describe('completion', () => {
  it('completes commands, paths and directories for cd', () => {
    const { shell } = world();
    run(shell, 'mkdir logs && mkdir local && touch notes.txt');
    expect(shell.complete('pw', 2)).toMatchObject({ text: 'pwd ', ambiguous: false });
    expect(shell.complete('cat no', 6)).toMatchObject({ text: 'notes.txt ', ambiguous: false });
    expect(shell.complete('cd lo', 5)).toMatchObject({ text: 'lo', ambiguous: true, candidates: ['local/', 'logs/'] });
    expect(shell.complete('cd n', 4)).toMatchObject({ candidates: [] }); // notes.txt is not a directory
    expect(shell.complete('ls /et', 6)).toMatchObject({ text: '/etc/' });
    expect(shell.complete('cat ~/no', 8)).toMatchObject({ text: '~/notes.txt ' });
  });
});

describe('shell grammar', () => {
  it('lexes quotes, escapes and operators', () => {
    expect(lex(`echo "a b" 'c' d\\ e|wc>o 2>&1`).map((t) => (t.kind === 'op' ? t.op : t.kind === 'word' ? t.parts.map((p) => p.text).join('') : ''))).toEqual([
      'echo', 'a b', 'c', 'd e', '|', 'wc', '>', 'o', '2>&1',
    ]);
  });
  it('parses lists, and/or chains and pipelines', () => {
    const s = parse('a | b && c || d; e');
    expect(s).toHaveLength(2);
    expect(s[0]!.first.commands).toHaveLength(2);
    expect(s[0]!.rest.map((r) => r.op)).toEqual(['&&', '||']);
  });
  it('keeps a command that ends with & apart, with its text for the list of jobs', () => {
    const [job, next] = parse('sleep 5 | cat & ls');
    expect(job!.background).toBe('sleep 5 | cat');
    expect(next!.background).toBeUndefined();
  });
});

describe('safety', () => {
  it('an exception inside a command becomes an error message, not a crash', () => {
    const { m, shell } = world();
    const original = m.vfs.readdir.bind(m.vfs);
    m.vfs.readdir = () => {
      throw new Error('boom');
    };
    const r = run(shell, 'ls');
    expect(r.exit).toBe(1);
    expect(r.err).toContain('internal error in NeonOS (boom)');
    m.vfs.readdir = original;
  });
  it('filesystem errors carry Linux codes and messages', () => {
    const e = new SimError('ENOENT', '/x');
    expect([e.code, e.message]).toEqual(['ENOENT', 'No such file or directory']);
  });
});
