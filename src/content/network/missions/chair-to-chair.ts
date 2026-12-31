/**
 * Network District · Mission 2 — "Chair to Chair".
 * Goal in the world: follow Mira's trail over the wires, from the kiosk to the radio shop to the exchange, and answer her.
 * Linux skills: `ssh HOST`, the prompt, `exit`, one command on another machine: `ssh HOST COMMAND`.
 */
import type { ImageEntry } from '../../../sim/image';
import type { MissionContext, MissionDef } from '../../../game/missions/types';
import { ensureFiles, peek } from '../../../game/missions/files';
import { at, before, HOME, keep, keepLogins, readOn } from './story-files';

export const JUNOS_NOTE = `${HOME}/for-you.txt`;
const BOX = '/srv/exchange/lost-property';
export const MIRAS_NOTE = `${BOX}/0388.txt`;
export const ANSWER = `${BOX}/answer.txt`;

const JUNO: ImageEntry = {
  path: JUNOS_NOTE, type: 'file', owner: 'runner', ageMinutes: before('2089-11-03T07:30:00Z'),
  content: `Hello. If you can read this you didn't walk, and that's what I hoped.

A woman came in on 3 November before I was open. Uniform coat, not hers. No shoes to
speak of. She wanted a long-wave receiver and twenty metres of aerial, and she asked me
which of the machines in this street WARDEN never looks at.

I said: nobody has ever looked into the lost property at the telephone exchange. Not once.
She laughed. I think it was the first time in a while.

So. Lost property. On s9-exchange, in  /srv/exchange/lost-property

-- Juno
`,
};
const FOLDER: ImageEntry = { path: BOX, type: 'dir', mode: 0o1777, ageMinutes: before('2089-11-03T04:40:00Z') };
const MIRA: ImageEntry = {
  path: MIRAS_NOTE, type: 'file', ageMinutes: before('2089-11-03T04:44:00Z'),
  content: `LOST: one badge, number 0388. Cooling plant.
FOUND: one person, same number.

To whoever comes after me.

A locked door opened, and I walked out of it. I didn't ask it to. I've been listening to
whatever did that ever since, and I'm close to it now. I won't write where on a machine
that WARDEN can read. If you came here through the wires, you know how to look.

I can hear you typing, or I'll pretend I can. Put an answer in this folder:

    answer.txt     the name of the machine you are sitting at

Then I know where to ring.

M.
`,
};
const FILLER: ImageEntry[] = [
  { path: `${BOX}/umbrella.txt`, type: 'file', content: 'Black umbrella. Left on 14 March 2071. Still ours.\n', ageMinutes: before('2071-03-14T12:00:00Z') },
  { path: `${BOX}/tooth.txt`, type: 'file', content: 'One tooth. Gold. We do not ask.\n', ageMinutes: before('2084-06-02T12:00:00Z') },
];

/** The three chairs of the street: a sentence that names one of them is an answer. */
export const NAMES_A_CHAIR = /\b(s9-kiosk|kiosk|s9-radio|radio|s9-exchange|exchange|10\.20\.1\.(1|10|20))\b/i;

export const CHAIR_TO_CHAIR: MissionDef = {
  id: 'network-02-chair-to-chair',
  act: 'Network District · 2',
  title: 'Chair to Chair',
  machine: 's9-kiosk',
  briefing: {
    from: 'Kestrel',
    live: true,
    lines: [
      'Mira stood at that kiosk on the third of November and asked it the way to junction 8. Then she went into two shops that weren’t open yet. That’s all I have.',
      'You could knock on both doors. Or you could stay under that little roof and go there through the wire. ssh opens a session on another machine: from then on, what you type happens there, not here.',
      'Watch your prompt. The name after the @ is the machine you’re on. When you’re done, exit brings you back to the one before.',
      'Start with the radio shop. Juno mends things and minds her own business, so if she left a note, it’s because somebody asked her to.',
    ],
  },
  prepare: (c) => {
    keepLogins(c as MissionContext);
    ensureFiles(at(c, 's9-radio'), [JUNO]);
    ensureFiles(at(c, 's9-exchange'), [FOLDER, MIRA, ...FILLER]);
  },
  repair: (c, current) => keep(c, [['s9-radio', current === 0 ? [JUNO] : []], ['s9-exchange', [FOLDER, ...(current <= 1 ? [MIRA] : [])]]]),
  objectives: [
    {
      id: 'juno',
      text: 'Find out what Juno left for you on the radio shop’s computer',
      check: readOn('s9-radio', JUNOS_NOTE),
      hints: [
        'The machine is called s9-radio, or just radio. You don’t have to get wet.',
        '`ssh radio` takes you there. Your prompt changes to runner@s9-radio. Then look around as always: `ls`, `cat`.',
        `Type:  ssh radio cat ${JUNOS_NOTE}`,
      ],
    },
    {
      id: 'mira',
      text: 'Look through the lost property at the telephone exchange',
      check: readOn('s9-exchange', MIRAS_NOTE),
      hints: [
        'Juno’s note names the machine and the folder. Among the things in it, one has a number you’ve seen before.',
        'Go to the exchange with `ssh exchange`: from the radio shop, or after `exit` from the kiosk. Both work. Then `ls /srv/exchange/lost-property`.',
        `Type:  ssh exchange cat ${MIRAS_NOTE}`,
      ],
    },
    {
      id: 'answer',
      text: 'Leave Mira an answer, in the same folder: answer.txt, with the name of the machine you’re sitting at',
      check: (c) => NAMES_A_CHAIR.test(peek(at(c, 's9-exchange'), ANSWER) ?? ''),
      hints: [
        'The file has to be on the exchange, next to her note. The name inside is the machine you’re really in front of.',
        'On the exchange, `echo s9-kiosk > /srv/exchange/lost-property/answer.txt` does it. If your prompt still says s9-kiosk, go there first: `ssh exchange`.',
        `Type:  echo s9-kiosk | ssh exchange "cat > ${ANSWER}"`,
      ],
    },
  ],
  worldReaction: 'phone-rings',
  xp: { base: 300, bonus: 60 },
  learned: [
    { command: 'ssh HOST', what: 'open a session on another machine' },
    { command: 'exit', what: 'close it, and be back on the one before' },
    { command: 'ssh HOST COMMAND', what: 'run one command there and stay here' },
    { command: 'user@host', what: 'read the prompt: who you are, and where' },
  ],
  debrief: {
    lines: [
      'Listen! Is that… that’s a telephone. That’s the box at the junction, and it’s ringing.',
      'She’s alive, operator. She’s awake, she’s close, and she reads the lost property. I take back everything I ever said about paperwork.',
      '“I’ve been listening to whatever did that.” It sings, you know. Every night at ten past four. Juno has a radio that hears it. I want to hear it too.',
    ],
    consequence: 'In the phone box at junction 8, the telephone started to ring.',
  },
  teach: {
    juno: {
      title: 'Another machine, this keyboard',
      body: 'ssh is short for “secure shell”. ssh radio opens a session on the machine called radio, and your key gets you in without a password. The first time, it says that it will remember that machine’s identity. From then on everything you type runs over there, until you type exit.',
      examples: [['ssh radio', 'go there'], ['ls', 'now this is the radio shop’s home folder'], ['exit', 'and back']],
    },
    mira: {
      title: 'Where am I?',
      body: 'Sessions stack up. From the radio shop you can go straight on to the exchange, and then exit takes you back one step at a time. If you lose track, read the prompt or ask hostname. For a single command you don’t have to go at all: write it after the name.',
      examples: [['ssh exchange', 'go on from wherever you are'], ['ssh exchange ls /srv/exchange', 'or just ask, and stay'], ['hostname', 'if you’ve lost count']],
    },
    answer: {
      title: 'A file over there',
      body: 'A file is made on the machine where the command runs. echo … > FILE at the exchange’s prompt makes it there. At the kiosk’s prompt it would make it on the kiosk, and she’d never see it.',
      examples: [['ssh exchange', 'first be there'], ['echo s9-kiosk > /srv/exchange/lost-property/answer.txt', 'then write'], ['ls /srv/exchange/lost-property', 'and look']],
    },
  },
};
