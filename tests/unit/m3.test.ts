/**
 * M3a: first-person movement, collision, doors, interaction, settings, and the real
 * Hideout metadata produced by tools/blender/hideout.py.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { CollisionWorld, type Obb } from '../../src/game/collision';
import { PlayerController, PLAYER } from '../../src/game/player';
import { Door, HOLD_SECONDS } from '../../src/game/doors';
import { pickTarget, REACH } from '../../src/game/interact';
import { DEFAULT_SETTINGS, parseSettings, wantsReducedMotion } from '../../src/engine/settings';
import { parseHideoutMeta, pickFiles, zoneAt } from '../../src/world/locations/hideout/meta';
import { parseResume } from '../../src/app/explore';
import { INTERACTABLES, ZONE_LABELS } from '../../src/content/hideout/interactables';

const opts = { sensitivity: 1, invertY: false, headBob: true };
const still = { forward: 0, right: 0, sprint: false, crouch: false };
const fwd = { ...still, forward: 1 };

function walk(p: PlayerController, w: CollisionWorld, seconds: number, input = fwd, dt = 1 / 60): void {
  for (let t = 0; t < seconds; t += dt) p.step(dt, input, w);
}

describe('CollisionWorld', () => {
  const wall: Obb = { c: [0, -5], h: [5, 0.15], a: 0 };
  it('stops a circle at a wall', () => {
    const w = new CollisionWorld([wall]);
    const [x, z] = w.resolve(0, -4.7, 0.3);
    expect(x).toBeCloseTo(0);
    expect(z).toBeCloseTo(-4.55); // wall face at −4.85, circle centre one radius in front
  });
  it('slides along a wall instead of sticking', () => {
    const w = new CollisionWorld([wall]);
    const p = new PlayerController(opts);
    p.place(0, -3, Math.PI / 4); // facing diagonally into the wall (forward-left)
    walk(p, w, 3);
    expect(p.z).toBeGreaterThan(-4.86 + PLAYER.radius - 0.01);
    expect(p.x).toBeLessThan(-2); // kept moving sideways
  });
  it('handles rotated boxes', () => {
    const w = new CollisionWorld([{ c: [0, 0], h: [1, 0.1], a: Math.PI / 4 }]);
    // a point on the box's long axis, inside: pushed out along the box normal
    const [x, z] = w.resolve(0.3, 0.3, 0.2);
    expect(w.overlaps(x, z, 0.199)).toBe(false);
  });
  it('a centre inside a box leaves through the nearest face', () => {
    const w = new CollisionWorld([{ c: [0, 0], h: [2, 0.5], a: 0 }]);
    const [x, z] = w.resolve(0.5, 0.4, 0.3);
    expect(x).toBeCloseTo(0.5);
    expect(z).toBeCloseTo(0.8);
  });
  it('ignores the leaf of an open door', () => {
    const w = new CollisionWorld([{ c: [0, 0], h: [0.7, 0.2], a: 0, door: 'd' }]);
    expect(w.overlaps(0, 0.3, 0.3)).toBe(true);
    w.openDoors.add('d');
    expect(w.overlaps(0, 0.3, 0.3)).toBe(false);
    expect(w.overlaps(0, 0.3, 0.3, 'd')).toBe(true); // asking about the door itself still sees it
  });
  it('raises the floor on ramps', () => {
    const w = new CollisionWorld([], [{ min: [-1, 0], max: [1, 2], axis: 'z', from: 0, to: 2, h0: 0, h1: 1 }]);
    expect(w.groundHeight(0, -1)).toBe(0);
    expect(w.groundHeight(0, 1)).toBeCloseTo(0.5);
    expect(w.groundHeight(0, 2)).toBeCloseTo(1);
  });
});

describe('PlayerController', () => {
  const open = new CollisionWorld([]);
  it('accelerates to walking speed and brakes to a stop', () => {
    const p = new PlayerController(opts);
    walk(p, open, 1);
    expect(p.speed).toBeCloseTo(PLAYER.walk, 1);
    walk(p, open, 1, still);
    expect(p.speed).toBe(0);
  });
  it('yaw 0 walks toward −z; strafing right goes +x', () => {
    const p = new PlayerController(opts);
    walk(p, open, 1);
    expect(p.z).toBeLessThan(-1.5);
    expect(Math.abs(p.x)).toBeLessThan(1e-6);
    const q = new PlayerController(opts);
    walk(q, open, 1, { ...still, right: 1 });
    expect(q.x).toBeGreaterThan(1.5);
  });
  it('sprints only forward, crouches slower and lower', () => {
    const p = new PlayerController(opts);
    walk(p, open, 1.5, { ...fwd, sprint: true });
    expect(p.speed).toBeCloseTo(PLAYER.sprint, 1);
    const back = new PlayerController(opts);
    walk(back, open, 1.5, { ...still, forward: -1, sprint: true });
    expect(back.speed).toBeCloseTo(PLAYER.walk, 1);
    const c = new PlayerController(opts);
    walk(c, open, 1.5, { ...fwd, crouch: true });
    expect(c.speed).toBeCloseTo(PLAYER.crouchSpeed, 1);
    expect(c.eye(true)[1]).toBeCloseTo(PLAYER.eyeCrouched, 2);
  });
  it('diagonal movement is not faster', () => {
    const p = new PlayerController(opts);
    walk(p, open, 1.5, { ...fwd, right: 1 });
    expect(p.speed).toBeCloseTo(PLAYER.walk, 1);
  });
  it('clamps pitch, wraps yaw, honours invert and sensitivity', () => {
    const p = new PlayerController(opts);
    p.look({ dx: 0, dy: -100000 });
    expect(p.pitch).toBeCloseTo(PLAYER.maxPitch);
    p.look({ dx: 100000, dy: 0 });
    expect(Math.abs(p.yaw)).toBeLessThanOrEqual(Math.PI);
    const inv = new PlayerController({ ...opts, invertY: true, sensitivity: 2 });
    inv.look({ dx: 0, dy: 10 });
    expect(inv.pitch).toBeCloseTo(10 * PLAYER.look * 2);
  });
  it('does not tunnel through a thin wall on a long frame', () => {
    const w = new CollisionWorld([{ c: [0, -1], h: [5, 0.05], a: 0 }]);
    const p = new PlayerController(opts);
    p.vz = -40; // absurd speed
    p.step(0.05, fwd, w);
    expect(p.z).toBeGreaterThan(-1);
  });
  it('head-bob is off when disabled or with reduced motion', () => {
    const p = new PlayerController(opts);
    walk(p, open, 1.3);
    const off = new PlayerController({ ...opts, headBob: false });
    walk(off, open, 1.3);
    expect(off.eye()[1]).toBe(PLAYER.eyeStanding);
    expect(p.eye(true)[1]).toBe(PLAYER.eyeStanding);
  });
});

describe('Door', () => {
  it('press-doors open, and close only with a clear doorway', () => {
    const d = new Door('d', 'press');
    expect(d.press(true)).toBe(true);
    for (let i = 0; i < 60; i++) d.update(1 / 60);
    expect(d.passable).toBe(true);
    expect(d.press(false)).toBe(false);
    expect(d.target).toBe(1);
    expect(d.press(true)).toBe(true);
    for (let i = 0; i < 60; i++) d.update(1 / 60);
    expect(d.open).toBe(0);
  });
  it('hold-doors need E held for the full time, then stay open', () => {
    const d = new Door('g', 'hold');
    expect(d.press(true)).toBe(false);
    d.holdStep(HOLD_SECONDS * 0.6, true);
    d.holdStep(0.5, false); // let go: progress drains
    expect(d.hold).toBeLessThan(0.6);
    let opened = false;
    for (let t = 0; t < HOLD_SECONDS + 0.1; t += 1 / 60) opened = d.holdStep(1 / 60, true) || opened;
    expect(opened).toBe(true);
    expect(d.target).toBe(1);
    expect(d.holdStep(1, false)).toBe(false);
  });
  it('eases between 0 and 1', () => {
    const d = new Door('d', 'press');
    expect(d.eased).toBe(0);
    d.open = 0.5;
    expect(d.eased).toBeCloseTo(0.5);
    d.open = 1;
    expect(d.eased).toBe(1);
  });
});

describe('pickTarget', () => {
  const t = [
    { id: 'near', pos: [0, 1.5, -1.5] as [number, number, number], radius: 0.4 },
    { id: 'far', pos: [0, 1.5, -5] as [number, number, number], radius: 0.4 },
    { id: 'side', pos: [1.5, 1.5, -1.5] as [number, number, number], radius: 0.4 },
  ];
  it('picks what the crosshair is on, within reach', () => {
    expect(pickTarget([0, 1.5, 0], [0, 0, -1], t)).toBe('near');
    expect(pickTarget([0, 1.5, 0], [0, 0, -1], t.slice(1))).toBe(null); // 'far' is out of reach
    expect(pickTarget([0, 1.5, 0], [0, 0, 1], t)).toBe(null); // behind
    const d = Math.SQRT1_2;
    expect(pickTarget([0, 1.5, 0], [d, 0, -d], t)).toBe('side');
  });
  it('reach is measured to the surface', () => {
    expect(pickTarget([0, 1.5, 0], [0, 0, -1], [{ id: 'x', pos: [0, 1.5, -(REACH + 0.3)], radius: 0.4 }])).toBe('x');
  });
});

describe('settings', () => {
  it('defaults, clamps and ignores junk', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('nope')).toEqual(DEFAULT_SETTINGS);
    const s = parseSettings({ sensitivity: 99, fov: 10, master: -1, invertY: 'yes', motion: 'wild', termFont: 17.6 });
    expect(s.sensitivity).toBe(3);
    expect(s.fov).toBe(60);
    expect(s.master).toBe(0);
    expect(s.invertY).toBe(false);
    expect(s.motion).toBe('system');
    expect(s.termFont).toBe(18);
    expect(parseSettings({ fov: Number.NaN }).fov).toBe(DEFAULT_SETTINGS.fov);
  });
  it('reduced motion follows the system unless overridden', () => {
    expect(wantsReducedMotion(DEFAULT_SETTINGS, true)).toBe(true);
    expect(wantsReducedMotion({ ...DEFAULT_SETTINGS, motion: 'full' }, true)).toBe(false);
    expect(wantsReducedMotion({ ...DEFAULT_SETTINGS, motion: 'reduced' }, false)).toBe(true);
  });
  it('resume points are validated', () => {
    expect(parseResume({ x: 1, z: 2, yaw: 0.5, doors: ['door_gen', '../x', 7] })).toEqual({ x: 1, z: 2, yaw: 0.5, doors: ['door_gen'] });
    expect(parseResume({ x: 1e9, z: 0, yaw: 0 })).toBeNull();
    expect(parseResume(null)).toBeNull();
  });
});

describe('hideout metadata (real file)', () => {
  const raw = JSON.parse(readFileSync('public/models/hideout/hideout-meta.json', 'utf8'));
  const meta = parseHideoutMeta(raw);
  const world = new CollisionWorld(meta.colliders, meta.ramps);

  it('parses and has all seven zones (six rooms, and the corridor beyond the hatch since M5)', () => {
    expect(meta.zones.map((z) => z.id).sort()).toEqual(['beyond', 'bunk', 'gen', 'hatch', 'ops', 'stair', 'work']);
    for (const z of meta.zones) expect(ZONE_LABELS[z.id]).toBeTruthy();
  });
  it('rejects a damaged file', () => {
    expect(() => parseHideoutMeta({ ...raw, colliders: [{ c: [0], h: [1, 1] }] })).toThrow(/collider/);
    expect(() => parseHideoutMeta({ ...raw, lightmaps: { Static_ops: { high: '../../etc/passwd', low: 'x.png' } } })).toThrow(/lightmap/);
    expect(pickFiles({ scene: 'https://evil.example/x.glb', meta: 'hideout-meta.json' })).toEqual({ meta: 'hideout-meta.json' });
  });
  it('every interactable has text, sits in its own zone, and is reachable from open floor', () => {
    for (const i of meta.interactables) {
      expect(INTERACTABLES[i.id], i.id).toBeTruthy();
      if (i.kind !== 'door') expect(zoneAt(meta.zones, i.pos[0], i.pos[2])?.id, i.id).toBe(i.zone);
      // some standing spot within reach must be free of colliders
      let reachable = false;
      for (let a = 0; a < 32 && !reachable; a++) {
        for (const r of [0.6, 0.9, 1.2, 1.5]) {
          const x = i.pos[0] + Math.cos((a / 32) * Math.PI * 2) * (r + i.radius);
          const z = i.pos[2] + Math.sin((a / 32) * Math.PI * 2) * (r + i.radius);
          if (!world.overlaps(x, z, PLAYER.radius) && zoneAt(meta.zones, x, z)) {
            reachable = true;
            break;
          }
        }
      }
      expect(reachable, `${i.id} has no free spot within reach`).toBe(true);
    }
  });
  it('the spawn is free, and on the stairwell floor', () => {
    const [x, , z] = meta.spawn.pos;
    expect(world.overlaps(x, z, PLAYER.radius)).toBe(false);
    expect(zoneAt(meta.zones, x, z)?.id).toBe('stair');
  });
  it('every zone can be walked to from the spawn (doors open)', () => {
    for (const d of meta.doors) world.openDoors.add(d.id);
    // flood fill on a 0.2 m grid of free standing spots
    const step = 0.2;
    const key = (x: number, z: number) => `${Math.round(x / step)},${Math.round(z / step)}`;
    const seen = new Set<string>();
    const q: [number, number][] = [[meta.spawn.pos[0], meta.spawn.pos[2]]];
    seen.add(key(...q[0]!));
    const reached = new Set<string>();
    while (q.length) {
      const [x, z] = q.pop()!;
      const zn = zoneAt(meta.zones, x, z);
      if (zn) reached.add(zn.id);
      for (const [dx, dz] of [[step, 0], [-step, 0], [0, step], [0, -step]] as const) {
        const nx = x + dx;
        const nz = z + dz;
        const k = key(nx, nz);
        if (seen.has(k) || Math.abs(nx) > 30 || Math.abs(nz) > 30) continue;
        seen.add(k);
        if (!world.overlaps(nx, nz, PLAYER.radius)) q.push([nx, nz]);
      }
    }
    expect([...reached].sort()).toEqual(['beyond', 'bunk', 'gen', 'hatch', 'ops', 'stair', 'work']);
    // and nothing leaks outside the building
    expect(seen.size).toBeLessThan(40000);
    for (const d of meta.doors) world.openDoors.delete(d.id);
  });
  it('closed doors seal their rooms', () => {
    const step = 0.2;
    const key = (x: number, z: number) => `${Math.round(x / step)},${Math.round(z / step)}`;
    const seen = new Set<string>();
    const q: [number, number][] = [[meta.spawn.pos[0], meta.spawn.pos[2]]];
    const reached = new Set<string>();
    while (q.length) {
      const [x, z] = q.pop()!;
      const zn = zoneAt(meta.zones, x, z);
      if (zn) reached.add(zn.id);
      for (const [dx, dz] of [[step, 0], [-step, 0], [0, step], [0, -step]] as const) {
        const k = key(x + dx, z + dz);
        if (seen.has(k) || Math.abs(x + dx) > 30 || Math.abs(z + dz) > 30) continue;
        seen.add(k);
        if (!world.overlaps(x + dx, z + dz, PLAYER.radius)) q.push([x + dx, z + dz]);
      }
    }
    expect(reached.has('gen')).toBe(false);
    expect(reached.has('bunk')).toBe(false);
    expect(reached.has('beyond')).toBe(false); // the blast hatch
    expect(reached.has('work')).toBe(true); // the workshop is an open arch
  });
  it('the stairs climb 2 m and the benchmark route is long enough', () => {
    expect(Math.max(...meta.ramps.map((r) => Math.max(r.h0, r.h1)))).toBeCloseTo(2);
    expect(meta.bench.positions.length).toBeGreaterThanOrEqual(8);
  });
});
