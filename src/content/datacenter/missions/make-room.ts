/**
 * Data Center · Mission 2 — "Make Room".
 * Goal in the world: clear the storage server's inbox and rescue the stolen log hidden in it.
 * Linux skills: `rm` with wildcards (and looking first), `rm -r`, `mv` to rename and move.
 */
import type { ImageEntry } from '../../../sim/image';
import type { MissionContext, MissionDef } from '../../../game/missions/types';
import { dirExists, wasReadSinceStart } from '../../../game/missions/checks';
import { ensureFiles, names, peek } from '../../../game/missions/files';
import { before, MIRA, MIRA_FILES, MIRA_LOG, RELAY_LOG } from './story-files';

const INBOX = '/srv/inbox';
export const DISGUISE = `${INBOX}/lunch-menu.txt`;
const NOTICE = `INBOX IS FULL: 100 %. The disks will not start again until there is room.

What can go:
  cam-01.tmp to cam-24.tmp    half-finished uploads. Rubbish, every one.
  cache                       a folder of thumbnails. Goes with everything in it.

What must stay:
  cam-04.log cam-07.log cam-11.log    camera logs. The only copies there are.

There is no bin on this machine. rm means gone. List first, then remove.
`;
const KEEP = ['cam-04.log', 'cam-07.log', 'cam-11.log'];
const AGE = before('2089-11-01T04:00:00Z');
const file = (path: string, content: string): ImageEntry => ({ path, type: 'file', owner: 'tech', content, ageMinutes: AGE });

const LOGS = KEEP.map((n, i) => file(`${INBOX}/${n}`, `2089-10-${29 + i} 02:${10 + i}:00 ${n.slice(0, 6)}: two people, faces covered, north corridor\n`));
const NOTICE_FILE = file(`${INBOX}/NOTICE`, NOTICE);
const DISGUISED = file(DISGUISE, RELAY_LOG);

const tmpLeft = (c: MissionContext) => names(c.machine, INBOX).filter((n) => n.endsWith('.tmp'));
/** The log is back in Mira's folder under its own name, and no longer in the inbox. */
const logHome = (c: MissionContext) => peek(c.machine, MIRA_LOG.path) === RELAY_LOG;

export const MAKE_ROOM: MissionDef = {
  id: 'datacenter-02-make-room',
  act: 'Data Center · 2',
  title: 'Make Room',
  machine: 's9-store-03',
  briefing: {
    from: 'Kestrel',
    live: true,
    lines: [
      'I want Mira’s folder off that machine and in my hands. But the disks are parked: the inbox is so full that nothing can be written.',
      'So make room. rm removes files, and it doesn’t ask and it doesn’t have a bin. A star in the wrong place has ended careers. Do what the careful ones do: ls the pattern first, look at the list, then rm the same pattern.',
      'And the page that was stolen from Mira is in that inbox under a false name. When you’ve got it, mv puts it back: mv moves a file, and gives it a new name on the way.',
    ],
  },
  files: [
    NOTICE_FILE,
    ...LOGS,
    ...Array.from({ length: 24 }, (_, i) => file(`${INBOX}/cam-${String(i + 1).padStart(2, '0')}.tmp`, 'partial upload\n')),
    ...['front', 'dock', 'north'].map((d) => file(`${INBOX}/cache/${d}/thumbs.db`, 'thumbnails\n')),
    DISGUISED,
    ...MIRA_FILES,
  ],
  repair: (c, current) => {
    const need = [...(current === 0 ? [NOTICE_FILE] : []), ...(current <= 1 ? LOGS : []), ...MIRA_FILES];
    const made = ensureFiles(c.machine, need);
    // the stolen log must exist somewhere sensible: under its false name, or home already
    if (!logHome(c) && peek(c.machine, DISGUISE) !== RELAY_LOG) {
      const where = names(c.machine, INBOX).concat(names(c.machine, MIRA).map((n) => `${MIRA}/${n}`), names(c.machine, c.session.cwd).map((n) => `${c.session.cwd}/${n}`));
      const alive = where.some((n) => peek(c.machine, n.startsWith('/') ? n : `${INBOX}/${n}`) === RELAY_LOG);
      if (!alive) made.push(...ensureFiles(c.machine, [DISGUISED]));
    }
    return made.length ? `That one had to stay. I keep copies of what matters: ${made.map((p) => p.split('/').pop()).join(', ')} is back. Next time, ls the pattern first.` : null;
  },
  objectives: [
    {
      id: 'notice',
      text: 'Read the notice in the inbox, /srv/inbox',
      check: wasReadSinceStart(`${INBOX}/NOTICE`),
      hints: ['Something in the inbox is written in capitals.', '`ls /srv/inbox` lists it. The file is called NOTICE.', `Type:  cat ${INBOX}/NOTICE`],
    },
    {
      id: 'partials',
      text: 'Remove the half-finished uploads, and only those',
      check: (c) => tmpLeft(c).length === 0 && KEEP.every((n) => peek(c.machine, `${INBOX}/${n}`) !== null) && names(c.machine, INBOX).length > 0,
      hints: [
        'Twenty-four files, one ending in common. The ones to keep end differently.',
        '`ls /srv/inbox/*.tmp` shows exactly what a pattern matches. When the list is right, `rm` the same pattern.',
        `Type:  rm ${INBOX}/*.tmp`,
      ],
    },
    {
      id: 'cache',
      text: 'Remove the cache folder with everything in it',
      check: (c) => !c.machine.vfs.exists(`${INBOX}/cache`) && dirExists(INBOX)(c),
      hints: ['Plain rm refuses a folder. That’s a safety catch, and it has a release.', '`rm -r FOLDER` removes a folder and everything inside it (r is for recursive).', `Type:  rm -r ${INBOX}/cache`],
    },
    {
      id: 'stolen-log',
      text: 'Find the stolen log, and put it back in Mira’s folder as relay-14.log',
      check: (c) => logHome(c) && peek(c.machine, DISGUISE) === null,
      hints: [
        'Mira wrote that it’s the only thing in the inbox that talks about a relay. Not much is left in there now. Read it.',
        'It isn’t a menu. `mv OLD NEW` moves a file and renames it in one go: the new path is Mira’s folder, then the name it should have.',
        `Type:  mv ${DISGUISE} ${MIRA}/relay-14.log`,
      ],
    },
  ],
  xp: { base: 225, bonus: 60 },
  learned: [
    { command: 'rm FILE', what: 'remove for good. There is no bin' },
    { command: 'ls PATTERN first', what: 'see what a wildcard matches before you remove it' },
    { command: 'rm -r', what: 'remove a folder and everything in it' },
    { command: 'mv OLD NEW', what: 'move, rename, or both at once' },
  ],
  debrief: {
    lines: [
      '“Checks were not run.” Read that line again, operator. WARDEN’s own relay wrote it down: the fourteen relays never failed. It was told to say they had.',
      'The Cascade wasn’t an accident. It was an order. And it was filed under lunch.',
    ],
    consequence: 'The storage server’s disks spun up. Racks are waking up all around the crossing, one after another.',
  },
  worldReaction: 'disks-online',
  teach: {
    notice: {
      title: 'Know what you’re about to delete',
      body: 'On a real machine, deleting is the one thing you can’t take back. Read first. Look first.',
      examples: [['ls /srv/inbox', 'what is in there']],
    },
    partials: {
      title: 'rm, with a net',
      body: 'A pattern like *.tmp means every name ending in .tmp. The shell replaces it with the list of files, and rm removes that list. So ask ls to show you the list first. Mind the space: rm * .tmp would remove everything.',
      examples: [['ls /srv/inbox/*.tmp', 'exactly what the pattern matches'], ['ls /srv/inbox/*.log', 'exactly what must stay']],
    },
    cache: {
      title: 'Folders need -r',
      body: 'rm on a folder says “Is a directory” and stops. rm -r goes in and removes everything, folder by folder. Powerful, and quiet: it prints nothing.',
      examples: [['ls -R /srv/inbox/cache', 'everything inside it'], ['rm -rv FOLDER', '-v: say what is being removed']],
    },
    'stolen-log': {
      title: 'mv moves and renames',
      body: 'Renaming is just moving to a new name. If the new path is an existing folder, the file goes inside it and keeps its name.',
      examples: [['cat /srv/inbox/lunch-menu.txt', 'does this look like lunch?'], ['mv draft.txt final.txt', 'rename, in the same folder'], ['mv final.txt /srv/archive', 'move, keep the name']],
    },
  },
};
