/**
 * How the Network District answers the act, as pure functions of time. The picture (network.ts) and the
 * sound (soundscape.ts) read the same ones. `Infinity` is the finished state, used when a save loads.
 */

/** The lamps come on in this order, from the lift to the junction: fx_late_<number> in the scene. */
export const LATE_LAMPS = [1, 2, 3, 4] as const;

export const LAMP_EVENTS: readonly (readonly [name: string, at: number])[] = [
  ['dip', 0.01],
  ...LATE_LAMPS.map((n, i) => [`lamp:${n}`, 0.8 + i * 0.45] as const),
  ['done', 3.2],
];

export interface LampState {
  /** Baked light outdoors, multiplying whichever bake is in use. */
  outdoors: number;
  /** The bakes with the lamps on are in use. They swap in while the light is low. */
  lit: boolean;
  /** Each lamp of LATE_LAMPS, 0..1. */
  lamps: number[];
  /** NEXUS's billboard, 0..1, and what it says afterwards. */
  ad: number;
  adOurs: number;
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (x: number) => x * x * (3 - 2 * x);

/**
 * The street draws a breath: its light sinks for a moment while the lamps take their current, then they
 * come on one after another and it climbs back brighter. One fall and one rise, nothing flickers, so reduced
 * motion needs no other version.
 */
export function lampState(e: number): LampState {
  if (e < 0) return { outdoors: 1, lit: false, lamps: LATE_LAMPS.map(() => 0), ad: 1, adOurs: 0 };
  const lit = e >= 0.8;
  return {
    outdoors: lit ? 0.42 + 0.58 * smooth(clamp01((e - 0.8) / 2.2)) : 1 - 0.58 * smooth(clamp01(e / 0.8)),
    lit,
    lamps: LATE_LAMPS.map((_, i) => smooth(clamp01((e - 0.8 - i * 0.45) / 0.5))),
    ad: lit ? 0 : 1 - smooth(clamp01(e / 0.8)),
    adOurs: smooth(clamp01((e - 1.6) / 1.4)),
  };
}
