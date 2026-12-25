/**
 * Which rooms of the Network District can be seen from where. From the floor plan: street and junction
 * see each other through the archway, the radio shop has a window on the street, and somebody's room is seen
 * through the bars at the junction. The lift and the exchange have solid doors.
 */
export const ND_ZONES = ['nd_lift', 'nd_street', 'nd_exchange', 'nd_shop', 'nd_junction', 'nd_den'] as const;

export function visibleZones(zone: string | null, open: (door: string) => boolean): ReadonlySet<string> {
  const lift = open('door_nd_lift');
  const exchange = open('door_nd_exchange');
  const outside = ['nd_street', 'nd_junction', 'nd_shop', 'nd_den', ...(lift ? ['nd_lift'] : []), ...(exchange ? ['nd_exchange'] : [])];
  switch (zone) {
    case 'nd_lift':
      return new Set(['nd_lift', ...(lift ? outside : [])]);
    case 'nd_exchange':
      // through its door only the street and the shop front across it
      return new Set(['nd_exchange', ...(exchange ? ['nd_street', 'nd_shop'] : [])]);
    case 'nd_shop':
      return new Set(['nd_shop', 'nd_street', ...(exchange ? ['nd_exchange'] : [])]);
    case 'nd_junction':
    case 'nd_den':
    case 'nd_street':
      return new Set(outside);
    default:
      return new Set(ND_ZONES); // a doorway, or a free camera: everything
  }
}
