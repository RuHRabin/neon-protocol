/**
 * Hideout · Mission 2 — "Lights Out".
 * Goal in the world: bring the generator back so the Hideout comes off battery.
 * Linux skills: absolute vs relative paths, `ls -l` (dates and sizes), `man`.
 * Checked by state: where the operator stands, which log was read, and a breaker thrown by hand
 * in the generator bay (a fact of the game world, set by the action itself).
 */
import type { ImageEntry } from '../../../sim/image';
import type { MissionDef } from '../../../game/missions/types';
import { standsIn, wasReadSinceStart, worldFlag } from '../../../game/missions/checks';
import { ROOT } from '../../../sim/index';

const DAY = 60 * 24;
/** Minutes before play starts (Sat 5 Nov 2089 02:14) of the Cascade (Wed 2 Nov 23:47). */
const CASCADE = 2 * DAY + 147;

const POWER_README = `GENERATOR CONTROLLER (bay 1)

The generator feeds the Hideout through four breakers, A to D.
Each breaker writes to its own log in breakers/ whenever it changes state,
so the log that changed last belongs to the breaker that moved last.

Breakers cannot be reset from a terminal. Reset them by hand at the
breaker panel on the east wall of the generator bay: A is nearest the door, D furthest.
`;

const log = (name: string, lines: string[]) => `breaker ${name}\n${lines.join('\n')}\n`;

export const LIGHTS_OUT_FILES: ImageEntry[] = [
  { path: '/srv/power', type: 'dir', ageMinutes: CASCADE },
  { path: '/srv/power/README', type: 'file', content: POWER_README, ageMinutes: 60 * DAY },
  { path: '/srv/power/STATUS', type: 'file', content: 'generator: OFFLINE (breaker open)\nhideout: on battery\n', ageMinutes: CASCADE },
  { path: '/srv/power/breakers', type: 'dir', ageMinutes: CASCADE },
  { path: '/srv/power/breakers/A.log', type: 'file', content: log('A', ['2089-09-21 10:02:44 closed (maintenance)', 'state: CLOSED']), ageMinutes: 45 * DAY },
  { path: '/srv/power/breakers/B.log', type: 'file', content: log('B', ['2089-10-03 16:20:09 closed (maintenance)', 'state: CLOSED']), ageMinutes: 33 * DAY },
  {
    path: '/srv/power/breakers/C.log',
    type: 'file',
    content: log('C', [
      '2089-10-03 16:21:40 closed (maintenance)',
      '2089-11-02 23:47:12 OPEN: overload on relay feed (surge from the grid)',
      'state: OPEN  -- generator isolated',
      'reset: by hand at the bay panel (breaker C, third from the door)',
    ]),
    ageMinutes: CASCADE,
  },
  { path: '/srv/power/breakers/D.log', type: 'file', content: log('D', ['2089-10-17 08:55:31 closed (load test)', 'state: CLOSED']), ageMinutes: 19 * DAY },
];

export const LIGHTS_OUT: MissionDef = {
  id: 'hideout-02-lights-out',
  act: 'Hideout · 2',
  title: 'Lights Out',
  machine: 'null-ops',
  briefing: {
    from: 'Kestrel',
    lines: [
      'You woke ECHO. Good. Now the hard part: the Hideout is running on battery, and the battery won’t last.',
      'The generator controller lives in /srv/power. That’s an absolute path: it starts at /, so it works from wherever you are.',
      'One of the four breakers tripped the night of the Cascade. ls -l shows when each file last changed. Find the one that moved that night.',
      'The controller can’t reset it remotely. You’ll have to go into the generator bay and throw it by hand. The bay door is heavy: lean on it.',
    ],
  },
  objectives: [
    {
      id: 'open-power',
      text: 'Go to the generator controller’s folder',
      check: standsIn('/srv/power'),
      hints: [
        'Kestrel gave you its full path. A path that starts with / works from anywhere.',
        '`cd` with an absolute path goes straight there, wherever you are now.',
        'Type:  cd /srv/power',
      ],
    },
    {
      id: 'find-breaker',
      text: 'Find the breaker that tripped during the Cascade, and read its log',
      check: wasReadSinceStart('/srv/power/breakers/C.log'),
      hints: [
        'Each breaker has a log. The one that changed most recently moved during the Cascade.',
        '`ls -l breakers` shows a date for every log. `man ls` explains every column. Read the newest one with cat.',
        'Type:  cat breakers/C.log',
      ],
    },
    {
      id: 'throw-breaker',
      text: 'Throw that breaker by hand in the generator bay',
      check: worldFlag('breaker-c-reset'),
      hints: [
        'This one can’t be done from the terminal. Leave it (Esc) and go to the generator bay.',
        'The breaker panel is on the bay’s east wall. The README says which order they are in.',
        'Hold E on the bay door to force it, then press E on breaker C: the third from the door.',
      ],
    },
  ],
  xp: { base: 150, bonus: 50 },
  learned: [
    { command: 'cd /path', what: 'absolute paths start at / and work from anywhere' },
    { command: 'ls -l', what: 'long listing: permissions, owner, size, last change' },
    { command: 'man', what: 'the manual for a command' },
  ],
  debrief: {
    lines: ['I can see your lights from the relay camera. All of them.', 'Absolute paths, timestamps, the manual. You just used three of the things that separate guessing from knowing.'],
    consequence: 'The generator is running. The lights came on room by room, the bay is lit, and the workshop shutter rolled up.',
  },
  worldReaction: 'power-on',
  applyOnComplete: (m) => {
    m.vfs.writeFile('/srv/power/STATUS', 'generator: ONLINE\nhideout: on mains\n', ROOT);
    const c = m.vfs.readFile('/srv/power/breakers/C.log', ROOT, { peek: true });
    m.vfs.writeFile('/srv/power/breakers/C.log', c + '2089-11-05 reset by hand (operator)\nstate: CLOSED\n', ROOT);
  },
  teach: {
    'open-power': {
      title: 'Absolute and relative paths',
      body: 'A path starting with / is absolute: it is read from the very top of the machine, so it means the same thing from anywhere. Any other path is relative to where you are.',
      examples: [
        ['cd /srv/power', 'absolute: works from anywhere'],
        ['cd breakers', 'relative: only works inside /srv/power'],
        ['pwd', 'check where you ended up'],
      ],
    },
    'find-breaker': {
      title: 'Reading a long listing',
      body: 'ls -l shows one line per file: type and permissions, links, owner, group, size in bytes, the date it last changed, and the name. Newer dates show a time; older ones show a year.',
      examples: [
        ['ls -l breakers', 'one line per log, with dates'],
        ['man ls', 'the manual: every option explained'],
        ['cat breakers/A.log', 'read one log'],
      ],
    },
    'throw-breaker': {
      title: 'Some jobs need hands',
      body: 'The terminal told you which breaker. The rest happens in the world: leave the terminal with Esc and go to the generator bay.',
      examples: [['cat README', 'which breaker is where on the panel']],
    },
  },
};
