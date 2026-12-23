/**
 * Security Facility · Mission 2 — "Eyes Down".
 * Goal in the world: make the cameras stop following people, and keep your own papers private.
 * Linux skills: `chmod u+x` and running a script, `chmod` with letters and numbers, `chgrp`.
 */
import type { ImageEntry } from '../../../sim/image';
import type { MissionDef } from '../../../game/missions/types';
import { wasReadSinceStart } from '../../../game/missions/checks';
import { peek } from '../../../game/missions/files';
import { attrs, before, keepText, putBack, staffOnly, TEMP } from './story-files';

const HOME = '/home/temp';
export const CAMERAS = '/srv/gate/cameras/state';
export const ROUTE = `${HOME}/route.txt`;
export const LETTER = `${HOME}/to-bell.txt`;
const AGE = before('2089-11-03T06:20:00Z');
const mine = (name: string, content: string, mode = 0o644): ImageEntry => ({ path: `${HOME}/${name}`, type: 'file', owner: 'temp', content, mode, ageMinutes: AGE });

const NOTE = mine('FROM-BELL.txt', `To whoever is "temp" now,

they are walking us out, so this is short.

1. cameras.sh  in this folder makes the cameras look at the floor. I wrote it for the night shift,
   who hate being stared at. It has no x, so it will not run. Give it one, then run it.

2. WARDEN reads every file that everyone may read. Whatever is only yours, close it.

3. If you want to tell me something, put it in  to-bell.txt  and give it to the group  staff:
   staff may read it, everyone else nothing. I still have my login.

-- Bell, Records
`);
const SCRIPT = mine('cameras.sh', '#!/bin/bash\n# night shift setting: stop staring\necho "cameras: look at the floor" > /srv/gate/cameras/state\necho "all cameras: eyes down"\n');
const STATE_DIR: ImageEntry = { path: '/srv/gate/cameras', type: 'dir', group: 'staff', mode: 0o2775, ageMinutes: AGE };
const STATE: ImageEntry = { path: CAMERAS, type: 'file', group: 'staff', mode: 0o664, content: 'cameras: follow everybody\n', ageMinutes: AGE };
const PLAN = mine('route.txt', 'in:   service corridor, server hall, east door\nout:  the same way, or the lift if it ever answers\n');
const BELL = mine('to-bell.txt', 'Bell: your script works. Did you ever hear where they took the woman from cell 3?\n');

export const EYES_DOWN: MissionDef = {
  id: 'security-02-eyes-down',
  act: 'Security Facility · 2',
  title: 'Eyes Down',
  machine: 's9-gate-01',
  briefing: {
    from: 'Kestrel',
    live: true,
    lines: [
      'You’ve noticed the cameras. They’ve noticed you too, every step since the gate.',
      'Somebody called Bell left things for whoever got this login. Read them. She was on our side before we knew there was one.',
      'The command you need is chmod: change mode. It says who may read a file, who may write it, and who may run it. That last one matters. A file nobody may run is only text.',
      'And close your own papers while you’re there. Leave a door open in this building, and WARDEN walks through it.',
    ],
  },
  files: [NOTE, SCRIPT, STATE_DIR, STATE, PLAN, BELL],
  repair: (c, current) => {
    const need: ImageEntry[] = [...(current === 0 ? [NOTE] : []), ...(current <= 1 ? [SCRIPT] : [])];
    const made = keepText(c.machine, need);
    // these two are the player's own papers: the words may change, the files have to exist
    for (const f of [...(current <= 2 ? [PLAN] : []), ...(current <= 3 ? [BELL] : [])]) if (peek(c.machine, f.path) === null) made.push(...keepText(c.machine, [f]));
    if (current <= 1 && peek(c.machine, CAMERAS) === null) made.push(...keepText(c.machine, [STATE_DIR, STATE]));
    return putBack(made);
  },
  objectives: [
    {
      id: 'from-bell',
      text: 'Read what Bell left in your home folder',
      check: wasReadSinceStart(NOTE.path),
      hints: ['It has her name on it.', '`ls` shows your home folder. The file is called FROM-BELL.txt.', `Type:  cat ${NOTE.path}`],
    },
    {
      id: 'cameras',
      text: 'Make cameras.sh able to run, and run it',
      check: (c) => /look at the floor/.test(peek(c.machine, CAMERAS) ?? ''),
      hints: [
        'Try to run it first: `./cameras.sh`. The refusal tells you what is missing.',
        '`chmod u+x FILE` gives the owner (u) the right to run it (x). Then start it with its path: `./cameras.sh`',
        `Type:  chmod u+x ${SCRIPT.path} && ${SCRIPT.path}`,
      ],
    },
    {
      id: 'route',
      text: 'Close route.txt: you may read it, nobody else may do anything',
      check: (c) => {
        const a = attrs(c.machine, ROUTE);
        return !!a && a.uid === TEMP && (a.mode & 0o400) !== 0 && (a.mode & 0o077) === 0;
      },
      hints: ['Right now `ls -l route.txt` shows an r for the group and an r for everyone else.', 'Take everything away from group and others: `chmod go-rwx FILE`. Or say the whole mode as a number: 600.', `Type:  chmod 600 ${ROUTE}`],
    },
    {
      id: 'to-bell',
      text: 'Give to-bell.txt to the group staff: staff may read it, everyone else nothing',
      check: (c) => staffOnly(c, LETTER),
      hints: [
        'Two things have to change: which group the file has, and what everyone else may do.',
        '`chgrp GROUP FILE` changes the group. Then mode 640: you read and write (6), the group reads (4), everyone else nothing (0).',
        `Type:  chgrp staff ${LETTER} && chmod 640 ${LETTER}`,
      ],
    },
  ],
  xp: { base: 275, bonus: 75 },
  learned: [
    { command: 'chmod u+x FILE', what: 'let the owner run it' },
    { command: 'chmod go-rwx FILE', what: 'take rights away, with letters' },
    { command: 'chmod 640 FILE', what: 'say the whole mode as a number' },
    { command: 'chgrp GROUP FILE', what: 'share a file with a group you are in' },
  ],
  debrief: {
    lines: [
      'Look at that. They’re staring at their own feet.',
      'Six-four-zero. I must have typed that ten thousand times. You read and write, your people read, and the rest of the world gets a closed door. It’s a good number to live by.',
      'Bell answered. Two words: “Ask Ives.” Ives had the night watch. The watch room is behind the window, on the right.',
    ],
    consequence: 'Every camera in the building tipped forward and looked at the floor.',
  },
  worldReaction: 'cameras-down',
  teach: {
    'from-bell': { title: 'Your home folder', body: 'cd with nothing after it brings you home. ls shows what’s there, and ls -l shows who may do what with it.', examples: [['ls -l', 'your files, with their modes']] },
    cameras: {
      title: 'x: may it run?',
      body: 'A script is a text file with commands in it. To run one you need x on it, and you start it with its path: ./NAME means “the one right here”. In chmod, u is the owner (user), g the group, o everyone else (others). + gives, - takes away.',
      examples: [['cat cameras.sh', 'read a script before you run it'], ['./cameras.sh', 'try it: what does it say?'], ['chmod u+x FILE', 'the owner may run it now']],
    },
    route: {
      title: 'Modes as numbers',
      body: 'r counts 4, w counts 2, x counts 1. Add them up for the owner, the group and everyone else, in that order. 6 is 4+2: read and write. 0 is nothing. So 600 means: the owner reads and writes, and that’s all.',
      examples: [['ls -l route.txt', 'before'], ['chmod go-r FILE', 'letters: take r from group and others'], ['chmod 600 FILE', 'numbers: say it all at once']],
    },
    'to-bell': {
      title: 'Sharing with a group',
      body: 'A file has one group. If you own the file you may hand it to any group you’re in. Then the middle number of the mode says what that group may do.',
      examples: [['groups', 'the groups you are in'], ['chgrp staff FILE', 'the file’s group is staff now'], ['ls -l to-bell.txt', 'check the result']],
    },
  },
};
