/** Sound design data for the Mainframe. Positions are three.js metres (x, z). */
import type { RoomTone, Surface } from '../../world/kit/soundscape-base';

export const MF_ROOM_TONE: Record<string, RoomTone> = {
  mf_gate: { air: 620, airGain: 0.26, hum: 0.04, reverb: 0.4 },
  mf_lobby: { air: 900, airGain: 0.24, hum: 0.02, reverb: 1 },
  mf_ops: { air: 420, airGain: 0.22, hum: 0.06, reverb: 0.25 },
  mf_kitchen: { air: 380, airGain: 0.18, hum: 0.05, reverb: 0.35 },
  mf_room07: { air: 240, airGain: 0.16, hum: 0.07, reverb: 0.1 },
  mf_hall: { air: 620, airGain: 0.36, hum: 0.12, reverb: 0.85 },
  mf_core: { air: 300, airGain: 0.4, hum: 0.2, reverb: 1 },
};

/** Polished stone, carpet in operations, tiles in the kitchen, and a rug on concrete in Room 07. */
export function mfSurfaceAt(x: number, z: number): Surface {
  if (x < -8.2 && z < -7.4 && z > -18.8) return 'rug';
  if (x > 8.2 && z < -12.4) return x > 10 && x < 12.8 && z < -14.3 && z > -16.3 ? 'rug' : 'concrete';
  if (x > 8.2) return 'concrete';
  return 'polished';
}
