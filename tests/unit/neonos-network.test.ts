/**
 * NeonOS's network tools against the real ones: tools/fixtures/gen-network.mjs built these
 * machines for real (network namespaces, sshd, users, keys) and recorded every case. Times,
 * interface numbers and transfer rates differ on every run and are masked; the rest must match.
 */
import { describe, expect, it } from 'vitest';
import { Machine, Network, Session, Shell, UserDb, fixedClock } from '../../src/sim/index';
import { ROOT } from '../../src/sim/vfs';
import { fingerprint, privateKeyFile } from '../../src/sim/network/keys';
import treeJson from './fixtures/net-tree.json';
import real from './fixtures/network.json';

interface Case { cmd: string; as?: string; pty?: boolean; input?: string; stdout: string; stderr: string; exit: number }
const tree = treeJson;
const keys = real.keys as Record<string, { hostKey: string; fingerprint: string; user: string }>;

function lab() {
  const net = new Network({ street: 0.05, tower: 0.05 });
  const machines = tree.hosts.map((h) => {
    const m = new Machine(h.name, new UserDb(tree.users.map((u) => ({ ...u, shell: '/bin/bash' })), tree.groups), fixedClock(Date.UTC(2087, 0, 1)));
    m.hostKey = keys[h.name]!.hostKey;
    const uid = (n: string) => (n === 'root' ? 0 : tree.users.find((u) => u.name === n)!.uid);
    m.vfs.mkdir('/etc', ROOT);
    m.vfs.mkdir('/tmp', ROOT);
    m.vfs.writeFile('/etc/hosts', h.hostsFile, ROOT);
    const put = (path: string, content: string, mode: number) => {
      m.vfs.writeFile(path, content, ROOT);
      m.vfs.setAttrs(path, { uid: 1000, gid: 1000, mode });
    };
    for (const e of h.entries) {
      if (e.type === 'dir') m.vfs.mkdir(e.path, ROOT);
      else m.vfs.writeFile(e.path, (e as { content: string }).content, ROOT);
      m.vfs.setAttrs(e.path, { uid: uid(e.owner), gid: uid(e.owner), mode: parseInt(e.mode, 8) });
    }
    put('/home/op/.ssh/id_ed25519', privateKeyFile(keys[h.name]!.user), 0o600);
    put('/home/op/.ssh/id_ed25519.pub', `${keys[h.name]!.user}\n`, 0o644);
    if (h.sshd) put('/home/op/.ssh/authorized_keys', Object.values(keys).map((k) => `${k.user}\n`).join(''), 0o600);
    net.connect(m, { interfaces: h.interfaces, routes: h.routes, forwarding: 'forwarding' in h, ports: h.sshd ? [22] : [] });
    return m;
  });
  return { net, machines, lab: machines[0]! };
}

/** The few cases that use tools NeonOS doesn't have (sed, cut, sort) or lean on them. */
function prepare(cmd: string): { cmd: string; cut: boolean } {
  let c = cmd.replace(/ \| sort"/, '"');
  const cut = / \| cut -c1-10$/.test(c);
  if (cut) c = c.replace(/ \| cut -c1-10$/, '');
  // no true and false in NeonOS yet: commands that end the same way
  c = c.replace('ssh far false', 'ssh far "cd nope 2>/dev/null"');
  c = c.replace(/\btrue\b/, 'cd .').replace(/\bfalse\b/, 'cd nope 2>/dev/null');
  c = c.replace('cut -d" " -f1,2 .ssh/known_hosts 2>/dev/null; ', '');
  return { cmd: c, cut };
}

const mask = (s: string) =>
  s
    .replace(/@if\d+(?=:)/g, '').replace(/^(\w+)(@if\d+)/gm, (_m, a: string, b: string) => a + ' '.repeat(b.length)).replace(/ link-netnsid \d+/g, '')
    .replace(/time=[\d.]+ ms/g, 'time=# ms').replace(/, time \d+ms/g, ', time #ms').replace(/= [\d./]+ ms/g, '= # ms')
    .replace(/^pipe \d+$/gm, 'pipe #')
    .replace(/^.* 0% .*ETA\r?(?=\S)/gm, '').replace(/^(\S+ +100% +\d+ ) .*KB\/s/gm, '$1 #KB/s');

/** Usage texts: NeonOS lists what it has, so only the complaint itself is compared. */
const usage = (s: string) => /^usage:|\nusage:|\n\nUsage\n|^Usage: ip route/i.test(s);

/** Differences that are meant (docs/COMMANDS.md). */
const DIFFERENT: Record<string, string> = {
  'ping -c 1 far lab': 'the real one tries a record route; NeonOS says it takes one machine',
  'exit 1 2; echo $?': 'bash -c gives up its whole script; at a prompt only the line (tested below)',
  'ip route add': 'NeonOS says what is missing instead of printing the whole grammar',
  'ssh far': 'needs a prompt: tested below',
};

const cases = (real.cases as Case[]).filter((c) => !DIFFERENT[c.cmd] && !c.cmd.includes('sed ') && !c.input);

describe('network tools match the real ones', () => {
  it('has a full set of recordings', () => {
    expect(real.cases.length).toBeGreaterThanOrEqual(300);
    expect(cases.length).toBeGreaterThanOrEqual(real.cases.length - 9);
  });

  it.each(cases.map((c, i) => [`${i} ${c.as ?? 'op'}${c.pty ? ' (terminal)' : ''}: ${c.cmd}`, c] as const))('%s', (_n, c) => {
    const l = lab();
    const sh = new Shell(new Session(l.lab, c.as === 'root' ? 0 : 1000));
    if (c.as === 'root') sh.session.cwd = '/';
    const p = prepare(c.cmd);
    const r = sh.execute(p.cmd, { tty: c.pty ?? false, login: c.pty ?? false, stdin: c.pty ? null : '' });
    // exit at the lab's own prompt says logout, which a real script doesn't
    if (r.effects.includes('leave')) r.events.pop();
    const text = (s: 'out' | 'err') => r.events.filter((e) => e.stream === s).map((e) => e.text).join('');
    const err = text('err').replace(/^bash: line \d+: /gm, 'bash: ');
    if (c.pty) {
      expect(mask(r.events.map((e) => e.text).join('')).split('\n').sort()).toEqual(mask(c.stdout.replace(/\^@[\b]*/g, '')).split('\n').sort());
    } else if (usage(c.stderr) || usage(c.stdout)) {
      const first = c.stderr.split('\n')[0]!;
      if (!/^usage/i.test(first)) expect(err.split('\n')[0]).toBe(first);
      else expect(err).toMatch(/^usage/i);
    } else {
      const out = p.cut ? text('out').replace(/^(.{10}).*$/gm, '$1') : text('out');
      const want = c.cmd.includes('cut -d') ? c.stdout.replace('far ssh-ed25519\n', '') : c.stdout;
      const sort = (s: string) => (c.cmd.includes('find box') ? s.split('\n').sort().join('\n') : s);
      expect(sort(mask(out))).toBe(sort(mask(want)));
      // a folder's files come in no fixed order from the real scp
      expect(mask(err).split('\n').sort()).toEqual(mask(c.stderr).split('\n').sort());
    }
    expect(r.exit).toBe(c.exit);
  });

  it('computes the same fingerprints as ssh-keygen', () => {
    for (const k of Object.values(keys)) expect(fingerprint(k.hostKey)).toBe(k.fingerprint);
  });

  it('refuses a machine whose key has changed, in ssh’s own words, and ssh-keygen -R forgets it', () => {
    const c = (real.cases as Case[]).find((x) => x.cmd.includes('sed ') && !x.cmd.includes('ssh-keygen'))!;
    const l = lab();
    const sh = new Shell(new Session(l.lab, 1000));
    l.lab.vfs.writeFile('/home/op/.ssh/known_hosts', `far ${keys.gate!.hostKey}\n`, { uid: 1000, gids: [1000] });
    const r = sh.execute('ssh far hostname', { tty: false });
    expect(r.exit).toBe(255);
    expect(r.events).toEqual([{ stream: 'err', text: c.stderr }]);
    const f = sh.execute("ssh-keygen -f '/home/op/.ssh/known_hosts' -R 'far'; ssh far hostname 2>/dev/null");
    const fixed = (real.cases as Case[]).find((x) => x.cmd.includes('sed ') && x.cmd.includes('ssh-keygen'))!;
    expect(`gate\n${f.events.map((e) => e.text).join('')}`).toBe(fixed.stdout);
  });
});
