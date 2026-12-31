/**
 * Network District · Mission 1 — "Who's There".
 * Goal in the world: finish the fault report somebody started at the city kiosk, and find out who still answers.
 * Linux skills: `hostname`, `ip -br addr`, the names in /etc/hosts, `ping -c`.
 */
import type { ImageEntry } from '../../../sim/image';
import type { MissionContext, MissionDef } from '../../../game/missions/types';
import { peek } from '../../../game/missions/files';
import { before, heardFrom, HOME, keep, keepLogins, readOn } from './story-files';

const DIR = `${HOME}/fault`;
export const FORM = `${DIR}/FORM.txt`;
export const THIS_MACHINE = `${DIR}/this-machine.txt`;
export const NOT_ANSWERING = `${DIR}/not-answering.txt`;
const AGE = before('2089-11-03T07:10:00Z');

/** Everybody in the kiosk's address book who still answers, and the one who doesn't. */
export const ANSWERING: readonly (readonly [ip: string, names: RegExp])[] = [
  ['10.20.1.1', /\b(s9-exchange|exchange|10\.20\.1\.1)\b(?!\d)/],
  ['10.20.1.20', /\b(s9-radio|radio|10\.20\.1\.20)\b/],
  ['10.20.1.30', /\b(noodles|10\.20\.1\.30)\b/],
  ['10.20.8.8', /\b(junction-8|j8|10\.20\.8\.8)\b/],
];
const SILENT = /\b(s9-lamps|lamps|10\.20\.8\.40)\b/;

const REPORT: ImageEntry = {
  path: FORM, type: 'file', owner: 'runner', ageMinutes: AGE,
  content: `CITY KIOSK: FAULT REPORT              (please fill in, then somebody can help you)

  File in this folder      What goes in it
  this-machine.txt         the name of this machine, and its address
  not-answering.txt        every machine in the address book that does not answer.
                           One name on a line. Only those, please.

The address book is  /etc/hosts.
Reports go to the telephone exchange by themselves when both files are right.

(Somebody has typed below:) I started this on 3 Nov and then the lights went out. Sorry.
`,
};
const FOLDER: ImageEntry = { path: DIR, type: 'dir', owner: 'runner', ageMinutes: AGE };
const FILES = [FOLDER, REPORT];

const heardAll = (c: MissionContext) => ANSWERING.every(([ip]) => heardFrom(c, 's9-kiosk', ip));

export const WHOS_THERE: MissionDef = {
  id: 'network-01-whos-there',
  act: 'Network District · 1',
  title: 'Who’s There',
  machine: 's9-kiosk',
  briefing: {
    from: 'Kestrel',
    live: true,
    lines: [
      'You’re outside. I can hear the rain through your line. I haven’t stood in rain since I went under.',
      'Until now you’ve had one machine at a time. Out here there are several, with wires between them, and WARDEN has cut some of those. Before we look for Mira I want to know what’s still alive.',
      'Every machine has a name and an address. ping asks another one a single question: are you there? If it is, it says so.',
      'Somebody started a fault report on that kiosk and never got to finish it. Finish it. It’s only polite, and it tells us who’s left.',
    ],
  },
  files: FILES,
  prepare: (c) => void keepLogins(c as MissionContext),
  repair: (c) => keep(c, [['s9-kiosk', FILES]]),
  objectives: [
    {
      id: 'form',
      text: 'Read the unfinished fault report (the folder fault, in your home)',
      check: readOn('s9-kiosk', FORM),
      hints: ['`ls` shows your home folder. There’s a folder in it that somebody left half done.', 'It’s called fault, and the form inside is FORM.txt. `cat` reads it.', `Type:  cat ${FORM}`],
    },
    {
      id: 'this-machine',
      text: 'Write this machine’s name and address into this-machine.txt',
      check: (c) => {
        const t = peek(c.machine, THIS_MACHINE) ?? '';
        return /\bs9-kiosk\b/.test(t) && /\b10\.20\.1\.10\b/.test(t);
      },
      hints: [
        'Two commands know the answer: one tells the name, the other lists the network cards with their addresses.',
        '`hostname` prints the name. `ip -br addr` lists the cards; eth0 is the one with the wire in it. `>` puts what a command says into a file, and `>>` adds to it.',
        `Type:  hostname > ${THIS_MACHINE} && ip -br addr >> ${THIS_MACHINE}`,
      ],
    },
    {
      id: 'ask',
      text: 'Ask every machine in the address book whether it’s there, until everybody who can answer has',
      check: heardAll,
      hints: [
        'The address book is /etc/hosts. Five machines in it aren’t this one.',
        '`ping -c 1 NAME` asks once and stops. Do it for each name: exchange, radio, noodles, junction-8, and the lamps.',
        'Type:  ping -c 1 exchange; ping -c 1 radio; ping -c 1 noodles; ping -c 1 junction-8; ping -c 1 lamps',
      ],
    },
    {
      id: 'not-answering',
      text: 'Write the name of the one that doesn’t answer into not-answering.txt',
      check: (c) => {
        const t = peek(c.machine, NOT_ANSWERING) ?? '';
        return SILENT.test(t) && !ANSWERING.some(([, name]) => name.test(t));
      },
      hints: [
        'One of the five said nothing. What came back instead was a message from the exchange: “Destination Host Unreachable”.',
        '`echo NAME > FILE` writes one line into a file.',
        `Type:  echo s9-lamps > ${NOT_ANSWERING}`,
      ],
    },
  ],
  applyOnComplete: (m) => {
    m.vfs.writeFile(`${DIR}/ANSWER.txt`, 'FROM: s9-exchange, by itself\n\nThank you for your report. It has been put on the pile.\nThe pile was empty. You are the first.\n');
    m.vfs.setAttrs(`${DIR}/ANSWER.txt`, { uid: 1000, gid: 1000 });
  },
  worldReaction: 'street-answers',
  xp: { base: 275, bonus: 60 },
  learned: [
    { command: 'hostname', what: 'which machine you are on' },
    { command: 'ip -br addr', what: 'its network cards and their addresses, one line each' },
    { command: 'cat /etc/hosts', what: 'the names this machine knows' },
    { command: 'ping -c 1 NAME', what: 'ask another machine once whether it is there' },
  ],
  debrief: {
    lines: [
      'Four out of five. That’s better than I was afraid of.',
      'The street lamps are gone. Not broken: gone. WARDEN pulled them off the network and left everybody in the dark, and I’d like to know why it bothered.',
      'And junction 8 said hello as if nothing had happened. Somebody’s keeping it warm. We’ll get there. First, let’s find out who came through this street before you.',
    ],
    consequence: 'The report reached the telephone exchange. The sign over its door stopped flickering.',
  },
  teach: {
    form: { title: 'A new machine', body: 'Every machine has its own files and its own home folder. This one is a kiosk in the street. Nothing you made in the Hideout is on it.', examples: [['ls', 'what is in your home folder here'], ['cat WELCOME.txt', 'what this kiosk says about itself']] },
    'this-machine': {
      title: 'A name and an address',
      body: 'People use names. Machines use addresses: four numbers, like 10.20.1.10. They belong to a network card. lo is the machine talking to itself; eth0 is the card with a wire in it. The /24 says how much of the address is the street and how much is the house: here, everything that starts with 10.20.1 is the same street.',
      examples: [['hostname', 'the name'], ['ip -br addr', 'the cards, short (br is “brief”)'], ['hostname > FILE', 'the answer goes into a file']],
    },
    ask: {
      title: 'Are you there?',
      body: 'ping sends a small packet and waits for it to come back. “0% packet loss” means every question got an answer. Without -c it would go on asking until you stop it, so say how often: -c 1. A name works because /etc/hosts says which address belongs to it.',
      examples: [['cat /etc/hosts', 'the address book'], ['ping -c 1 radio', 'one question'], ['ping -c 1 10.20.1.20', 'the same machine, by address']],
    },
    'not-answering': { title: 'Who said it?', body: 'Look at who sent the bad news. “From s9-exchange: Destination Host Unreachable” means the exchange is fine, and it’s the last one who is. It looked for the machine on its other side, and nobody was there.', examples: [['ping -c 1 lamps', 'read the second line']] },
  },
};
