/**
 * Records how the REAL network tools behave: ip, ping, ssh, scp and hostname.
 *
 *   sudo node tools/fixtures/gen-network.mjs
 *   (needs root, iproute2, iputils-ping, openssh-client, openssh-server, hostname)
 *
 * It builds a PRIVATE NETWORK out of nothing: every machine of net-tree.json gets its own network
 * namespace, joined by virtual cables, and its own private root folder with its own users, /etc/hosts and
 * ssh keys (see gen-permissions.mjs). Nothing is connected to the computer's own network, whose
 * settings and users are never read or changed, and everything disappears with the process. The
 * ssh keys are made for one run and thrown away; only their public halves are recorded.
 *
 * Input: net-tree.json and net-cases.json in tests/unit/fixtures. Output: network.json there.
 * Round-trip times, key texts and temporary names differ on every run: neonos-network.test.ts
 * compares everything else.
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { chmodSync, chownSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(import.meta.url);
if (process.getuid() !== 0) {
  console.error('This generator needs root: it makes private networks and roots.');
  process.exit(2);
}
if (!process.env.NEON_PRIVATE_NET) {
  const r = spawnSync('unshare', ['--mount', '--uts', '--ipc', '--net', '--pid', '--fork', '--mount-proc', process.execPath, self], { stdio: 'inherit', env: { ...process.env, NEON_PRIVATE_NET: '1' } });
  process.exit(r.status ?? 1);
}
const FX = join(dirname(self), '../../tests/unit/fixtures');
const tree = JSON.parse(readFileSync(join(FX, 'net-tree.json'), 'utf8'));
const { cases } = JSON.parse(readFileSync(join(FX, 'net-cases.json'), 'utf8'));
const base = mkdtempSync(join(tmpdir(), 'neon-net-'));
chmodSync(base, 0o755);
const sh = (cmd, ...args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const rootOf = (h) => join(base, h.name);
const users = [{ name: 'root', uid: 0, gid: 0, home: '/root' }, ...tree.users];

// a process that holds each machine's network and host name open
const holders = new Map();
const inside = (h, ...cmd) => ['nsenter', ['--net', '--uts', `--target=${holders.get(h.name).pid}`, ...cmd]];
const on = (h, ...cmd) => {
  const [c, a] = inside(h, ...cmd);
  return sh(c, ...a);
};
const mounts = [];
const daemons = [];
const results = [];
const keys = {};
try {
  // ---- machines
  for (const h of tree.hosts) {
    holders.set(h.name, spawn('unshare', ['--net', '--uts', 'sleep', '100000'], { stdio: 'ignore' }));
    const r = rootOf(h);
    for (const d of ['usr', 'etc/ssh', 'proc', 'dev', 'run/sshd', 'tmp', 'root', 'var/empty']) mkdirSync(join(r, d), { recursive: true });
    chmodSync(join(r, 'tmp'), 0o1777);
    for (const d of ['bin', 'sbin', 'lib', 'lib64']) symlinkSync(`usr/${d}`, join(r, d));
    sh('mount', '--bind', '/usr', join(r, 'usr'));
    sh('mount', '-o', 'remount,bind,ro', join(r, 'usr'));
    sh('mount', '-t', 'proc', 'proc', join(r, 'proc'));
    mounts.push(join(r, 'usr'), join(r, 'proc'));
    for (const n of ['null', 'zero', 'urandom', 'random', 'tty']) {
      writeFileSync(join(r, 'dev', n), '');
      sh('mount', '--bind', `/dev/${n}`, join(r, 'dev', n));
      mounts.push(join(r, 'dev', n));
    }
    // terminals of its own, so ssh can open real sessions
    mkdirSync(join(r, 'dev/pts'));
    sh('mount', '-t', 'devpts', '-o', 'newinstance,ptmxmode=0666,mode=620', 'devpts', join(r, 'dev/pts'));
    symlinkSync('pts/ptmx', join(r, 'dev/ptmx'));
    mounts.push(join(r, 'dev/pts'));
    writeFileSync(join(r, 'etc/passwd'), [...users.map((u) => `${u.name}:x:${u.uid}:${u.gid}::${u.home}:/bin/bash\n`), 'sshd:x:109:65534::/run/sshd:/usr/sbin/nologin\n'].join(''));
    writeFileSync(join(r, 'etc/group'), [{ name: 'root', gid: 0 }, ...tree.groups, { name: 'nogroup', gid: 65534 }].map((g) => `${g.name}:x:${g.gid}:\n`).join(''));
    writeFileSync(join(r, 'etc/shadow'), users.map((u) => `${u.name}:*:20000:0:99999:7:::\n`).join(''), { mode: 0o600 });
    writeFileSync(join(r, 'etc/hosts'), h.hostsFile);
    writeFileSync(join(r, 'etc/nsswitch.conf'), 'passwd: files\ngroup: files\nshadow: files\nhosts: files\n');
    // NeonOS terminals can't answer a question: new machines are accepted, passwords are never asked for
    writeFileSync(join(r, 'etc/ssh/ssh_config'), 'Host *\n  StrictHostKeyChecking accept-new\n  PasswordAuthentication no\n  KbdInteractiveAuthentication no\n');
    writeFileSync(join(r, 'etc/ssh/sshd_config'), 'HostKey /etc/ssh/ssh_host_ed25519_key\nPasswordAuthentication no\nKbdInteractiveAuthentication no\nUsePAM no\nPrintMotd no\nMaxStartups 100\nSubsystem sftp internal-sftp\n');
    sh('ssh-keygen', '-q', '-t', 'ed25519', '-N', '', '-C', `root@${h.name}`, '-f', join(r, 'etc/ssh/ssh_host_ed25519_key'));
  }
  for (const h of tree.hosts) {
    for (let i = 0; !existsSync(`/proc/${holders.get(h.name).pid}/ns/net`) && i < 50; i++) sh('sleep', '0.05');
    sh('sleep', '0.1');
    on(h, 'hostname', h.name);
  }
  // ---- one bridge per segment, in this script's own network namespace
  for (const s of new Set(tree.hosts.flatMap((h) => h.interfaces.map((i) => i.segment)))) {
    sh('ip', 'link', 'add', `br-${s}`, 'type', 'bridge');
    sh('ip', 'link', 'set', `br-${s}`, 'up');
  }
  let n = 0;
  for (const h of tree.hosts) {
    if (existsSync('/proc/sys/net/ipv6')) on(h, 'sysctl', '-qw', 'net.ipv6.conf.all.disable_ipv6=1', 'net.ipv6.conf.default.disable_ipv6=1');
    on(h, 'sysctl', '-qw', `net.ipv4.ip_forward=${h.forwarding ? 1 : 0}`, 'net.ipv4.icmp_ratelimit=0', 'net.ipv4.ping_group_range=0 2147483647');
    on(h, 'ip', 'link', 'set', 'lo', 'up');
    for (const i of h.interfaces) {
      const v = `v${n++}`;
      sh('ip', 'link', 'add', v, 'type', 'veth', 'peer', 'name', i.name, 'netns', String(holders.get(h.name).pid));
      sh('ip', 'link', 'set', v, 'master', `br-${i.segment}`, 'up');
      on(h, 'ip', 'link', 'set', i.name, 'address', i.mac);
    }
  }
  // ---- everybody's own key for "op", known on every machine that runs sshd; the lab's key is the player's
  const opKeys = tree.hosts.map((h) => {
    const f = join(base, `op-${h.name}`);
    sh('ssh-keygen', '-q', '-t', 'ed25519', '-N', '', '-C', `op@${h.name}`, '-f', f);
    return { host: h.name, priv: readFileSync(f, 'utf8'), pub: readFileSync(`${f}.pub`, 'utf8') };
  });
  for (const h of tree.hosts) {
    const f = join(rootOf(h), 'etc/ssh/ssh_host_ed25519_key.pub');
    keys[h.name] = { hostKey: readFileSync(f, 'utf8').split(' ').slice(0, 2).join(' '), fingerprint: sh('ssh-keygen', '-lf', f).split(' ')[1], user: opKeys.find((k) => k.host === h.name).pub.trim() };
  }

  const resetFiles = () => {
    for (const h of tree.hosts) {
      const r = rootOf(h);
      for (const d of ['home', 'srv']) rmSync(join(r, d), { recursive: true, force: true });
      for (const e of h.entries) {
        const p = join(r, e.path);
        if (e.type === 'dir') mkdirSync(p, { recursive: true });
        else writeFileSync(p, e.content);
      }
      const k = opKeys.find((x) => x.host === h.name);
      const files = [['id_ed25519', k.priv, 0o600], ['id_ed25519.pub', k.pub, 0o644]];
      if (h.sshd) files.push(['authorized_keys', opKeys.map((x) => x.pub).join(''), 0o600]);
      for (const [name, text, mode] of files) {
        const p = join(r, 'home/op/.ssh', name);
        writeFileSync(p, text);
        chmodSync(p, mode);
        chownSync(p, 1000, 1000);
      }
      for (const e of [...h.entries].reverse()) {
        const u = users.find((x) => x.name === e.owner);
        chownSync(join(r, e.path), u.uid, u.gid);
        chmodSync(join(r, e.path), parseInt(e.mode, 8));
      }
    }
  };
  const resetCables = () => {
    for (const h of tree.hosts) {
      for (const i of h.interfaces) {
        on(h, 'ip', 'addr', 'flush', 'dev', i.name);
        on(h, 'ip', 'link', 'set', i.name, 'down');
        on(h, 'ip', 'addr', 'add', i.addr, 'dev', i.name);
        if (i.up) on(h, 'ip', 'link', 'set', i.name, 'up');
      }
      for (const x of h.routes) on(h, 'ip', 'route', 'replace', x.to, 'via', x.via, 'dev', x.dev);
    }
  };
  resetFiles();
  resetCables();
  for (const h of tree.hosts.filter((x) => x.sshd)) {
    const [c, a] = inside(h, 'chroot', rootOf(h), '/usr/sbin/sshd', '-D');
    daemons.push(spawn(c, a, { stdio: 'ignore' }));
  }
  sh('sleep', '1');

  const lab = tree.hosts[0];
  const changesNet = /ip (addr|link|route) (add|del|set|replace)/;
  const quote = (s) => `'${s.replace(/'/g, `'\\''`)}'`;
  let dirty = false;
  for (const c of cases) {
    resetFiles();
    if (dirty) resetCables();
    dirty = changesNet.test(c.cmd);
    const u = users.find((x) => x.name === (c.as ?? 'op'));
    const env = { PATH: '/usr/sbin:/usr/bin:/sbin:/bin', HOME: u.home, USER: u.name, LOGNAME: u.name, SHELL: '/bin/bash', LC_ALL: 'C.UTF-8', LANG: 'C.UTF-8', TZ: 'UTC', TERM: 'dumb' };
    const [cmd, args] = inside(lab, 'chroot', `--userspec=${u.uid}:${u.gid}`, `--groups=${u.gid}`, rootOf(lab), '/bin/bash', '--norc', '--noprofile', '-c', `umask 022; cd ~; ${c.pty ? `stty cols 80 2>/dev/null; script -qec ${quote(`stty cols 80; ${c.cmd}`)} /dev/null` : c.cmd}`);
    const r = spawnSync(cmd, args, { env, encoding: 'utf8', input: c.input ?? '', timeout: 60000 });
    const norm = (s) => s.replace(/\r/g, '').replace(/^(?:\/bin\/)?bash: (?:-c: )?line \d+: /gm, 'bash: ');
    results.push({ ...c, stdout: norm(r.stdout), stderr: norm(r.stderr), exit: r.status });
  }
} finally {
  for (const d of daemons) d.kill();
  for (const h of holders.values()) h.kill();
  for (const m of mounts.reverse()) spawnSync('umount', ['-l', m]);
  // never delete through a mount that is still there
  if (tree.hosts.every((h) => spawnSync('mountpoint', ['-q', join(rootOf(h), 'usr')]).status !== 0)) rmSync(base, { recursive: true, force: true });
}
const version = (cmd, ...a) => {
  const r = spawnSync(cmd, a, { encoding: 'utf8' });
  return (r.stdout + r.stderr).split('\n')[0].trim();
};
writeFileSync(
  join(FX, 'network.json'),
  JSON.stringify({
    _about: 'Real output for each case of net-cases.json, recorded in a private network. Generated by tools/fixtures/gen-network.mjs. Do not edit by hand.',
    versions: { iproute2: version('ip', '-V'), iputils: version('ping', '-V'), openssh: version('ssh', '-V') },
    keys,
    cases: results,
  }, null, 1),
);
console.log(`${results.length} cases recorded (${version('ping', '-V')}; ${version('ssh', '-V')})`);
