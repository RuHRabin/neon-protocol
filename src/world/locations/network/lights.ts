/**
 * The Network District's changing lights and its rain as pure functions, shared by the picture and
 * the sound. No three.js here: unit-tested.
 */

/** Which signs have a bad tube, and how bad (0..1). The others burn steadily. */
export const FAULTY: Readonly<Record<string, number>> = { radio: 0.5, hotel: 0.85, exchange: 0.2 };

/**
 * A neon sign with a bad tube: steady, then a short dip or two, then steady for seconds again. Never
 * more than two dips in any second (photosensitive players), and never fully dark.
 */
export function neonLevel(t: number, seed: number, fault: number): number {
  if (fault <= 0) return 1;
  const period = 5.5 + (seed % 7) * 0.6;
  const n = Math.floor(t / period);
  const p = t - n * period;
  const chance = Math.abs(Math.sin(n * 12.9898 + seed * 78.233) * 43758.5453) % 1;
  if (chance > 0.35 + fault * 0.6) return 1;
  const dip = (at: number, len: number) => (p >= at && p < at + len ? Math.sin((Math.PI * (p - at)) / len) : 0);
  return 1 - 0.7 * Math.max(dip(0.4, 0.22), dip(1.0, 0.34)) * (0.5 + 0.5 * fault);
}

/** Where a wet floor shows a lamp: the point on the floor between the eye and the lamp, as in a mirror. */
export function mirrorPoint(eye: { x: number; y: number; z: number }, lamp: { x: number; y: number; z: number }): { x: number; z: number } {
  const k = eye.y / (eye.y + lamp.y);
  return { x: eye.x + (lamp.x - eye.x) * k, z: eye.z + (lamp.z - eye.z) * k };
}

/** Floor plans in three.js metres: [min x, max x, min z, max z]. */
export type Rect = readonly [number, number, number, number];
/** Open to the sky, the archway between them included. */
export const OUTDOORS: readonly Rect[] = [[-4.5, 4.5, -23, -3], [-7, 7, -35.4, -23.4], [-3.4, 3.4, -23.4, -23]];
/** Roofs over parts of it: [plan, height]. No rain falls below them. */
export const ROOFS: readonly (readonly [Rect, number])[] = [
  [[-4.5, -1.95, -9.75, -5.65], 2.6], // the noodle stall's awning
  [[-4.5, -3.45, -19.1, -15.5], 2.75], // the radio shop's
  [[3.85, 4.5, -10.35, -8.65], 2.45], // the exchange's porch
  [[-3.4, 3.4, -23.4, -23], 9], // the archway
  [[-6.15, -5.05, -34.65, -33.65], 2.45], // the phone box
];

export const inRect = (x: number, z: number, r: Rect) => x >= r[0] && x <= r[1] && z >= r[2] && z <= r[3];

/** Is somebody standing here getting wet? */
export function rainAt(x: number, z: number): boolean {
  return OUTDOORS.some((r) => inRect(x, z, r)) && !ROOFS.some(([r]) => inRect(x, z, r));
}

/** Lamps on the far side of the archway shine on this side's floor only through the opening. */
export function lampReaches(eye: { x: number; z: number }, lamp: { x: number; z: number }): boolean {
  const wall = -23.2;
  if (eye.z > wall === lamp.z > wall) return true;
  const k = (wall - eye.z) / (lamp.z - eye.z);
  return Math.abs(eye.x + (lamp.x - eye.x) * k) < 3.4;
}
