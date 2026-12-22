/**
 * M7a: the permission commands beyond what the real-tool fixtures cover (those are in
 * neonos-permissions.test.ts): NeonOS's own differences, the terminal's side of things (colour,
 * Tab, tips, the codex), which machines have the commands, runaway scripts, and saving.
 */
import { describe, expect, it } from 'vitest';
import { buildMachine, type MachineImage } from '../../src/sim/image';
import { fixedClock, REGISTRY, Session, Shell } from '../../src/sim/index';
import { applyMode, parseMode } from '../../src/sim/commands/modes';
import { reactiveTip } from '../../src/game/tutorial';
import { NULL_OPS } from '../../src/content/hideout/null-ops';
import { GameSession } from '../../src/app/game-session';
import { buildCodexData } from '../../src/app/codex-data';

const ACT3 = ['whoami', 'id', 'groups', 'chmod', 'chown', 'chgrp', 'sudo'];
const T0 = Date.UTC(2089, 10, 6, 2, 0);
const IMAGE: MachineImage = {
  hostname: 'sec-test',
  users: [
    { uid: 1000, name: 'ada', gid: 1000, home: '/home/ada', shell: '/bin/bash' },
    { uid: 1001, name: 'bob', gid: 1001, home: '/home/bob', shell: '/bin/bash' },
  ],
  groups: [{ gid: 1000, name: 'ada', members: [] }, { gid: 1001, name: 'bob', members: [] }, { gid: 1100, name: 'crew', members: ['ada'] }],
  sudoers: [{ who: '%crew', as: ['bob'], run: ['/usr/bin/cat', '/usr/bin/mv *'] }, { who: 'ada', run: ['/srv/bin/door.sh *'] }],
  entries: [
    { path: '/home', type: 'dir' },
    { path: '/srv', type: 'dir' },
    { path: '/home/ada', type: 'dir', owner: 'ada' },
    { path: '/home/ada/go.sh', type: 'file', owner: 'ada', mode: 0o755, content: './go.sh\n' },
    { path: '/home/ada/cd.sh', type: 'file', owner: 'ada', mode: 0o755, content: '# a comment\n\ncd /srv\npwd\nexit 4\necho never\n' },
    { path: '/home/bob', type: 'dir', owner: 'bob', mode: 0o700 },
    { path: '/home/bob/note', type: 'file', owner: 'bob', content: 'for bob\n' },
    { path: '/srv/bin', type: 'dir' },
    { path: '/srv/bin/door.sh', type: 'file', mode: 0o700, content: 'whoami\necho door $1 $HOME\n' },
  ],
};
const world = (uid = 1000) => {
  const m = buildMachine(IMAGE, fixedClock(T0));
  const shell = new Shell(new Session(m, uid));
  const run = (line: string, tty = false) => {
    const r = shell.execute(line, { tty });
    const text = (s: string) => r.events.filter((e) => e.stream === s).map((e) => e.text).join('');
    return { out: text('out'), err: text('err'), exit: r.exit };
  };
  return { m, shell, run };
};

describe('modes', () => {
  const mode = (text: string, old = 0o644, dir = false) => applyMode(parseMode(text)!, old, dir, 0o022).toString(8);
  it('reads numbers and letters', () => {
    expect([mode('600'), mode('u+x'), mode('go='), mode('a=rX', 0o700), mode('g=u'), mode('a+X', 0o600, true)]).toEqual(['600', '744', '600', '555', '664', '711']);
    for (const bad of ['', '8', '99', 'z', 'u', 'u+q', '+x,', ',+x', 'u x', '10000']) expect(parseMode(bad), bad).toBeNull();
  });
});

describe('sudo', () => {
  it('rules for a group and for a user, each as whom they say', () => {
    const { run } = world();
    expect(run('sudo -u bob cat /home/bob/note').out).toBe('for bob\n');
    expect(run('sudo cat /home/bob/note').err).toMatch(/not allowed to execute '\/usr\/bin\/cat \/home\/bob\/note' as root on sec-test/);
    expect(run('sudo /srv/bin/door.sh north').out).toBe('root\ndoor north /root\n'); // the command gets the target's home, not yours
    expect(run('/srv/bin/door.sh north').err).toBe('bash: /srv/bin/door.sh: Permission denied\n');
    expect(run('whoami').out).toBe('ada\n'); // and it was only for that one command
  });
  it('never asks a password; a root shell is refused in plain words', () => {
    const { run } = world();
    for (const l of ['sudo -i', 'sudo -s', 'sudo -u bob -i']) expect(run(l)).toMatchObject({ out: '', exit: 1, err: expect.stringMatching(/root shell isn’t available/) });
  });
  it('a machine without rules lets nobody in', () => {
    const { m, run } = world();
    m.sudoers = [];
    expect(run('sudo whoami').err).toBe('ada is not in the sudoers file.\n');
  });
  it('sudo -l breaks long rules like the real one, and lists only what applies', () => {
    const { run } = world(1001);
    expect(run('sudo -l').err).toBe('Sorry, user bob may not run sudo on sec-test.\n');
  });
});

describe('scripts', () => {
  it('run in their own shell: a cd or a variable stays inside, exit stops them', () => {
    const { run } = world();
    expect(run('./cd.sh')).toEqual({ out: '/srv\n', err: '', exit: 4 });
    expect(run('pwd').out).toBe('/home/ada\n');
  });
  it('a script that starts itself for ever is stopped', () => {
    const { run } = world();
    const r = run('./go.sh');
    expect(r.exit).not.toBe(0);
    expect(r.err).toMatch(/too many scripts/);
  });
  it('a script with sudo inside asks the same rules', () => {
    const { run } = world();
    run('echo "sudo -u bob cat /home/bob/note" > s.sh; chmod +x s.sh');
    expect(run('./s.sh').out).toBe('for bob\n');
  });
});

describe('around the commands', () => {
  it('the Hideout and the Data Center keep their own commands; only new machines and the sandbox have these', () => {
    expect(ACT3.every((c) => REGISTRY.get(c)?.act === 3)).toBe(true);
    const g = GameSession.fresh();
    g.station('s9-store-03');
    g.station('s9-noc-01');
    const known = buildCodexData(g).commands.map((c) => c.name);
    expect(known.filter((c) => ACT3.includes(c))).toEqual([]);
    expect(NULL_OPS.commands!.some((c) => ACT3.includes(c))).toBe(false);
    expect(g.runOn('s9-store-03', 'chmod 777 README.txt').result.exit).toBe(127);
    expect(g.runOn('s9-store-03', 'sudo ls').result.exit).toBe(127);
  });
  it('Tab completes the command after sudo, then its files', () => {
    const { shell } = world();
    const tab = (l: string) => shell.complete(l, l.length).text;
    expect(tab('sudo who')).toBe('whoami ');
    expect(tab('sudo -u bob gre')).toBe('grep ');
    expect(tab('sudo cat cd')).toBe('cd.sh ');
    expect(tab('chmo')).toBe('chmod ');
  });
  it('a script shows in green once it can be run', () => {
    const { run } = world();
    run('echo pwd > a.sh');
    expect(run('ls a.sh', true).out).not.toMatch(/\[01;32m/);
    run('chmod +x a.sh');
    expect(run('ls a.sh', true).out).toMatch(/\[01;32ma\.sh/);
  });
  it('owners, modes and special bits survive a save', () => {
    const { m, run } = world();
    run('mkdir drop; chmod 1777 drop; chgrp crew go.sh; chmod 2750 go.sh');
    const snap = JSON.parse(JSON.stringify(m.vfs.snapshot())) as unknown;
    const other = buildMachine(IMAGE, fixedClock(T0));
    other.vfs.restore(snap);
    expect(other.vfs.stat('/home/ada/drop').mode).toBe(0o1777);
    expect(other.vfs.stat('/home/ada/go.sh')).toMatchObject({ mode: 0o2750, gid: 1100 });
  });
  it('ECHO’s tips: permissions are explained where they can be changed, and only promised where they can’t', () => {
    const { run } = world();
    const tip = (line: string, permissions = true) => {
      const r = run(line);
      return reactiveTip({ line, exit: r.exit, stderr: r.err, permissions });
    };
    expect(tip('cat /home/bob/note', false)).toMatch(/learn them later/);
    expect(tip('cat /home/bob/note')).toMatch(/ls -l shows the owner/);
    expect(tip('/srv/bin/door.sh')).toMatch(/you need x on it/);
    expect(tip('chown bob go.sh')).toMatch(/Only root can give a file/);
    expect(tip('chmod 600 /srv/bin/door.sh')).toMatch(/Only its owner, or root/);
    expect(tip('chmod 999 go.sh')).toMatch(/three digits/);
    expect(tip('sudo cat /srv/bin/door.sh')).toMatch(/sudo -l lists/);
    expect(tip('sudo -u bob cat /home/bob/note > /srv/x')).toMatch(/before sudo starts/);
  });
});
