/**
 * What the player can look at and use in the Hideout.
 * Ids match the interactables in public/models/hideout/hideout-meta.json.
 *
 * kind:
 *   terminal — opens the NeonOS terminal
 *   door     — press E (or hold E for heavy doors); the prompt comes from the door state
 *   locked   — can't be used yet; shows the note
 *   info     — a one-line note in the HUD
 *   read     — opens a reading panel with the full text
 */

export interface InteractableText {
  /** Short name, shown under the crosshair. */
  label: string;
  /** Verb for the [E] prompt. */
  verb: string;
  /** For info / locked: the note. For read: the panel text (paragraphs split by blank lines). */
  text?: string;
  /** For read: the panel title. */
  title?: string;
}

export const ZONE_LABELS: Record<string, string> = {
  stair: 'Maintenance stairwell',
  ops: 'Ops floor',
  gen: 'Generator bay',
  work: 'Workshop',
  bunk: 'Bunks and kitchen',
  hatch: 'Blast hatch',
  beyond: 'Service corridor',
};

export const INTERACTABLES: Record<string, InteractableText> = {
  ops_terminal: { label: 'ECHO ops console', verb: 'Use terminal' },
  door_gen: { label: 'Generator bay door', verb: 'Hold to force open' },
  door_bunk: { label: 'Bunk room door', verb: 'Open' },
  hatch: {
    label: 'Blast hatch',
    verb: 'Try the hatch',
    text: 'Sealed from the other side. The magenta seal is NEXUS’s — it won’t answer to a crowbar.',
  },
  keypad: { label: 'Hatch keypad', verb: 'Inspect', text: 'Dead. No power reaches the hatch while the generator is down.' },
  bay_terminal: { label: 'Bay terminal', verb: 'Inspect', text: 'No power. This console runs off the generator, not the ops-floor battery.' },
  transformer: {
    label: 'Generator',
    verb: 'Inspect',
    text: 'Offline. The breakers tripped during the Cascade, and a cable is scorched black. Someone will have to bring this back.',
  },
  ops_breaker: { label: 'Breaker box', verb: 'Inspect', text: 'BATTERY ONLY. The ops floor is running on the backup cells. They won’t last forever.' },
  holo_table: {
    label: 'Holo-table',
    verb: 'Inspect',
    text: 'Standby mode: a slow scan of the city grid. ECHO used to brief the crew here.',
  },
  monitor_wall: {
    label: 'Monitor wall',
    verb: 'Read',
    title: 'MONITOR WALL',
    text:
      'Most screens are frozen on the last thing they showed before the Cascade: relay maps, error dumps, a weather feed for a city that no longer has weather satellites.\n\n' +
      'One screen is not frozen. A magenta feed loops a NEXUS public notice: “Citizens are reminded that unregistered network nodes are a danger to public order.”\n\n' +
      'Someone has stuck a strip of tape across the bottom: “they can see us, we can see them. don’t touch.”',
  },
  nexus_notice: {
    label: 'NEXUS notice',
    verb: 'Read',
    title: 'NEXUS PUBLIC NOTICE 4471-B',
    text:
      'All residents of Sector 9 must register personal compute devices with their district office by 1 December 2089.\n\n' +
      'Unregistered devices will be disconnected for your safety.\n\n' +
      'NEXUS keeps the city running. Help NEXUS help you.',
  },
  crew_board: {
    label: 'Crew board',
    verb: 'Read',
    title: 'CREW BOARD',
    text:
      'Pinned notes, joined with amber thread:\n\n' +
      '— “Relay 3 dropped at 23:47. Relay 5 at 23:49. It’s spreading. — K”\n\n' +
      '— “ECHO says the Cascade isn’t random. It’s looking for something.”\n\n' +
      '— “New operator arrives Saturday. Start them on the ops console. Teach them the basics before anything else. — K”\n\n' +
      '— A photo of the crew, five people squinting into a torch beam. Four faces are circled.',
  },
  drone: { label: 'Kestrel’s drone', verb: 'Inspect', text: 'Half built. Four rotors, no flight controller. A sticky note on the frame: “needs firmware. ask ECHO.”' },
  sketches: {
    label: 'Workbench sketches',
    verb: 'Read',
    title: 'SKETCHES',
    text:
      'Pencil drawings of the drone from four angles, with arrows and crossings-out.\n\n' +
      'In the corner of the last page: “If I’m not back, the logs are in the usual place. You know how to look.”',
  },
  noodles: { label: 'Noodle cooker', verb: 'Inspect', text: 'Still warm. Someone left in a hurry — or not long ago.' },
  photo_wall: {
    label: 'Photo wall',
    verb: 'Read',
    title: 'PHOTO WALL',
    text:
      'Printed photos taped to the concrete: a rooftop at sunset, a birthday cake with too many candles, a dog wearing a hard hat.\n\n' +
      'Someone has written names under each one in marker. Under the newest photo there is only a question mark.',
  },
  tally: { label: 'Scratched tally', verb: 'Read', title: 'TALLY MARKS', text: 'Days counted on the wall in groups of five. The last group is unfinished.' },
  street_rubble: {
    label: 'Street entrance',
    verb: 'Inspect',
    text: 'Blocked. The stairwell to the street came down in the Cascade. The Hideout’s only way out now is through that hatch.',
  },
  way_out: {
    label: 'Towards the Data Center',
    verb: 'Go on to the Data Center',
  },
  stair_notice: {
    label: 'Defaced notice',
    verb: 'Read',
    title: 'NOTICE (DEFACED)',
    text:
      'A NEXUS curfew notice. Someone has sprayed a glowing cyan “N//S” across it: Null Sector’s tag.\n\n' +
      'Underneath, smaller, in pen: “operator — the console on the ops floor is yours. start there.”',
  },
};
