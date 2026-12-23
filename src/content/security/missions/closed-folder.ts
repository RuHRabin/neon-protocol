/**
 * Security Facility · Mission 3 — "The Closed Folder".
 * Goal in the world: find what Ives saw on the night Mira was moved, and share it with staff.
 * Linux skills: what r and x mean on a folder, `ls -ld`, shared (setgid) and drop (sticky) folders.
 */
import type { ImageEntry } from '../../../sim/image';
import type { MissionContext, MissionDef } from '../../../game/missions/types';
import { wasReadSinceStart } from '../../../game/missions/checks';
import { names, peek } from '../../../game/missions/files';
import { before, staffOnly } from './story-files';

export const DROP_NOTE = '/srv/drop/for-whoever-is-next.txt';
export const SEEN = '/srv/ives/what-i-saw.txt';
const SHARED = '/srv/shared';
const AGE = before('2089-11-03T05:40:00Z');

export const SEEN_TEXT = `What I saw, 3 November. M. Ives.

04:10  Cell 3 opens. Nobody from the watch opened it.
04:11  She walks out by herself. She looks into the camera and holds up two hands: eight fingers.
04:12  The lift opens for her. It is locked for everyone else.
04:13  WARDEN writes "moved" into the log, as if it had been its own idea.

I kept the recording. It plays on the camera wall when this page is in the shared folder:
readable for staff, closed to everyone else. I did not dare to put it there.
`;

const FILES: ImageEntry[] = [
  {
    path: DROP_NOTE, type: 'file', owner: 'ives', ageMinutes: AGE,
    content: `I wrote down what I saw. It is in my folder,  /srv/ives.

I closed the folder so nobody can list it. ls will be refused, for you too.
But I left the x on it: if you know the NAME of what is inside, you can walk straight to it.

The name is  what-i-saw.txt

-- Ives
`,
  },
  { path: '/srv/ives', type: 'dir', owner: 'ives', mode: 0o711, ageMinutes: AGE },
  { path: SEEN, type: 'file', owner: 'ives', content: SEEN_TEXT, ageMinutes: AGE },
  { path: '/srv/ives/cat-food-budget.txt', type: 'file', owner: 'ives', content: 'too much\n', ageMinutes: AGE },
];

/** A whole copy of the page in the shared folder, under any name, for staff only. */
export const sharedCopy = (c: MissionContext): boolean => names(c.machine, SHARED).some((n) => (peek(c.machine, `${SHARED}/${n}`) ?? '').includes(SEEN_TEXT) && staffOnly(c, `${SHARED}/${n}`));

export const CLOSED_FOLDER: MissionDef = {
  id: 'security-03-closed-folder',
  act: 'Security Facility · 3',
  title: 'The Closed Folder',
  machine: 's9-watch-01',
  briefing: {
    from: 'Kestrel',
    live: true,
    lines: [
      'This is the watch’s own machine. Ives sat in that chair on the night they moved her.',
      'People here leave notes for each other in /srv/drop. Everybody may put something in, and nobody can take away what isn’t theirs. Start there.',
      'One thing before you go. On a folder, the letters mean something else. r lets you see the list of names. x lets you go in. You can have one without the other, and careful people know that.',
    ],
  },
  files: FILES,
  objectives: [
    {
      id: 'drop',
      text: 'Read the note Ives left in the drop folder, /srv/drop',
      check: wasReadSinceStart(DROP_NOTE),
      hints: ['It isn’t addressed to anybody by name.', '`ls /srv/drop` shows three notes. One is for whoever comes next: you.', `Type:  cat ${DROP_NOTE}`],
    },
    {
      id: 'seen',
      text: 'Read what Ives saw, inside the closed folder /srv/ives',
      check: wasReadSinceStart(SEEN),
      hints: ['ls is refused, and that’s fine. The note told you the name.', 'With x on the folder you can open a file in it if you give the whole path: folder, slash, name.', `Type:  cat ${SEEN}`],
    },
    {
      id: 'share',
      text: 'Put a copy in /srv/shared: staff may read it, everyone else nothing',
      check: sharedCopy,
      hints: [
        'First copy it, then look at the copy with `ls -l /srv/shared`. The group is already right. What about everyone else?',
        'New files in this folder get the group staff by themselves. After `cp`, take the last r away: `chmod 640 FILE`, or `chmod o-r FILE`.',
        `Type:  cp ${SEEN} ${SHARED} && chmod 640 ${SHARED}/what-i-saw.txt`,
      ],
    },
  ],
  xp: { base: 275, bonus: 60 },
  learned: [
    { command: 'ls -ld FOLDER', what: 'the folder’s own rights, not its contents' },
    { command: 'r on a folder', what: 'you may see the names in it' },
    { command: 'x on a folder', what: 'you may go in, and open what you know by name' },
    { command: 'drwxrws--x, drwxrwxrwt', what: 's: new files get the folder’s group. t: only owners may remove' },
  ],
  debrief: {
    lines: [
      'I’ve watched it four times. She walks out of a locked cell by herself and holds up eight fingers. To a camera. To whoever was going to be sitting where you’re sitting.',
      'Eight. A platform? A junction? She was telling us where, operator, and I can’t read it yet.',
      'And WARDEN wrote “moved” afterwards. It covered for something. There’s another hand inside that system, and it opens doors for her.',
    ],
    consequence: 'The camera wall started to play the recording from cell 3.',
  },
  worldReaction: 'wall-replay',
  teach: {
    drop: {
      title: 'A folder for everyone',
      body: 'ls -ld shows a folder’s own rights. /srv/drop ends in rwt: everyone may write there, and the t (called sticky) means that only a file’s owner may remove it. /tmp works the same way.',
      examples: [['ls -ld /srv/drop', 'the folder itself'], ['ls -l /srv/drop', 'what is in it']],
    },
    seen: {
      title: 'Folders: r is the list, x is the door',
      body: 'r on a folder lets you see the names in it. x lets you pass through it. Ives took r away and left x. So you can’t look around, but you can go straight to something you know.',
      examples: [['ls -ld /srv/ives', 'an x without an r'], ['ls /srv/ives', 'refused: no list for you'], ['cat FOLDER/NAME', 'the whole path still works']],
    },
    share: {
      title: 'A folder that shares',
      body: 'The s in /srv/shared means that every new file in it gets the folder’s group, staff, instead of yours. So the group comes for free. The rest of the mode is still up to you.',
      examples: [['ls -ld /srv/shared', 'the s sits where the group’s x would be'], ['cp FILE /srv/shared', 'a copy: whose group does it get?'], ['chmod o-r FILE', 'everyone else loses r']],
    },
  },
};
