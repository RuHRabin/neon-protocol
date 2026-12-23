/**
 * Sound design data for the Data Center. All synthesized; how each sound is made is in
 * src/world/locations/datacenter/soundscape.ts. Positions are three.js metres (x, z).
 */
import type { RoomTone, Surface } from '../../world/kit/soundscape-base';

export const DC_ROOM_TONE: Record<string, RoomTone> = {
  dc_entry: { air: 520, airGain: 0.42, hum: 0.06, reverb: 0.6 },
  dc_hall: { air: 640, airGain: 0.5, hum: 0.09, reverb: 0.9 },
  dc_noc: { air: 430, airGain: 0.3, hum: 0.05, reverb: 0.32 },
  dc_cool: { air: 260, airGain: 0.62, hum: 0.1, reverb: 0.95 },
  dc_tape: { air: 360, airGain: 0.32, hum: 0.03, reverb: 0.45 },
  dc_vault: { air: 200, airGain: 0.4, hum: 0.2, reverb: 0.8 },
};

const PUDDLE = { min: [-12.6, -13.9], max: [-9.9, -10.1] } as const;

/** Raised floor nearly everywhere; bare concrete at the entrance and in the plant, wet in the middle. */
export function dcSurfaceAt(x: number, z: number): Surface {
  if (x >= PUDDLE.min[0] && x <= PUDDLE.max[0] && z >= PUDDLE.min[1] && z <= PUDDLE.max[1]) return 'water';
  if (z > -6.7 && Math.abs(x) < 1.7) return 'concrete';
  if (x < -8.2 && z > -16.2) return 'concrete';
  return 'tile';
}

/** Coolant dripping from the pump's flange into the puddle. */
export const DC_DRIPS: [number, number, number][] = [
  [-10.7, 0.05, -13.6],
  [-11.3, 0.05, -12.9],
];
