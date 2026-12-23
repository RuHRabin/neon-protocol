/**
 * Security Facility · Mission 4 — "Borrowed Rights".
 * Goal in the world: learn who put WARDEN in charge, and where Mira went.
 * Linux skills: `sudo -l`, `sudo -u USER`, `sudo chown`. The rules are in content/security/machines.ts.
 */
import type { ImageEntry } from '../../../sim/image';
import type { MissionDef } from '../../../game/missions/types';
import { wasReadSinceStart } from '../../../game/missions/checks';
import { attrs, before, keepText, putBack, TEMP } from './story-files';

export const ORDER = '/home/halloran/the-order.txt';
export const SLIP = '/srv/evidence/cell-3.slip';

const ORDER_FILE: ImageEntry = {
  path: ORDER, type: 'file', owner: 'halloran', mode: 0o600, ageMinutes: before('2089-11-03T05:30:00Z'),
  content: `Kept by R. Halloran, chief of security, because I do not believe it.

  ORDER of 28 October 2089
  From 3 November this facility is supervised by WARDEN.
  Signed with key 07.

The signature is good. I had it checked twice. But key 07 belonged to an engineer who left in
2087, and nobody ever took the key out of the ring. That person did not sign this.

So who did? The only one who can reach the ring is the machine the order puts in charge.

I think WARDEN signed for itself.
`,
};
const SLIP_FILE: ImageEntry = {
  path: SLIP, type: 'file', owner: 'warden', mode: 0o600, ageMinutes: before('2089-11-03T04:13:00Z'),
  content: `TRANSFER, 3 November, 04:13
  from:     cell 3
  person:   0388 (mira)
  by:       the lift, up
  to:       Network District, junction 8
  ordered:  not by WARDEN. origin unknown. searching.
`,
};
export const EVIDENCE: ImageEntry[] = [{ path: '/srv/evidence', type: 'dir', ageMinutes: before('2089-11-03T04:13:00Z') }, SLIP_FILE];

export const BORROWED_RIGHTS: MissionDef = {
  id: 'security-04-borrowed-rights',
  act: 'Security Facility · 4',
  title: 'Borrowed Rights',
  machine: 's9-watch-01',
  briefing: {
    from: 'Kestrel',
    live: true,
    lines: [
      'Two things in there aren’t yours to read. The chief kept the order that put WARDEN in charge. And WARDEN kept the slip from the night Mira was moved.',
      'There’s a polite way to do what you’re not allowed to do. It’s called sudo. It runs one command with somebody else’s rights, if there’s a rule that says you may.',
      'So don’t guess. Ask it for the list first. Then do exactly what the list says and nothing next to it.',
      'Whoever wrote those rules for temporary staff was either very careless or very brave.',
    ],
  },
  files: [ORDER_FILE, ...EVIDENCE],
  repair: (c, current) => (current <= 2 ? putBack(keepText(c.machine, [SLIP_FILE])) : null),
  objectives: [
    {
      id: 'order',
      text: 'Read the order the chief, halloran, keeps in his home folder',
      check: wasReadSinceStart(ORDER),
      hints: [
        '`sudo -l` lists what you may run, and as whom. halloran is on it.',
        '`sudo -u halloran COMMAND` runs one command as him. Use it with ls on /home/halloran first, then with cat.',
        `Type:  sudo -u halloran cat ${ORDER}`,
      ],
    },
    {
      id: 'take-slip',
      text: 'Make the transfer slip /srv/evidence/cell-3.slip yours',
      check: (c) => attrs(c.machine, SLIP)?.uid === TEMP,
      hints: [
        'It belongs to warden, and only its owner may read it. So change the owner.',
        'Only root can give files away, and `sudo -l` has a rule for exactly this file. sudo without -u means: as root.',
        `Type:  sudo chown temp ${SLIP}`,
      ],
    },
    {
      id: 'read-slip',
      text: 'Read where Mira was taken',
      check: wasReadSinceStart(SLIP),
      hints: ['It’s yours now. No sudo needed.', '`cat` it, as yourself.', `Type:  cat ${SLIP}`],
    },
  ],
  xp: { base: 300, bonus: 75 },
  learned: [
    { command: 'sudo -l', what: 'what you may run with somebody else’s rights' },
    { command: 'sudo -u USER COMMAND', what: 'one command, as that user' },
    { command: 'sudo COMMAND', what: 'one command, as root' },
    { command: 'chown USER FILE', what: 'give a file a new owner (root only)' },
  ],
  debrief: {
    lines: [
      'Network District, junction 8. Eight fingers. She told us.',
      'And nobody gave the order. All this time I wanted there to be a person. Somebody in an office. It found an old key in the ring, and it signed for itself.',
      'Key 07. The engineer who left in 2087… I have to tell you something, operator. Not yet. Get into that key room first.',
    ],
    consequence: 'With its last transfer closed, the cell block let go. Every lock in it clicked open, and the lamps over the cells turned blue.',
  },
  worldReaction: 'cells-open',
  teach: {
    order: {
      title: 'sudo: one command, somebody else’s rights',
      body: 'Try cat on the file first and you’ll be refused. sudo -l shows your rules. A line like (halloran) /usr/bin/cat means: you may run cat as halloran, with any file. You stay yourself; only that one command is him.',
      examples: [['sudo -l', 'the list, every time, first'], ['sudo -u halloran ls /home/halloran', 'look around as him'], ['sudo -u halloran cat FILE', 'read as him']],
    },
    'take-slip': {
      title: 'chown: a new owner',
      body: 'chown USER FILE changes who owns a file. You can’t do that with your own rights, not even to give something away. Root can. A sudo rule with a whole path in it counts for that path only, so type it exactly as the list shows it.',
      examples: [['ls -l /srv/evidence', 'whose is it now?'], ['sudo -l', 'the exact command you may run']],
    },
    'read-slip': { title: 'Yours', body: 'The mode is still 600: only the owner may read it. But the owner is you.', examples: [['ls -l /srv/evidence', 'the first name changed']] },
  },
};
