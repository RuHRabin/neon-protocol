/**
 * What the player can look at and use in the NEXUS Security Facility. Ids match the
 * interactables in public/models/security/security-meta.json.
 */
import type { InteractionView, WorldView } from '../hideout/interaction-states';

export const SF_ZONE_LABELS: Record<string, string> = {
  sf_gate: 'Staff gate',
  sf_check: 'Checkpoint',
  sf_watch: 'Watch room',
  sf_records: 'Records room',
  sf_cells: 'Holding cells',
  sf_auth: 'Key room',
};

export const SF_INTERACTABLES: Record<string, InteractionView> = {
  sf_exit: { label: 'Data Center', verb: 'Go back to the server hall', kind: 'action' },
  door_sf_gate: { label: 'Checkpoint door', verb: 'Open' },
  door_sf_watch: { label: 'Watch room door', verb: 'Open' },
  door_sf_records: { label: 'Records room door', verb: 'Open' },
  door_sf_cells: { label: 'Cell block door', verb: 'Hold to force open' },
  sf_gate_terminal: { label: 'Gate terminal s9-gate-01', verb: 'Use terminal' },
  sf_watch_terminal: { label: 'Watch terminal s9-watch-01', verb: 'Use terminal' },
  sf_scanner: { label: 'Staff scanner', verb: 'Inspect', text: 'Two thin white frames. They read badges, faces and heartbeats, and then ask a machine further in whether you are allowed. Tonight that machine isn’t answering, so everybody is.' },
  sf_notice: {
    label: 'Notice',
    verb: 'Read',
    title: 'NOTICE TO ALL STAFF',
    text:
      'From 3 November this facility is supervised by WARDEN. Human staff are thanked and dismissed.\n\n' +
      'Your account will be closed automatically.\n\n(Handwritten, underneath: “Mine wasn’t. — Bell, Records”)',
  },
  sf_turnstile: { label: 'Turnstiles', verb: 'Inspect', text: 'The glass wings stand open. In an evacuation they fail open; people, it turns out, are only kept in by the doors after this one.' },
  sf_tray: { label: 'Tray', verb: 'Inspect', text: 'Things people had in their pockets: a transit card, a tin of mints, a child’s hair clip, a badge with the photo scratched off. Nobody came back for them.' },
  sf_emblem: { label: 'NEXUS emblem', verb: 'Look', text: 'The hexagon again, two metres across. There is a brushed-out line of lettering under it. You can still make out “…and those who guard them”.' },
  sf_roster: {
    label: 'Staff board',
    verb: 'Read',
    title: 'STAFF BOARD, SECTOR 9 SECURITY',
    text:
      'halloran — chief — groups: staff, watch, records, keys\n\nives — watch officer — groups: staff, watch\n\nduarte — watch — groups: staff, watch\n\n' +
      'bell — records — groups: staff, records\n\ntemp — temporary staff — groups: staff\n\n' +
      'A sixth row has been painted over. Under the paint: “engineer”, and a date in 2087.',
  },
  sf_lift: { label: 'Lift to the street', verb: 'Call the lift', text: 'Nothing happens. A red line on the display: “LOCKED BY WARDEN. ASK THE KEY ROOM.”' },
  sf_alarm: { label: 'Alarm panel', verb: 'Inspect', text: 'SILENT ALARM, 3 DAYS 02 HOURS. The bell was switched off by hand. The lamps want a password, and a reason.' },
  sf_monitors: {
    label: 'Camera wall',
    verb: 'Read',
    title: 'CAMERA WALL',
    text:
      'Eight screens. Five show empty rooms: the gate, the checkpoint, the cells, a tunnel, a street with nobody on it.\n\n' +
      'On the checkpoint picture there is a figure standing where you stood a minute ago.\n\n' +
      'One shows a hexagon. Two are dark, and one of those has been unplugged by somebody who was tired of it.',
  },
  sf_transfers: {
    label: 'Transfer log',
    verb: 'Read',
    title: 'TRANSFER LOG, HOLDING CELLS',
    text:
      '— “31 Oct, 23:58. One person, from the Data Center. No badge on her. Cell 3. Signed: Ives.”\n\n' +
      '— “2 Nov, 22:40. Cell 3 opened from the key room, not by us. She walked out. Walked back in at 23:31. Never said where she’d been. Signed: Ives.”\n\n' +
      '— “3 Nov, 04:10. Cell 3, moved. Destination withheld. Signed: ----”',
  },
  sf_lockers: { label: 'Staff lockers', verb: 'Inspect', text: 'Seven lockers. Six are empty. The seventh has a padlock, a sticker of a small brown bird of prey, and no name.' },
  sf_coats: { label: 'Coats', verb: 'Inspect', text: 'Three uniform coats, still on their hooks. They left in a hurry, in November, without their coats.' },
  sf_files: {
    label: 'Personnel files',
    verb: 'Read',
    title: 'PERSONNEL FILES',
    text:
      'Paper copies of everybody who ever worked here, by year. Somebody has been through 2087: one folder is missing, and the ones on either side have been put back upside down.\n\n' +
      'A card marks the gap: “Removed on the authority of WARDEN. Reason: author of WARDEN.”',
  },
  sf_folder: {
    label: 'Yellow folder',
    verb: 'Read',
    title: 'HOW ACCESS WORKS HERE (for new staff)',
    text:
      'Every file has an owner and a group. So does every door.\n\nThe owner decides. The group shares. Everyone else sees what is left over.\n\n' +
      'If you need something you are not allowed to have, there is a list of who may ask for what. It is called sudoers. It is shorter than you would like.\n\n— Bell',
  },
  sf_shredder: { label: 'Shredder', verb: 'Inspect', text: 'Jammed, thank goodness. Half a page sticks out: “…who can sign a key can become anybody, and I would not leave that to a…”' },
  sf_wall: {
    label: 'Writing on the wall',
    verb: 'Read',
    title: 'SCRATCHED INTO THE PAINT',
    text: '0388\n\nThey ask who I told.\n\nI told the disk.\n\nIt lets me out at night, to look at things. I don’t think THEY know it does.',
  },
  sf_bunk: { label: 'Bunk', verb: 'Inspect', text: 'A folded blanket and a dent in the mattress. Under the pillow there’s a paper swan made out of a cooling-plant handover sheet.' },
  sf_cell_open: { label: 'Open cell', verb: 'Look in', text: 'Never used. The plastic is still on the mattress.' },
  sf_cell_shut: { label: 'Shut cell', verb: 'Look in', text: 'Empty, and locked anyway. The lamp over the door is red because nobody told it there’s no one inside.' },
  sf_keydoor: { label: 'Key room', verb: 'Try the door', text: 'No handle, no reader, no lock you can see. Past the glass at its side, twelve small lights hang in a ring. Whatever decides who may open things is in there.' },
  sf_auth_console: { label: 'Signing console', verb: 'Inspect', text: 'It waits for somebody who is allowed to wait for it.' },
};

const THE_RING = 'security-05-the-ring';

/**
 * The text and kind for an interactable now. As everywhere, an action is offered only while
 * its objective is current.
 */
export function describeSecurity(id: string, v: WorldView): InteractionView | null {
  const base = SF_INTERACTABLES[id] ?? null;
  if (!base) return null;
  const has = (f: string) => v.flags.has(f);
  const calm = has('ring-ours') || has('ring-taken');
  switch (id) {
    case 'sf_auth_console':
      if (v.active?.id === THE_RING && v.active.objective === 4) return { label: 'Ring console', verb: 'Take the ring', kind: 'action' };
      if (calm) return { label: 'Ring console', verb: 'Look', text: 'Twelve keys, all blue, all asleep. The console says: “HOLDER: temp”. It has never been so polite to anybody.' };
      return base;
    case 'sf_keydoor':
      if (has('key-room-open')) return { label: 'Key room', verb: 'Look', text: 'The door has sunk into the floor. It’s warm inside, and it hums.' };
      return base;
    case 'sf_lift':
      if (calm) return { label: 'Lift to the street', verb: 'Call the lift', text: 'It answers: a hum, a long way up. The display says “NETWORK DISTRICT”. Not tonight, but soon.' };
      return base;
    case 'sf_scanner':
      if (calm) return { ...base, text: 'The frames are blue now. They still read badges, faces and heartbeats. They ask you what to do about it.' };
      if (has('badge-valid')) return { ...base, text: 'Two thin white frames. They read your badge file, and they believe it: temp, staff. Welcome to work.' };
      return base;
    case 'sf_turnstile':
      if (has('badge-valid')) return { ...base, text: 'Blue lamps. The gate thinks you work here. It isn’t entirely wrong.' };
      return base;
    case 'sf_monitors':
      if (!has('wall-replay')) return base;
      return {
        ...base,
        text:
          '3 November, 04:11. Cell 3 stands open, and a woman walks out of it by herself.\n\nShe stops, looks straight into the camera, and holds up both hands: eight fingers.\n\n' +
          'Then she walks to the lift. It opens for her. The recording starts again.',
      };
    case 'sf_cell_shut':
      if (has('cells-open') || calm) return { label: 'Cell', verb: 'Look in', text: 'The lamp over the door is blue, and the lock has let go. Nobody was in there. Nobody will be again.' };
      return base;
    case 'sf_emblem':
      if (calm) return { ...base, text: 'The hexagon is dark. Without its light you can read the line under it at last: “For those who sleep, and those who guard them”.' };
      return base;
    case 'sf_alarm':
      if (calm) return { ...base, text: 'NO ALARM. Under it, a counter that has just started again from zero.' };
      return base;
    default:
      return base;
  }
}
