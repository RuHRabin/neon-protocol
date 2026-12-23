/**
 * Looking at things: picks the interactable the player is aiming at (pure maths).
 * Each interactable is a sphere (position + radius) from hideout-meta.json.
 */

export interface InteractTarget {
  id: string;
  pos: [number, number, number];
  radius: number;
}

/** How far the player can reach, measured from the eye to the target's surface. */
export const REACH = 2.0;

/**
 * Returns the id of the nearest target whose sphere the view ray hits within reach, or null.
 * Walls are not tested here: the caller offers only targets in the player's own room
 * (and doors), so nothing can be used through a wall.
 */
export function pickTarget(
  eye: readonly [number, number, number],
  dir: readonly [number, number, number],
  targets: readonly InteractTarget[],
  reach = REACH,
): string | null {
  let best: string | null = null;
  let bestT = Infinity;
  for (const t of targets) {
    const ox = t.pos[0] - eye[0];
    const oy = t.pos[1] - eye[1];
    const oz = t.pos[2] - eye[2];
    const along = ox * dir[0] + oy * dir[1] + oz * dir[2];
    if (along <= 0) continue;
    const d2 = Math.max(0, ox * ox + oy * oy + oz * oz - along * along); // rounding can dip below 0
    const r2 = t.radius * t.radius;
    if (d2 > r2) continue;
    // distance along the ray to the sphere's surface
    const hit = along - Math.sqrt(r2 - d2);
    if (hit > reach) continue;
    // prefer the target whose centre is closest to the aim when spheres overlap
    const score = Math.max(0, hit) + Math.sqrt(d2) * 0.5;
    if (score < bestT) {
      bestT = score;
      best = t.id;
    }
  }
  return best;
}
