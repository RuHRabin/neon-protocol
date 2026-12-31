/**
 * NeonOS against real bash 5.2: scripts, loops, functions, read, test, arithmetic, here-documents and what
 * bash says about mistakes. Fixtures: scripts.json, made by tools/fixtures/gen-scripts.mjs.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Machine, Session, Shell, UserDb, fixedClock } from '../../src/sim/index';

const here = dirname(fileURLToPath(import.meta.url));
const json = <T>(n: string) => JSON.parse(readFileSync(join(here, 'fixtures', n), 'utf8')) as T;
const tree = json<{ entries: { path: string; type: 'dir' | 'file'; content?: string; age: number }[] }>('tree.json');
const fx = json<{ now: number; versions: Record<string, string>; cases: { cmd: string; files?: Record<string, string>; mode?: number; stdout: string; stderr: string; exit: number }[] }>('scripts.json');

function build(files: Record<string, string>, mode: number): Shell {
  const clock = fixedClock(fx.now - 60_000);
  const m = new Machine('fixture', new UserDb(), clock);
  for (const e of tree.entries) {
    if (e.type === 'dir') m.vfs.mkdir(e.path);
    else m.vfs.writeFile(e.path, e.content ?? '');
  }
  for (const [n, text] of Object.entries(files)) {
    m.vfs.writeFile(`/home/op/${n}`, text);
    m.vfs.setAttrs(`/home/op/${n}`, { mode });
  }
  for (const e of [...tree.entries].sort((a, b) => b.path.split('/').length - a.path.split('/').length)) m.vfs.setAttrs(e.path, { mtime: fx.now - e.age * 1000 });
  clock.set(fx.now);
  const sh = new Session(m, 0);
  sh.env.set('HOME', '/home/op');
  sh.cwd = '/home/op';
  sh.env.set('PWD', '/home/op');
  sh.env.delete('OLDPWD');
  return new Shell(sh);
}

describe(`NeonOS runs scripts like ${fx.versions.bash}`, () => {
  for (const c of fx.cases) {
    it(`${c.cmd}${c.files ? `  ${JSON.stringify(Object.values(c.files)[0]!.replace('#!/bin/bash\n', ''))}` : ''}`, () => {
      const r = build(c.files ?? {}, c.mode ?? 0o755).execute(c.cmd, { tty: false, stdin: '' });
      const text = (s: 'out' | 'err') => r.events.filter((e) => e.stream === s).map((e) => e.text).join('');
      // rm goes through a folder in the disk's order, NeonOS by name
      const order = (s: string) => (c.cmd.startsWith('rm -ri racks') ? s.split('? ').sort().join('? ') : s);
      expect({ stdout: text('out'), stderr: order(text('err')), exit: r.exit }).toEqual({ stdout: c.stdout, stderr: order(c.stderr), exit: c.exit });
    });
  }
});
