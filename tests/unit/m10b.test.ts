/** M10b: accessibility. Where "Go to" can go, and where it can't; looking with keys; the new settings; colours that can be read. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LOCATIONS } from '../../src/app/locations';
import { DEFAULT_SETTINGS, LIMITS, parseSettings, UI_SCALES } from '../../src/engine/settings';
import { CollisionWorld } from '../../src/game/collision';
import { pickTarget } from '../../src/game/interact';
import { PLAYER, PlayerController } from '../../src/game/player';
import { aim, standFor, walkable, type Spot } from '../../src/game/reach';
import { zoneAt, type InteractableMeta } from '../../src/world/locations/meta';

const box = (x: number, z: number, w: number, d: number, door?: string) => ({ c: [x, z] as [number, number], h: [w, d] as [number, number], a: 0, ...(door ? { door } : {}) });
/** Two rooms of 4 m by 4 m side by side, with a door of 1.2 m between them. */
const rooms = () => new CollisionWorld([box(0, -2.1, 4.2, 0.1), box(0, 2.1, 4.2, 0.1), box(-4.1, 0, 0.1, 2.2), box(4.1, 0, 0.1, 2.2), box(0, -1.3, 0.1, 0.7), box(0, 1.3, 0.1, 0.7), box(0, 0, 0.05, 0.6, 'door')]);

describe('where one can walk', () => {
  it('a shut door is a wall, an open one isn’t', () => {
    const w = rooms();
    expect(walkable(w, -2, 0).some((s) => s.x > 0.5)).toBe(false);
    w.openDoors.add('door');
    const spots = walkable(w, -2, 0);
    expect(spots.some((s) => s.x > 3)).toBe(true);
    expect(spots.every((s) => !w.overlaps(s.x, s.z, PLAYER.radius))).toBe(true);
    for (let i = 1; i < spots.length; i++) expect(spots[i]!.far).toBeGreaterThanOrEqual(spots[i - 1]!.far);
  });
  it('a place without walls comes to an end all the same', () => expect(walkable(new CollisionWorld([]), 0, 0).length).toBeLessThan(70_000));
});

describe('where to stand', () => {
  const thing = { id: 'thing', pos: [-3.7, 1.2, 0] as [number, number, number], radius: 0.3 };
  it('in front of it, looking at it', () => {
    const w = rooms();
    const s = standFor(thing, walkable(w, -1, 1), w, () => [thing])!;
    expect(Math.hypot(s.x + 3.7, s.z)).toBeLessThan(1.8);
    const look = aim(s, 0, thing.pos);
    expect([s.yaw, s.pitch]).toEqual([look.yaw, look.pitch]);
    expect(s.pitch).toBeLessThan(0);
  });
  it('not through a wall, and not where something else is in front', () => {
    const w = rooms();
    expect(standFor(thing, walkable(w, 2, 0), w, () => [thing])).toBeNull();
    const all = { id: 'curtain', pos: [-3.5, 1.3, 0] as [number, number, number], radius: 3 };
    expect(standFor(thing, walkable(w, -1, 1), w, () => [all, { ...thing, pos: [-9, 1.2, 0] }])).toBeNull();
  });
});

describe.each(Object.entries(LOCATIONS))('%s', (id, kit) => {
  const m = JSON.parse(readFileSync(`public/models/${id}/${id}-meta.json`, 'utf8'));
  const items: InteractableMeta[] = [...m.interactables, ...kit.interactables];
  const world = (open: boolean) => {
    const w = new CollisionWorld([...m.colliders, ...kit.colliders], m.ramps);
    if (open) for (const d of [...m.doors.map((x: { id: string }) => x.id), ...kit.doors]) w.openDoors.add(d);
    return w;
  };
  const zone = (s: { x: number; z: number }) => zoneAt(m.zones, s.x, s.z)?.id;
  it('everything that can be used has a place to use it from, once the doors are open', () => {
    const w = world(true);
    const spots = walkable(w, m.spawn.pos[0], m.spawn.pos[2]);
    const others = (s: Spot) => items.filter((o) => o.kind === 'door' || o.zone === zone(s));
    for (const i of items) {
      const s = standFor(i, i.kind === 'door' ? spots : spots.filter((x) => zone(x) === i.zone), w, others);
      expect(s, i.id).not.toBeNull();
      const cp = Math.cos(s!.pitch);
      expect(pickTarget([s!.x, w.groundHeight(s!.x, s!.z) + PLAYER.eyeStanding, s!.z], [-Math.sin(s!.yaw) * cp, Math.sin(s!.pitch), -Math.cos(s!.yaw) * cp], others({ ...s! }))).toBe(i.id);
    }
  });
  it('shut doors keep rooms off the list', () => {
    const shut = new Set(walkable(world(false), m.spawn.pos[0], m.spawn.pos[2]).map(zone));
    const open = new Set(walkable(world(true), m.spawn.pos[0], m.spawn.pos[2]).map(zone));
    expect(shut.size).toBeLessThan(open.size);
  });
});

describe('looking with keys', () => {
  it('turns at one speed, whatever the mouse is set to, and stops at straight up', () => {
    const [a, b] = [0.2, 3].map((sensitivity) => new PlayerController({ sensitivity, invertY: sensitivity > 1, headBob: false }));
    for (const p of [a!, b!]) for (let i = 0; i < 30; i++) p.turn(1 / 30, 1, -1);
    expect(a!.yaw).toBeCloseTo(-PLAYER.turnKeys, 5);
    expect(a!.yaw).toBe(b!.yaw);
    expect(a!.pitch).toBe(b!.pitch);
    expect(a!.pitch).toBeGreaterThan(0);
    for (let i = 0; i < 300; i++) a!.turn(1 / 30, 0, -1);
    expect(a!.pitch).toBe(PLAYER.maxPitch);
  });
});

describe('settings', () => {
  it('older settings keep what they had and get the defaults', () => {
    const s = parseSettings({ fov: 80, termFont: 22 });
    expect(s).toEqual({ ...DEFAULT_SETTINGS, fov: 80, termFont: 22 });
    expect(s).toMatchObject({ uiScale: 1, contrast: false, arrows: 'walk', holdDoors: true });
  });
  it('odd values are refused', () => {
    expect(parseSettings({ uiScale: 9, contrast: 'yes', arrows: 'fly', holdDoors: 0, termFont: 99 })).toMatchObject({ uiScale: 1, contrast: false, arrows: 'walk', holdDoors: true, termFont: LIMITS.termFont[1] });
    for (const uiScale of UI_SCALES) expect(parseSettings({ uiScale }).uiScale).toBe(uiScale);
  });
});

describe('colours', () => {
  const css = readFileSync('src/ui/styles/tokens.css', 'utf8');
  const lum = (hex: string) => {
    const [r, g, b] = (hex.length === 4 ? [...hex.slice(1)].map((c) => c + c) : hex.slice(1).match(/../g)!).map((c) => parseInt(c, 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const ratio = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  it.each([':root {', ':root.np-contrast {'])('every text colour of %s is readable on a panel (4.5:1, high contrast 7:1)', (block) => {
    const part = css.slice(css.indexOf(block), css.indexOf('}', css.indexOf(block)));
    const min = block.includes('contrast') ? 7 : 4.5;
    for (const [, name, hex] of part.matchAll(/--np-(text|text-dim|text-faint|cyan|amber|green|magenta): (#[0-9a-f]{3,6});/g)) expect(ratio(hex!, '#0c111a'), `${name} ${hex}`).toBeGreaterThanOrEqual(min);
  });
  it('no interface text has a size that ignores the text-size setting', () => {
    for (const f of ['hud', 'mission', 'screens', 'terminal', 'base']) {
      const fixed = [...readFileSync(`src/ui/styles/${f}.css`, 'utf8').matchAll(/(?<!-)font(?:-size)?: [^;]*?\b\d+px[^;]*;/g)].map((x) => x[0]).filter((x) => !x.includes('--np-ui') && !x.includes('clamp('));
      expect(fixed, f).toEqual([]);
    }
  });
});
