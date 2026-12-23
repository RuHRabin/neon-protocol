/**
 * Hideout · Mission 1 — "Cold Boot" (first mission of the act).
 *
 * Goal in the world: wake ECHO on the dead ops terminal.
 * Linux skills: pwd, ls, cd, cat (where am I, what is here, what does it say).
 * Checked by state only: files read (access times, any command), the directory the operator
 * stands in. Solutions and wrong attempts are tested in tests/unit/m4.test.ts.
 */
import type { MissionDef } from '../../../game/missions/types';
import { standsIn, wasReadSinceStart } from '../../../game/missions/checks';
import { ROOT } from '../../../sim/index';

export const ECHO_WAKE_LOG = `[echo] dormant since 2089-11-03 01:58:44
[echo] core temperature: 31.2 C (stable)
[echo] memory integrity: 64% (degraded)
[echo] listening for an operator...
[echo] wake condition: an operator reads this log.
[echo] if you are reading this, you are the operator.
`;

const ECHO_HELLO = `Operator.

You found me the way I hoped someone would: by looking around and reading what was there.
That is most of what this machine will ever ask of you.

I am ECHO. Most of me is still asleep. What is awake will help you.
Kestrel's crew needs the generator back. When you are ready, ask me about power.

-- ECHO
`;

export const COLD_BOOT: MissionDef = {
  id: 'hideout-01-cold-boot',
  act: 'Hideout · 1',
  title: 'Cold Boot',
  machine: 'null-ops',
  briefing: {
    from: 'Kestrel',
    lines: [
      'Operator. If you can hear this, you made it down the stairs. Good.',
      'The console in front of you belongs to ECHO. It went dark the night of the Cascade.',
      'ECHO isn’t dead. It’s dormant, and it’s listening for an operator who knows how to look around.',
      'So look around. Read what’s in your home folder. My notes will tell you where ECHO lives.',
      'Find its core and read its wake log. ECHO will do the rest.',
    ],
  },
  objectives: [
    {
      id: 'read-readme',
      text: 'Read the README in your home folder',
      check: wasReadSinceStart('/home/operator/README.txt'),
      hints: [
        'Something in your home folder is addressed to you. See what’s there first.',
        '`ls` lists what is in the folder you’re in. `cat` followed by a file name prints that file.',
        'Type:  cat README.txt',
      ],
    },
    {
      id: 'find-echo',
      text: 'Find where ECHO lives on this machine, and go there',
      check: standsIn('/opt/echo'),
      hints: [
        'Kestrel’s notes are in a folder inside your home folder. One of them says where ECHO lives.',
        '`cd notes` goes into the notes folder; `cat day-2.txt` reads Kestrel’s note. Then `cd` to the path it names.',
        'Type:  cd /opt/echo',
      ],
    },
    {
      id: 'read-wake-log',
      text: 'Find ECHO’s core and read its wake log',
      check: wasReadSinceStart('/opt/echo/core/wake.log'),
      hints: [
        'ECHO’s folder holds another folder. Its core is in there.',
        '`ls` here shows a folder called core. `cd core`, then `ls` again to see its files.',
        'Type:  cat /opt/echo/core/wake.log',
      ],
    },
  ],
  xp: { base: 100, bonus: 50 },
  learned: [
    { command: 'pwd', what: 'shows where you are' },
    { command: 'ls', what: 'lists what is here' },
    { command: 'cd', what: 'moves you to another folder (cd .. goes up one)' },
    { command: 'cat', what: 'prints what a file says' },
  ],
  debrief: {
    lines: [
      'ECHO is awake. I heard it come up on the relay from across the sector.',
      'You looked around, you read what was there, and you went where it pointed. That’s the whole job, most days.',
    ],
    consequence: 'ECHO’s core glows again on the ops floor, and it has left you a message in your home folder.',
  },
  worldReaction: 'echo-awake',
  applyOnComplete: (m) => {
    m.vfs.writeFile('/opt/echo/STATUS', 'ECHO core: ACTIVE\nwoken by: operator\n', ROOT);
    m.vfs.writeFile('/home/operator/from-echo.txt', ECHO_HELLO, ROOT);
    const op = m.users.userByName('operator');
    if (op) m.vfs.setAttrs('/home/operator/from-echo.txt', { uid: op.uid, gid: op.gid });
  },
  teach: {
    'read-readme': {
      title: 'Where am I? What’s here?',
      body: 'A terminal always works inside one folder at a time, called the working directory. Yours starts as your home folder.',
      examples: [
        ['pwd', 'print the folder you are in'],
        ['ls', 'list the files and folders here'],
        ['cat README.txt', 'print a file'],
      ],
    },
    'find-echo': {
      title: 'Moving between folders',
      body: 'Paths starting with / begin at the very top of the machine, wherever you are. Others start from where you are now.',
      examples: [
        ['cd notes', 'go into the folder "notes" (relative path)'],
        ['cd ..', 'go back up one level'],
        ['cd /opt', 'go to /opt from anywhere (absolute path)'],
        ['cd', 'go home'],
      ],
    },
    'read-wake-log': {
      title: 'Looking deeper',
      body: 'Folders can hold folders. ls shows both; ls -l marks folders with a d at the start of the line.',
      examples: [
        ['ls -l', 'long listing: type, permissions, owner, size, date'],
        ['cd core', 'go into a folder you just found'],
        ['cat wake.log', 'read it'],
      ],
    },
  },
};

/** Files the mission needs on null-ops (merged into the machine image). */
export const COLD_BOOT_FILES = {
  wakeLog: ECHO_WAKE_LOG,
};
