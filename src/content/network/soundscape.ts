/** Sound design data for the Network District. Positions are three.js metres (x, z). */
import type { RoomTone, Surface } from '../../world/kit/soundscape-base';
import { rainAt } from '../../world/locations/network/lights';

export const ND_ROOM_TONE: Record<string, RoomTone> = {
  nd_lift: { air: 420, airGain: 0.24, hum: 0.12, reverb: 0.2 },
  nd_street: { air: 900, airGain: 0.3, hum: 0.05, reverb: 0.5 },
  nd_exchange: { air: 360, airGain: 0.26, hum: 0.16, reverb: 0.35 },
  nd_shop: { air: 280, airGain: 0.18, hum: 0.06, reverb: 0.15 },
  nd_junction: { air: 820, airGain: 0.34, hum: 0.09, reverb: 0.65 },
  nd_den: { air: 300, airGain: 0.2, hum: 0.08, reverb: 0.15 },
};

/** Wet road outside; boards in the shop; concrete in the exchange. */
export function ndSurfaceAt(x: number, z: number): Surface {
  if (rainAt(x, z)) return 'wet';
  if (x < -4.9 && x > -11.9 && z < -12.4 && z > -19.4) return 'rug';
  return 'concrete';
}
