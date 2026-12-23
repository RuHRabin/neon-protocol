/**
 * Hideout · Mission 4 — "Signal".
 * Goal in the world: set up the relay's sync folders so the crew can talk live.
 * Linux skills: `mkdir -p`, `touch`, `echo` with `>`.
 * Checked by state: folders and files exist; one file says the right thing.
 */
import type { ImageEntry } from '../../../sim/image';
import type { MissionDef } from '../../../game/missions/types';
import { all, dirExists, fileContains, fileExists, wasReadSinceStart } from '../../../game/missions/checks';
import { ROOT } from '../../../sim/index';

const SPEC = `RELAY SYNC SPEC v3

Create this tree under /srv/relay/outbox:

  ops/                    folder
  ops/manifest            empty file: its existence starts the sync
  crew/kestrel/           folder
  crew/operator/          folder
  crew/operator/hello     one line of text:  operator online

The relay checks the outbox every 30 seconds. Folders first, then files.
`;

const OUT = '/srv/relay/outbox';

export const SIGNAL_FILES: ImageEntry[] = [
  // the relay folder is the operator's own: they build the outbox here
  { path: '/srv/relay/SPEC', type: 'file', owner: 'operator', content: SPEC, ageMinutes: 60 * 24 * 12 },
];

export const SIGNAL: MissionDef = {
  id: 'hideout-04-signal',
  act: 'Hideout · 4',
  title: 'Signal',
  machine: 'null-ops',
  briefing: {
    from: 'Kestrel',
    live: true,
    lines: [
      'Operator? This is live. Don’t answer, just listen: the channel is one-way until you build the other half.',
      'The relay syncs a folder tree out of the Hideout. The exact layout is in /srv/relay/SPEC. Build it exactly.',
      'mkdir -p makes a whole path of folders in one go. touch makes an empty file. echo with > writes a line into a file.',
      'Get it right and I’ll hear you.',
    ],
  },
  objectives: [
    {
      id: 'read-spec',
      text: 'Read the relay’s sync spec',
      check: wasReadSinceStart('/srv/relay/SPEC'),
      hints: ['Kestrel told you where the spec is.', '`cat` with the full path reads it from anywhere.', 'Type:  cat /srv/relay/SPEC'],
    },
    {
      id: 'build-tree',
      text: 'Build the outbox folders',
      check: all(dirExists(`${OUT}/ops`), dirExists(`${OUT}/crew/kestrel`), dirExists(`${OUT}/crew/operator`)),
      hints: [
        'Three folders, some inside folders that don’t exist yet. One option creates the missing ones on the way.',
        '`mkdir -p a/b/c` makes a, a/b and a/b/c at once. You can name several paths in one command.',
        'Type:  mkdir -p /srv/relay/outbox/ops /srv/relay/outbox/crew/kestrel /srv/relay/outbox/crew/operator',
      ],
    },
    {
      id: 'manifest',
      text: 'Create the empty manifest that starts the sync',
      check: fileExists(`${OUT}/ops/manifest`),
      hints: ['An empty file is enough: it only has to exist.', '`touch NAME` creates an empty file (or updates the time of one that exists).', 'Type:  touch /srv/relay/outbox/ops/manifest'],
    },
    {
      id: 'hello',
      text: 'Say hello to the relay',
      check: fileContains(`${OUT}/crew/operator/hello`, /operator online/i),
      hints: [
        'The spec says what the hello file must contain.',
        '`echo TEXT > FILE` writes TEXT into FILE, creating it (and replacing what was there).',
        'Type:  echo operator online > /srv/relay/outbox/crew/operator/hello',
      ],
    },
  ],
  xp: { base: 175, bonus: 50 },
  learned: [
    { command: 'mkdir -p', what: 'make folders, including any missing ones on the way' },
    { command: 'touch', what: 'create an empty file' },
    { command: 'echo … > file', what: 'write a line into a file (replacing it)' },
    { command: 'rmdir', what: 'remove an empty folder' },
  ],
  debrief: {
    lines: ['I hear you. Loud and clear, for the first time since the Cascade.', 'You built something today instead of reading it. That’s the turn: from here on, the machine does what you tell it.'],
    consequence: 'The relay antenna rose on the ops floor and the holo-table’s city map lit up with live traffic.',
  },
  worldReaction: 'relay-online',
  applyOnComplete: (m) => {
    m.vfs.mkdir('/srv/relay/inbox', ROOT);
    m.vfs.mkdir('/srv/relay/inbox/kestrel', ROOT);
    m.vfs.writeFile('/srv/relay/inbox/kestrel/hello', 'kestrel online. good to hear you, operator.\n', ROOT);
    m.vfs.writeFile('/srv/relay/status.txt', 'tunnel 0: UP   hops: 3   latency: 212 ms\ntunnel 1: UP   (sync: outbox)\n', ROOT);
  },
  teach: {
    'read-spec': {
      title: 'Specs first',
      body: 'Before building anything, read exactly what is wanted. Paths, names and spelling all matter to a machine.',
      examples: [['cat /srv/relay/SPEC', 'read it from anywhere']],
    },
    'build-tree': {
      title: 'Making folders',
      body: 'mkdir makes a folder. With -p it also makes every missing folder along the path, and doesn’t complain if one already exists.',
      examples: [
        ['mkdir -p /srv/relay/outbox/ops', 'outbox and ops in one go'],
        ['ls -R /srv/relay/outbox', 'list the whole tree to check'],
      ],
    },
    manifest: {
      title: 'Empty files',
      body: 'touch creates an empty file if the name doesn’t exist, or updates the time of one that does. Some programs only care that a file exists.',
      examples: [
        ['touch /srv/relay/outbox/ops/manifest', 'create it'],
        ['ls -l /srv/relay/outbox/ops', 'size 0: empty (a d at the start means a folder)'],
        ['rmdir /srv/relay/outbox/ops/manifest', 'made a folder by mistake? remove it (only if empty)'],
      ],
    },
    hello: {
      title: 'Writing into a file',
      body: '> sends what a command prints into a file instead of the screen. It replaces the file’s contents; >> adds to the end instead.',
      examples: [
        ['echo operator online > /srv/relay/outbox/crew/operator/hello', 'write the line'],
        ['cat /srv/relay/outbox/crew/operator/hello', 'check it'],
      ],
    },
  },
};
