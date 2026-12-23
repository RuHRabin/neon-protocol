/**
 * Hideout · Mission 3 — "Dead Drop".
 * Goal in the world: find the message Kestrel hid for the next operator.
 * Linux skills: hidden files (names starting with "."), `ls -a`, `history`.
 * Checked by state: hidden files read, the hidden folder stood in.
 */
import type { ImageEntry } from '../../../sim/image';
import type { MissionDef } from '../../../game/missions/types';
import { standsIn, wasReadSinceStart } from '../../../game/missions/checks';

const DAY = 60 * 24;

const HANDOFF = `If you can read this, you can see hidden files. Good.

Before I left I saved my last session on this terminal next to this file.
Retrace it and you'll find what I left for you.

-- K
`;

/** Kestrel's last session, in the same format the history command prints. */
const KESTREL_HISTORY = `  101  pwd
  102  cd /var/spool/relay
  103  ls
  104  ls -a
  105  cd .drop
  106  ls -a
  107  cat .msg-1104
  108  cd
  109  history -c
`;

const DROP = `Operator,

The crew is alive. Ryn, Sable, Moth and me, at a relay outside the sector.
NEXUS swept our channel the night of the Cascade, so everything since has been
dead drops like this one.

I need a sync point in the Hideout so we can talk live. ECHO knows the layout.
When you're ready, use the console again and I'll walk you through it.

-- Kestrel
`;

export const DEAD_DROP_FILES: ImageEntry[] = [
  { path: '/home/operator/.handoff', type: 'dir', owner: 'operator', mode: 0o700, ageMinutes: 2 * DAY + 400 },
  { path: '/home/operator/.handoff/README', type: 'file', owner: 'operator', content: HANDOFF, ageMinutes: 2 * DAY + 400 },
  { path: '/home/operator/.handoff/kestrel.history', type: 'file', owner: 'operator', content: KESTREL_HISTORY, ageMinutes: 2 * DAY + 400 },
  { path: '/var/spool', type: 'dir', ageMinutes: 30 * DAY },
  { path: '/var/spool/relay', type: 'dir', ageMinutes: 2 * DAY + 410 },
  { path: '/var/spool/relay/queue-0091', type: 'file', content: 'relay packet 0091: undelivered (tunnel down)\n', ageMinutes: 2 * DAY + 500 },
  { path: '/var/spool/relay/queue-0092', type: 'file', content: 'relay packet 0092: undelivered (tunnel down)\n', ageMinutes: 2 * DAY + 480 },
  { path: '/var/spool/relay/.drop', type: 'dir', ageMinutes: 2 * DAY + 410 },
  { path: '/var/spool/relay/.drop/notes.txt', type: 'file', content: 'Nothing here. Keep looking.\n', ageMinutes: 2 * DAY + 410 },
  { path: '/var/spool/relay/.drop/.msg-1104', type: 'file', content: DROP, ageMinutes: 2 * DAY + 410 },
];

export const DEAD_DROP: MissionDef = {
  id: 'hideout-03-dead-drop',
  act: 'Hideout · 3',
  title: 'Dead Drop',
  machine: 'null-ops',
  briefing: {
    from: 'Kestrel (recorded)',
    lines: [
      'If this is playing, the power is back. Then it’s time you knew the rest.',
      'Before I left, I hid a drop for whoever took my chair. Kestrel style: hidden files.',
      'Any file whose name starts with a dot is hidden. ls won’t show it unless you ask: ls -a.',
      'My hand-off is in your home folder. Follow my steps exactly. They’re written down.',
    ],
  },
  objectives: [
    {
      id: 'find-handoff',
      text: 'Find Kestrel’s hidden hand-off in your home folder, and read it',
      check: wasReadSinceStart('/home/operator/.handoff/README'),
      hints: [
        'Plain ls in your home folder shows nothing new. Something is hidden there.',
        '`ls -a` shows hidden names too (they start with a dot). One of them is a folder.',
        'Type:  cat ~/.handoff/README',
      ],
    },
    {
      id: 'read-history',
      text: 'Read Kestrel’s saved session',
      check: wasReadSinceStart('/home/operator/.handoff/kestrel.history'),
      hints: [
        'The README says her last session is saved next to it, in the same folder.',
        '`ls -a ~/.handoff` lists everything in the hand-off folder. The session is a file you can cat.',
        'Type:  cat ~/.handoff/kestrel.history',
      ],
    },
    {
      id: 'follow',
      text: 'Go where Kestrel went',
      check: standsIn('/var/spool/relay/.drop'),
      hints: [
        'Her session is a list of commands, numbered, oldest first. Follow the cd commands.',
        'She went to /var/spool/relay, listed hidden files, then went into one of them.',
        'Type:  cd /var/spool/relay/.drop',
      ],
    },
    {
      id: 'read-drop',
      text: 'Read the drop',
      check: wasReadSinceStart('/var/spool/relay/.drop/.msg-1104'),
      hints: [
        'The obvious file here is a decoy. Kestrel listed this folder with -a.',
        '`ls -a` shows a hidden message. Its name is in her session too.',
        'Type:  cat .msg-1104',
      ],
    },
  ],
  xp: { base: 150, bonus: 50 },
  learned: [
    { command: 'ls -a', what: 'show hidden files (names that start with a dot)' },
    { command: 'history', what: 'list the commands you typed, numbered' },
    { command: '~', what: 'shorthand for your home folder' },
  ],
  debrief: {
    lines: ['You found it. Then you know: we’re alive, and we need a way to talk.', 'Hidden files hide in plain sight. Now you know how to look.'],
    consequence: 'Kestrel pinned a live note to the crew board. From now on, her briefings come over a live channel.',
  },
  worldReaction: 'crew-live',
  teach: {
    'find-handoff': {
      title: 'Hidden files',
      body: 'Linux hides any file or folder whose name begins with a dot. Nothing is secret about it: ls just leaves them out unless you ask.',
      examples: [
        ['ls -a', 'list everything, hidden names included'],
        ['ls -la', 'hidden names, long format'],
        ['cd .handoff', 'hidden folders work like any other'],
      ],
    },
    'read-history': {
      title: 'History',
      body: 'The shell remembers what you type. history prints it, numbered, oldest first; the up arrow brings old lines back. Kestrel saved hers to a file before clearing it.',
      examples: [
        ['history', 'your own commands on this terminal'],
        ['history 5', 'only the last five'],
        ['cat ~/.handoff/kestrel.history', 'Kestrel’s, saved'],
      ],
    },
    follow: {
      title: 'Retracing steps',
      body: 'A history is a recipe. Each cd changes where the next command runs; follow them in order, or jump straight to the final folder with one absolute path.',
      examples: [
        ['cd /var/spool/relay', 'her first stop'],
        ['ls -a', 'what she saw there'],
      ],
    },
    'read-drop': {
      title: 'Decoys',
      body: 'People who hide things leave obvious files on purpose. Check what is hidden before trusting what is visible.',
      examples: [['ls -a', 'see the whole folder']],
    },
  },
};
