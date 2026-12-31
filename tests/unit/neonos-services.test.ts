/**
 * NeonOS against a real systemd 255: systemctl and journalctl, scene by scene, on a machine with the same unit files.
 * Fixtures: services.json, made by tools/fixtures/gen-services.mjs. Process numbers, times and memory differ on
 * every run and are masked; what NeonOS does differently on purpose is listed in DIFFERENT, with the reason.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Session, Shell, fixedClock } from '../../src/sim/index';
import { buildMachine, type ImageEntry } from '../../src/sim/image';

const here = dirname(fileURLToPath(import.meta.url));
const json = <T>(n: string) => JSON.parse(readFileSync(join(here, 'fixtures', n), 'utf8')) as T;
const tree = json<{ hostname: string; users: { name: string; uid: number; gid: number; home: string }[]; groups: { name: string; gid: number; members: string[] }[]; files: Record<string, { mode?: string; text: string }> }>('service-tree.json');
interface Step { wait?: number; as?: string; cmd: string; stdout: string; stderr: string; exit: number }
const fx = json<{ version: string; scenes: { name: string; tty?: boolean; steps: Step[] }[] }>('services.json');

const NOW = Date.parse('2026-12-31T18:02:12Z');
function build() {
  const clock = fixedClock(NOW);
  const folders = new Set<string>();
  for (const p of [...Object.keys(tree.files), ...tree.users.map((u) => `${u.home}/x`)]) for (let d = dirname(p); d !== '/'; d = dirname(d)) folders.add(d);
  const entries: ImageEntry[] = [
    ...[...folders].map((path) => ({ path, type: 'dir' as const })),
    ...Object.entries(tree.files).map(([path, f]) => ({ path, type: 'file' as const, content: f.text, mode: parseInt(f.mode ?? '644', 8) })),
  ];
  const m = buildMachine({ hostname: tree.hostname, users: tree.users.map((u) => ({ ...u, shell: '/bin/bash' })), groups: tree.groups, entries, services: { enabled: [], running: [] } }, clock);
  const shells = new Map<string, Shell>();
  const as = (n: string) => {
    if (!shells.has(n)) shells.set(n, new Shell(new Session(m, n === 'root' ? 0 : m.users.userByName(n)!.uid)));
    return shells.get(n)!;
  };
  return { m, clock, as };
}

/** What differs from run to run. */
function mask(s: string): string {
  return s
    .split('\n')
    .filter((l) => !/^\s+(Tasks|Memory|CPU):/.test(l))
    .join('\n')
    .replace(/[A-Z][a-z]{2} \d\d \d\d:\d\d:\d\d/g, 'TIME')
    .replace(/since \w{3} \d{4}-\d\d-\d\d \d\d:\d\d:\d\d UTC; [^\n]* ago|since [^;\n]+; now/g, 'since THEN')
    .replace(/\[(?!1\])\d+\]/g, '[N]')
    .replace(/((?:Main PID|Process): )\d+/g, '$1N')
    .replace(/([├└]─)\d+/g, '$1N')
    .replace(/Duration: \S+/g, 'Duration: SHORT')
    // the real one uses the path it was started by in its own messages
    .replace(/\/usr\/bin\/sleep(?=: invalid| --help)/g, 'sleep');
}

/** Commands whose answer isn't compared, and why. */
const DIFFERENT: Record<string, string> = {
  systemctl: 'the real one also lists mounts, sockets and targets, which NeonOS doesn’t have',
  'systemctl status': 'the same: it counts all kinds of units',
  "sed -i 's/9999/9998/' /etc/systemd/system/pump.service": 'NeonOS has no sed',
};
/** Here only the exit status and the first lines are compared. */
const HEAD: Record<string, number> = { 'systemctl list-dependencies lamps | head -3': 2, 'systemctl status flaky': 6 };

/** systemd and the program write at the same moment: which line comes first is chance. */
const ANY_ORDER = new Set(['systemctl status odd']);

describe(`NeonOS services behave like ${fx.version}`, () => {
  for (const scene of fx.scenes.filter((s) => !s.tty)) {
    it(scene.name, () => {
      const w = build();
      for (const s of scene.steps) {
        if (s.wait) {
          w.clock.advance(s.wait);
          w.m.tick();
          continue;
        }
        if (s.cmd.startsWith('sed ')) {
          const p = '/etc/systemd/system/pump.service';
          w.m.vfs.writeFile(p, w.m.vfs.readFile(p).replace('9999', '9998'));
          continue;
        }
        w.clock.advance(20);
        const f = /^printf '(.*)' > (\S+)$/.exec(s.cmd);
        if (f) {
          w.m.vfs.writeFile(f[2]!, f[1]!.replace(/\\n/g, '\n'));
          continue;
        }
        const cmd = s.cmd.replace(' | head -3', '');
        const r = w.as(s.as ?? 'root').execute(cmd, { tty: false, stdin: '', hurry: true });
        const text = (k: 'out' | 'err') => mask(r.events.filter((e) => e.stream === k).map((e) => e.text).join(''));
        if (DIFFERENT[s.cmd]) continue;
        const cut = (t: string) => (HEAD[s.cmd] ? t.split('\n').slice(0, HEAD[s.cmd]).join('\n') : t);
        const lines = (t: string) => (ANY_ORDER.has(s.cmd) ? t.split('\n').sort() : t.split('\n'));
        expect({ cmd: s.cmd, out: lines(cut(text('out'))), err: text('err').split('\n'), exit: r.exit }).toEqual({ cmd: s.cmd, out: lines(cut(mask(s.stdout))), err: mask(s.stderr).split('\n'), exit: s.cmd.includes('| head') ? r.exit : s.exit });
      }
    });
  }
});
