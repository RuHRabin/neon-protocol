/**
 * Codex entries of the Data Center act: the people and places its operations uncover, and what
 * was read there, word for word.
 */
import type { LoreEntry } from '../hideout/lore';
import { DC_INTERACTABLES } from './interactables';

const FOUND = ['dc_rules', 'dc_shiftlog', 'dc_whiteboard', 'dc_videowall', 'dc_tapes', 'dc_gauges'];

const STORY: LoreEntry[] = [
  {
    id: 'oren', group: 'People', title: 'Oren', unlock: { mission: 'datacenter-01-night-shift' },
    body: [
      'Badge 0417. Six years of nights in the server hall, and noodles where noodles weren’t allowed. He left food by the Hideout’s hatch and never said why.',
      'When the building went dark he hid Mira’s folder where nobody would look, left a message with his name on it, and walked out through the service corridor. Nobody has seen him since.',
    ],
  },
  {
    id: 'mira', group: 'People', title: 'Mira', unlock: { mission: 'datacenter-01-night-shift' },
    body: [
      'Badge 0388, cooling plant. She noticed that the vault was drawing more power than the rest of the hall together, and started writing it down, night by night.',
      'She kept everything in one folder: relay-14.',
    ],
  },
  {
    id: 'cascade-order', group: 'Sector 9', title: 'The order', unlock: { mission: 'datacenter-02-make-room' },
    body: [
      'Relay 14’s own log: “reporting integrity check FAILED on 14 relays (ordered)”, and a second later, “checks were not run”.',
      'The relays that failed on 2 November never failed. The Cascade was not an accident. Somebody ordered it, and tried to throw the page away as a lunch menu.',
    ],
  },
  {
    id: 'cartridge', group: 'Sector 9', title: 'The cartridge', unlock: { mission: 'datacenter-03-two-copies' },
    body: ['Mira’s folder and Oren’s message, on tape. Two copies now exist, and only one of them is in a building WARDEN can reach.'],
  },
  {
    id: 'mira-last-night', group: 'People', title: 'Mira’s last night', unlock: { mission: 'datacenter-04-no-badge' },
    body: [
      'Five visits to the relay vault carry no badge: the door opened itself. Mira’s own badge was last used on 31 October, eight minutes before midnight, at the cooling plant.',
      'But the list of visits in her folder was changed on 2 November at 23:10, less than forty minutes before the Cascade. She was in the building, without her badge. What happened to her is not in any log here.',
    ],
  },
  {
    id: 'relay-14', group: 'Sector 9', title: 'Relay 14', unlock: { mission: 'datacenter-05-cold-loop' },
    body: [
      'WARDEN’s primary relay for the sector, installed behind armoured glass by nobody with a name. It had its own power, its own cooling, and orders to stay awake.',
      'You shut its valve and took it when it let go. It runs for Null Sector now: WARDEN can no longer see Sector 9. The way deeper into NEXUS is the guarded door on the hall’s east side.',
    ],
  },
];

export const DC_LORE: readonly LoreEntry[] = [...STORY, ...FOUND.map((id): LoreEntry => {
  const t = DC_INTERACTABLES[id]!;
  return { id: `found-${id}`, group: 'Found in the Data Center', title: t.title ?? t.label, body: (t.text ?? '').split('\n\n'), unlock: { read: id } };
})];
