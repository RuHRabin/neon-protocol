/**
 * Timeline of the Security Facility's last reaction, as a pure function of the seconds since the
 * ring was taken. The picture (security.ts) and the sound (soundscape.ts) read the same one.
 * `Infinity` is the finished state, used when a save loads. No three.js here: unit-tested directly.
 */

export const RING_EVENTS: readonly (readonly [name: string, at: number])[] = [
  ['dark', 1.8],
  ['calm', 2.8],
  ['ours', 4.2],
  ['done', 6.0],
];

export interface RingState {
  /** The ring's magenta, 0..1. */
  warden: number;
  /** The ring's cyan, 0..1. */
  ours: number;
  /** The alarm's lamps and the red wash's own light, 0..1 (times the swell). */
  alarm: number;
  /** The coves in their quiet colour, 0..1. */
  cove: number;
  /** Room light, multiplying whichever bake is in use. */
  rooms: number;
  /** The calm bakes are in use. They swap in while the light is low. */
  calm: boolean;
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (x: number) => x * x * (3 - 2 * x);

/**
 * The ring dims, the alarm lets go with it, and for a moment the building is nearly dark. Then the
 * white light climbs back without the red, and the ring returns in cyan. One slow fall and one
 * slow rise: nothing here flickers, so reduced motion needs no other version.
 */
export function ringState(e: number): RingState {
  if (e < 0) return { warden: 1, ours: 0, alarm: 1, cove: 0, rooms: 1, calm: false };
  const fall = smooth(clamp01(e / 1.8));
  const calm = e >= 2.8;
  const rise = smooth(clamp01((e - 2.8) / 1.8));
  return {
    warden: calm ? 0 : 1 - fall,
    ours: smooth(clamp01((e - 4.2) / 1.4)),
    alarm: calm ? 0 : 1 - fall,
    cove: rise,
    rooms: calm ? 0.3 + 0.7 * rise : 1 - 0.7 * fall,
    calm,
  };
}
