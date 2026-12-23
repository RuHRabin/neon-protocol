/**
 * Security Facility · Mission 5 — "The Ring" (the act's finale).
 * Goal in the world: open the key room and take the ring of keys from WARDEN.
 * Linux skills: everything from the act together, with no command named by the briefing.
 */
import type { ImageEntry } from '../../../sim/image';
import type { MissionContext, MissionDef } from '../../../game/missions/types';
import { wasReadSinceStart, worldFlag } from '../../../game/missions/checks';
import { names, peek } from '../../../game/missions/files';
import { attrs, before, keepText, putBack, TEMP } from './story-files';

const ROOM = '/srv/keyroom';
export const RING = `${ROOM}/ring`;
export const KEY_07 = `${RING}/key-07`;
export const DOOR = `${ROOM}/door/state`;
export const OPEN_KEYS = [3, 8, 11];
const AGE = before('2089-11-03T06:00:00Z');
const two = (n: number) => String(n).padStart(2, '0');

const README = `KEY ROOM: HOW THE RING WORKS

  ring/     twelve keys, one file each. Who holds a key can sign with it.
            Who can WRITE a key can turn it into anybody's.
  open.sh   opens the door of the key room
  door/     what the door is doing

Before the door is opened, whoever is on duty:

  1. closes every key that EVERYONE may write. (It should never happen. Check anyway.)
  2. makes sure no key belongs to WARDEN. A machine must not hold a key.
  3. runs  open.sh.  It is kept without its x, so that nobody runs it by accident.

Then go in, and take the ring out of the console by hand.

On duty tonight: temp
`;
const HOLDERS = ['the city council', 'the water works', 'transit', 'the power company', 'the hospitals', 'the fire service', '', 'the data center', 'the schools', 'street lighting', 'the lift operator', 'chief of security'];
const KEYS = Array.from({ length: 12 }, (_, i): ImageEntry => {
  const n = i + 1;
  const base = { path: `${RING}/key-${two(n)}`, type: 'file' as const, ageMinutes: AGE + n };
  if (n === 7) return { ...base, owner: 'warden', mode: 0o600, content: 'key 07\nholder: engineer, author of WARDEN (left 2087)\nlast used: 28 October 2089, by WARDEN\n' };
  return { ...base, owner: 'temp', group: 'staff', mode: OPEN_KEYS.includes(n) ? 0o666 : 0o640, content: `key ${two(n)}\nholder: ${HOLDERS[i]}\n` };
});
const SCRIPT: ImageEntry = { path: `${ROOM}/open.sh`, type: 'file', owner: 'temp', content: '#!/bin/bash\necho "door: open" > /srv/keyroom/door/state\necho "the key room is open"\n', ageMinutes: AGE };
const DOOR_DIR: ImageEntry = { path: `${ROOM}/door`, type: 'dir', group: 'staff', mode: 0o2775, ageMinutes: AGE };
const DOOR_FILE: ImageEntry = { path: DOOR, type: 'file', group: 'staff', mode: 0o664, content: 'door: shut\n', ageMinutes: AGE };

/** No key in the ring may be changed by everyone. */
export const ringClosed = (c: MissionContext): boolean => {
  const keys = names(c.machine, RING);
  return keys.length >= 12 && keys.every((k) => ((attrs(c.machine, `${RING}/${k}`)?.mode ?? 0o002) & 0o002) === 0);
};
const ours = (c: MissionContext): boolean => attrs(c.machine, KEY_07)?.uid === TEMP;

export const THE_RING: MissionDef = {
  id: 'security-05-the-ring',
  act: 'Security Facility · 5',
  title: 'The Ring',
  machine: 's9-watch-01',
  briefing: {
    from: 'Kestrel',
    live: true,
    lines: [
      'At the end of the cell block there’s a door without a handle. Behind it hang twelve keys. Whoever holds them says who is allowed to do what in this whole sector.',
      'WARDEN isn’t strong, operator. It’s authorised. Take the ring away and it’s a program that has to ask.',
      'The rules are in /srv/keyroom. I’m not going to name a single command. You know who you are here, you know how to look, and you know how to ask for rights you don’t have.',
      'When the door is open, go in and take them. All twelve. I’d like mine back.',
    ],
  },
  files: [{ path: `${ROOM}/README`, type: 'file', content: README, ageMinutes: AGE }, { path: RING, type: 'dir', ageMinutes: AGE }, ...KEYS, SCRIPT, DOOR_DIR, DOOR_FILE],
  repair: (c, current) => {
    if (current > 3) return null;
    const made = keepText(c.machine, [SCRIPT]);
    if (peek(c.machine, DOOR) === null) made.push(...keepText(c.machine, [DOOR_DIR, DOOR_FILE]));
    return putBack(made);
  },
  objectives: [
    {
      id: 'readme',
      text: 'Learn the rules of the key room (/srv/keyroom)',
      check: wasReadSinceStart(`${ROOM}/README`),
      hints: ['The same first step as always.', '`ls /srv/keyroom`, then read the README.', `Type:  cat ${ROOM}/README`],
    },
    {
      id: 'close-keys',
      text: 'Close every key that everyone may write',
      check: ringClosed,
      hints: [
        '`ls -l /srv/keyroom/ring`. In the first column, look at the last three letters of each line. A w there is what you’re after.',
        'Three keys end in rw-. Take the w away from others with `chmod o-w`. One star does the whole ring; the one that isn’t yours will be refused, and that’s all right.',
        `Type:  chmod o-w ${RING}/key-03 ${RING}/key-08 ${RING}/key-11`,
      ],
    },
    {
      id: 'key-07',
      text: 'Take the key that belongs to WARDEN',
      check: ours,
      hints: ['One line in `ls -l` has another owner than the rest.', 'You can’t change its owner yourself. See whether there’s a rule: `sudo -l`.', `Type:  sudo chown temp ${KEY_07}`],
    },
    {
      id: 'open-door',
      text: 'Open the key room',
      check: (c) => /door: open/.test(peek(c.machine, DOOR) ?? ''),
      sets: 'key-room-open',
      hints: ['The script is there. It’s missing one letter.', 'Give it x with `chmod`, then run it with its path.', `Type:  chmod u+x ${SCRIPT.path} && ${SCRIPT.path}`],
    },
    {
      id: 'take-ring',
      text: 'Take the ring, at the console in the key room',
      check: worldFlag('ring-taken'),
      hints: ['It has to be done by hand.', 'Leave the terminal (Esc). Cross the checkpoint to the heavy door behind the desk, and walk to the end of the cell block.', 'Press E at the console inside the key room, to the left of the ring.'],
    },
  ],
  applyOnComplete: (m) => {
    m.vfs.writeFile('/etc/motd', '\n  S9-WATCH-01  //  sector 9 security, watch room\n  CAMERAS: resting     CELLS: open     SUPERVISED BY: nobody\n\n  Shared folder: /srv/shared     Drop folder: /srv/drop\n');
  },
  xp: { base: 375, bonus: 100 },
  learned: [
    { command: 'ls -l, then chmod', what: 'look at the rights, then change only what is wrong' },
    { command: 'chmod o-w FILES', what: 'nobody outside may change them' },
    { command: 'sudo -l, then sudo', what: 'ask what you may do before you do it' },
  ],
  debrief: {
    lines: [
      'It’s quiet. Do you hear that? The alarm’s off. It had to ask somebody for permission to go on ringing, and there was nobody left to ask but you.',
      'You read key 07, didn’t you? Then you know. I’m the engineer. I wrote WARDEN. I wrote it to keep people’s doors locked against thieves, and I left when they asked me to teach it who the thieves were. I never took my key out of the ring. Everything it has signed since then, it signed with my name.',
      'You should have heard that from me, and earlier. If you want to stop here, I’ll understand. If not: the lift works now. It goes up to the Network District. Junction 8. Mira’s waiting, and so is whatever keeps opening doors for her.',
    ],
    consequence: 'The ring went dark and came back blue. The alarm stopped, WARDEN’s sign over the desk went out, and the red left the walls of the whole building.',
  },
  worldReaction: 'ring-ours',
  teach: {
    readme: { title: 'You know this', body: 'I’ll keep quiet unless you ask. Everything you need, you’ve done tonight.', examples: [['ls -l /srv/keyroom', 'what is there, and whose it is']] },
    'close-keys': { title: 'Look for the w', body: 'The last three letters of a mode are for everyone else. r-- would be bad enough. rw- means anybody can change it.', examples: [['ls -l /srv/keyroom/ring', 'twelve lines, three of them wrong']] },
    'key-07': { title: 'One that isn’t yours', body: 'Same list, other column: the owner. If your own rights aren’t enough, ask what you may borrow.', examples: [['sudo -l', 'what you may borrow']] },
    'open-door': { title: 'The last letter', body: 'You did this with the cameras.', examples: [['ls -l /srv/keyroom/open.sh', 'what is missing?']] },
    'take-ring': { title: 'By hand', body: 'The door is open. Go and get them.', examples: [] },
  },
};
