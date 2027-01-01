/**
 * Which rooms of the Mainframe can be seen from where. From the floor plan: lobby, kitchen and operations
 * see each other through an opening and a long window; hall and core through the glass between them. The gate,
 * Room 07 and the way into the hall have solid doors.
 */
export const MF_ZONES = ['mf_gate', 'mf_lobby', 'mf_ops', 'mf_kitchen', 'mf_room07', 'mf_hall', 'mf_core'] as const;

export function visibleZones(zone: string | null, open: (door: string) => boolean): ReadonlySet<string> {
  const gate = open('door_mf_gate') ? ['mf_gate'] : [];
  const room = open('door_mf_07') ? ['mf_room07'] : [];
  const hall = open('door_mf_hall') ? ['mf_hall', 'mf_core'] : [];
  const front = ['mf_lobby', 'mf_ops', 'mf_kitchen'];
  switch (zone) {
    case 'mf_gate':
      // a door's width, straight ahead: lobby, and whatever lies in line with it
      return new Set(['mf_gate', ...(gate.length ? [...front, ...hall] : [])]);
    case 'mf_lobby':
    case 'mf_kitchen':
      return new Set([...front, ...gate, ...room, ...hall]);
    case 'mf_ops':
      return new Set([...front, ...gate, ...hall]); // Room 07's door is round the corner
    case 'mf_room07':
      return new Set(['mf_room07', ...(room.length ? ['mf_kitchen', 'mf_lobby'] : [])]);
    case 'mf_hall':
    case 'mf_core':
      return new Set(['mf_hall', 'mf_core', ...(hall.length ? [...front, ...gate] : [])]);
    default:
      return new Set(MF_ZONES); // a doorway, or a free camera: everything
  }
}
