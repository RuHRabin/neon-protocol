/** Codex entries of the Security Facility act: what its operations uncover, and what was read there, word for word. */
import type { LoreEntry } from '../hideout/lore';
import { SF_INTERACTABLES } from './interactables';

const FOUND = ['sf_notice', 'sf_roster', 'sf_monitors', 'sf_transfers', 'sf_files', 'sf_folder', 'sf_wall'];

const STORY: LoreEntry[] = [
  {
    id: 'ives-and-bell', group: 'People', title: 'Ives and Bell', unlock: { mission: 'security-02-eyes-down' },
    body: [
      'Ives had the night watch, and shared one log out of twelve with everybody. Bell ran the records room, and left scripts and advice for whoever would get the login “temp” after her.',
      'They were dismissed on 3 November. Neither of them left without leaving something behind for you.',
    ],
  },
  {
    id: 'eight-fingers', group: 'People', title: 'Eight fingers', unlock: { mission: 'security-03-closed-folder' },
    body: [
      '3 November, 04:10: cell 3 opened, and nobody from the watch had opened it. Mira walked out, held up eight fingers to the camera, and took a lift that is locked for everyone else.',
      'WARDEN wrote “moved” into the log afterwards. It was covering for something it doesn’t understand.',
    ],
  },
  {
    id: 'key-07', group: 'Sector 9', title: 'Key 07', unlock: { mission: 'security-04-borrowed-rights' },
    body: [
      'The order that put WARDEN in charge of the Security Facility is signed with key 07. The signature is good. The person it belongs to had left two years earlier, and the key was still in the ring.',
      'Nobody gave WARDEN the order. It signed for itself.',
    ],
  },
  {
    id: 'junction-8', group: 'Sector 9', title: 'Junction 8', unlock: { mission: 'security-04-borrowed-rights' },
    body: ['Where Mira went: up in the lift, to the Network District, junction 8. “Ordered: not by WARDEN. Origin unknown. Searching.”'],
  },
  {
    id: 'the-engineer', group: 'People', title: 'The engineer', unlock: { mission: 'security-05-the-ring' },
    body: [
      'Kestrel wrote WARDEN. It was meant to keep people’s doors locked against thieves. She left in 2087, when NEXUS asked her to teach it who the thieves were, and she never took her key out of the ring.',
      'Everything WARDEN has signed since then carries her name. The ring is yours now, with her key in it.',
    ],
  },
];

export const SF_LORE: readonly LoreEntry[] = [...STORY, ...FOUND.map((id): LoreEntry => {
  const t = SF_INTERACTABLES[id]!;
  return { id: `found-${id}`, group: 'Found in the Security Facility', title: t.title ?? t.label, body: (t.text ?? '').split('\n\n'), unlock: { read: id } };
})];
