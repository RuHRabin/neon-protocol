/**
 * Hideout content checks: the ops terminal's machine image is consistent with the story
 * and usable by a beginner.
 */
import { describe, expect, it } from 'vitest';
import { Session, Shell, fixedClock } from '../../src/sim/index';
import { buildMachine } from '../../src/sim/image';
import { HIDEOUT_START, NULL_OPS, loginBanner } from '../../src/content/hideout/null-ops';

const CASCADE = Date.parse('2089-11-02T23:47:00Z');

function boot() {
  const m = buildMachine(NULL_OPS, fixedClock(HIDEOUT_START));
  return { m, shell: new Shell(new Session(m, 1000)) };
}
const out = (shell: Shell, line: string) => shell.execute(line, { tty: false }).events.map((e) => e.text).join('');

describe('null-ops machine', () => {
  it('logs the operator in at home, with the README in reach', () => {
    const { shell } = boot();
    expect(shell.session.cwd).toBe('/home/operator');
    expect(out(shell, 'ls')).toBe('README.txt\nnotes\n');
    expect(out(shell, 'cat README.txt')).toContain('FIRST STEPS');
  });

  it('keeps the story timeline straight', () => {
    const { m } = boot();
    for (const path of m.vfs.listAll()) expect(m.vfs.stat(path).mtime, path).toBeLessThanOrEqual(HIDEOUT_START);
    expect(m.vfs.stat('/home/operator/notes/day-1.txt').mtime).toBeGreaterThan(CASCADE);
    expect(m.vfs.stat('/home/operator/notes/day-2.txt').mtime).toBeGreaterThan(m.vfs.stat('/home/operator/notes/day-1.txt').mtime);
    expect(new Date(HIDEOUT_START).toUTCString()).toMatch(/^Sat, 05 Nov 2089/);
    expect(loginBanner('')).toContain('Sat Nov  5');
  });

  it("keeps Kestrel's files private from the operator", () => {
    const { shell } = boot();
    expect(out(shell, 'ls /home/kestrel')).toContain('Permission denied');
    expect(out(shell, 'cat /home/kestrel/plans.txt')).toContain('Permission denied');
  });

  it('lists programs in /usr/bin as executables, like a real system', () => {
    const { m } = boot();
    for (const name of m.vfs.readdir('/usr/bin')) expect(m.vfs.stat(`/usr/bin/${name}`).mode & 0o111, name).not.toBe(0);
  });

  it('has an /etc/passwd entry for every user', () => {
    const { m } = boot();
    const passwd = m.vfs.readFile('/etc/passwd');
    for (const u of m.users.allUsers()) expect(passwd).toContain(`${u.name}:x:${u.uid}:`);
  });

  it('every directory can be listed by root without errors', () => {
    const { m } = boot();
    const root = new Shell(new Session(m, 0));
    const r = root.execute('ls -laR /', { tty: false });
    expect(r.exit).toBe(0);
    expect(r.events.filter((e) => e.stream === 'err')).toEqual([]);
  });
});
