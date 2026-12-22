/**
 * NeonOS against the real permission tools: GNU coreutils 9.4, findutils 4.9, bash 5.2 and
 * sudo 1.9.15, run as ordinary users in a private root by tools/fixtures/gen-permissions.mjs.
 * Every case builds the same users, files and sudo rules in NeonOS and must give the same stdout,
 * stderr and exit status.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Machine, Session, Shell, UserDb, fixedClock } from '../../src/sim/index';

const here = dirname(fileURLToPath(import.meta.url));
const json = <T>(n: string) => JSON.parse(readFileSync(join(here, 'fixtures', n), 'utf8')) as T;
const tree = json<{
  hostname: string;
  users: { name: string; uid: number; gid: number; home: string }[];
  groups: { name: string; gid: number; members: string[] }[];
  entries: { path: string; type: 'dir' | 'file'; content?: string; age: number; mode: string; owner: string; group: string }[];
}>('perms-tree.json');
const fx = json<{ now: number; versions: Record<string, string>; cases: { cmd: string; as?: string; unordered?: boolean; stdout: string; stderr: string; exit: number }[] }>('permissions.json');

function build(as: string): Shell {
  const clock = fixedClock(fx.now);
  const m = new Machine(tree.hostname, new UserDb(tree.users.map((u) => ({ ...u, shell: '/bin/bash' })), tree.groups), clock);
  // the same rules as "sudoers" in perms-tree.json
  m.sudoers = [
    { who: 'op', run: ['/usr/bin/cat /srv/logs/*', '/usr/bin/chown op /srv/drop/*', '/usr/bin/id', '/srv/tools/open.sh'] },
    { who: 'op', as: ['guard'], run: ['/usr/bin/ls', '/usr/bin/cat'] },
    { who: 'chief', as: ['ALL'], run: ['ALL'] },
  ];
  for (const e of tree.entries) {
    if (e.type === 'dir') m.vfs.mkdir(e.path);
    else m.vfs.writeFile(e.path, e.content ?? '');
  }
  for (const e of [...tree.entries].sort((a, b) => b.path.split('/').length - a.path.split('/').length)) {
    m.vfs.setAttrs(e.path, { mode: parseInt(e.mode, 8), uid: m.users.userByName(e.owner)!.uid, gid: m.users.groupByName(e.group)!.gid, mtime: fx.now - e.age * 1000 });
  }
  return new Shell(new Session(m, m.users.userByName(as)!.uid));
}

const lines = (s: string) => s.split('\n').sort().join('\n');

describe(`NeonOS permissions match ${fx.versions.coreutils} / ${fx.versions.sudo}`, () => {
  for (const c of fx.cases) {
    it(`[${c.as ?? 'op'}] ${c.cmd}`, () => {
      const r = build(c.as ?? 'op').execute(c.cmd, { tty: false });
      const text = (s: 'out' | 'err') => r.events.filter((e) => e.stream === s).map((e) => e.text).join('');
      const order = c.unordered ? lines : (s: string) => s;
      expect({ stdout: order(text('out')), stderr: order(text('err')), exit: r.exit }).toEqual({ stdout: order(c.stdout), stderr: order(c.stderr), exit: c.exit });
    });
  }
});
