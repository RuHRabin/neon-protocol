/**
 * Network District · Mission 5 — "The Way Back" (the act's finale).
 * Goal in the world: bring s9-lamps back onto the network, light the street, and open Door 8.
 * Linux skills: everything from the act together, three machines deep, with no command named by the briefing.
 * The new idea: a packet needs a way back as well as a way there.
 */
import type { ImageEntry } from '../../../sim/image';
import type { MissionContext, MissionDef } from '../../../game/missions/types';
import { worldFlag } from '../../../game/missions/checks';
import { ensureFiles, peek } from '../../../game/missions/files';
import { parseIp } from '../../../sim/network/ipv4';
import { keyOf, sshFiles } from '../machines';
import { at, before, keep, keepLogins, keepText, putBack, readOn } from './story-files';
import { keepDoor, letIn } from './right-key';

export const HOW = '/srv/junction/lamps.txt';
const LAMPS = '/srv/lamps';
export const STREET = `${LAMPS}/street`;
export const DOOR_8 = `${LAMPS}/door-8`;
const OFF = before('2089-11-03T06:00:00Z');
const FRONT = parseIp('10.20.8.40')!;

const NOTE: ImageEntry = {
  path: HOW, type: 'file', owner: 'kestrel', ageMinutes: 25,
  content: `HOW TO SWITCH A STREET ON                                      (M., for whoever has my chair)

The lamps and Door 8 hang on one machine: s9-lamps. It's awake. It's just alone.

  1. Its card to the junction, eth0, was switched OFF. So nobody can reach it from the front.
     But there's a second wire, from this machine to its back door:   lamps-back
     WREN knew about it. WARDEN doesn't, because nobody ever wrote it down. (Now I have.)
  2. When eth0 is up again, junction 8 can talk to it, and nobody else can. I tried. The
     question arrives. The ANSWER doesn't, because that machine has forgotten the way to
     every other street. The way out of here is the exchange:   10.20.8.1
  3. Then go to  /srv/lamps.  One file for each thing that hangs there. Read the README.

You may do 1 and 2 there as root. I asked very nicely, in writing, with sudo.
`,
};
const README: ImageEntry = {
  path: `${LAMPS}/README`, type: 'file', owner: 'kestrel', ageMinutes: OFF,
  content: `WHAT HANGS ON THIS MACHINE

  file       the word in it      what it does
  street     on  /  off          every street lamp from the lift to the junction
  door-8     open  /  shut       the door with the bird

Write the word you want into the file. That's all. Good systems are boring.
`,
};
const FOLDER: ImageEntry = { path: LAMPS, type: 'dir', owner: 'kestrel', ageMinutes: OFF };
const SWITCHES: readonly ImageEntry[] = [
  { path: STREET, type: 'file', owner: 'kestrel', content: 'off\n', ageMinutes: OFF },
  { path: DOOR_8, type: 'file', owner: 'kestrel', content: 'shut\n', ageMinutes: OFF },
];

const says = (c: MissionContext, path: string, word: RegExp) => word.test((peek(at(c, 's9-lamps'), path) ?? '').trim());
/** Somebody in the street asks the lamps, and the answer gets home. */
const thereAndBack = (c: MissionContext): boolean => {
  const kiosk = at(c, 's9-kiosk');
  const r = kiosk.network?.roundTrip(kiosk, FRONT);
  return r?.ok === true && r.machine === at(c, 's9-lamps');
};

export const WAY_BACK: MissionDef = {
  id: 'network-05-way-back',
  act: 'Network District · 5',
  title: 'The Way Back',
  machine: 's9-kiosk',
  briefing: {
    from: 'Mira',
    live: true,
    lines: [
      'Hello. You’re the one who’s been typing. I’m Mira. That kiosk is the first thing in this whole business that simply answered me, so I thought we’d start there.',
      'WARDEN didn’t switch the lamps off to save power. They hang on the same machine as my door, and it wanted that machine to be alone. It has been ever since. So have I, more or less, apart from the wren.',
      'What’s wrong with it is written down where only your key can go: on junction 8, in /srv/junction.',
      'It will hear you, you know, when you call it from the street. It just won’t know the way back. I know how that is. Come and switch the light on.',
    ],
  },
  prepare: (c) => {
    keepLogins(c as MissionContext);
    keepDoor(c as MissionContext);
    letIn(c as MissionContext, 's9-exchange');
    ensureFiles(at(c, 'junction-8'), [NOTE]);
    ensureFiles(at(c, 's9-lamps'), [FOLDER, README, ...SWITCHES]);
  },
  repair: (c, current) => {
    const back = keep(c, [['junction-8', current <= 2 ? [NOTE] : []], ['s9-lamps', current <= 3 ? [FOLDER, README] : []]]);
    keepDoor(c);
    // the way in from the street, and the back door, belong to the mission now
    const j = at(c, 'junction-8');
    letIn(c, 's9-exchange');
    const doors = [...keepText(j, sshFiles('kestrel', 'junction-8', []).slice(0, 2)), ...keepText(at(c, 's9-lamps'), sshFiles('kestrel', 's9-lamps', [keyOf('kestrel', 'junction-8')]))];
    j.vfs.setAttrs('/home/kestrel/.ssh/id_ed25519', { mode: 0o600 });
    for (const [p, mode] of [['/home/kestrel', 0o700], ['/home/kestrel/.ssh', 0o700], ['/home/kestrel/.ssh/authorized_keys', 0o600]] as const) at(c, 's9-lamps').vfs.setAttrs(p, { mode });
    const lost = current <= 3 ? SWITCHES.filter((f) => peek(at(c, 's9-lamps'), f.path) === null) : [];
    return putBack([...doors, ...keepText(at(c, 's9-lamps'), lost)]) ?? back;
  },
  objectives: [
    {
      id: 'note',
      text: 'Read Mira’s note on junction 8 (/srv/junction)',
      check: readOn('junction-8', HOW),
      hints: [
        'Your key opens kestrel@junction-8. If it’s the exchange’s key you put on the list, go through the exchange.',
        '`ssh exchange`, and from there `ssh kestrel@junction-8`. Then `cat /srv/junction/lamps.txt`.',
        `Type:  ssh exchange ssh kestrel@junction-8 cat ${HOW}`,
      ],
    },
    {
      id: 'card',
      text: 'Reach s9-lamps by its back door, and switch its card to the junction on',
      check: (c) => at(c, 's9-lamps').net?.iface('eth0')?.up === true,
      hints: [
        'From junction 8, and only from there: the note gives the name of the back door. What’s on the other side you’ve done once before, in the radio shop.',
        'On junction 8: `ssh lamps-back`. Then `sudo -l` and `ip -br addr`.',
        'Type:  ssh exchange ssh kestrel@junction-8 ssh lamps-back sudo ip link set eth0 up',
      ],
    },
    {
      id: 'way-back',
      text: 'Give it a way back, so that the street gets an answer from the lamps',
      check: thereAndBack,
      hints: [
        'Now `ping -c 1 lamps` from the kiosk says nothing at all, and before it said “unreachable”. The question arrives; the answer gets lost. Look at `ip route` on s9-lamps: one line is missing that every other machine here has.',
        'It needs a default route: “everything you don’t know goes to the exchange”. `sudo ip route add default via ADDRESS`, with the exchange’s address on that side: 10.20.8.1.',
        'Type:  ssh exchange ssh kestrel@junction-8 ssh lamps-back sudo ip route add default via 10.20.8.1',
      ],
    },
    {
      id: 'switches',
      text: 'Switch the street lamps on, and open Door 8 (/srv/lamps on s9-lamps)',
      check: (c) => says(c, STREET, /^on$/i) && says(c, DOOR_8, /^open$/i),
      sets: 'street-lit',
      hints: [
        'The README over there explains it in four lines.',
        'Two files, one word each: `echo on > street` and `echo open > door-8`, in /srv/lamps on s9-lamps.',
        `Type:  ssh exchange "ssh kestrel@junction-8 \\"ssh lamps-back 'echo on > ${STREET}; echo open > ${DOOR_8}'\\""`,
      ],
    },
    {
      id: 'den',
      text: 'Go to Mira: under the arch, across the junction, through the door with the bird',
      check: worldFlag('swan-unfolded'),
      hints: ['On foot this time. Leave the terminal (Esc).', 'Down the street, under the arch and past the junction. The door is to the left of the barred window.', 'Press E at the paper swan on the chair.'],
    },
  ],
  applyOnComplete: (_m, on) => {
    on?.('s9-lamps')?.vfs.writeFile('/etc/motd', '\n  S9-LAMPS  //  street lighting, sector 9\n  LAMPS: on     ORDERED BY: people     LAST VISITOR: you\n');
    on?.('s9-kiosk')?.vfs.writeFile('/srv/city/news.txt', '3 Nov: the districts have been separated for your safety.\n3 Nov: this is only for one night.\n4 Nov: this is only for one more night.\n5 Nov: the street lamps are on. nobody was asked. good morning.\n');
  },
  worldReaction: 'good-morning',
  xp: { base: 450, bonus: 120 },
  learned: [
    { command: 'ssh, then ssh again', what: 'through one machine to the next, as deep as you need' },
    { command: 'ip route', what: 'the ways a machine knows' },
    { command: 'ip route add default via IP', what: 'where to send everything it doesn’t know' },
    { command: 'there and back', what: 'no answer can also mean: it can’t find the way to you' },
  ],
  debrief: {
    lines: [
      '“Gone for noodles. Come.” I’m sorry about that. You’d think after all this I’d sit still for five minutes and wait for you. But the lamps came on, and I could see the whole street, and there was somebody behind the counter.',
      'He walked out through the service corridor with nothing but a pot. He says he’s Oren and that this is his cousin’s stall. He’s put out three bowls. One has your name on it. Well: it says OPERATOR. Nobody told me the rest.',
      'Kestrel’s on the shop’s radio. She’s talking to the wren. I don’t think either of them has noticed we’re listening.',
      'There’s one more road, past that barrier: to the towers. The other one of it is up there, the big one, with her name on its key, still saying the word. We’ll have to go and ask it to stop. But not on an empty stomach.',
    ],
    consequence: 'The street lamps are on from the lift to the junction, the billboard says good morning, and the door with the bird stands open.',
  },
  teach: {
    note: { title: 'Two doors deep', body: 'You start at the kiosk. The key on junction 8’s list is the one of the machine you added it from. So go by way of that machine, and let its key open the next door. I’ll be quiet otherwise.', examples: [['ssh exchange', 'one'], ['ssh kestrel@junction-8', 'two']] },
    card: { title: 'You know this', body: 'Read the prompt before you type. Three machines deep, that’s the only thing that tells you where you are.', examples: [['ip -br addr', 'which card is down?'], ['sudo -l', 'what may you do here?']] },
    'way-back': {
      title: 'There, and back',
      body: 'Every machine keeps a small table: for this street, use that card. For everything else, ask the router: that line is called default. When a card is switched off, its lines are gone, and switching it on brings back only its own street. So this machine can hear a question from Cable Street and has nowhere to send the answer.',
      examples: [['ip route', 'compare it with the kiosk’s'], ['ip route get 10.20.1.10', 'would it know the way?'], ['ping -c 1 lamps', 'at the kiosk: the test']],
    },
    switches: { title: 'Boring on purpose', body: 'Two files, two words. You’ve been writing words into files since the relay in the Hideout.', examples: [['cat README', 'in /srv/lamps'], ['cat street door-8', 'what they say now']] },
    den: { title: 'Go', body: 'Leave the terminal and look up.', examples: [] },
  },
};
