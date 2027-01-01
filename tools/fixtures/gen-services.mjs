/**
 * Records how a REAL systemd answers: systemctl and journalctl, with services that run, fail, come back and depend on each other.
 *
 *   sudo node tools/fixtures/gen-services.mjs      (needs root, systemd, util-linux)
 *
 * systemd runs as process 1 of a PRIVATE machine: its own process, mount, network, host-name, message and
 * cgroup namespaces, and a root folder of its own with a read-only view of /usr. It knows only the units of
 * service-tree.json. The computer's own services are never seen or touched, and all of it ends with the script.
 *
 * Input: service-tree.json. Output: services.json. Times and process numbers differ on every run:
 * neonos-services.test.ts compares everything else.
 */
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, chownSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FX = join(dirname(fileURLToPath(import.meta.url)), '../../tests/unit/fixtures');
if (process.getuid() !== 0) {
  console.error('This generator needs root: it starts a private systemd.');
  process.exit(2);
}
const tree = JSON.parse(readFileSync(join(FX, 'service-tree.json'), 'utf8'));
const base = mkdtempSync(join(tmpdir(), 'neon-sd-'));
const root = join(base, 'root');
chmodSync(base, 0o755);
const put = (path, text, mode = 0o644) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
  chmodSync(join(root, path), mode);
};
for (const d of ['usr', 'etc/systemd/system', 'var/log/journal', 'var/tmp', 'run', 'tmp', 'root', 'proc', 'sys', 'dev', 'srv']) mkdirSync(join(root, d), { recursive: true });
for (const d of ['bin', 'sbin', 'lib', 'lib64']) symlinkSync(`usr/${d}`, join(root, d));
put('etc/passwd', `root:x:0:0:root:/root:/bin/bash\nmessagebus:x:102:102::/nonexistent:/usr/sbin/nologin\n${tree.users.map((u) => `${u.name}:x:${u.uid}:${u.gid}::${u.home}:/bin/bash\n`).join('')}`);
put('etc/group', `root:x:0:\nmessagebus:x:102:\n${tree.groups.map((g) => `${g.name}:x:${g.gid}:${g.members.join(',')}\n`).join('')}`);
put('etc/hostname', `${tree.hostname}\n`);
put('etc/machine-id', '');
put('etc/nsswitch.conf', 'passwd: files\ngroup: files\nhosts: files\n');
put('etc/os-release', 'ID=ubuntu\n');
for (const u of tree.users) {
  mkdirSync(join(root, u.home), { recursive: true });
  chownSync(join(root, u.home), u.uid, u.gid);
}
symlinkSync('/usr/lib/systemd/system/multi-user.target', join(root, 'etc/systemd/system/default.target'));
const install = () => {
  for (const [p, f] of Object.entries(tree.files)) put(p, f.text, parseInt(f.mode ?? '644', 8));
};
install();
put('boot.sh', `#!/bin/bash
set -e
R=${root}
mount --make-rprivate /
hostname ${tree.hostname}
mount --bind $R $R
mount --bind /usr $R/usr; mount -o remount,bind,ro $R/usr
mount -t proc proc $R/proc
mount -t tmpfs tmpfs $R/run
mount -t tmpfs tmpfs $R/dev
for n in null zero full random urandom tty; do : > $R/dev/$n; mount --bind /dev/$n $R/dev/$n; done
mkdir -p $R/dev/pts $R/dev/shm; mount -t devpts -o newinstance,ptmxmode=0666 devpts $R/dev/pts; ln -s pts/ptmx $R/dev/ptmx
ln -s /proc/self/fd $R/dev/fd; : > $R/dev/console
mount -t tmpfs tmpfs $R/sys; mkdir -p $R/sys/fs/cgroup
if [ -e /sys/fs/cgroup/cgroup.controllers ]; then mount -t cgroup2 cgroup2 $R/sys/fs/cgroup
else
  mount -t tmpfs tmpfs $R/sys/fs/cgroup; mkdir -p $R/sys/fs/cgroup/{systemd,unified}
  mount -t cgroup -o none,name=systemd cgroup $R/sys/fs/cgroup/systemd
  mount -t cgroup2 cgroup2 $R/sys/fs/cgroup/unified || true
fi
cd $R; mkdir -p old; pivot_root . old; cd /
umount -l /old
exec env -i container=neon PATH=/usr/bin:/usr/sbin /usr/lib/systemd/systemd --system --log-target=journal
`, 0o755);

const box = spawn('unshare', ['--mount', '--pid', '--fork', '--uts', '--ipc', '--net', '--cgroup', '--kill-child', join(root, 'boot.sh')], { stdio: 'ignore' });
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
await nap(9000);
const pid = readFileSync(`/proc/${box.pid}/task/${box.pid}/children`, 'utf8').trim().split(' ')[0];
const run = (user, cmd, cols) => {
  const u = tree.users.find((x) => x.name === user);
  const line = cols ? ['/usr/bin/script', '-qec', cmd, '/dev/null'] : ['/usr/bin/bash', '--norc', '--noprofile', '-c', cmd];
  const r = spawnSync('nsenter', ['-t', pid, '-m', '-p', '-u', '-i', '-n', '-C',
    ...(u ? ['/usr/bin/setpriv', '--reuid', String(u.uid), '--regid', String(u.gid), '--init-groups'] : []),
    '/usr/bin/env', '-i', 'PATH=/usr/bin:/usr/sbin', `HOME=${u?.home ?? '/root'}`, `USER=${user}`, 'LANG=C.UTF-8', 'TZ=UTC', 'SYSTEMD_PAGER=', 'TERM=xterm-256color', ...line], { encoding: 'utf8', input: '', timeout: 20_000 });
  return { stdout: r.stdout.replace(/\r/g, ''), stderr: r.stderr, exit: r.status };
};
const units = Object.keys(tree.files).filter((f) => f.endsWith('.service')).map((f) => f.split('/').at(-1));

/** Each scene starts with all units as in the tree, stopped, disabled and with an empty journal. "wait N": N ms go by. */
const SCENES = {
  'a service that is not running': ['systemctl status pump', 'systemctl status pump.service', 'systemctl is-active pump', 'systemctl is-enabled pump', 'systemctl is-failed pump', 'systemctl stop pump', 'journalctl -u pump'],
  'start, look, stop': ['systemctl start pump', 'systemctl is-active pump', 'systemctl status pump', 'systemctl start pump', 'systemctl restart pump', 'systemctl status pump.service', 'systemctl stop pump', 'systemctl status pump', 'journalctl -u pump', 'journalctl -u pump -o cat', 'journalctl -u pump -n 2', 'journalctl -u pump -r', 'journalctl -u pump -n 1 -o cat'],
  'names that are not there': ['systemctl status nothere', 'systemctl start nothere', 'systemctl stop nothere', 'systemctl restart nothere', 'systemctl enable nothere', 'systemctl disable nothere', 'systemctl is-active nothere', 'systemctl is-enabled nothere', 'systemctl cat nothere', 'systemctl show nothere -p ActiveState', 'journalctl -u nothere', 'systemctl', 'systemctl dance', 'systemctl start', 'systemctl enable', 'systemctl --bogus', 'journalctl --bogus', 'systemctl status', 'systemctl is-active', 'systemctl cat'],
  'at start-up': ['systemctl enable pump', 'systemctl is-enabled pump', 'systemctl enable pump', 'systemctl status pump', 'systemctl disable pump', 'systemctl is-enabled pump', 'systemctl disable pump', 'systemctl enable --now pump', 'systemctl is-active pump', 'systemctl disable --now pump', 'systemctl is-active pump', 'systemctl enable once', 'systemctl is-enabled once', 'systemctl disable once', 'systemctl enable pump gate'],
  'it comes back': ['systemctl start gate', 'pkill -f "sleep 8888"', 'systemctl is-active gate', 'systemctl status gate', 'wait 1600', 'systemctl is-active gate', 'systemctl status gate', 'pkill -9 -f "sleep 8888"', 'wait 1600', 'journalctl -u gate -o cat', 'systemctl stop gate', 'wait 1500', 'systemctl is-active gate', 'journalctl -u gate -n 2'],
  'killed, and nobody brings it back': ['systemctl start pump', 'pkill -f "sleep 9999"', 'wait 200', 'systemctl status pump', 'systemctl start pump', 'pkill -9 -f "sleep 9999"', 'wait 200', 'systemctl status pump', 'systemctl is-failed pump', 'systemctl reset-failed pump', 'systemctl status pump', 'journalctl -u pump -o cat'],
  'systemctl kill': ['systemctl start pump', 'systemctl kill pump', 'wait 200', 'systemctl is-active pump', 'systemctl kill pump', 'systemctl start pump', 'systemctl kill -s KILL pump', 'wait 200', 'systemctl is-active pump'],
  'one needs another': ['systemctl start lamps', 'systemctl is-active gate lamps', 'systemctl stop gate', 'systemctl is-active gate lamps', 'journalctl -u gate -u lamps -o cat', 'systemctl list-dependencies lamps | head -3', 'systemctl start lamps', 'systemctl restart gate', 'systemctl is-active lamps'],
  'it fails': ['systemctl start heat', 'wait 200', 'systemctl status heat', 'systemctl is-failed heat', 'systemctl is-active heat', 'systemctl --failed', 'systemctl list-units --failed --no-legend', 'journalctl -u heat', 'journalctl -u heat -p err', 'journalctl -p err -o cat', 'journalctl -p warning -o cat', 'echo 21 > /srv/heat/config', 'systemctl start heat', 'wait 200', 'systemctl status heat', 'systemctl --failed', 'journalctl -u heat -o cat', 'rm /srv/heat/config'],
  'once and done': ['systemctl start once', 'systemctl status once', 'systemctl start once', 'systemctl stop once', 'systemctl status once', 'systemctl start report', 'systemctl status report', 'journalctl -u once -o cat', 'journalctl -u report', 'journalctl -t once.sh -o cat'],
  'again and again': ['systemctl start flaky', 'wait 2200', 'systemctl status flaky', 'journalctl -u flaky -o cat', 'systemctl start flaky', 'systemctl reset-failed flaky', 'systemctl is-active flaky'],
  'as somebody else': ['systemctl start who', 'wait 200', 'systemctl status who', 'journalctl -u who -o cat'],
  'programs that can’t run': ['systemctl start missing', 'wait 200', 'systemctl status missing', 'systemctl start noexec', 'wait 200', 'systemctl status noexec', 'journalctl -u missing -u noexec', 'systemctl start empty', 'systemctl status empty', 'journalctl -p 3 -o cat'],
  'a changed unit file': ['systemctl start pump', "sed -i 's/9999/9998/' /etc/systemd/system/pump.service", 'systemctl status pump', 'systemctl restart pump', 'systemctl daemon-reload', 'systemctl restart pump', 'systemctl status pump', 'systemctl cat pump', "printf '[Service]\\nExecStart=/usr/bin/sleep 1234\\n' > /etc/systemd/system/new.service", 'systemctl start new', 'systemctl daemon-reload', 'systemctl start new', 'systemctl status new', 'systemctl stop new', 'rm /etc/systemd/system/new.service', 'systemctl daemon-reload', 'systemctl status new'],
  'mistakes in a unit file': ["printf '[Unit]\\nDescription=Odd\\n[Service]\\nExecStart=sleep 1000\\nRestrt=always\\nhello\\n' > /etc/systemd/system/odd.service", 'systemctl daemon-reload', 'systemctl start odd', 'systemctl status odd', 'systemctl stop odd', "printf '[Service]\\nExecStart=/usr/bin/sleep 5 && echo x\\nRestart=perhaps\\n' > /etc/systemd/system/odd.service", 'systemctl daemon-reload', 'systemctl start odd', 'systemctl status odd', "printf '[Service]\\nExecStart=nosuchprogram 1\\n' > /etc/systemd/system/odd.service", 'systemctl daemon-reload', 'systemctl start odd', 'systemctl status odd', 'rm /etc/systemd/system/odd.service', 'systemctl daemon-reload'],
  'without rights': ['tech: systemctl start pump', 'tech: systemctl stop pump.service', 'tech: systemctl restart pump', 'tech: systemctl enable pump', 'tech: systemctl daemon-reload', 'tech: systemctl status pump', 'systemctl start pump', 'tech: systemctl status pump', 'tech: systemctl is-active pump', 'tech: journalctl -u pump', 'tech: journalctl -q -u pump', 'ops: journalctl -u pump -o cat', 'ops: systemctl stop pump', 'tech: systemctl kill pump', 'tech: systemctl disable pump', 'tech: systemctl reset-failed pump'],
  'lists': ['systemctl start pump gate', 'systemctl start heat', 'wait 200', "systemctl list-units --type=service --no-legend 'pump*' 'heat*' 'gate*' 'once*'", "systemctl list-units 'pump*' 'heat*'", "systemctl list-units --all 'pump*' 'once*'", "systemctl list-unit-files 'pump*' 'once*' 'gate*'", "systemctl list-units --state=failed 'heat*' 'pump*'", "systemctl list-units 'zebra*'", 'systemctl show pump -p ActiveState', 'systemctl show pump -p ActiveState,SubState,Description,ExecMainStatus,Restart', 'systemctl show -p ActiveState --value pump', 'systemctl status pump gate', 'systemctl cat pump gate', 'systemctl status heat pump'],
  'masked': ['systemctl mask pump', 'systemctl mask gate', 'systemctl unmask pump'],
  'journal questions': ['systemctl start heat', 'wait 200', 'journalctl -u heat --since "1 hour ago" -o cat', 'journalctl -u heat --since tomorrow', 'journalctl -u heat --until yesterday', 'journalctl -u heat --since nonsense', 'journalctl -u heat -g config', 'journalctl -u heat -g CONFIG -o cat', 'journalctl -u heat -g zebra', 'journalctl -u heat -n abc', 'journalctl -u heat -p loud', 'journalctl -u heat -o silly', 'journalctl -u heat -b -o cat', 'journalctl -u heat -n 0', 'journalctl -u', 'journalctl -u heat -q -n 1 -o cat', 'journalctl -u heat --no-hostname -n 1', 'journalctl -u heat -p info..err -o cat -n 3'],
  'reload and others': ['systemctl reload pump', 'systemctl start pump', 'systemctl reload pump', 'systemctl try-restart pump', 'systemctl try-restart once', 'systemctl start pump heat', 'systemctl stop pump heat once', 'systemctl is-active pump.service gate.service'],
};
const TTY = { 'terminal colours': ['systemctl start pump heat', 'wait 200', 'systemctl status pump', 'systemctl status heat', 'systemctl is-active pump', 'systemctl list-units \'pump*\' \'heat*\'', 'journalctl -u heat', 'systemctl enable pump', 'systemctl is-enabled pump gate once', 'systemctl status once'] };

const reset = () => {
  run('root', `systemctl stop ${units.join(' ')} 2>/dev/null; systemctl disable ${units.join(' ')} 2>/dev/null; systemctl unmask ${units.join(' ')} 2>/dev/null; systemctl reset-failed`);
  install();
  run('root', 'systemctl daemon-reload; journalctl --rotate -q; journalctl --vacuum-time=1ms -q');
};
const scenes = [];
for (const [set, tty] of [[SCENES, false], [TTY, true]]) {
  for (const [name, steps] of Object.entries(set)) {
    reset();
    await nap(300);
    const out = [];
    for (const s of steps) {
      const w = /^wait (\d+)$/.exec(s);
      if (w) {
        await nap(Number(w[1]));
        out.push({ wait: Number(w[1]) });
        continue;
      }
      const m = /^(tech|ops): (.*)$/s.exec(s);
      out.push({ ...(m ? { as: m[1] } : {}), cmd: m ? m[2] : s, ...run(m ? m[1] : 'root', m ? m[2] : s, tty) });
    }
    scenes.push({ name, ...(tty ? { tty } : {}), steps: out });
  }
}
const version = run('root', 'systemctl --version').stdout.split('\n')[0];
writeFileSync(join(FX, 'services.json'), JSON.stringify({ _about: 'What a real systemd answered, scene by scene. Generated by tools/fixtures/gen-services.mjs. Do not edit by hand.', version, scenes }, null, 1));
console.log(`${scenes.length} scenes, ${scenes.flatMap((s) => s.steps).filter((s) => s.cmd).length} commands recorded (${version})`);
box.kill('SIGKILL');
process.exit(0);
