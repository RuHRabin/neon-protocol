/**
 * Which rooms of the Data Center can be seen from where. Rooms behind shut doors are not
 * drawn: on integrated graphics that is the cheapest speed there is. Pure, so it is unit-tested.
 *
 * Rules, from the floor plan: the operations room and the vault have glass fronts on the hall;
 * the tape archive is an open arch; the entrance and the cooling plant have solid doors.
 */
export const DC_ZONES = ['dc_entry', 'dc_hall', 'dc_noc', 'dc_cool', 'dc_tape', 'dc_vault'] as const;
export type DcZone = (typeof DC_ZONES)[number];

/** `open(door)`: is the leaf even slightly open? `zone`: where the eye is (null: in a doorway). */
export function visibleZones(zone: string | null, open: (door: string) => boolean): ReadonlySet<string> {
  const entry = open('door_dc_entry');
  const cool = open('door_dc_cool');
  const hallSide = ['dc_hall', 'dc_noc', 'dc_vault', 'dc_tape', ...(entry ? ['dc_entry'] : []), ...(cool ? ['dc_cool'] : [])];
  switch (zone) {
    case 'dc_entry':
      return new Set(['dc_entry', ...(entry ? hallSide : [])]);
    case 'dc_cool':
      return new Set(['dc_cool', ...(cool ? hallSide : [])]);
    case 'dc_hall':
    case 'dc_noc':
    case 'dc_tape':
      return new Set(hallSide);
    default:
      return new Set(DC_ZONES); // a doorway, or a free camera: everything
  }
}
