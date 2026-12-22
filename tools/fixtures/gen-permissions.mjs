/**
 * Records how the REAL Linux permission tools behave: chmod chown chgrp whoami id groups sudo,
 * find's owner and mode tests, scripts and the execute bit, sticky and setgid folders.
 *
 *   sudo node tools/fixtures/gen-permissions.mjs      (needs root, util-linux, sudo and libpam)
 *
 * These cases need other users, real ownership and absolute paths, so they can't run in a plain
 * temporary folder like gen-coreutils.mjs. Instead the script builds a PRIVATE ROOT: a temporary
 * folder with its own /etc/passwd, /etc/sudoers, /srv and /home and a read-only view of /usr, inside
 * its own mount and host-name namespace. Every command runs inside it with chroot, as an ordinary
 * user. The computer's own users, files and sudo rules are never read or changed, and the
 * mounts disappear with the process.
 *
 * Input: tests/unit/fixtures/perms-tree.json. Output: tests/unit/fixtures/permissions.json.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, chownSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(import.meta.url);
if (process.getuid() !== 0) {
  console.error('This generator needs root: it makes files for several users inside a private root.');
  process.exit(2);
}
if (!process.env.NEON_PRIVATE_ROOT) {
  const r = spawnSync('unshare', ['--mount', '--uts', '--ipc', process.execPath, self], { stdio: 'inherit', env: { ...process.env, NEON_PRIVATE_ROOT: '1' } });
  process.exit(r.status ?? 1);
}

const ROOT = join(dirname(self), '../..');
const FX = join(ROOT, 'tests/unit/fixtures');
const tree = JSON.parse(readFileSync(join(FX, 'perms-tree.json'), 'utf8'));
const cases = JSON.parse(readFileSync(join(FX, 'perms-cases.json'), 'utf8')).cases;

const base = mkdtempSync(join(tmpdir(), 'neon-root-'));
const sh = (cmd, ...args) => execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
const now = Math.floor(Date.now() / 1000) * 1000;
const results = [];
let mounted = [];
try {
  chmodSync(base, 0o755);
  sh('hostname', tree.hostname);
  for (const d of ['usr', 'etc', 'etc/pam.d', 'proc', 'dev', 'run', 'run/sudo', 'tmp', 'root', 'var', 'var/lib', 'var/lib/sudo']) mkdirSync(join(base, d), { recursive: true });
  for (const d of ['bin', 'sbin', 'lib', 'lib64']) symlinkSync(`usr/${d}`, join(base, d));
  sh('mount', '--bind', '/usr', join(base, 'usr'));
  mounted.push('usr');
  sh('mount', '-o', 'remount,bind,ro', join(base, 'usr'));
  for (const n of ['null', 'zero', 'urandom', 'tty']) {
    writeFileSync(join(base, 'dev', n), '');
    sh('mount', '--bind', `/dev/${n}`, join(base, 'dev', n));
    mounted.push(`dev/${n}`);
  }
  // ---- its own users, groups and sudo rules
  const users = [{ name: 'root', uid: 0, gid: 0, home: '/root' }, ...tree.users];
  const groups = [{ name: 'root', gid: 0, members: [] }, ...tree.groups];
  writeFileSync(join(base, 'etc/passwd'), users.map((u) => `${u.name}:x:${u.uid}:${u.gid}::${u.home}:/bin/bash\n`).join(''));
  writeFileSync(join(base, 'etc/group'), groups.map((g) => `${g.name}:x:${g.gid}:${g.members.join(',')}\n`).join(''));
  writeFileSync(join(base, 'etc/shadow'), users.map((u) => `${u.name}:!:20000:0:99999:7:::\n`).join(''), { mode: 0o600 });
  writeFileSync(join(base, 'etc/hosts'), `127.0.0.1 ${tree.hostname}\n`);
  writeFileSync(join(base, 'etc/nsswitch.conf'), 'passwd: files\ngroup: files\nshadow: files\nhosts: files\nsudoers: files\n');
  // no password is asked (pam_permit): NeonOS terminals can't answer one, so only what comes after it is compared
  for (const n of ['sudo', 'sudo-i', 'other']) writeFileSync(join(base, 'etc/pam.d', n), 'auth required pam_permit.so\naccount required pam_permit.so\nsession required pam_permit.so\n');
  writeFileSync(join(base, 'etc/sudoers'), `${tree.sudoers.join('\n')}\n`);
  chmodSync(join(base, 'etc/sudoers'), 0o440);

  const uid = (n) => users.find((u) => u.name === n).uid;
  const gid = (n) => groups.find((g) => g.name === n).gid;
  for (const c of cases) {
    for (const d of ['srv', 'home']) rmSync(join(base, d), { recursive: true, force: true });
    for (const e of tree.entries) {
      const p = join(base, e.path);
      if (e.type === 'dir') mkdirSync(p, { recursive: true });
      else writeFileSync(p, e.content ?? '');
    }
    const deepest = [...tree.entries].sort((a, b) => b.path.split('/').length - a.path.split('/').length);
    for (const e of deepest) {
      const p = join(base, e.path);
      chownSync(p, uid(e.owner ?? 'root'), gid(e.group ?? e.owner ?? 'root'));
      chmodSync(p, parseInt(e.mode, 8));
      utimesSync(p, (now - e.age * 1000) / 1000, (now - e.age * 1000) / 1000);
    }
    const u = users.find((x) => x.name === (c.as ?? 'op'));
    const gids = [u.gid, ...groups.filter((g) => g.members.includes(u.name)).map((g) => g.gid)];
    const env = { PATH: '/usr/bin:/bin', HOME: u.home, USER: u.name, LOGNAME: u.name, SHELL: '/bin/bash', LC_ALL: 'C.UTF-8', LANG: 'C.UTF-8', TZ: 'UTC', TERM: 'dumb' };
    const r = spawnSync('/usr/sbin/chroot', [`--userspec=${u.uid}:${u.gid}`, `--groups=${gids.join(',')}`, base, '/bin/bash', '--norc', '--noprofile', '-c', `umask 022; cd ~; ${c.real ?? c.cmd}`], { env, encoding: 'utf8', input: '' });
    const norm = (s) => s.replace(/^\/bin\/bash: (-c: )?line \d+: /gm, 'bash: ').replace(/^bash: (-c: )?line \d+: /gm, 'bash: ');
    results.push({ ...c, stdout: norm(r.stdout), stderr: norm(r.stderr), exit: r.status });
  }
} finally {
  for (const m of mounted.reverse()) spawnSync('umount', [join(base, m)]);
  // never delete through a mount that is still there
  if (spawnSync('mountpoint', ['-q', join(base, 'usr')]).status !== 0) rmSync(base, { recursive: true, force: true });
}
const first = (cmd) => execFileSync(cmd, ['--version'], { encoding: 'utf8' }).split('\n')[0];
writeFileSync(
  join(FX, 'permissions.json'),
  JSON.stringify({
    _about: 'Real output for each case of perms-cases.json, run as ordinary users in a private root. Generated by tools/fixtures/gen-permissions.mjs. Do not edit by hand.',
    generated: new Date(now).toISOString(),
    now,
    versions: { bash: first('bash'), coreutils: first('chmod'), sudo: first('sudo'), findutils: first('find') },
    cases: results,
  }, null, 1),
);
console.log(`${results.length} cases recorded (${first('chmod')}; ${first('sudo')})`);
