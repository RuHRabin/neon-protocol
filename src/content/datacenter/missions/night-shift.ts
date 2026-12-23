/**
 * Data Center · Mission 1 — "Night Shift".
 * Goal in the world: find what Oren left behind for Null Sector.
 * Linux skills: `find` by name, quoted wildcards, `-type d`.
 */
import type { MissionDef } from '../../../game/missions/types';
import { standsIn, wasReadSinceStart } from '../../../game/missions/checks';
import { ensureFiles } from '../../../game/missions/files';
import { HAYSTACK, MIRA, MIRA_FILES, OREN, OREN_FILES } from './story-files';

export const NIGHT_SHIFT: MissionDef = {
  id: 'datacenter-01-night-shift',
  act: 'Data Center · 1',
  title: 'Night Shift',
  machine: 's9-store-03',
  briefing: {
    from: 'Kestrel',
    live: true,
    lines: [
      'You’re in. I can see your relay from here. That console is the archive’s own server, and somebody kept it alive on purpose.',
      'There was a man on nights called Oren. He used to leave food by our hatch and never say why. If he ran, he’d have left us something first.',
      'He’d put his name on it. But that disk holds four years of a whole sector, and you can’t open every folder by hand. So don’t. Ask the machine: find looks through everything under a place.',
      'Find what he left, and follow it.',
    ],
  },
  files: [...HAYSTACK, ...OREN_FILES, ...MIRA_FILES],
  repair: (c, current) => {
    const made = ensureFiles(c.machine, [...(current === 0 ? OREN_FILES : []), ...MIRA_FILES]);
    return made.length ? 'I keep copies of what matters. That one is back where it was.' : null;
  },
  objectives: [
    {
      id: 'oren-message',
      text: 'Find Oren’s message somewhere under /srv, and read it',
      check: wasReadSinceStart(OREN),
      hints: [
        'His name will be in the file’s name. You don’t need to know the rest of it.',
        '`find /srv -name "oren*"` prints every path under /srv whose name starts with oren. Then `cat` the path it prints.',
        `Type:  cat ${OREN}`,
      ],
    },
    {
      id: 'mira-folder',
      text: 'Find Mira’s folder, relay-14, and go there',
      check: standsIn(MIRA),
      hints: [
        'Oren says it: there are files with that name, and you want the folder. find can tell them apart.',
        '`find /srv -type d -name "relay-14"` finds only folders (d is for directory). Then `cd` there.',
        `Type:  cd ${MIRA}`,
      ],
    },
    {
      id: 'mira-index',
      text: 'Read what she wrote about it',
      check: wasReadSinceStart(`${MIRA}/INDEX`),
      hints: ['You’re standing in her folder. Look around.', '`ls` shows what’s here. An index is the place to start.', `Type:  cat ${MIRA}/INDEX`],
    },
  ],
  xp: { base: 200, bonus: 60 },
  learned: [
    { command: 'find PLACE -name', what: 'look for files by name, in every folder under a place' },
    { command: 'find … -type d', what: 'only folders (f: only files)' },
    { command: '"oren*"', what: 'a wildcard in quotes, so find gets it and not the shell' },
  ],
  debrief: {
    lines: [
      'So it was him. Six years of soup by the hatch, and he never once knocked.',
      'And Mira… she had it all worked out: a relay nobody ordered, in a vault nobody owned. Somebody stole the best page out of her folder. We’ll get it back.',
    ],
    consequence: 'The archive found its own index again: a few dark racks around the storage server woke up.',
  },
  worldReaction: 'index-online',
  teach: {
    'oren-message': {
      title: 'Searching by name',
      body: 'find starts at a place and walks through every folder under it. -name says what to look for; * stands for “anything”. Put the pattern in quotes, or the shell tries to fill in the * itself before find ever sees it.',
      examples: [
        ['find /srv -name "todo*"', 'every name starting with todo'],
        ['find /srv -name "*.csv"', 'every name ending in .csv'],
        ['find /srv -iname "OREN*"', '-iname: capitals don’t matter'],
      ],
    },
    'mira-folder': {
      title: 'Files or folders?',
      body: 'find can also ask what kind of thing it found. -type d keeps only directories, -type f only files. You can combine it with -name.',
      examples: [['find /srv -name "relay-14*"', 'everything called relay-14…'], ['find /srv -type d -name "2088"', 'only folders called 2088']],
    },
    'mira-index': {
      title: 'You found it',
      body: 'Paths printed by find are real paths: you can cd into them, cat them, or copy them.',
      examples: [['ls -l', 'what is here, how big, how old'], ['cat INDEX', 'read the index']],
    },
  },
};
