/**
 * M6a: the Data Center's commands (cp mv rm find grep) beyond what the real-tool fixtures cover:
 * NeonOS's deliberate differences, permissions as the non-root operator, colour on the terminal,
 * the patterns, which machines have which commands, and saving after files move.
 */
import { describe, expect, it } from 'vitest';
import { Machine, Session, Shell, UserDb, fixedClock, REGISTRY } from '../../src/sim/index';
import { buildMachine } from '../../src/sim/image';
import { HIDEOUT_START, NULL_OPS } from '../../src/content/hideout/null-ops';
import { fnmatch, posixRegex, PatternError } from '../../src/sim/commands/patterns';
import { hasPage, manPage } from '../../src/sim/commands/manpages';

const T0 = Date.UTC(2089, 10, 5, 2, 14);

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
  const m = new Machine('dc-test', users, clock);
  const v = m.vfs;
  v.mkdir('/home');
  v.mkdir('/home/operator');
  v.setAttrs('/home/operator', { uid: 1000, gid: 1000 });
  for (const [p, c] of [
    ['/home/operator/a.txt', 'alpha\n'],
    ['/home/operator/racks/r01.log', 'rack 01 OFFLINE\nfans 0 rpm\n'],
    ['/home/operator/racks/r02.log', 'rack 02 online\n'],
  ] as const) {
    if (!v.exists('/home/operator/racks')) {
      v.mkdir('/home/operator/racks');
      v.setAttrs('/home/operator/racks', { uid: 1000, gid: 1000 });
    }
    v.writeFile(p, c);
    v.setAttrs(p, { uid: 1000, gid: 1000 });
  }
  // a root-owned area the operator can read but not change, and a private one
  v.mkdir('/srv');
  v.writeFile('/srv/manifest.txt', 'rack list\n');
  v.mkdir('/home/kestrel');
  v.setAttrs('/home/kestrel', { uid: 1001, gid: 1001, mode: 0o700 });
  v.writeFile('/home/kestrel/key.txt', 'hatch\n');
  return { m, clock, shell: new Shell(new Session(m, 1000)) };
}

const run = (shell: Shell, line: string, tty = false) => {
  const r = shell.execute(line, { tty });
  return {
    out: r.events.filter((e) => e.stream === 'out').map((e) => e.text).join(''),
    err: r.events.filter((e) => e.stream === 'err').map((e) => e.text).join(''),
    exit: r.exit,
  };
};

describe('cp', () => {
  it('copies contents, gives the copy a fresh time, leaves the original', () => {
    const { m, clock, shell } = world();
    m.vfs.setAttrs('/home/operator/a.txt', { mtime: T0 - 3_600_000 });
    clock.advance(60_000);
    expect(run(shell, 'cp a.txt b.txt').exit).toBe(0);
    expect(m.vfs.readFile('/home/operator/b.txt')).toBe('alpha\n');
    expect(m.vfs.stat('/home/operator/b.txt').mtime).toBe(T0 + 60_000);
    expect(m.vfs.stat('/home/operator/b.txt').uid).toBe(1000);
    expect(m.vfs.exists('/home/operator/a.txt')).toBe(true);
  });

  it('copies a tree with -r, owned by whoever copied it', () => {
    const { m, shell } = world();
    run(shell, 'cp /srv/manifest.txt racks/');
    expect(m.vfs.stat('/home/operator/racks/manifest.txt').uid).toBe(1000);
    expect(run(shell, 'cp -r racks backup').exit).toBe(0);
    expect(m.vfs.listAll('/home/operator/backup')).toEqual([
      '/home/operator/backup', '/home/operator/backup/manifest.txt', '/home/operator/backup/r01.log', '/home/operator/backup/r02.log',
    ]);
  });

  it('respects permissions: no writing into /srv, no reading a private home', () => {
    const { shell } = world();
    expect(run(shell, 'cp a.txt /srv/')).toEqual({ out: '', err: "cp: cannot create regular file '/srv/a.txt': Permission denied\n", exit: 1 });
    expect(run(shell, 'cp /home/kestrel/key.txt .').err).toBe("cp: cannot stat '/home/kestrel/key.txt': Permission denied\n");
  });

  it('with -i asks, and only a yes overwrites', () => {
    const { m, shell } = world();
    const r = shell.execute('cp -i a.txt racks/r02.log');
    expect(r.waiting).toEqual({ kind: 'line' });
    expect(r.events.map((e) => e.text).join('')).toBe("cp: overwrite 'racks/r02.log'? ");
    expect(shell.answer('no').exit).toBe(1);
    expect(m.vfs.readFile('/home/operator/racks/r02.log')).toBe('rack 02 online\n');
    shell.execute('cp -i a.txt racks/r02.log');
    expect(shell.answer('y').exit).toBe(0);
    expect(m.vfs.readFile('/home/operator/racks/r02.log')).toBe(m.vfs.readFile('/home/operator/a.txt'));
  });
});

describe('mv', () => {
  it('keeps the same file: contents, owner and modification time travel with it', () => {
    const { m, shell } = world();
    const before = m.vfs.stat('/home/operator/a.txt');
    expect(run(shell, 'mv a.txt racks/moved.txt').exit).toBe(0);
    const after = m.vfs.stat('/home/operator/racks/moved.txt');
    expect(after.id).toBe(before.id);
    expect(after.mtime).toBe(before.mtime);
    expect(m.vfs.exists('/home/operator/a.txt')).toBe(false);
  });

  it('follows the folder you stand in when it moves', () => {
    const { shell } = world();
    run(shell, 'cd racks');
    expect(run(shell, 'mv ../racks ../halls').exit).toBe(0);
    expect(run(shell, 'pwd').out).toBe('/home/operator/halls\n');
    expect(run(shell, 'ls').out).toBe('r01.log\nr02.log\n');
  });

  it("can't move things out of a folder the operator can't write", () => {
    const { m, shell } = world();
    expect(run(shell, 'mv /srv/manifest.txt .').err).toBe("mv: cannot move '/srv/manifest.txt' to './manifest.txt': Permission denied\n");
    expect(m.vfs.exists('/srv/manifest.txt')).toBe(true);
  });

  it('with -i asks before it replaces something, and not otherwise', () => {
    const { m, shell } = world();
    m.vfs.writeFile('/home/operator/b.txt', 'b\n');
    expect(shell.execute('mv -i a.txt b.txt').waiting).toEqual({ kind: 'line' });
    expect(shell.answer('n').exit).toBe(1);
    expect(m.vfs.exists('/home/operator/a.txt')).toBe(true);
    expect(run(shell, 'mv -i a.txt c.txt').exit).toBe(0);
  });
});

describe('rm', () => {
  it('removes files and, with -r, whole trees', () => {
    const { m, shell } = world();
    expect(run(shell, 'rm a.txt').exit).toBe(0);
    expect(run(shell, 'rm -r racks').exit).toBe(0);
    expect(m.vfs.listAll('/home/operator')).toEqual(['/home/operator']);
  });

  it('will not remove the folder you stand in, or one above it', () => {
    const { m, shell } = world();
    run(shell, 'cd racks');
    expect(run(shell, 'rm -r ../racks')).toEqual({ out: '', err: "rm: cannot remove '../racks': Device or resource busy\n", exit: 1 });
    expect(run(shell, 'rm -r /home/operator').exit).toBe(1);
    expect(m.vfs.exists('/home/operator/racks/r01.log')).toBe(true);
  });

  it('refuses to work recursively on /', () => {
    const { shell } = world();
    expect(run(shell, 'rm -rf /')).toEqual({
      out: '',
      err: "rm: it is dangerous to operate recursively on '/'\nrm: use --no-preserve-root to override this failsafe\n",
      exit: 1,
    });
  });

  it("stops at permissions: root's files stay, and the folder holding them stays too", () => {
    const { m, shell } = world();
    run(shell, 'cd /');
    const r = run(shell, 'rm -r srv');
    expect(r.err).toBe("rm: cannot remove 'srv/manifest.txt': Permission denied\n");
    expect(r.exit).toBe(1);
    expect(m.vfs.exists('/srv/manifest.txt')).toBe(true);
  });

  it('with -i asks, and Ctrl+D or Ctrl+C keep the file', () => {
    const { m, shell } = world();
    shell.execute('rm -i a.txt');
    expect(shell.answer(null).exit).toBe(0);
    shell.execute('rm -i a.txt');
    expect(shell.interrupt().exit).toBe(130);
    expect(m.vfs.exists('/home/operator/a.txt')).toBe(true);
    shell.execute('rm -i a.txt');
    shell.answer('yes');
    expect(m.vfs.exists('/home/operator/a.txt')).toBe(false);
  });
});

describe('find', () => {
  it('lists in name order, depth first', () => {
    const { shell } = world();
    expect(run(shell, 'find').out).toBe('.\n./a.txt\n./racks\n./racks/r01.log\n./racks/r02.log\n');
  });

  it('reports folders it may not read and carries on', () => {
    const { shell } = world();
    const r = run(shell, 'find /home -name "*.txt"');
    expect(r.out).toBe('/home/operator/a.txt\n');
    expect(r.err).toBe('find: ‘/home/kestrel’: Permission denied\n');
    expect(r.exit).toBe(1);
  });

  it('-delete removes matches, contents before folders', () => {
    const { m, shell } = world();
    expect(run(shell, 'find racks -delete').exit).toBe(0);
    expect(m.vfs.exists('/home/operator/racks')).toBe(false);
  });

  it('-delete never removes the starting "."', () => {
    const { m, shell } = world();
    run(shell, 'cd racks');
    expect(run(shell, 'find . -delete').exit).toBe(0);
    expect(m.vfs.isDir('/home/operator/racks')).toBe(true);
    expect(m.vfs.readdir('/home/operator/racks')).toEqual([]);
  });
});

describe('grep', () => {
  it('colours matches, file names, line numbers and separators on the terminal (GNU colours)', () => {
    const { shell } = world();
    expect(run(shell, 'grep -n rack racks/r01.log racks/r02.log', true).out).toBe(
      '\x1b[35mracks/r01.log\x1b[0m\x1b[36m:\x1b[0m\x1b[32m1\x1b[0m\x1b[36m:\x1b[0m\x1b[01;31mrack\x1b[0m 01 OFFLINE\n' +
        '\x1b[35mracks/r02.log\x1b[0m\x1b[36m:\x1b[0m\x1b[32m1\x1b[0m\x1b[36m:\x1b[0m\x1b[01;31mrack\x1b[0m 02 online\n',
    );
  });

  it('no colour into a pipe or file, or with --color=never', () => {
    const { shell } = world();
    expect(run(shell, 'grep rack racks/r02.log | cat', true).out).toBe('rack 02 online\n');
    expect(run(shell, 'grep --color=never rack racks/r02.log', true).out).toBe('rack 02 online\n');
    expect(run(shell, 'grep --colour=always rack racks/r02.log').out).toBe('\x1b[01;31mrack\x1b[0m 02 online\n');
  });

  it('reads from the keyboard when no file is given', () => {
    const { shell } = world();
    expect(shell.execute('grep rack').waiting).toEqual({ kind: 'line' });
    shell.answer('rack 07');
    shell.answer('nothing');
    const r = shell.answer(null);
    expect(r.exit).toBe(0);
    expect(r.events.map((e) => e.text).join('')).toMatch(/rack.* 07\n$/);
  });

  it('reads files as their owner allows', () => {
    const { shell } = world();
    expect(run(shell, 'grep hatch /home/kestrel/key.txt')).toEqual({ out: '', err: 'grep: /home/kestrel/key.txt: Permission denied\n', exit: 2 });
  });

  it('stamps the access time of what it reads, so missions can tell a file was searched', () => {
    const { m, clock, shell } = world();
    clock.advance(5_000);
    run(shell, 'grep -r OFFLINE racks');
    expect(m.vfs.stat('/home/operator/racks/r02.log').atime).toBe(T0 + 5_000);
  });
});

describe('patterns', () => {
  it("find's wildcards: * matches a leading dot; with -path, * matches /", () => {
    expect(fnmatch('*.log', '.warden.log')).toBe(true);
    expect(fnmatch('r0?', 'r01')).toBe(true);
    expect(fnmatch('[!a-c]*', 'delta')).toBe(true);
    expect(fnmatch('[[:digit:]]*', '9lives')).toBe(true);
    expect(fnmatch('*r02*', 'racks/r02/status.txt')).toBe(false);
    expect(fnmatch('*r02*', 'racks/r02/status.txt', { slash: true })).toBe(true);
    expect(fnmatch('*.LOG', 'a.log', { icase: true })).toBe(true);
  });

  it('basic and extended regular expressions', () => {
    const re = (p: string, e = false) => new RegExp(posixRegex(p, e).source);
    expect(re('a\\+b').test('aab')).toBe(true);
    expect(re('a+b').test('a+b')).toBe(true); // + is ordinary in basic syntax
    expect(re('a+b', true).test('aab')).toBe(true);
    expect(re('x\\{2\\}').test('xx')).toBe(true);
    expect(re('x{2}').test('x{2}')).toBe(true);
    expect(re('^*a').test('*a')).toBe(true); // * right after ^ is ordinary in basic syntax
    expect(re('a$b').test('a$b')).toBe(true); // $ in the middle is ordinary in basic syntax
    expect(re('\\<on\\>').test('rack on line')).toBe(true);
    expect(re('\\<on\\>').test('online')).toBe(false);
    expect(re('[]x]').test(']')).toBe(true);
    expect(re('[a\\]').test('\\')).toBe(true); // backslash is ordinary inside brackets
    expect(re('\\(ab\\)\\1').test('abab')).toBe(true);
    expect(() => posixRegex('\\(', false)).toThrow(PatternError);
    expect(posixRegex('+x', true).warnings).toEqual(['+ at start of expression']);
  });
});

describe('which machines have which commands', () => {
  it("the Hideout's ops terminal has no Data Center commands (mission files are safe)", () => {
    const m = buildMachine(NULL_OPS, fixedClock(HIDEOUT_START));
    const shell = new Shell(new Session(m, 1000));
    for (const c of ['cp', 'mv', 'rm', 'find', 'grep']) {
      expect(run(shell, `${c} README.txt x`)).toEqual({ out: '', err: `bash: ${c}: command not found\n`, exit: 127 });
      expect(run(shell, `man ${c}`).err).toBe(`No manual entry for ${c}\n`);
    }
    expect(shell.commandNames().sort()).toEqual(['cat', 'cd', 'clear', 'echo', 'exit', 'help', 'history', 'ls', 'man', 'mkdir', 'pwd', 'rmdir', 'touch']);
    expect(run(shell, 'help').out).not.toContain('grep');
    expect(shell.complete('gr', 2).candidates ?? []).not.toContain('grep');
  });

  it('every listed program has a /usr/bin entry on the ops terminal', () => {
    const m = buildMachine(NULL_OPS, fixedClock(HIDEOUT_START));
    for (const name of m.installed!) expect(m.vfs.exists(`/usr/bin/${name}`), name).toBe(true);
  });

  it('a machine with no list (the sandbox, tests) has every command', () => {
    const { shell } = world();
    expect(shell.commandNames().sort()).toEqual([...REGISTRY.keys()].sort());
  });

  it('every command has a manual page with examples, and introduces itself in the right act', () => {
    for (const c of ['cp', 'mv', 'rm', 'find', 'grep']) {
      expect(hasPage(c), c).toBe(true);
      expect(manPage(c)).toContain('EXAMPLES');
      expect(REGISTRY.get(c)!.act).toBe(2);
    }
  });
});

describe('saving after files move', () => {
  it('a snapshot taken after cp, mv and rm restores exactly', () => {
    const { m, shell } = world();
    run(shell, 'cp -r racks backup; mv a.txt backup/; rm racks/r02.log');
    const snap = JSON.parse(JSON.stringify(m.vfs.snapshot()));
    const { m: m2 } = world();
    m2.vfs.restore(snap);
    expect(m2.vfs.listAll()).toEqual(m.vfs.listAll());
    expect(m2.vfs.readFile('/home/operator/backup/a.txt')).toBe('alpha\n');
  });
});
