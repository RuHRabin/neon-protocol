/**
 * Draw order for baked rooms. three.js sorts solid objects by material, not by distance, so
 * walls and floors were often shaded first and then covered by the props in front of them. On
 * integrated graphics that shading is the main cost of a frame. Drawing what covers most first lets
 * the depth test skip the hidden pixels. The picture is exactly the same; only the work changes.
 */

/** The big surfaces behind everything else in a room. */
const SHELL = /^(concrete_|floor_tile|panel_wall|sec_floor|sec_panel|asphalt|brick|enamel|marble_floor|mf_ceiling|carpet)/;

export interface Ordered {
  mesh: { renderOrder: number };
  zone: string;
  /** Material name from the bake. */
  surface: string;
  /** Extra baked layer that stands in front of its room's shell (the server racks). */
  front?: boolean;
}

/** Lower draws first: the player's own room before the others, props before walls and floors. */
export function drawOrder(o: Pick<Ordered, 'zone' | 'surface' | 'front'>, here: string | null): number {
  const room = o.zone === here ? 0 : 3;
  return -10 + room + (o.front ? 0 : SHELL.test(o.surface) ? 2 : 1);
}

export function applyDrawOrder(list: readonly Ordered[], here: string | null): void {
  for (const o of list) o.mesh.renderOrder = drawOrder(o, here);
}
