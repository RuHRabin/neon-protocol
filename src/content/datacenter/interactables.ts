/**
 * What the player can look at and use in the Data Center. Ids match the interactables in
 * public/models/datacenter/datacenter-meta.json. Kinds work as in the Hideout's file.
 */
import type { InteractionView, WorldView } from '../hideout/interaction-states';

export const DC_ZONE_LABELS: Record<string, string> = {
  dc_entry: 'Service entrance',
  dc_hall: 'Server hall',
  dc_noc: 'Operations room',
  dc_cool: 'Cooling plant',
  dc_tape: 'Tape archive',
  dc_vault: 'Relay vault',
};

export const DC_INTERACTABLES: Record<string, InteractionView> = {
  dc_exit: { label: 'Service corridor', verb: 'Go back to the Hideout', kind: 'action' },
  door_dc_entry: { label: 'Server hall door', verb: 'Open' },
  door_dc_noc: { label: 'Operations room door', verb: 'Open' },
  door_dc_cool: { label: 'Cooling plant door', verb: 'Hold to force open' },
  dc_store_terminal: { label: 'Storage server s9-store-03', verb: 'Use terminal' },
  dc_noc_terminal: { label: 'Operations workstation s9-noc-01', verb: 'Use terminal' },
  dc_scanner: { label: 'Staff scanner', verb: 'Inspect', text: 'A NEXUS scanner arch, still lit, still watching. Its network is down: nobody is reading what it sees.' },
  dc_rules: {
    label: 'Site rules',
    verb: 'Read',
    title: 'SITE RULES, SECTOR 9 DATA CENTER',
    text:
      '1. Badges are worn at all times.\n\n2. No food in the server hall. (Handwritten: “Oren, this means noodles.”)\n\n' +
      '3. The relay vault is not part of this site. Do not enter it, clean it, or log its power use.\n\n' +
      '4. In an emergency NEXUS will unlock the doors. (Handwritten, a different pen: “it didn’t”)',
  },
  dc_pit: { label: 'Open floor', verb: 'Look down', text: 'A lifted floor tile. Cables as thick as an arm run underneath, one of them still glowing blue, all of them towards the vault.' },
  dc_racks: { label: 'Server racks', verb: 'Inspect', text: 'Eighty racks, and nine still running on batteries. The rest are cold. A few have been stripped in a hurry.' },
  dc_fallen: { label: 'Fallen rack', verb: 'Inspect', text: 'Half a ton of servers, pulled over across the aisle. It didn’t fall by itself: there are pry marks on the feet.' },
  dc_vault: {
    label: 'Relay vault',
    verb: 'Try the glass',
    text: 'Armoured glass, and no handle on this side. Behind it, WARDEN’s relay pulses on a power line of its own. Not without a plan.',
  },
  dc_security: { label: 'Security Facility door', verb: 'Try the door', text: 'Shut and guarded from the other side. This is the way deeper into NEXUS, but not yet.' },
  dc_videowall: {
    label: 'Video wall',
    verb: 'Read',
    title: 'VIDEO WALL',
    text:
      'Six panels, four of them dead.\n\nOne shows a map of the server hall: eighty little squares, nine of them lit.\n\n' +
      'The other has been taken over. A magenta hexagon turns slowly over the words “SITE ABANDONED. THANK YOU FOR YOUR SERVICE.”',
  },
  dc_shiftlog: {
    label: 'Shift log',
    verb: 'Read',
    title: 'SHIFT LOG',
    text:
      'A clipboard, the last page half filled in.\n\n— “Wed 2 Nov, 21:00. Oren on. Alone again.”\n\n— “22:15. Somebody is in the vault. No badge number in the log, just dashes.”\n\n' +
      '— “23:47. Everything went at once. Doors locked. The vault didn’t even flicker.”\n\n— “23:58. Going out through the service corridor. If the old crew is still down there, they should see what’s on store-03.”',
  },
  dc_whiteboard: {
    label: 'Whiteboard',
    verb: 'Read',
    title: 'WHITEBOARD',
    text:
      'NIGHT SHIFT\n\n1. free space on store-03 (crossed out)\n\n2. copy archive to tape\n\n3. who renamed the logs??\n\n4. find Oren\n\n' +
      'Beside it, a rough plan of the server hall. The vault is circled in red, hard enough to tear the surface: “DON’T”.',
  },
  dc_coffee: { label: 'Coffee machine', verb: 'Inspect', text: 'DESCALE NOW, says the little amber light. It has outlived the staff, the mains and most of the city.' },
  dc_crac: { label: 'Cooling unit 3', verb: 'Inspect', text: 'The last fan still turning, slowly, on battery. There’s hardly any heat left in the hall for it to move.' },
  dc_pump: { label: 'Coolant pump', verb: 'Inspect', text: 'Seized. Coolant has been dripping from the flange since the Cascade; that’s the puddle.' },
  dc_gauges: { label: 'Pressure gauges', verb: 'Read', title: 'COOLING PLANT, GAUGES', text: 'Loop A: 0 bar.\n\nLoop B: 0 bar.\n\nLoop C, labelled in marker “vault, do not touch”: 6.2 bar, and perfectly steady.' },
  dc_robot: { label: 'Tape robot', verb: 'Inspect', text: 'It stopped halfway through fetching a tape. The slot it was reaching for is empty.' },
  dc_tapes: {
    label: 'Tape shelves',
    verb: 'Read',
    title: 'TAPE ARCHIVE',
    text:
      'Thousands of cartridges, each with a printed label: district, year, month.\n\nWhole rows are missing from the last three years. The gaps are too neat for a robbery: somebody had a list.\n\n' +
      'One label is handwritten: “relay 14, before.”',
  },
  dc_drive: { label: 'Tape drive', verb: 'Inspect', text: 'Powered, and waiting for a tape. The slot is just big enough to post a cartridge through.' },
};

const TWO_COPIES = 'datacenter-03-two-copies';
const COLD_LOOP = 'datacenter-05-cold-loop';

/**
 * The text and kind for a Data Center interactable now (the tape drive, the valve, the vault
 * and the things they change). The world never runs ahead of the terminal: an action is offered
 * only while its objective is current.
 */
export function describeDataCenter(id: string, v: WorldView): InteractionView | null {
  const base = DC_INTERACTABLES[id] ?? null;
  const has = (f: string) => v.flags.has(f);
  const at = (mission: string, objective: number) => v.active?.id === mission && v.active.objective === objective;
  const ours = has('relay-ours') || has('relay-taken');
  switch (id) {
    case 'dc_drive':
      if (at(TWO_COPIES, 4)) return { label: 'Tape drive', verb: 'Take the cartridge', kind: 'action' };
      if (has('tape-taken')) return { label: 'Tape drive', verb: 'Inspect', text: 'Empty, and off. The cartridge is in your pocket.' };
      return base;
    case 'dc_pump':
      if (at(COLD_LOOP, 3)) return { label: 'Valve 27, loop C', verb: 'Turn the wheel', kind: 'action' };
      if (has('valve-closed')) return { label: 'Valve 27, loop C', verb: 'Inspect', text: 'Shut tight. The pipe behind it is already warm.' };
      if (v.active?.id === COLD_LOOP) return { label: 'Valve 27, loop C', verb: 'Try the wheel', kind: 'locked', text: 'Locked. The plant only lets go of the wheel for a valid order: see /srv/plant.' };
      return base;
    case 'dc_vault':
      if (at(COLD_LOOP, 4)) return { label: 'Relay vault', verb: 'Take the relay', kind: 'action' };
      if (ours) return { label: 'Relay 14', verb: 'Look', text: 'Cyan, and calm. The same machine, saying something else. It answers to Null Sector now.' };
      return base;
    case 'dc_gauges':
      if (!base || !has('valve-closed')) return base;
      return { ...base, text: 'Loop A: 0 bar.\n\nLoop B: 0 bar.\n\nLoop C, labelled in marker “vault, do not touch”: 0 bar. Somebody touched it.' };
    case 'dc_racks':
      if (ours) return { label: 'Server racks', verb: 'Inspect', text: 'Every rack that still has servers in it is running. The hall hums like it must have before.' };
      if (has('disks-online')) return { label: 'Server racks', verb: 'Inspect', text: 'About half of them are awake now, blinking at nothing in particular.' };
      return base;
    case 'dc_videowall':
      if (!base || !has('wall-live')) return base;
      return {
        ...base,
        text: ours
          ? 'All six panels are alive: doors, power, cooling, the map of the hall with every rack lit.\n\nThe magenta hexagon is gone. In its place, in cyan: “N//S”.'
          : 'The dead panels are back, scrolling every door in the building: badge, place, time.\n\nFive lines are picked out in amber. Four dashes where a name should be.\n\nThe magenta hexagon still turns over its message. It hasn’t noticed.',
      };
    case 'dc_security':
      // the relay ran its lock: with the relay, the door is ours too
      if (has('relay-ours')) return { label: 'Security Facility', verb: 'Go through', kind: 'action' };
      return base;
    case 'dc_store_terminal':
    case 'dc_noc_terminal':
      return base;
    default:
      return base;
  }
}
