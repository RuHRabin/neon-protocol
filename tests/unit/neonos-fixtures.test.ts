/**
 * NeonOS against real bash 5.2 + GNU coreutils 9.4 (C.UTF-8, UTC).
 * Fixtures: tests/unit/fixtures/coreutils.json, made by tools/fixtures/gen-coreutils.mjs.
 * Every case builds the same tree in NeonOS and must produce the same stdout, stderr and exit status.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Machine, Session, Shell, UserDb, fixedClock } from '../../src/sim/index';

const here = dirname(fileURLToPath(import.meta.url));
const tree = JSON.parse(readFileSync(join(here, 'fixtures/tree.json'), 'utf8')) as {
  entries: { path: string; type: 'dir' | 'file'; content?: string; age: number }[];
};
const fx = JSON.parse(readFileSync(join(here, 'fixtures/coreutils.json'), 'utf8')) as {
  now: number;
  versions: Record<string, string>;
  cases: { cmd: string; tty?: boolean; columns?: number; unordered?: boolean; stdout: string; stderr: string; exit: number }[];
};

/** find and grep -r follow disk order on a real system, NeonOS name order: such cases compare their lines as sets. */
const lines = (s: string) => s.split('\n').sort().join('\n');

// eslint-disable-next-line no-control-regex
const stripAnsi = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, '');

function build(): Shell {
  const clock = fixedClock(fx.now - 60_000);
  const m = new Machine('fixture', new UserDb(), clock);
  for (const e of tree.entries) {
    if (e.type === 'dir') m.vfs.mkdir(e.path);
    else m.vfs.writeFile(e.path, e.content ?? '');
  }
  for (const e of [...tree.entries].sort((a, b) => b.path.split('/').length - a.path.split('/').length)) {
    m.vfs.setAttrs(e.path, { mtime: fx.now - e.age * 1000 });
  }
  clock.set(fx.now); // commands run at the same "now" as the real recording
  const sh = new Session(m, 0);
  sh.env.set('HOME', '/home/op');
  sh.cwd = '/home/op';
  sh.env.set('PWD', '/home/op');
  sh.env.delete('OLDPWD');
  return new Shell(sh);
}

describe(`NeonOS matches ${fx.versions.bash} / ${fx.versions.coreutils}`, () => {
  for (const c of fx.cases) {
    it(`${c.cmd}${c.tty ? ` (terminal, ${c.columns ?? 80} columns)` : ''}${c.unordered ? ' (any order)' : ''}`, () => {
      const shell = build();
      if (c.columns) shell.session.columns = c.columns;
      const r = shell.execute(c.cmd, { tty: c.tty === true });
      const out = r.events.filter((e) => e.stream === 'out').map((e) => e.text).join('');
      const err = r.events.filter((e) => e.stream === 'err').map((e) => e.text).join('');
      const order = c.unordered ? lines : (s: string) => s;
      expect({ stdout: order(stripAnsi(out)), stderr: order(err), exit: r.exit }).toEqual({ stdout: order(c.stdout), stderr: order(c.stderr), exit: c.exit });
    });
  }
});
