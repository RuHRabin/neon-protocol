/**
 * NeonOS' nano against the real nano 7.2, key by key: the same screens, the same cursor, the same files in the end.
 * Fixtures: nano.json, made by tools/fixtures/gen-screens.py. The two lines of key names at the bottom are left
 * out: ours only names keys that work here (see "its own key list" below).
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Machine, Session, Shell, UserDb, fixedClock } from '../../src/sim/index';
import type { Key, ScreenApp } from '../../src/sim/screen/screen';

const here = dirname(fileURLToPath(import.meta.url));
interface Shot { rows: string[]; inverted: [number, number, number][]; cursor: [number, number] }
const fx = JSON.parse(readFileSync(join(here, 'fixtures/nano.json'), 'utf8')) as { version: string; files: Record<string, string>; scenes: { name: string; command: string; keys: string[]; shots: (Shot | null)[]; files: Record<string, string> }[] };

function open(command: string): { shell: Shell; app: ScreenApp; read(n: string): string } {
  const m = new Machine('box', new UserDb([{ uid: 1000, gid: 1000, name: 'op', home: '/home/op', shell: '/bin/bash' }], [{ gid: 1000, name: 'op', members: [] }]), fixedClock(Date.parse('2089-11-05T02:14:00Z')));
  for (const d of ['/home', '/home/op', '/home/op/sub']) m.vfs.mkdir(d);
  for (const [n, t] of Object.entries(fx.files)) m.vfs.writeFile(`/home/op/${n}`, t);
  for (const n of ['', '/sub', ...Object.keys(fx.files).filter((f) => f !== 'locked.txt').map((f) => `/${f}`)]) m.vfs.setAttrs(`/home/op${n}`, { uid: 1000, gid: 1000 });
  m.vfs.setAttrs('/home/op/locked.txt', { mode: 0o444 });
  const shell = new Shell(new Session(m, 1000));
  const r = shell.execute(command, { prompt: true });
  if (r.waiting?.kind !== 'screen') throw new Error(`no screen: ${JSON.stringify(r)}`);
  r.waiting.app.resize(80, 24);
  return { shell, app: r.waiting.app, read: (n) => m.vfs.readFile(`/home/op/${n}`) };
}

const press = (k: string): Key => (/^\^.$/.test(k) ? { key: k[1]!.toLowerCase(), ctrl: true } : k.startsWith('M-') ? { key: k[2]!.toLowerCase(), alt: true } : { key: k });
// eslint-disable-next-line no-control-regex
const plain = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, '').trimEnd();
/** Stretches of a row in reverse video. */
function inverted(s: string): [number, number][] {
  const out: [number, number][] = [];
  let at = 0;
  let from: number | null = null;
  // eslint-disable-next-line no-control-regex
  for (const part of s.split(/(\x1b\[[0-9;]*m)/)) {
    if (!part.startsWith('\x1b')) at += part.length;
    else if (part === '\x1b[7m') from = at;
    else if (from !== null) {
      out.push([from, at]);
      from = null;
    }
  }
  return out;
}

describe(`nano looks and works like ${fx.version}`, () => {
  for (const sc of fx.scenes) {
    it(sc.name, () => {
      const { shell, app, read } = open(sc.command);
      const see = (step: string, want: Shot | null) => {
        if (!want) {
          expect(app.done, step).toBe(true);
          return;
        }
        expect(app.done, step).toBe(false);
        const rows = app.lines();
        expect(rows).toHaveLength(24);
        expect({ step, rows: rows.slice(0, 22).map(plain), cursor: [app.cursor!.row, app.cursor!.column] }).toEqual({ step, rows: want.rows.slice(0, 22), cursor: want.cursor });
        for (const [y, a, b] of want.inverted) if (y < 22) expect(inverted(rows[y]!)[0], `${step}, row ${y}`).toEqual(a === 0 && b === 80 ? [0, 80] : [a, b]);
      };
      see('start', sc.shots[0]!);
      for (const [i, k] of sc.keys.entries()) {
        if (app.done) break;
        app.key(press(k));
        see(`${i + 1}: ${k}`, sc.shots[i + 1]!);
      }
      expect(shell.wake({ prompt: true })).toMatchObject({ exit: 0 });
      for (const [n, t] of Object.entries(sc.files)) expect(read(n), n).toBe(t);
      for (const [n, t] of Object.entries(fx.files)) if (!sc.files[n]) expect(read(n), n).toBe(t);
    });
  }
});

describe('nano: what is ours', () => {
  it('its own key list names only what works, and keeps Ctrl+W for the browser', () => {
    const { app } = open('nano notes.txt');
    const low = app.lines().slice(-2).map(plain);
    expect(low[0]).toBe('^G Help      ^O Write Out F6 Where Is  ^K Cut       M-U Undo     ^C Location');
    expect(low[1]).toBe('^X Exit      ^R Read File ^\\ Replace   ^U Paste     M-E Redo     ^/ Go To Line');
    app.key({ key: 'F6' });
    expect(plain(app.lines()[21]!)).toBe('Search:');
  });
  it('replaces words one by one, or all of them', () => {
    const { app, read } = open('nano notes.txt');
    const keys = (s: string[]) => s.forEach((k) => app.key(press(k)));
    keys(['^\\', ...'line', 'Enter', ...'row', 'Enter']);
    expect(plain(app.lines()[21]!)).toBe('Replace this instance?');
    keys(['y', 'n', 'a']);
    expect(plain(app.lines()[21]!)).toContain('[ Replaced 2 occurrences ]');
    keys(['^O', 'Enter']);
    expect(read('notes.txt')).toBe('first row\nsecond line\nthird row\n');
  });
  it('puts another file in, takes a paste, and shows its help', () => {
    const { app } = open('nano new.txt');
    ['^R', ...'notes.txt', 'Enter'].forEach((k) => app.key(press(k)));
    expect(plain(app.lines()[3]!)).toBe('third line');
    app.paste!('a\nb');
    expect(app.lines().slice(4, 6).map(plain)).toEqual(['a', 'b']);
    app.key({ key: 'g', ctrl: true });
    expect(plain(app.lines()[0]!)).toContain('nano help text');
    app.key({ key: 'x' });
    expect(plain(app.lines()[5]!)).toBe('b');
  });
});
