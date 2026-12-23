/**
 * Hideout · Mission 5 — "Way Out" (the act's finale).
 * Goal in the world: recover the blast hatch's override code and open the hatch.
 * Linux skills: everything so far, plus reading logs (rotated logs, timestamps) for a clue.
 * Checked by state: files read, the code written into the controller, the hatch opened by hand.
 */
import type { ImageEntry } from '../../../sim/image';
import type { MissionDef } from '../../../game/missions/types';
import { fileContains, wasReadSinceStart, worldFlag } from '../../../game/missions/checks';

export const HATCH_CODE = '7319';
/** The controller accepts the code alone on a line (spaces around it are forgiven). */
export const HATCH_CODE_OK = new RegExp(`^\\s*${HATCH_CODE}\\s*$`, 'm');

const DAY = 60 * 24;

const HATCH_README = `BLAST HATCH CONTROLLER (sector 9, maintenance access)

To open the hatch:
  1. write the current override code into the file "override" in this folder
     (one line, digits only)
  2. use the hatch

Override codes are issued by NEXUS and rotate every night at 00:00.
Issues and rotations are recorded in the NEXUS seal logs, /var/log/nexus.
`;

const SEAL_NOW = `2089-11-05 00:00:00 seal[77]: nightly rotation started
2089-11-05 00:00:01 seal[77]: rotation FAILED: relay to the issuing office is down
2089-11-05 00:00:01 seal[77]: keeping the previous override in force until the next rotation
2089-11-05 00:00:02 seal[77]: rotated log: seal.log.1
`;

const SEAL_1 = `2089-11-04 00:00:00 seal[77]: nightly rotation started
2089-11-04 00:00:01 seal[77]: override issued to maintenance crew: ${HATCH_CODE}
2089-11-04 00:00:01 seal[77]: rotation complete
2089-11-04 03:12:55 seal[77]: hatch sealed: sector 9 lockdown (order of WARDEN)
`;

const SEAL_2 = `2089-11-03 00:00:00 seal[77]: nightly rotation started
2089-11-03 00:00:01 seal[77]: override issued to maintenance crew: 4471
2089-11-03 00:00:01 seal[77]: rotation complete
`;

export const WAY_OUT_FILES: ImageEntry[] = [
  { path: '/srv/hatch', type: 'dir', owner: 'operator', ageMinutes: 2 * DAY },
  { path: '/srv/hatch/README', type: 'file', content: HATCH_README, ageMinutes: 300 * DAY },
  { path: '/var/log/nexus', type: 'dir', ageMinutes: 134 },
  { path: '/var/log/nexus/seal.log', type: 'file', content: SEAL_NOW, ageMinutes: 134 },
  { path: '/var/log/nexus/seal.log.1', type: 'file', content: SEAL_1, ageMinutes: DAY + 134 - 60 * 3 },
  { path: '/var/log/nexus/seal.log.2', type: 'file', content: SEAL_2, ageMinutes: 2 * DAY + 134 },
];

export const WAY_OUT: MissionDef = {
  id: 'hideout-05-way-out',
  act: 'Hideout · 5',
  title: 'Way Out',
  machine: 'null-ops',
  briefing: {
    from: 'Kestrel',
    live: true,
    lines: [
      'Here’s the truth you’ve been walking past: the Hideout is sealed. WARDEN locked the blast hatch the night of the Cascade.',
      'The hatch controller is in /srv/hatch. It wants an override code. NEXUS issues one every night and writes it down, because NEXUS writes everything down. Its logs are in /var/log/nexus.',
      'When a log fills up it gets rotated: renamed with a number on the end, and a fresh one started. The code you need is in there somewhere.',
      'Give the controller the code, then open that hatch. The Data Center is on the other side, and so are we.',
    ],
  },
  objectives: [
    {
      id: 'hatch-readme',
      text: 'Find out how the hatch controller works',
      check: wasReadSinceStart('/srv/hatch/README'),
      hints: ['Kestrel told you where the controller lives. Look inside.', '`ls /srv/hatch` then `cat` what you find.', 'Type:  cat /srv/hatch/README'],
    },
    {
      id: 'find-code',
      text: 'Recover the override code that is still in force',
      check: wasReadSinceStart('/var/log/nexus/seal.log.1'),
      hints: [
        'Start with the newest log. It says something went wrong last night.',
        '`ls -l /var/log/nexus` shows the logs with their dates. The current log points to the one that holds the code still in force.',
        'Type:  cat /var/log/nexus/seal.log.1',
      ],
    },
    {
      id: 'write-code',
      text: 'Give the code to the hatch controller',
      check: fileContains('/srv/hatch/override', HATCH_CODE_OK),
      hints: [
        'The README says where the code goes and how: one line, digits only.',
        '`echo CODE > FILE` writes a line into a file. The file is "override" in the controller’s folder.',
        `Type:  echo ${HATCH_CODE} > /srv/hatch/override`,
      ],
    },
    {
      id: 'open-hatch',
      text: 'Open the blast hatch',
      check: worldFlag('hatch-opened'),
      hints: ['The controller has the code. The rest is a hatch and a hand.', 'Leave the terminal (Esc) and go through the north passage of the ops floor.', 'Press E on the blast hatch.'],
    },
  ],
  xp: { base: 250, bonus: 75 },
  learned: [
    { command: 'logs', what: 'read logs newest first; rotated logs end in .1, .2 …' },
    { command: 'ls -l', what: 'dates tell the story of a folder' },
    { command: 'echo … >', what: 'machines take orders through files' },
  ],
  debrief: {
    lines: [
      'The hatch is open. I watched it on the relay feed and I didn’t breathe until it moved.',
      'Five operations ago you didn’t know where you were. Now you read a machine’s own logs and turned them against its lock.',
      'Get some sleep, operator. The Data Center is next.',
    ],
    consequence: 'NEXUS’s seal is broken and the blast hatch stands open onto the service corridor towards the Data Center. That is the end of the Hideout act.',
  },
  worldReaction: 'hatch-open',
  teach: {
    'hatch-readme': {
      title: 'Read the instructions',
      body: 'Most folders that do something have a README. On a real system, so do most programs (man) and most projects.',
      examples: [['ls /srv/hatch', 'what is there'], ['cat /srv/hatch/README', 'read it']],
    },
    'find-code': {
      title: 'Logs and rotation',
      body: 'Logs record events, one per line, with a timestamp. When a log is rotated it is renamed (seal.log becomes seal.log.1, and so on) and a fresh one starts. Newest first: read the current log, then follow it back.',
      examples: [
        ['ls -l /var/log/nexus', 'which log covers which night'],
        ['cat /var/log/nexus/seal.log', 'tonight'],
        ['cat /var/log/nexus/seal.log.1', 'last night'],
      ],
    },
    'write-code': {
      title: 'Giving a machine an order',
      body: 'Many programs read their instructions from files. Writing one line into the right file is how you speak to them.',
      examples: [['echo 0000 > /srv/hatch/override', 'write a code (use the real one)'], ['cat /srv/hatch/override', 'check what you wrote']],
    },
    'open-hatch': {
      title: 'Out',
      body: 'The controller is ready. Go to the hatch.',
      examples: [],
    },
  },
};
