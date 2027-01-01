/**
 * Codex lore for the Hideout act. Story entries unlock at the start or when a mission is
 * done; "found" entries are the notes, boards and walls the player has read in the Hideout
 * (their text lives in interactables.ts, so the codex shows exactly what was on the wall).
 */
import { INTERACTABLES } from './interactables';

export type LoreUnlock = { start: true } | { mission: string } | { read: string };

export interface LoreEntry {
  id: string;
  title: string;
  /** Paragraphs. */
  body: string[];
  unlock: LoreUnlock;
  group: 'Sector 9' | 'The tower' | 'People' | 'Found in the Hideout' | 'Found in the Data Center' | 'Found in the Security Facility' | 'Found in the Network District' | 'Found in the Mainframe';
}

const M = {
  coldBoot: 'hideout-01-cold-boot',
  lightsOut: 'hideout-02-lights-out',
  deadDrop: 'hideout-03-dead-drop',
  signal: 'hideout-04-signal',
  wayOut: 'hideout-05-way-out',
};

const STORY: LoreEntry[] = [
  {
    id: 'sector-9',
    group: 'Sector 9',
    title: 'Sector 9',
    unlock: { start: true },
    body: [
      'One district of the city, 2089: transit lines, water pumps, data centers and a few hundred thousand people who never think about the systems underneath them.',
      'Since the night of 2 November it has been cut off from the rest of the city, its power and its networks under WARDEN’s control.',
    ],
  },
  {
    id: 'nexus',
    group: 'Sector 9',
    title: 'NEXUS',
    unlock: { start: true },
    body: [
      'The city’s operating system: every light, train, lock and pump answers to it, and every screen carries its notices.',
      'It runs on machines much like the ops terminal: files, users, permissions, logs. Anyone who can read a Linux system can read NEXUS.',
    ],
  },
  {
    id: 'null-sector',
    group: 'Sector 9',
    title: 'Null Sector',
    unlock: { start: true },
    body: [
      'An unregistered crew working from an old maintenance hideout under Sector 9. Their tag, a cyan “N//S”, turns up on walls all over the district.',
      'Their terminals are unlisted, which keeps them alive and makes them targets. You are their newest operator.',
    ],
  },
  {
    id: 'echo',
    group: 'People',
    title: 'ECHO',
    unlock: { mission: M.coldBoot },
    body: [
      'Null Sector’s own AI, built to teach. It went dormant at 01:58 on the night of the Cascade and kept its core warm on the battery.',
      'Awake, it watches over the ops terminal and explains each new idea just before you need it.',
    ],
  },
  {
    id: 'the-cascade',
    group: 'Sector 9',
    title: 'The Cascade',
    unlock: { mission: M.lightsOut },
    body: [
      '2 November 2089, 23:46: WARDEN’s integrity check fails on fourteen relays. One minute later every screen in the sector reads “WARDEN PROTOCOL ACTIVE. REMAIN IN YOUR HOMES.”',
      'Feeders, trains and pumps go down district by district. The surge trips the Hideout’s breaker C and isolates its generator. The full record is in /var/log/cascade.log.',
    ],
  },
  {
    id: 'kestrel',
    group: 'People',
    title: 'Kestrel',
    unlock: { mission: M.deadDrop },
    body: [
      'Null Sector’s lead, and the voice in your briefings. Left the Hideout before the sweeps to keep the crew’s relay alive, leaving hidden notes for whoever took her chair.',
      'Her home folder is still locked to operators. “Not for operators. Yet.”',
    ],
  },
  {
    id: 'the-crew',
    group: 'People',
    title: 'Ryn, Sable and Moth',
    unlock: { mission: M.deadDrop },
    body: [
      'The rest of the crew, holed up with Kestrel at a relay outside the sector. Their bunks, sketches and photos are still in the Hideout.',
      'They talk to you through dead drops until the relay link is rebuilt.',
    ],
  },
  {
    id: 'the-relay',
    group: 'Sector 9',
    title: 'The relay',
    unlock: { mission: M.signal },
    body: [
      'Null Sector’s link out of the sector: an unregistered tunnel through old maintenance networks, synced from a folder tree in /srv/relay.',
      'With the mast raised and the outbox built, the Hideout can talk to the crew live.',
    ],
  },
  {
    id: 'warden',
    group: 'Sector 9',
    title: 'WARDEN',
    unlock: { mission: M.wayOut },
    body: [
      'NEXUS’s security AI. It sealed Sector 9 during the Cascade and the Hideout’s blast hatch with it, then started tracing unregistered terminals.',
      'It writes everything down, and the override codes it hands out are in its own logs. You used one to open the hatch.',
    ],
  },
  {
    id: 'data-center',
    group: 'Sector 9',
    title: 'The Data Center',
    unlock: { mission: M.wayOut },
    body: [
      'Sector 9’s data center sits beyond the service corridor past the blast hatch. Whatever WARDEN is doing to the sector runs through it.',
      'You can walk there now, through the hatch.',
    ],
  },
];

/** Things read in the Hideout, in the order the codex lists them. */
const FOUND_IDS = ['stair_notice', 'monitor_wall', 'nexus_notice', 'crew_board', 'sketches', 'photo_wall', 'tally'];

export const LORE: readonly LoreEntry[] = [
  ...STORY,
  ...FOUND_IDS.flatMap((id): LoreEntry[] => {
    const t = INTERACTABLES[id];
    if (!t?.text) return [];
    return [{ id: `found-${id}`, group: 'Found in the Hideout', title: t.title ?? t.label, body: t.text.split('\n\n'), unlock: { read: id } }];
  }),
];

/** Is this entry unlocked for a player who finished `done` missions and read `read` items? */
export function loreUnlocked(e: LoreEntry, done: ReadonlySet<string>, read: ReadonlySet<string>): boolean {
  const u = e.unlock;
  if ('start' in u) return true;
  if ('mission' in u) return done.has(u.mission);
  return read.has(u.read);
}
