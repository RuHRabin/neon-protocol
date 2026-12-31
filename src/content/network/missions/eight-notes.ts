/**
 * Network District · Mission 3 — "Eight Notes".
 * Goal in the world: switch on the network card behind which Juno's old set sits, get its recording, and find out what it sings.
 * Linux skills: `ip link` with `sudo`, `scp HOST:FILE .`, `grep` on another machine.
 */
import type { ImageEntry } from '../../../sim/image';
import type { MissionContext, MissionDef } from '../../../game/missions/types';
import { ensureFiles, peek } from '../../../game/missions/files';
import { NOTES_TEXT, notesFor } from '../song';
import { at, before, holds, HOME, keep, keepLogins } from './story-files';

export const RECORDING = `${HOME}/eight-notes.txt`;
export const TABLE = '/srv/exchange/tones.txt';
export const WHO = `${HOME}/who.txt`;

const SONG: ImageEntry = {
  path: RECORDING, type: 'file', owner: 'runner', ageMinutes: before('2089-11-04T04:11:00Z'),
  content: `104.6 MHz                         i wrote it down for you, juno. you sleep too much.

  28 oct 04:10   ${NOTES_TEXT}
  29 oct 04:10   ${NOTES_TEXT}
  30 oct 04:10   ${NOTES_TEXT}
  31 oct 04:10   ${NOTES_TEXT}
   1 nov 04:10   ${NOTES_TEXT}
   2 nov 04:10   ${NOTES_TEXT}
   3 nov 04:10   ${NOTES_TEXT}        (and somebody laughed)
   4 nov 04:10   ${NOTES_TEXT}

up is the high one. eight notes is one letter, i think. it was like that in my day.
the telephone people had a table.
`,
};
const TONES: ImageEntry = {
  path: TABLE, type: 'file', ageMinutes: before('2066-02-01T09:00:00Z'),
  content: `SIGNAL TONES                               Sector 9 telephone exchange, 2066
One letter is eight tones. The first tone is sent first. Up is high.

${Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i)).map((l) => `  ${l}   ${notesFor(l)}`).join('\n')}
`,
};

/** The file says K, and no other single letter. */
export const saysK = (text: string): boolean => {
  const letters = text.match(/\b[A-Za-z]\b/g) ?? [];
  return /\bkestrel\b/i.test(text) || (letters.length > 0 && letters.every((l) => l.toUpperCase() === 'K'));
};

export const EIGHT_NOTES_MISSION: MissionDef = {
  id: 'network-03-eight-notes',
  act: 'Network District · 3',
  title: 'Eight Notes',
  machine: 's9-radio',
  briefing: {
    from: 'Kestrel',
    live: true,
    lines: [
      'That’s Juno’s own machine. On the bench behind you there’s an old set that listens all night. She gave it a network card and then switched the card off, because it kept talking to her.',
      'Her bench.txt says how to switch it on. It’s the second card, eth1. A card that’s down is like a wire nobody has plugged in: whatever is behind it doesn’t exist.',
      'I want what that set has recorded. scp copies a file from one machine to another. It’s cp, with a machine’s name and a colon in front of the file.',
      'And then I want to know what the notes mean. I have a feeling about it, and I don’t like it, so I won’t tell you what it is.',
    ],
  },
  prepare: (c) => {
    keepLogins(c as MissionContext);
    ensureFiles(at(c, 'old-set'), [SONG]);
    ensureFiles(at(c, 's9-exchange'), [TONES]);
  },
  repair: (c, current) => keep(c, [['old-set', current <= 1 ? [SONG] : []]]),
  objectives: [
    {
      id: 'card',
      text: 'Switch on this machine’s second network card, eth1',
      check: (c) => at(c, 's9-radio').net?.iface('eth1')?.up === true,
      hints: [
        '`ip -br addr` shows that eth1 is DOWN. Switching a card is root’s job, but Juno left you a rule for it.',
        '`sudo -l` shows the rule. The command is `ip link set CARD up`, with `sudo` in front.',
        'Type:  sudo ip link set eth1 up',
      ],
    },
    {
      id: 'fetch',
      text: 'Copy the recording from the machine old-set to this one',
      check: (c) => holds(c, 's9-radio', HOME, (t) => t.includes('3 nov 04:10') && t.includes(NOTES_TEXT)),
      hints: [
        'First see what’s there: `ssh old-set ls`.',
        '`scp MACHINE:FILE PLACE` copies from over there to here. A dot means “the folder I’m in”.',
        'Type:  scp old-set:eight-notes.txt ~',
      ],
    },
    {
      id: 'who',
      text: 'Find the letter the eight notes stand for, and write it into who.txt, in your home here',
      check: (c) => saysK(peek(at(c, 's9-radio'), WHO) ?? ''),
      hints: [
        'The recording says it: the telephone people had a table. That’s the exchange. Its files are in /srv/exchange.',
        '/srv/exchange/tones.txt has one line for every letter. `grep` finds the line with the right notes, if you put all eight in quotes. Run it there with `ssh exchange`, or fetch the table with `scp` first.',
        `Type:  ssh exchange 'grep "${NOTES_TEXT}" ${TABLE}'; echo K > ${WHO}`,
      ],
    },
  ],
  worldReaction: 'radios-wake',
  xp: { base: 300, bonus: 75 },
  learned: [
    { command: 'ip link set CARD up', what: 'switch a network card on (as root)' },
    { command: 'scp HOST:FILE .', what: 'fetch a file from another machine' },
    { command: 'scp FILE HOST:', what: 'send one' },
    { command: 'ssh HOST \'COMMAND "words"\'', what: 'quotes for here, quotes for there' },
  ],
  debrief: {
    lines: [
      'K.',
      'I was hoping for any other letter. I know that tune, operator. I wrote it. Eight notes, my initial. It was the first thing a program of mine ever did: it sang when it woke up, so that I’d hear it from the kitchen. That was 2083. I had one room and one computer.',
      'It isn’t a song. It’s been calling me. Every night, at the hour I used to get up. And I’ve been sitting in a hole under the city wondering who was on the line.',
      'Go over to the exchange. There’s something I have to give you, and I can’t send it to a kiosk in the street.',
    ],
    consequence: 'Every radio on Juno’s shelf lit up and found the same place between the stations.',
  },
  teach: {
    card: {
      title: 'Up and down',
      body: 'A network card can be switched off without pulling the plug. ip -br addr shows the state in the second column: UP or DOWN. While it’s down, no packet leaves through it and none comes in. Looking is free. Changing it needs root, so ask sudo.',
      examples: [['cat bench.txt', 'Juno’s own words'], ['ip -br addr', 'eth1 is DOWN'], ['sudo -l', 'what you may switch'], ['sudo ip link set eth1 up', 'on']],
    },
    fetch: {
      title: 'cp, with a colon',
      body: 'scp works like cp: first what, then where to. A name with a colon in front of a path means “on that machine”. Without a path after the colon, it’s your home folder there. The dot at the end is where you are now.',
      examples: [['ssh old-set ls', 'what has it got?'], ['scp old-set:eight-notes.txt .', 'bring it here'], ['scp FILE exchange:', 'the other way round']],
    },
    who: {
      title: 'Ask over there',
      body: 'You can run grep on the other machine and read the answer here. Put the whole command in single quotes, so that your shell hands it over in one piece, and the words you’re looking for in double quotes inside. Or copy the table and look at home. Then write down what you found: one letter.',
      examples: [['ssh exchange ls /srv/exchange', 'where is that table?'], ['scp exchange:/srv/exchange/tones.txt .', 'fetch it'], ['grep "up up down" tones.txt', 'three notes give you a few letters. Eight give you one']],
    },
  },
};
