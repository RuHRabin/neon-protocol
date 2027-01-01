/**
 * Records how the REAL process tools answer: ps, pgrep, pkill, kill, top.
 *
 *   sudo node tools/fixtures/gen-processes.mjs      (needs root, procps, util-linux)
 *
 * It starts a handful of programs of its own in a private process and mount namespace, with a private
 * /etc/passwd, so nothing of the computer's own is seen, listed or signalled. What the kernel says about those
 * programs is recorded next to what the tools print: neonos-processes.test.ts builds the same list in
 * NeonOS and must print the same lines. Processes that come and go with a command are left out.
 *
 * Output: tests/unit/fixtures/processes.json
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(import.meta.url);
if (process.getuid() !== 0) {
  console.error('This generator needs root: it makes a private process namespace.');
  process.exit(2);
}
if (!process.env.NEON_PRIVATE_PID) {
  const r = spawnSync('unshare', ['--mount', '--pid', '--uts', '--fork', '--mount-proc', process.execPath, self], { stdio: 'inherit', env: { ...process.env, NEON_PRIVATE_PID: '1' } });
  process.exit(r.status ?? 1);
}
const FX = join(dirname(self), '../../tests/unit/fixtures');
const users = [{ name: 'root', uid: 0 }, { name: 'op', uid: 1000 }, { name: 'guard', uid: 1001 }, { name: 'nexus-core', uid: 990 }];
const base = mkdtempSync(join(tmpdir(), 'neon-ps-'));
chmodSync(base, 0o755);
const sh = (cmd, ...args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
writeFileSync(join(base, 'passwd'), users.map((u) => `${u.name}:x:${u.uid}:${u.uid}::/:/bin/bash\n`).join(''));
sh('mount', '--bind', join(base, 'passwd'), '/etc/passwd');
sh('hostname', 's9-core');
// programs with names of their own: all of them are /usr/bin/sleep
const DIR = '/opt/neon-fx';
mkdirSync(DIR, { recursive: true });
sh('mount', '-t', 'tmpfs', 'tmpfs', DIR);
for (const n of ['wardend', 'door-ctl', 'a-very-long-program-name']) copyFileSync('/usr/bin/sleep', join(DIR, n));
const start = (uid, cmd, args, opts = {}) => spawn('setpriv', [`--reuid=${uid}`, `--regid=${uid}`, '--clear-groups', cmd, ...args], { stdio: 'ignore', detached: true, env: { PATH: '/usr/bin' }, ...opts });
const kids = [
  start(990, `${DIR}/wardend`, ['90001']), start(990, `${DIR}/wardend`, ['90002']), start(0, `${DIR}/door-ctl`, ['90003']), start(1000, 'sleep', ['90004']),
  start(1001, `${DIR}/a-very-long-program-name`, ['90005']), start(1000, 'bash', ['-c', 'while :; do :; done']), start(1000, 'nice', ['-n', '10', 'sleep', '90006']),
];
await new Promise((r) => setTimeout(r, 2600));
process.kill(kids[5].pid, 'SIGSTOP');
await new Promise((r) => setTimeout(r, 300));

const HZ = Number(sh('getconf', 'CLK_TCK'));
const boot = Number(/btime (\d+)/.exec(readFileSync('/proc/stat', 'utf8'))[1]);
const facts = () =>
  readdirSync('/proc').filter((d) => /^\d+$/.test(d)).flatMap((d) => {
    try {
      const stat = readFileSync(`/proc/${d}/stat`, 'utf8');
      const f = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      const status = readFileSync(`/proc/${d}/status`, 'utf8');
      const command = readFileSync(`/proc/${d}/cmdline`, 'utf8').replace(/\0$/, '').replace(/\0/g, ' ');
      return [{
        pid: Number(d), name: stat.slice(stat.indexOf('(') + 1, stat.lastIndexOf(')')), command, uid: Number(/^Uid:\s+(\d+)/m.exec(status)[1]), ppid: Number(f[1]), state: f[0], nice: Number(f[16]), prio: Number(f[15]),
        leader: f[3] === d, threads: Number(f[17]), used: ((Number(f[11]) + Number(f[12])) * 1000) / HZ, startTicks: Number(f[19]), vsz: Number(f[20]) / 1024, rss: Number(/^VmRSS:\s+(\d+)/m.exec(status)?.[1] ?? 0), shr: Number(readFileSync(`/proc/${d}/statm`, 'utf8').split(' ')[2]) * 4,
      }];
    } catch {
      return [];
    }
  });
const lasting = facts().filter((p) => kids.some((k) => k.pid === p.pid));
const W1 = kids[0].pid;
const W2 = kids[1].pid;
const memTotal = Number(/MemTotal:\s+(\d+)/.exec(readFileSync('/proc/meminfo', 'utf8'))[1]);

const cases = [];
const uptime = () => Number(readFileSync('/proc/uptime', 'utf8').split(' ')[0]);
const run = (cmd, more = {}) => {
  const real = cmd.replaceAll('W1', W1).replaceAll('W2', W2);
  const up = uptime();
  const now = Date.now();
  const r = more.cols
    ? spawnSync('script', ['-qec', `stty cols ${more.cols}; ${real}`, '/dev/null'], { encoding: 'utf8', env: { PATH: '/usr/bin', LC_ALL: 'C.UTF-8', TZ: 'UTC', TERM: 'dumb' }, input: '' })
    : spawnSync('bash', ['--norc', '--noprofile', '-c', real], { encoding: 'utf8', env: { PATH: '/usr/bin', LC_ALL: 'C.UTF-8', TZ: 'UTC', TERM: 'dumb' }, input: '' });
  // process 1 is this script itself: not part of the recording
  const own = (s) => s.split('\n').filter((l) => !l.includes(self) && !/^( +|root +|4 \S +0 +)1 /.test(l)).join('\n');
  cases.push({ cmd: real, ...more, up, now, stdout: own(r.stdout.replace(/\r/g, '')), stderr: r.stderr.replace(/^bash: line 1: /gm, 'bash: '), exit: r.status });
};
for (const c of [
  'ps -e', 'ps -A', 'ps -ef', 'ps aux', 'ps ax', 'ps -eF', 'ps -el', 'ps -u op', 'ps -u op -f', 'ps -u nexus-core', 'ps -u 990 u', 'ps -U guard', 'ps -p W1', 'ps -p W1,W2', 'ps -p W1 -p W2 -f', 'ps -fp W1', 'ps W1', 'ps u W1', 'ps -C wardend', 'ps -C wardend -f', 'ps -C nothing', 'ps --ppid 1',
  'ps -o pid,comm -p W1', 'ps -eo pid,user,comm', 'ps -eo pid,ppid,cmd', 'ps -eo user,pid,pcpu,pmem,args', 'ps -o pid= -p W1', 'ps -o pid=ID,comm=NAME -p W1', 'ps -eo pid,stat,ni,pri,tty,comm', 'ps -eo uid,pid,etime,time,comm', 'ps -eo pid,lstart -p W1', 'ps aux --sort=-%cpu', 'ps -eo pid,comm --sort=comm', 'ps -eo pid,comm --sort=-pid', 'ps --no-headers -p W1', 'ps -eo pid,rss,vsz,comm --sort rss',
  'ps -p abc', 'ps -u nobodyhere', 'ps --bogus', 'ps -p 999999', 'ps -o bogus', 'ps -Q', 'ps --help | grep -c ""', 'ps -ef --forest', 'ps axf', 'ps -d', 'ps -N -u op',
  'pgrep wardend', 'pgrep -l wardend', 'pgrep -a wardend', 'pgrep -u op', 'pgrep -u op sleep', 'pgrep -f 90002', 'pgrep -x warden', 'pgrep -x wardend', 'pgrep -c wardend', 'pgrep -n wardend', 'pgrep -o wardend', 'pgrep -v -u root', 'pgrep nothing', 'pgrep', 'pgrep -d, wardend', 'pgrep -lu guard', 'pgrep a-very-long-program-name', 'pgrep -f a-very-long-program-name', 'pgrep -c nothing', 'pgrep -u nobodyhere', 'pgrep -Z x',
  'pkill', 'pkill nothing', 'pkill -Q wardend',
  'top -b -n 1', 'top -bn1 -p W1', 'top -bn1 -u op', 'top -bn1 -o %MEM', 'top -bn1 -o PID', 'top -b -n 1 -p 999999', 'top -bn1 -o bogus', 'top -bn1 -u nobodyhere', 'top -Z',
  'sleep', 'sleep x', 'sleep 0', 'sleep 0.01s', 'sleep -1', 'sleep 0 0', 'sleep 1x',
  'kill -0 W1; echo $?', 'kill 999999', 'kill -l',
]) run(c);
run('ps aux', { cols: 60 });
run('ps -ef', { cols: 70 });
run('ps -e', { cols: 80 });
run('ps -u nexus-core -f', { cols: 200 });
// last: these end some of them
const end = (cmd) => {
  run(cmd);
  cases.at(-1).left = facts().filter((p) => kids.some((k) => k.pid === p.pid) && p.state !== 'Z').map((p) => p.pid);
};
end('setpriv --reuid=1000 --clear-groups kill W1');
end(`setpriv --reuid=1000 --clear-groups bash -c 'kill W1'`);
end(`setpriv --reuid=1000 --clear-groups pkill wardend`);
end('kill W1');
end('pkill -9 -f 90002');
writeFileSync(join(FX, 'processes.json'), JSON.stringify({
  _about: 'What the real process tools print about the processes in "list". Generated by tools/fixtures/gen-processes.mjs. Do not edit by hand.',
  versions: { procps: sh('ps', '--version').trim() }, hz: HZ, boot, memTotal, users, list: lasting, cases,
}, null, 1));
for (const k of kids) {
  try {
    process.kill(k.pid, 'SIGKILL');
  } catch { /* gone already */ }
}
console.log(`${cases.length} cases recorded`);
process.exit(0);
