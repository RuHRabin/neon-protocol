/**
 * M4: NeonOS access times and snapshots; the mission engine; Mission 1 "Cold Boot" checked the
 * way the plan requires — a scripted correct solution passes, an alternative correct method
 * passes, common wrong attempts fail — always by running real commands in the simulated shell.
 */
import { describe, expect, it } from 'vitest';
import { Shell, Session, fixedClock, ROOT } from '../../src/sim/index';
import { buildMachine } from '../../src/sim/image';
import { NULL_OPS, HIDEOUT_START } from '../../src/content/hideout/null-ops';
import { COLD_BOOT } from '../../src/content/hideout/missions/cold-boot';
import { evaluate, newProgress, nextHint, parseProgress, rankFor, shownHints, startMission, bonusLeft, HINT_COST } from '../../src/game/missions/engine';
import { currentCard, reactiveTip } from '../../src/game/tutorial';
import type { MissionEvent } from '../../src/game/missions/types';

function setup() {
  const clock = fixedClock(HIDEOUT_START);
  const machine = buildMachine(NULL_OPS, clock);
  const session = new Session(machine, 1000);
  const shell = new Shell(session);
  const p = newProgress(COLD_BOOT);
  clock.advance(60_000);
  startMission(p, clock.now());
  const events: MissionEvent[] = [];
  const run = (...lines: string[]) => {
    for (const l of lines) {
      clock.advance(1000);
      shell.execute(l);
      events.push(...evaluate(COLD_BOOT, p, { machine, session, world: new Set() }));
    }
  };
  return { clock, machine, session, shell, p, run, events };
}

describe('NeonOS access times', () => {
  it('any read stamps the access time; listing and peeking do not', () => {
    const { machine, run, clock } = setup();
    const before = machine.vfs.stat('/home/operator/README.txt').atime;
    run('ls -la', 'cat /etc/hostname');
    expect(machine.vfs.stat('/home/operator/README.txt').atime).toBe(before);
    machine.vfs.readFile('/home/operator/README.txt', ROOT, { peek: true });
    expect(machine.vfs.stat('/home/operator/README.txt').atime).toBe(before);
    run('cat < README.txt');
    expect(machine.vfs.stat('/home/operator/README.txt').atime).toBe(clock.now());
  });
  it('images start with access time = modification time', () => {
    const { machine } = setup();
    const st = machine.vfs.stat('/var/log/cascade.log');
    expect(st.atime).toBe(st.mtime);
  });
});

describe('NeonOS snapshots', () => {
  it('a machine and session survive a round trip through JSON', () => {
    const { machine, session, run } = setup();
    run('mkdir -p /tmp/a/b', 'echo hello > /tmp/a/b/f.txt', 'cd /tmp/a', 'touch x');
    const json = JSON.parse(JSON.stringify({ vfs: machine.vfs.snapshot(), session: session.snapshot() }));
    const m2 = buildMachine(NULL_OPS, fixedClock(HIDEOUT_START + 999_999));
    m2.vfs.restore(json.vfs);
    const s2 = new Session(m2, 1000);
    s2.restore(json.session);
    expect(m2.vfs.readFile('/tmp/a/b/f.txt')).toBe('hello\n');
    expect(m2.vfs.listAll()).toEqual(machine.vfs.listAll());
    expect(m2.vfs.stat('/tmp/a/x')).toEqual(machine.vfs.stat('/tmp/a/x'));
    expect(s2.cwd).toBe('/tmp/a');
    expect(s2.history).toEqual(session.history);
    // new files after restore get fresh inode numbers
    new Shell(s2).execute('touch y');
    expect(m2.vfs.stat('/tmp/a/y').id).toBeGreaterThan(Math.max(...m2.vfs.listAll().filter((p) => p !== '/tmp/a/y').map((p) => m2.vfs.stat(p).id)));
  });
  it('a damaged snapshot is refused and changes nothing', () => {
    const { machine } = setup();
    const good = machine.vfs.listAll();
    const snap = machine.vfs.snapshot();
    expect(() => machine.vfs.restore({ ...snap, v: 2 })).toThrow();
    expect(() => machine.vfs.restore({ ...snap, nodes: snap.nodes.map((n) => (n[0] === 1 ? [...n.slice(0, 9), [['x', 99999]]] : n)) })).toThrow();
    expect(() => machine.vfs.restore({ ...snap, nodes: snap.nodes.map((n) => (n[0] === 1 ? [...n.slice(0, 9), [['../evil', 2]]] : n)) })).toThrow();
    expect(() => machine.vfs.restore(null)).toThrow();
    expect(machine.vfs.listAll()).toEqual(good);
  });
  it('a damaged session snapshot keeps safe values', () => {
    const { session } = setup();
    session.restore({ uid: 4242, cwd: '/nope', history: [1, 'ls'], lastExit: 'x' });
    expect(session.uid).toBe(1000);
    expect(session.cwd).toBe('/home/operator');
    expect(session.history).toEqual(['ls']);
  });
});

describe('Mission 1 "Cold Boot"', () => {
  it('the intended solution completes every objective in order', () => {
    const { run, p, events } = setup();
    run('pwd', 'ls', 'cat README.txt');
    expect(p.current).toBe(1);
    run('cd notes', 'ls', 'cat day-2.txt', 'cd /opt/echo');
    expect(p.current).toBe(2);
    run('ls', 'cd core', 'ls', 'cat wake.log');
    expect(p.status).toBe('complete');
    expect(events.map((e) => (e.type === 'objective' ? e.objective : 'complete'))).toEqual(['read-readme', 'find-echo', 'read-wake-log', 'complete']);
    expect(p.awardedXp).toBe(150);
  });
  it('alternative correct methods pass too (state, not commands)', () => {
    const { run, p } = setup();
    run('cat < ~/README.txt');
    expect(p.current).toBe(1);
    run('cd ~/../../opt', 'cd echo/core/memory'); // standing deeper inside /opt/echo counts
    expect(p.current).toBe(2);
    run('cat ../wake.log | cat > /dev/null 2>&1 ; true');
    // /dev/null doesn't exist on NeonOS: the redirection fails, but cat already read the log
    expect(p.status).toBe('complete');
  });
  it('common wrong attempts do not complete objectives', () => {
    const { run, p } = setup();
    run('ls README.txt', 'echo README.txt', 'cat readme.txt', 'cat README', 'cat notes');
    expect(p.current).toBe(0);
    run('cat README.txt', 'cd /opt', 'cd ech', 'ls /opt/echo', 'cd /optecho');
    expect(p.current).toBe(1);
    run('cd /opt/echo', 'ls core', 'cat core', 'cat STATUS', 'cat core/heartbeat', 'echo wake.log', 'touch core/wake.log');
    expect(p.status).toBe('active');
    expect(p.current).toBe(2);
  });
  it('a file read before the mission started does not count', () => {
    const clock = fixedClock(HIDEOUT_START);
    const machine = buildMachine(NULL_OPS, clock);
    const session = new Session(machine, 1000);
    new Shell(session).execute('cat README.txt');
    clock.advance(5000);
    const p = newProgress(COLD_BOOT);
    startMission(p, clock.now());
    expect(evaluate(COLD_BOOT, p, { machine, session, world: new Set() })).toEqual([]);
  });
  it('completing applies the world change to the machine', () => {
    const { run, machine } = setup();
    run('cat README.txt', 'cd /opt/echo', 'cat core/wake.log');
    COLD_BOOT.applyOnComplete!(machine);
    expect(machine.vfs.readFile('/opt/echo/STATUS')).toContain('ACTIVE');
    expect(machine.vfs.stat('/home/operator/from-echo.txt').uid).toBe(1000);
  });
  it('every objective has a teaching card and three hints; the last hint is an exact answer that works', () => {
    for (const o of COLD_BOOT.objectives) {
      expect(COLD_BOOT.teach[o.id]).toBeTruthy();
      expect(o.hints).toHaveLength(3);
      expect(o.hints[2]).toMatch(/^Type: {2}/);
    }
    // following only the level-3 hints, in order, finishes the mission
    const { run, p } = setup();
    for (const o of COLD_BOOT.objectives) run(o.hints[2].replace(/^Type: {2}/, ''));
    expect(p.status).toBe('complete');
  });
});

describe('mission engine', () => {
  it('hints go 1→3, then stop; each costs bonus XP; shown hints can be re-read', () => {
    const { p } = setup();
    expect(nextHint(COLD_BOOT, p)?.level).toBe(1);
    expect(nextHint(COLD_BOOT, p)?.level).toBe(2);
    expect(nextHint(COLD_BOOT, p)?.level).toBe(3);
    expect(nextHint(COLD_BOOT, p)).toBeNull();
    expect(shownHints(COLD_BOOT, p)).toHaveLength(3);
    expect(bonusLeft(COLD_BOOT, p)).toBe(COLD_BOOT.xp.bonus - 3 * HINT_COST);
  });
  it('bonus never goes below zero; XP = base + bonus left', () => {
    const { p, run } = setup();
    for (let i = 0; i < 3; i++) nextHint(COLD_BOOT, p);
    run('cat README.txt');
    for (let i = 0; i < 3; i++) nextHint(COLD_BOOT, p);
    expect(bonusLeft(COLD_BOOT, p)).toBe(0);
    run('cd /opt/echo', 'cat core/wake.log');
    expect(p.awardedXp).toBe(COLD_BOOT.xp.base);
  });
  it('a check that throws never completes and never crashes', () => {
    const def = { ...COLD_BOOT, objectives: [{ ...COLD_BOOT.objectives[0]!, check: () => { throw new Error('bug'); } }] };
    const { machine, session } = setup();
    const p = newProgress(def);
    startMission(p, 0);
    expect(evaluate(def, p, { machine, session, world: new Set() })).toEqual([]);
  });
  it('saved progress is validated', () => {
    const p = parseProgress(COLD_BOOT, { status: 'complete', current: 99, hints: { 'read-readme': 7, bogus: 2 }, awardedXp: 1e9 });
    expect(p.current).toBe(3);
    expect(p.hints).toEqual({ 'read-readme': 3 });
    expect(p.awardedXp).toBe(150);
    expect(parseProgress(COLD_BOOT, 'junk').status).toBe('available');
  });
  it('ranks', () => {
    expect(rankFor(0).title).toBe('Recruit');
    expect(rankFor(150).title).toBe('Operator');
    expect(rankFor(149).next).toBe(150);
  });
});

describe('tutorial runner', () => {
  it('shows the card for the current objective', () => {
    const { p, run } = setup();
    expect(currentCard(COLD_BOOT, p)?.title).toMatch(/Where am I/);
    run('cat README.txt');
    expect(currentCard(COLD_BOOT, p)?.title).toMatch(/Moving/);
  });
  it('explains common beginner errors in plain words', () => {
    const { shell } = setup();
    const tip = (line: string) => {
      const r = shell.execute(line);
      return reactiveTip({ line, exit: r.exit, stderr: r.events.filter((e) => e.stream === 'err').map((e) => e.text).join('') });
    };
    expect(tip('LS')).toMatch(/lower case/);
    expect(tip('frobnicate')).toMatch(/help/);
    expect(tip('cat notes')).toMatch(/folder/);
    expect(tip('cat readme.txt')).toMatch(/Tab/);
    expect(tip('cd README.txt')).toMatch(/not a folder/);
    expect(tip('ls /home/kestrel')).toMatch(/permissions/);
    expect(tip('ls')).toBeNull();
  });
});

// ---------------------------------------------------------------- saving
import { GameSession } from '../../src/app/game-session';
import { SAVE_BUDGET_BYTES, SaveError, deleteSlot, exportName, lastSlot, parseSave, readSlot, serializeSave, summaries, writeSlot, type SaveStore } from '../../src/game/save';

function memStore(): SaveStore & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return { map, get: (k) => map.get(k) ?? null, set: (k, v) => void map.set(k, v), remove: (k) => void map.delete(k) };
}

describe('GameSession and saves', () => {
  const at = { x: -1.5, z: 2.25, yaw: 0.7 };
  it('a mission can be saved half-way and finished after reloading', () => {
    let t = 1_000_000;
    const g = GameSession.fresh(() => t);
    g.start(COLD_BOOT.id);
    t += 5000;
    expect(g.run('cat README.txt').events.map((e) => e.type)).toEqual(['objective']);
    g.run('mkdir ~/stash');
    g.run('cd /opt/echo');
    expect(g.active()!.p.current).toBe(2);
    const text = serializeSave(g.toSave(at, ['door_bunk']));
    expect(text.length).toBeLessThan(SAVE_BUDGET_BYTES);

    const g2 = GameSession.fromSave(parseSave(text), () => t + 99_999);
    expect(g2.active()!.def.id).toBe(COLD_BOOT.id);
    expect(g2.active()!.p.current).toBe(2);
    expect(g2.session.cwd).toBe('/opt/echo');
    expect(g2.machine.vfs.isDir('/home/operator/stash')).toBe(true);
    expect(g2.place).toEqual(at);
    expect(g2.doors).toEqual(['door_bunk']);
    // the simulated clock carries on from the save, not from the real time of loading
    expect(g2.machine.clock.now()).toBe(g.machine.clock.now());
    const ev = g2.run('cat core/wake.log').events;
    expect(ev.at(-1)).toMatchObject({ type: 'complete' });
    expect(g2.xp).toBe(150);
    expect([...g2.learned]).toEqual(['pwd', 'ls', 'cd', 'cat']);
    expect(g2.world.has('echo-awake')).toBe(true);
    expect(g2.machine.vfs.readFile('/opt/echo/STATUS')).toContain('ACTIVE');
    expect(g2.nextAvailable()?.id).toBe('hideout-02-lights-out');
  });
  it('a new game offers Mission 1 first', () => {
    const g = GameSession.fresh();
    expect(g.nextAvailable()?.id).toBe(COLD_BOOT.id);
    expect(g.active()).toBeNull();
  });
  it('damaged or foreign files are refused with a readable reason', () => {
    const good = JSON.parse(serializeSave(GameSession.fresh().toSave(at, [])));
    expect(() => parseSave('not json')).toThrow(SaveError);
    expect(() => parseSave('{"hello":1}')).toThrow(/not a NEON PROTOCOL save/);
    expect(() => parseSave(JSON.stringify({ ...good, v: 9 }))).toThrow(/newer version/);
    expect(() => parseSave(JSON.stringify({ ...good, player: { x: 1e6, z: 0, yaw: 0 } }))).toThrow(/position/);
    expect(() => parseSave(JSON.stringify({ ...good, machines: { 'Bad Host!': good.machines['null-ops'] } }))).toThrow(/machine/);
    const broken = { ...good, machines: { 'null-ops': { ...good.machines['null-ops'], vfs: { v: 1, nextId: 2, umask: 18, nodes: [] } } } };
    expect(() => GameSession.fromSave(parseSave(JSON.stringify(broken)))).toThrow(/filesystem/);
  });
  it('three slots, the last one used, summaries, export names', () => {
    const store = memStore();
    expect(lastSlot(store)).toBeNull();
    const g = GameSession.fresh();
    g.start(COLD_BOOT.id);
    writeSlot(store, 2, g.toSave(at, []));
    expect(lastSlot(store)).toBe(2);
    expect(readSlot(store, 2)?.player).toEqual(at);
    expect(readSlot(store, 1)).toBeNull();
    store.set('save:3', '{broken');
    const sums = summaries(store, (id) => (id === COLD_BOOT.id ? 'Cold Boot' : id));
    expect(sums[0]).toBeNull();
    expect(sums[1]?.label).toBe('On: Cold Boot');
    expect(sums[2]?.label).toBe('Damaged save');
    deleteSlot(store, 2);
    expect(lastSlot(store)).toBeNull();
    expect(exportName(g.toSave(at, []))).toMatch(/^neon-protocol-save-[0-9-]+\.json$/);
  });
});
