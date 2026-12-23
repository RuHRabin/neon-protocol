/**
 * Floor-plan collision for first-person movement (pure maths, no three.js).
 *
 * The world is a set of oriented boxes on the XZ plane (walls, props, closed doors) plus
 * ramps that set the floor height (the stairwell). The player is a circle. Data comes from
 * hideout-meta.json, written by tools/blender/hideout.py.
 *
 * Box rotation `a`: world = R(a) · local, with R(a) = [[cos a, −sin a], [sin a, cos a]] on (x, z).
 */

export interface Obb {
  /** Centre (x, z). */
  c: [number, number];
  /** Half sizes along the box's own axes. */
  h: [number, number];
  /** Rotation in radians. */
  a: number;
  /** Set for door leaves: the box only collides while that door is shut. */
  door?: string;
}

export interface Ramp {
  min: [number, number];
  max: [number, number];
  axis: 'x' | 'z';
  /** Coordinate (along `axis`) where the floor height is h0, and where it is h1. */
  from: number;
  to: number;
  h0: number;
  h1: number;
}

interface PreparedBox extends Obb {
  cos: number;
  sin: number;
  /** Radius of the box's bounding circle, for quick rejection. */
  reach: number;
}

export class CollisionWorld {
  private readonly boxes: PreparedBox[];
  /** Doors whose leaves are currently out of the way. */
  readonly openDoors = new Set<string>();

  constructor(boxes: readonly Obb[], private readonly ramps: readonly Ramp[] = []) {
    this.boxes = boxes.map((b) => ({ ...b, cos: Math.cos(b.a), sin: Math.sin(b.a), reach: Math.hypot(b.h[0], b.h[1]) }));
  }

  get size(): number {
    return this.boxes.length;
  }

  /**
   * Pushes a circle out of every box it overlaps. Repeated a few times so corners
   * (two boxes at once) settle. Returns the corrected position.
   */
  resolve(x: number, z: number, radius: number, iterations = 4): [number, number] {
    for (let it = 0; it < iterations; it++) {
      let moved = false;
      for (const b of this.boxes) {
        if (b.door && this.openDoors.has(b.door)) continue;
        const dx = x - b.c[0];
        const dz = z - b.c[1];
        if (Math.abs(dx) > b.reach + radius || Math.abs(dz) > b.reach + radius) continue;
        // into the box's frame
        const u = b.cos * dx + b.sin * dz;
        const w = -b.sin * dx + b.cos * dz;
        const cu = Math.max(-b.h[0], Math.min(b.h[0], u));
        const cw = Math.max(-b.h[1], Math.min(b.h[1], w));
        let pu = u - cu;
        let pw = w - cw;
        const d2 = pu * pu + pw * pw;
        if (d2 >= radius * radius) continue;
        let nu: number;
        let nw: number;
        if (d2 > 1e-12) {
          const d = Math.sqrt(d2);
          const push = radius - d;
          nu = u + (pu / d) * push;
          nw = w + (pw / d) * push;
        } else {
          // centre inside the box: leave through the nearest face
          const ex = b.h[0] - Math.abs(u);
          const ez = b.h[1] - Math.abs(w);
          pu = ex < ez ? Math.sign(u || 1) : 0;
          pw = ex < ez ? 0 : Math.sign(w || 1);
          nu = pu ? pu * (b.h[0] + radius) : u;
          nw = pw ? pw * (b.h[1] + radius) : w;
        }
        x = b.c[0] + b.cos * nu - b.sin * nw;
        z = b.c[1] + b.sin * nu + b.cos * nw;
        moved = true;
      }
      if (!moved) break;
    }
    return [x, z];
  }

  /** True if a circle at (x, z) touches any solid box. */
  overlaps(x: number, z: number, radius: number, onlyDoor?: string): boolean {
    for (const b of this.boxes) {
      if (onlyDoor !== undefined ? b.door !== onlyDoor : b.door && this.openDoors.has(b.door)) continue;
      const dx = x - b.c[0];
      const dz = z - b.c[1];
      const u = b.cos * dx + b.sin * dz;
      const w = -b.sin * dx + b.cos * dz;
      const pu = u - Math.max(-b.h[0], Math.min(b.h[0], u));
      const pw = w - Math.max(-b.h[1], Math.min(b.h[1], w));
      if (pu * pu + pw * pw < radius * radius) return true;
    }
    return false;
  }

  /** Floor height under (x, z): 0 except on ramps. */
  groundHeight(x: number, z: number): number {
    for (const r of this.ramps) {
      if (x < r.min[0] || x > r.max[0] || z < r.min[1] || z > r.max[1]) continue;
      const v = r.axis === 'x' ? x : z;
      const span = r.to - r.from;
      const t = span === 0 ? 1 : Math.max(0, Math.min(1, (v - r.from) / span));
      return r.h0 + (r.h1 - r.h0) * t;
    }
    return 0;
  }
}
