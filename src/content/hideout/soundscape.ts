/**
 * Sound design data for the Hideout. All sounds are synthesized; see
 * src/world/locations/hideout/soundscape.ts for how each one is made.
 * Positions are three.js metres (x, z), from hideout-meta.json.
 */

import type { RoomTone, Surface } from '../../world/kit/soundscape-base';

export const ROOM_TONE: Record<string, RoomTone> = {
  stair: { air: 900, airGain: 0.5, hum: 0, reverb: 0.95 },
  ops: { air: 420, airGain: 0.42, hum: 0.12, reverb: 0.55 },
  gen: { air: 240, airGain: 0.55, hum: 0, reverb: 1.0 },
  work: { air: 650, airGain: 0.35, hum: 0.05, reverb: 0.42 },
  bunk: { air: 340, airGain: 0.3, hum: 0.03, reverb: 0.28 },
  hatch: { air: 200, airGain: 0.5, hum: 0, reverb: 0.8 },
  beyond: { air: 160, airGain: 0.6, hum: 0, reverb: 1.0 },
};

/** Floor areas that sound different underfoot (axis-aligned, three.js x/z). */
export const SURFACES: { surface: Surface; min: [number, number]; max: [number, number] }[] = [
  { surface: 'water', min: [-6.3, 5.5], max: [-3.7, 7.4] }, // the flood puddle at the foot of the stairs
  { surface: 'rug', min: [-11.9, 3.0], max: [-9.3, 4.8] }, // the bunk-room rug
];

export function surfaceAt(x: number, z: number): Surface {
  for (const s of SURFACES) if (x >= s.min[0] && x <= s.max[0] && z >= s.min[1] && z <= s.max[1]) return s.surface;
  return 'concrete';
}

/** Where water drips in the stairwell (onto the puddle). */
export const DRIPS: [number, number, number][] = [
  [-5.6, 0.05, 6.2],
  [-4.3, 0.05, 7.0],
  [-6.1, 0.05, 5.8],
];
