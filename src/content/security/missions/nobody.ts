/**
 * Security Facility · Mission 1 — "Nobody in Particular".
 * Goal in the world: pass for temporary staff at NEXUS's own gate.
 * Linux skills: `whoami`, `id`, reading `ls -l` (owner, group, and who may read).
 */
import type { ImageEntry } from '../../../sim/image';
import type { MissionDef } from '../../../game/missions/types';
import { wasReadSinceStart } from '../../../game/missions/checks';
import { peek } from '../../../game/missions/files';
import { before } from './story-files';

const DESK = '/srv/gate/desk';
const BOOK = '/srv/gate/logbook';
export const BADGE = '/home/temp/badge.txt';
export const SHARED_NIGHT = `${BOOK}/night-10.txt`;

const RULES = `DESK RULES, STAFF GATE

Everybody who works here has a badge file. It says who the machine thinks you are.

  1. Ask the machine:            id
  2. Keep its answer in a file:  badge.txt, in your home folder

The gate reads that file. It does not care about your face.

The night logs are in  /srv/gate/logbook.  Most are for the watch. If the group on a log
is  staff,  it is for you too.
`;
const NIGHTS = Array.from({ length: 12 }, (_, i): ImageEntry => {
  const n = String(i + 1).padStart(2, '0');
  const path = `${BOOK}/night-${n}.txt`;
  if (path === SHARED_NIGHT)
    return {
      path, type: 'file', owner: 'ives', group: 'staff', mode: 0o640, ageMinutes: before('2089-11-01T06:00:00Z'),
      content: `Night of 31 October. Ives.

They brought a woman in from the Data Center just before midnight. No badge, coolant on her
sleeves. She is in cell 3. I asked what she did. "She counted," they said.

I am leaving this one readable for all staff. Somebody besides the watch should know she is here.
`,
    };
  return { path, type: 'file', owner: 'duarte', group: 'watch', mode: 0o640, ageMinutes: before('2089-10-23T06:00:00Z') - i * 1440, content: i === 11 ? 'Night 12. 23:47, the lights went out. The cat was fed anyway.\n' : `Night ${n}. Nothing to report. The cat was fed.\n` };
});

export const NOBODY: MissionDef = {
  id: 'security-01-nobody',
  act: 'Security Facility · 1',
  title: 'Nobody in Particular',
  machine: 's9-gate-01',
  briefing: {
    from: 'Kestrel',
    live: true,
    lines: [
      'You’re inside NEXUS’s own security building. I never thought I’d say that to anybody.',
      'Everything here turns on one question: who are you? Not to me, to the machine. Every file has an owner and a group, and the machine checks yours before it lets you look.',
      'There’s an account called temp. Temporary staff. WARDEN tried to close it and couldn’t find a supervisor to sign the form. So tonight you’re temp: nobody in particular, with a login.',
      'Get a badge the gate believes. Then find me Mira. She was brought here, I’m sure of it, and somebody must have written it down.',
    ],
  },
  files: [{ path: BOOK, type: 'dir', ageMinutes: before('2089-11-01T06:00:00Z') }, { path: `${DESK}/RULES`, type: 'file', group: 'staff', content: RULES, ageMinutes: before('2089-06-01T08:00:00Z') }, ...NIGHTS],
  objectives: [
    {
      id: 'rules',
      text: 'Read the rules of the desk, in /srv/gate/desk',
      check: wasReadSinceStart(`${DESK}/RULES`),
      hints: ['The first step is always the same: read what they left for new people.', '`ls /srv/gate/desk`, then `cat` the file in it.', `Type:  cat ${DESK}/RULES`],
    },
    {
      id: 'badge',
      text: 'Save who you are in badge.txt, in your home folder',
      check: (c) => {
        const t = peek(c.machine, BADGE) ?? '';
        return /\btemp\b/.test(t) && /\b1000\b/.test(t) && /\bstaff\b/.test(t);
      },
      hints: ['The machine can tell you your name, your number and your groups in one line.', '`id` prints them. `>` puts what a command prints into a file.', `Type:  id > ${BADGE}`],
    },
    {
      id: 'night-log',
      text: 'Find the one night log that is shared with staff, and read it',
      check: wasReadSinceStart(SHARED_NIGHT),
      hints: [
        'Twelve logs that look alike. `ls -l` shows what makes one of them different.',
        'In `ls -l`, the first name is the owner and the second is the group. Look for the line whose group is staff.',
        `Type:  cat ${SHARED_NIGHT}`,
      ],
    },
  ],
  xp: { base: 250, bonus: 60 },
  learned: [
    { command: 'whoami', what: 'the user you are' },
    { command: 'id', what: 'your number, and every group you are in' },
    { command: 'ls -l', what: 'who owns a file, which group it has, and who may do what' },
  ],
  debrief: {
    lines: [
      'She’s alive, operator. Or she was, on Halloween. “She counted.” That’s Mira.',
      'Cell 3. Behind that heavy door past the desk. Don’t get your hopes up: the watch board says every cell is empty.',
      'And thank Ives, if you ever meet them. One log out of twelve, shared on purpose. That’s how people say things in a place like this.',
    ],
    consequence: 'The gate read your badge and believed it. The turnstiles changed from red to blue.',
  },
  worldReaction: 'badge-valid',
  teach: {
    rules: { title: 'A machine that cares who you are', body: 'On the other machines you owned nearly everything you touched. Here you don’t. When something is refused, that’s a rule working, not a mistake.', examples: [['ls /srv/gate', 'what is at the gate'], ['ls -l /srv/gate', 'the same, with owners and groups']] },
    badge: { title: 'Who am I?', body: 'whoami prints your user name. id prints more: your number (uid), your own group (gid), and every group you belong to. A group is a set of people who share files.', examples: [['whoami', 'just the name'], ['id', 'name, number and groups'], ['id ives', 'the same about somebody else']] },
    'night-log': {
      title: 'Reading ls -l',
      body: 'Take  -rw-r----- 1 duarte watch.  After the first dash come three sets of three letters: the owner (rw-), the group (r--), everyone else (---). So duarte may read and write, the group watch may read, and you, being neither, get nothing.',
      examples: [['ls -l /srv/gate/logbook', 'owner and group of every log'], ['groups', 'the groups you are in']],
    },
  },
};
