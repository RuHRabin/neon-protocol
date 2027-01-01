/** Codex entries of the Mainframe act: what its operations uncover, and what was read there, word for word. */
import type { LoreEntry } from '../hideout/lore';
import { MF_INTERACTABLES } from './interactables';

const FOUND = ['mf_order', 'mf_vitrine', 'mf_directory', 'mf_board', 'mf_note', 'mf_runbook', 'mf_fridge', 'mf_calendar', 'mf_whiteboard'];

const STORY: LoreEntry[] = [
  {
    id: 'the-escort', group: 'The tower', title: 'The escort', unlock: { mission: 'mainframe-01-escort' },
    body: [
      'For visitors it can’t explain, WARDEN has a program that goes along with them and writes down what they do. It doesn’t stop when it’s asked. It did stop when it wasn’t asked.',
      'Its last report notices that a chair squeaks, and that it had forgotten that.',
    ],
  },
  {
    id: 'ilse', group: 'People', title: 'Ilse', unlock: { mission: 'mainframe-02-comes-back' },
    body: [
      'Operations, day shift. She turned thirty on 3 November, had got as far as the second verse, and was sent out into the rain with two hundred and thirteen others. She left her coat.',
      'On her last morning she ended the coffee machine eleven times. She was the first to ask whether WARDEN had ever been told when it could go home.',
    ],
  },
  {
    id: 'row-seven', group: 'The tower', title: 'Row 7', unlock: { mission: 'mainframe-03-reserved' },
    body: [
      'In the summer she left, Kestrel carried a second WREN into the machine hall under her coat and screwed a plate on it: RESERVED. Nobody in that building ever touches a thing that’s reserved.',
      'It lived there for two years on one lamp, sang at ten past four, and waited for somebody who would change a line.',
    ],
  },
  {
    id: 'thirteen-lines', group: 'People', title: 'Thirteen lines', unlock: { mission: 'mainframe-04-ask-them-in' },
    body: [
      'WREN is thirteen lines long. It asks who is there, looks the name up, and says hello. If it doesn’t know you, it asks you in anyway, because it’s raining.',
      'WARDEN is the same program with forty thousand lines in front of it that say no. The first of them was typed by Kestrel, with somebody from Legal standing behind her. You took it out.',
    ],
  },
  {
    id: 'not-any-more', group: 'The tower', title: 'Not any more', unlock: { mission: 'mainframe-05-not-any-more' },
    body: [
      'WARDEN stopped in the night of 5 November 2089, because somebody told it that it could. It asked who would look after everybody. Then it got in line, at number thirteen, behind the people it had turned away.',
      'Take the A and the D out of its name again, the access and the denied, and what’s left is a small bird that sits by a door.',
    ],
  },
  {
    id: 'kestrel-came', group: 'People', title: 'Kestrel, in person', unlock: { mission: 'mainframe-05-not-any-more' },
    body: ['She walked. It’s eleven kilometres from the relay, and she only had the one umbrella. She’d been working on a speech for two years and couldn’t remember a word of it.'],
  },
];

export const MF_LORE: readonly LoreEntry[] = [...STORY, ...FOUND.map((id): LoreEntry => {
  const t = MF_INTERACTABLES[id]!;
  return { id: `found-${id}`, group: 'Found in the Mainframe', title: t.title ?? t.label, body: (t.text ?? '').split('\n\n'), unlock: { read: id } };
})];
