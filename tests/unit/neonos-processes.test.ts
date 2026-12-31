/**
 * NeonOS against the real process tools (procps-ng 4.0.4, coreutils, bash): the same list of processes must
 * give the same lines. Fixtures: processes.json, made by tools/fixtures/gen-processes.mjs in a private
 * process namespace. Processes that only live as long as the command itself are left out on both sides.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Machine, Session, Shell, UserDb, fixedClock } from '../../src/sim/index';

const here = dirname(fileURLToPath(import.meta.url));
interface Fact { pid: number; name: string; command: string; uid: number; ppid: number; state: string; nice: number; leader: boolean; threads: number; used: number; startTicks: number; vsz: number; rss: number; shr: number }
interface Case { cmd: string; cols?: number; up: number; now: number; stdout: string; stderr: string; exit: number; left?: number[] }
const fx = JSON.parse(readFileSync(join(here, 'fixtures/processes.json'), 'utf8')) as { versions: { procps: string }; hz: number; memTotal: number; users: { name: string; uid: number }[]; list: Fact[]; cases: Case[] };

function build(c: Case, uid = 0): { shell: Shell; m: Machine } {
  const m = new Machine('s9-core', new UserDb(fx.users.map((u) => ({ uid: u.uid, gid: u.uid, name: u.name, home: '/', shell: '/bin/bash' })), fx.users.map((u) => ({ gid: u.uid, name: u.name, members: [] }))), fixedClock(c.now));
  m.hardware = { processors: 2, memory: fx.memTotal };
  for (const f of fx.list) {
    m.procs.add({
      command: f.command, name: f.name, uid: f.uid, ppid: f.ppid, state: f.state, nice: f.nice, marks: `${f.leader ? 's' : ''}${f.threads > 1 ? 'l' : ''}`, used: f.used, vsz: f.vsz, rss: f.rss, shr: f.shr,
      started: c.now - (c.up - f.startTicks / fx.hz) * 1000,
    }, f.pid);
  }
  m.procs.last = 5000;
  return { shell: new Shell(new Session(m, uid)), m };
}

const known = new Set(fx.list.map((f) => String(f.pid)));
/** Headings, and lines about the recorded processes. */
const lasting = (s: string) => s.split('\n').filter((l) => !/^\s*\S/.test(l) || !/\d/.test(l) || l.trim().split(/\s+/).slice(0, 5).some((w) => known.has(w))).join('\n');
/** Chance: which processor a process ran on last, and how much later than the list its share was worked out. */
const chance = (cmd: string, s: string) => (cmd === 'ps -eF' ? s.replace(/^((?:\S+\s+){6})\d/gm, '$1#') : s).replace(/^(op {12}16(?: {7}1)? |4 T {2}1000 {6}16 {7}1 )\d\d(\.\d)?/gm, '$1##');

describe(`NeonOS lists processes like ${fx.versions.procps}`, () => {
  const plain = fx.cases.filter((c) => !c.cmd.startsWith('top') && !c.cmd.startsWith('setpriv'));
  it.each(plain.map((c, i) => [`${i} ${c.cmd}${c.cols ? ` (${c.cols} columns)` : ''}`, c] as const))('%s', (_n, c) => {
    const { shell, m } = build(c);
    if (c.cols) shell.session.columns = 80; // the recording's terminal stayed 80 wide
    const r = shell.execute(c.cmd, { tty: !!c.cols, stdin: '' });
    const text = (s: 'out' | 'err') => r.events.filter((e) => e.stream === s).map((e) => e.text).join('');
    if (/^p(grep|kill).* -[ZQ]/.test(c.cmd) || /^p(grep|kill) -[ZQ]/.test(c.cmd)) expect(text('err').split('\n')[0]).toBe(c.stderr.split('\n')[0]);
    else expect(text('err')).toBe(c.stderr);
    if (c.cmd.startsWith('ps')) expect(chance(c.cmd, lasting(text('out'))).split('\n')).toEqual(chance(c.cmd, lasting(c.stdout)).split('\n'));
    else expect(text('out')).toBe(c.stdout);
    expect(r.exit).toBe(c.exit);
    if (c.left && c.cmd.startsWith('pkill')) expect(m.procs.all().map((p) => p.pid).filter((p) => known.has(String(p)))).toEqual([11, 12, 13, 14, 15, 16, 17].filter((p) => p !== 12));
  });

  const tops = fx.cases.filter((c) => c.cmd.startsWith('top'));
  it.each(tops.map((c) => [c.cmd, c] as const))('%s', (_n, c) => {
    const { shell } = build(c);
    const r = shell.execute(c.cmd, { tty: false, stdin: '' });
    const text = (s: 'out' | 'err') => r.events.filter((e) => e.stream === s).map((e) => e.text).join('');
    expect(text('err')).toBe(c.stderr);
    expect(r.exit).toBe(c.exit);
    if (c.stderr) return;
    // headings and processes are the same; load, memory and up time are this machine's own
    const table = (s: string) => lasting(s.slice(s.indexOf('    PID USER'))).split('\n');
    expect(table(text('out'))).toEqual(table(c.stdout));
    const shape = (s: string) => s.split('\n').slice(0, 6).map((l) => l.replace(/up .*?,(?= +\d+ user)/, 'up,').replace(/[ \d.]*\d/g, '#').replace(/users?, */, 'user, '));
    expect(shape(text('out'))).toEqual(shape(c.stdout));
  });

  it('others’ processes can’t be ended, own ones can', () => {
    const c = fx.cases.find((x) => x.cmd.includes("bash -c 'kill"))!;
    const { shell, m } = build(c, 1000);
    const err = (line: string) => {
      const r = shell.execute(line, { tty: false });
      return [r.events.filter((e) => e.stream === 'err').map((e) => e.text).join(''), r.exit];
    };
    expect(err('kill 11')).toEqual([c.stderr, c.exit]);
    const p = fx.cases.find((x) => x.cmd.endsWith('pkill wardend'))!;
    expect(err('pkill wardend')).toEqual([p.stderr, p.exit]);
    expect(err('kill 14')).toEqual(['', 0]);
    expect(m.procs.get(14)).toBeUndefined();
    expect(m.procs.get(11)).toBeDefined();
  });
});
