/** Sound design data for the Security Facility. Positions are three.js metres (x, z). */
import type { RoomTone, Surface } from '../../world/kit/soundscape-base';

export const SF_ROOM_TONE: Record<string, RoomTone> = {
  sf_gate: { air: 700, airGain: 0.3, hum: 0.05, reverb: 0.45 },
  sf_check: { air: 820, airGain: 0.36, hum: 0.07, reverb: 0.8 },
  sf_watch: { air: 480, airGain: 0.26, hum: 0.09, reverb: 0.28 },
  sf_records: { air: 380, airGain: 0.24, hum: 0.03, reverb: 0.22 },
  sf_cells: { air: 560, airGain: 0.34, hum: 0.12, reverb: 0.7 },
  sf_auth: { air: 220, airGain: 0.4, hum: 0.18, reverb: 0.75 },
};

/** Hard, polished floor everywhere. */
export const sfSurfaceAt: (x: number, z: number) => Surface = () => 'polished';
