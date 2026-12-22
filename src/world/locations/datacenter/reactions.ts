/**
 * Timelines of the Data Center's world reactions, as pure functions of the seconds since they
 * began. The picture (datacenter.ts) and the sound (soundscape.ts) read the same ones. `Infinity`
 * is the finished state, used when a save loads. No three.js here: unit-tested directly.
 */

/** Racks running after each step of the act (nine were left on battery). */
export const RACKS_UP: Readonly<Record<string, number>> = { 'index-online': 14, 'disks-online': 40, 'relay-ours': 75 };
/** Seconds between one rack waking and the next. */
export const RACK_STEP: Readonly<Record<string, number>> = { 'index-online': 0.35, 'disks-online': 0.12, 'relay-ours': 0.05 };

/** Racks in the order they wake: the ones already live, then outwards from the storage server. */
export function wakeOrder(racks: readonly { pos: readonly [number, number, number]; state: string }[], from: readonly [number, number] = [1.78, -15.32]): number[] {
  const d = (i: number) => Math.hypot(racks[i]!.pos[0] - from[0], racks[i]!.pos[2] - from[1]);
  return racks.map((_, i) => i).sort((a, b) => Number(racks[b]!.state === 'live') - Number(racks[a]!.state === 'live') || d(a) - d(b) || a - b);
}

/** The relay's last minute, step by step (seconds after it is taken). */
export const RELAY_EVENTS: readonly (readonly [name: string, at: number])[] = [
  ['core-dead', 1.6],
  ['power', 2.6],
  ['strip:aisle_b', 2.6],
  ['strip:aisle_d', 3.0],
  ['strip:west_b', 3.4],
  ['strip:east_b', 3.7],
  ['ours', 4.4],
  ['done', 6.0],
];

export interface RelayState {
  /** WARDEN's magenta, 0..1 (times its pulse). */
  warden: number;
  /** Null Sector's cyan, 0..1. */
  ours: number;
  /** Light of the hall and of the vault, multiplying whichever bake is in use. */
  hall: number;
  vault: number;
  /** Which bakes are in use: the hall's change with the power, the vault's when it turns cyan. */
  hallRestored: boolean;
  vaultRestored: boolean;
  /** The restored ceiling strips, 0..1 each. */
  strips: Record<string, number>;
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (x: number) => x * x * (3 - 2 * x);

/**
 * The relay fights, goes dark, and for a second there is only the hall's own light, dimmed. Then the
 * power it was hoarding comes back: strips light one after another down the hall, and the core
 * returns in cyan. Reduced motion keeps the timing and drops the stutter.
 */
export function relayState(e: number, reducedMotion = false): RelayState {
  if (e < 0) return { warden: 1, ours: 0, hall: 1, vault: 1, hallRestored: false, vaultRestored: false, strips: { aisle_b: 0, aisle_d: 0, west_b: 0, east_b: 0 } };
  const warden = e >= 1.6 ? 0 : reducedMotion ? 1 - e / 1.6 : (0.55 + 0.45 * Math.sin(e * 7 + 3 * e * e)) * (1 - 0.35 * (e / 1.6));
  const strips: Record<string, number> = {};
  for (const [name, at] of RELAY_EVENTS) {
    if (!name.startsWith('strip:')) continue;
    const x = (e - at) / 0.5;
    strips[name.slice(6)] = x <= 0 ? 0 : x >= 1 ? 1 : reducedMotion ? smooth(x) : x < 0.25 ? 0.8 : x < 0.45 ? 0.2 : 1; // one blink as a tube strikes
  }
  const dip = smooth(clamp01((e - 1.6) / 0.5));
  // the swap to the brighter bake happens at the bottom of the dip, then the light climbs
  const hall = e < 2.6 ? 1 - 0.55 * dip : 0.3 + 0.7 * smooth(clamp01((e - 2.6) / 1.6));
  const ours = smooth(clamp01((e - 4.4) / 1.2));
  const vault = e < 1.6 ? 0.4 + 0.6 * warden : e < 4.4 ? 0.06 : 0.06 + 0.94 * ours;
  return { warden, ours, hall, vault, hallRestored: e >= 2.6, vaultRestored: e >= 1.6, strips };
}

/** WARDEN's pulse once its cooling is cut: quicker, shallower, uneven, but never faster than 1.5 beats a second. */
export function failingPulse(t: number): number {
  return 0.62 + 0.38 * Math.sin(t * 8.6 + 0.9 * Math.sin(t * 1.7)) * (0.7 + 0.3 * Math.sin(t * 0.8));
}
