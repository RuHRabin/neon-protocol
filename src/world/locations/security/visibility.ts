/**
 * Which rooms of the Security Facility can be seen from where, as in the Data Center: rooms
 * behind shut solid doors are not drawn. From the floor plan: the watch room has a window on the checkpoint;
 * the gate, the records room and the cells have solid doors; the key room is seen past the glass beside its door.
 */
export const SF_ZONES = ['sf_gate', 'sf_check', 'sf_watch', 'sf_records', 'sf_cells', 'sf_auth'] as const;

export function visibleZones(zone: string | null, open: (door: string) => boolean): ReadonlySet<string> {
  const gate = open('door_sf_gate');
  const records = open('door_sf_records');
  const cells = open('door_sf_cells');
  const beyond = cells ? ['sf_cells', 'sf_auth'] : [];
  const hall = ['sf_check', 'sf_watch', ...(gate ? ['sf_gate'] : []), ...(records ? ['sf_records'] : []), ...beyond];
  switch (zone) {
    case 'sf_gate':
      return new Set(['sf_gate', ...(gate ? hall : [])]);
    case 'sf_records':
      return new Set(['sf_records', ...(records ? hall : [])]);
    case 'sf_cells':
    case 'sf_auth':
      return new Set(['sf_cells', 'sf_auth', ...(cells ? hall : [])]);
    case 'sf_check':
    case 'sf_watch':
      return new Set(hall);
    default:
      return new Set(SF_ZONES); // a doorway, or a free camera: everything
  }
}
