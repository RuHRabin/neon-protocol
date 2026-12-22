/**
 * Placements of the Hideout's runtime-built parts (three.js metres), shared by the renderer,
 * the collision setup and the interactables. Pure data: no three.js.
 */

/** The workshop's roller shutter on the ops-floor wall: closed until the generator runs. */
export const SHUTTER = { x: -7.2, z0: -3.4, z1: -0.8, height: 3.2 } as const;
/** The relay mast's floor housing on the ops floor (Mission 4). */
export const MAST = { x: 4.25, z: 4.25, radius: 0.3, height: 4.7 } as const;
/** Breaker cabinets in the generator bay, A to D from the door: face x and centre z; C tripped. */
export const BREAKERS = { x: 4.665, z: [6.4, 7.5, 8.6, 9.7], tripped: 2 } as const;
/** The steel door at the end of the service corridor, under the Data Center sign: centre, size. */
export const PASSAGE = { x: -5.9, z: -13.95, w: 0.95, h: 1.78 } as const;
/** The operations board on the ops floor's west wall, between the workshop and the bunks: centre, size. */
export const OPS_BOARD = { x: -6.96, y: 2.0, z: 0.95, w: 1.3, h: 0.8 } as const;
