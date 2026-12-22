/**
 * Timelines of the Hideout's big world reactions, as pure functions of the seconds since
 * they began. The renderer (hideout.ts) and the sound (explore.ts → soundscape.ts) read the same
 * timeline, so the light and the sound can't drift apart. `e = Infinity` is the finished state
 * (used when a save loads). No three.js here: unit-tested directly.
 */

/** How bright each room's baked light is while the Hideout runs on battery (1 = as baked). */
export const BATTERY_LEVEL: Readonly<Record<string, number>> = { work: 0.45, bunk: 0.6, hatch: 0.75, stair: 0.85 };

/** Mission 2: when each room comes back, in seconds after the breaker is thrown (nearest first). */
export const POWER_SWEEP: readonly (readonly [zone: string, at: number])[] = [
  ['stair', 2.4],
  ['hatch', 3.0],
  ['bunk', 3.6],
  ['work', 4.2],
];

/** Mission 2's timeline events (seconds). */
export const POWER_EVENTS: readonly (readonly [name: string, at: number])[] = [
  ['gen-spin', 0.3],
  ['gen-lit', 0.6],
  ...POWER_SWEEP.map(([z, at]) => [`zone:${z}`, at] as const),
  ['shutter', 4.4],
  ['done', 5.0],
];

/** Mission 5's timeline events (seconds). */
export const HATCH_EVENTS: readonly (readonly [name: string, at: number])[] = [
  ['seal-break', 0.9],
  ['door', 1.1],
  ['done', 3.4],
];

export interface PowerState {
  /** Generator lamps 0..1. */
  genLamp: number;
  /** The bay's light, multiplying whichever lightmap is in use. */
  gen: number;
  /** Has the bay switched to its powered lightmap? */
  genPowered: boolean;
  /** Red emergency beacons 0..1 (they stop once there is mains power). */
  beacons: number;
  /** Per-room light level (rooms not listed are 1). */
  zones: Record<string, number>;
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (x: number) => x * x * (3 - 2 * x);

/**
 * The Hideout's power at `e` seconds after the breaker was thrown (negative: still on battery).
 * The generator lamps stutter as the generator spins up; the bay darkens for a moment as the
 * load comes on, then fills with warm light; the beacons die; the other rooms follow one by one,
 * each with a small surge. Reduced motion keeps the timing but drops the stutter and surge.
 */
export function powerState(e: number, reducedMotion = false): PowerState {
  const zones: Record<string, number> = {};
  if (e < 0) {
    for (const [z, b] of Object.entries(BATTERY_LEVEL)) zones[z] = b;
    return { genLamp: 0, gen: 1, genPowered: false, beacons: 1, zones };
  }
  const ramp = (a: number, d: number) => clamp01((e - a) / d);
  const stutter = reducedMotion || e < 0.6 || e > 2.0 ? 1 : Math.sin(e * 37) * Math.sin(e * 11) > 0.35 ? 0.4 : 1;
  const up = smooth(ramp(0.6, 1.4));
  const genLamp = up * stutter;
  const gen = e < 0.3 ? 1 : e < 0.6 ? 1 - 0.65 * ramp(0.3, 0.3) : 0.35 + 0.65 * up * stutter;
  for (const [z, at] of POWER_SWEEP) {
    const b = BATTERY_LEVEL[z] ?? 1;
    const x = ramp(at, 0.6);
    const surge = reducedMotion || x <= 0 || x >= 1 ? 0 : 0.15 * Math.sin(x * Math.PI);
    zones[z] = b + (1 - b) * smooth(x) + surge;
  }
  return { genLamp, gen, genPowered: e >= 0.6, beacons: 1 - smooth(ramp(0.9, 0.6)), zones };
}

export interface HatchState {
  /** The NEXUS seal's glow 0..1. */
  seal: number;
  /** The hatch room's light, multiplying whichever lightmap is in use. */
  room: number;
  /** Has the room switched to its "hatch open" lightmap? */
  open: boolean;
}

/**
 * Mission 5: the seal fights for a moment, sputters and dies; the room dips as its magenta glow
 * goes; the hatch slides (driven by the door); the corridor's light spills in.
 */
export function hatchState(e: number, reducedMotion = false): HatchState {
  if (e < 0) return { seal: 1, room: 1, open: false };
  const flick = reducedMotion ? 1 - 0.5 * clamp01(e / 0.9) : Math.sin(e * 41) * Math.sin(e * 17) > 0 ? 0.25 + 0.5 * Math.abs(Math.sin(e * 9)) : 1;
  const seal = e < 0.9 ? flick : 0;
  const room = e < 0.9 ? 1 : e < 1.1 ? 1 - 0.4 * clamp01((e - 0.9) / 0.2) : 0.6 + 0.4 * smooth(clamp01((e - 1.1) / 1.6));
  return { seal, room, open: e >= 1.1 };
}

/** Names of the events crossed between two moments of a timeline (prev exclusive, now inclusive). */
export function crossed(events: readonly (readonly [string, number])[], prev: number, now: number): string[] {
  return events.filter(([, at]) => at > prev && at <= now).map(([n]) => n);
}
