/**
 * Where the player could walk to from here, and where to stand to use something: for the "Go to" list, so that the
 * game can be played without a mouse or without seeing the way. It walks the same floor as the player: a shut door is
 * a wall here too, so the list never opens anything. Pure maths.
 */
import type { CollisionWorld } from './collision';
import { pickTarget, type InteractTarget } from './interact';
import { PLAYER } from './player';

export interface Spot {
  x: number;
  z: number;
  /** How far it is to walk, in metres. */
  far: number;
}

/** Where to stand, and how to look from there. */
export interface Stand {
  x: number;
  z: number;
  yaw: number;
  pitch: number;
  far: number;
}

const STEP = 0.25;
/** Far more than any place has: a way out of the map must not hang the game. */
const MAX_SPOTS = 60_000;

/** Every place on a grid the player can walk to, nearest first. */
export function walkable(world: CollisionWorld, x: number, z: number): Spot[] {
  const out: Spot[] = [{ x, z, far: 0 }];
  const seen = new Set<string>(['0,0']);
  const at: [number, number][] = [[0, 0]];
  for (let i = 0; i < out.length && out.length < MAX_SPOTS; i++) {
    const [gx, gz] = at[i]!;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const key = `${gx + dx},${gz + dz}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const s = { x: x + (gx + dx) * STEP, z: z + (gz + dz) * STEP, far: out[i]!.far + STEP };
      if (world.overlaps(s.x, s.z, PLAYER.radius)) continue;
      out.push(s);
      at.push([gx + dx, gz + dz]);
    }
  }
  return out;
}

/** The direction from a place to a point, as the player's yaw and pitch. */
export function aim(from: { x: number; z: number }, floor: number, to: readonly [number, number, number]): { yaw: number; pitch: number } {
  const dx = to[0] - from.x;
  const dz = to[2] - from.z;
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.max(-PLAYER.maxPitch, Math.min(PLAYER.maxPitch, Math.atan2(to[1] - floor - PLAYER.eyeStanding, Math.hypot(dx, dz)))) };
}

/** About an arm's length from a thing's surface. */
const COMFORT = 0.8;

/**
 * The best place among `spots` to use `item` from: in front of it, with nothing else in the way of the crosshair.
 * `others`: what can be picked from that place (it depends on the room). Null: it can't be used from any of them.
 */
export function standFor(item: InteractTarget, spots: readonly Spot[], world: CollisionWorld, others: (s: Spot) => readonly InteractTarget[]): Stand | null {
  const near = spots
    .map((s) => ({ s, d: Math.hypot(item.pos[0] - s.x, item.pos[2] - s.z) }))
    .filter(({ d }) => d > 0.35 && d < item.radius + 2)
    .map(({ s, d }) => ({ s, cost: Math.abs(d - Math.min(item.radius, 0.6) - COMFORT) + s.far * 0.02 }))
    .sort((a, b) => a.cost - b.cost);
  for (const { s } of near) {
    const floor = world.groundHeight(s.x, s.z);
    const { yaw, pitch } = aim(s, floor, item.pos);
    const cp = Math.cos(pitch);
    const eye = [s.x, floor + PLAYER.eyeStanding, s.z] as const;
    if (pickTarget(eye, [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp], others(s)) === item.id) return { x: s.x, z: s.z, yaw, pitch, far: s.far };
  }
  return null;
}
