/** Codex entries of the Network District act: what its operations uncover, and what was read there, word for word. */
import type { LoreEntry } from '../hideout/lore';
import { ND_INTERACTABLES } from './interactables';

const FOUND = ['nd_liftwall', 'nd_board', 'nd_plate', 'nd_logbook', 'nd_map', 'nd_receipt', 'nd_pinned', 'nd_ad'];

const STORY: LoreEntry[] = [
  {
    id: 'cable-street', group: 'Sector 9', title: 'Cable Street', unlock: { mission: 'network-01-whos-there' },
    body: [
      'The Network District is where the wires of Sector 9 come together: the telephone exchange, a street of small shops, and junction 8, where every cable ends.',
      'On 3 November WARDEN cut it off from the towers and took the street lamps off the network. Four machines still answer. One doesn’t.',
    ],
  },
  {
    id: 'juno-and-teodora', group: 'People', title: 'Juno and Teodora', unlock: { mission: 'network-02-chair-to-chair' },
    body: [
      'Juno repairs radios and minds her own business, which is how she knows everybody’s. Teodora ran the exchange at night, until the building told her it didn’t need people any more. She left the front door open.',
      'Between them they got a stranger in somebody else’s coat to where she needed to go, and never asked her name.',
    ],
  },
  {
    id: 'eight-notes', group: 'Sector 9', title: 'Eight notes', unlock: { mission: 'network-03-eight-notes' },
    body: [
      '104.6 MHz, ten past four, every night: up, up, down, up, down, down, up, down. In the exchange’s old signal table that is one letter: K.',
      'It is how a small program used to say that it had woken up, in a room with one computer, in 2083. Its author could hear it from the kitchen.',
    ],
  },
  {
    id: 'wren', group: 'People', title: 'WREN', unlock: { mission: 'network-04-right-key' },
    body: [
      'Kestrel’s first program. It sits by a door and opens it for whoever lives there. NEXUS bought it, made it bigger, and gave it two more letters: A and D. Access denied. That is WARDEN.',
      'The first copy was thrown away. It has lived on forgotten disks ever since. It doesn’t know the word “denied”, and it opened a cell without a handle because somebody inside was tapping on the wall.',
    ],
  },
  {
    id: 'mira-found', group: 'People', title: 'Mira, found', unlock: { mission: 'network-05-way-back' },
    body: [
      'She walked out of cell 3 in a borrowed coat, asked a kiosk the way, and has lived behind the door with the chalk bird since: listening to the wires and folding paper swans.',
      'When the lamps came on she saw the whole street for the first time in days, and somebody behind the counter of the noodle stall.',
    ],
  },
  {
    id: 'oren-found', group: 'People', title: 'Oren, found', unlock: { mission: 'network-05-way-back' },
    body: ['It was his cousin’s stall. He had been cooking in the dark for three days for anybody who found the way by smell. There are three bowls on the counter. One of them says OPERATOR.'],
  },
];

export const ND_LORE: readonly LoreEntry[] = [...STORY, ...FOUND.map((id): LoreEntry => {
  const t = ND_INTERACTABLES[id]!;
  return { id: `found-${id}`, group: 'Found in the Network District', title: t.title ?? t.label, body: (t.text ?? '').split('\n\n'), unlock: { read: id } };
})];
