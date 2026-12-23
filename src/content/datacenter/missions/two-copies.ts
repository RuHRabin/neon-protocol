/**
 * Data Center · Mission 3 — "Two Copies".
 * Goal in the world: write the evidence to tape and carry it out of the machine by hand.
 * Linux skills: `cp`, `cp -r`, writing a label with `>`.
 */
import type { ImageEntry } from '../../../sim/image';
import type { MissionContext, MissionDef } from '../../../game/missions/types';
import { all, fileContains, wasReadSinceStart, worldFlag } from '../../../game/missions/checks';
import { ensureFiles, names, peek } from '../../../game/missions/files';
import { before, MIRA, MIRA_FILES, MIRA_LOG, OREN, OREN_FILES, OREN_TEXT } from './story-files';

const TAPE = '/srv/tape';
const OUT = `${TAPE}/out`;
const README = `TAPE DRIVE, ARCHIVE ROOM

  1. Copy what you want on the tape into the folder  out
     Folders keep their shape. COPY, don't move: a tape can fail.
  2. Write one line in the file  out/LABEL  saying what it is:
     for this one, relay 14. The drive starts when the label is right.
  3. Go to the archive room and take the cartridge out of the drive.
`;
export const TAPE_FILES: ImageEntry[] = [
  { path: `${TAPE}/README`, type: 'file', content: README, ageMinutes: before('2088-02-01T09:00:00Z') },
  { path: OUT, type: 'dir', owner: 'tech', ageMinutes: before('2089-09-01T09:00:00Z') },
];
const EVIDENCE = [...MIRA_FILES, MIRA_LOG];
const base = (p: string) => p.split('/').pop()!;

/** Mira's folder is whole in `dir`. */
const wholeIn = (dir: string) => (c: MissionContext) => EVIDENCE.every((e) => peek(c.machine, `${dir}/${base(e.path)}`) === e.content);

export const TWO_COPIES: MissionDef = {
  id: 'datacenter-03-two-copies',
  act: 'Data Center · 3',
  title: 'Two Copies',
  machine: 's9-store-03',
  briefing: {
    from: 'Kestrel',
    live: true,
    lines: [
      'I could pull Mira’s folder over the relay. WARDEN would see it go, and then WARDEN would see you. So we do it the old way: on tape, in your pocket.',
      'The drive in the archive room still has power. The server writes whatever you put in /srv/tape/out.',
      'Copy it, don’t move it. If the tape snaps I want the original still sitting there. One copy is no copy. cp -r takes a whole folder.',
      'Then walk over and take it out with your own hands. No machine gets to say no to that.',
    ],
  },
  files: [...TAPE_FILES, ...EVIDENCE, ...OREN_FILES],
  repair: (c, current) => {
    // only what exists nowhere useful: a moved original can be copied back by the player
    const out = wholeIn(`${OUT}/relay-14`)(c);
    const need = [...TAPE_FILES, ...(current <= 1 && !out ? EVIDENCE.filter((e) => peek(c.machine, `${OUT}/relay-14/${base(e.path)}`) === null && peek(c.machine, `${OUT}/${base(e.path)}`) === null) : []), ...(current <= 2 && !orenOnTape(c) ? OREN_FILES : [])];
    const made = ensureFiles(c.machine, need);
    return made.length ? `Careful: that was the last copy but mine. ${made.map(base).join(', ')} is back.` : null;
  },
  objectives: [
    {
      id: 'tape-readme',
      text: 'Find out how the tape drive works (/srv/tape)',
      check: wasReadSinceStart(`${TAPE}/README`),
      hints: ['Kestrel named the place. Start with its instructions.', '`ls /srv/tape`, then `cat` the README.', `Type:  cat ${TAPE}/README`],
    },
    {
      id: 'copy-mira',
      text: 'Copy Mira’s whole folder to the tape’s out folder, and keep the original',
      check: all(wholeIn(`${OUT}/relay-14`), wholeIn(MIRA)),
      hints: [
        'A whole folder, with its name. And it must still be where it was afterwards.',
        '`cp -r FOLDER PLACE` copies a folder and everything in it into PLACE. You know both paths: Mira’s folder, and the tape’s out folder.',
        `Type:  cp -r ${MIRA} ${OUT}`,
      ],
    },
    {
      id: 'copy-oren',
      text: 'Copy Oren’s message next to it',
      check: (c) => orenOnTape(c),
      hints: ['A single file this time. If you forgot where it was, you know how to look.', '`cp FILE FOLDER` copies one file into a folder. No -r needed.', `Type:  cp ${OREN} ${OUT}`],
    },
    {
      id: 'label',
      text: 'Label the tape “relay 14”',
      check: fileContains(`${OUT}/LABEL`, /relay[ -]?14/i),
      sets: 'tape-ready',
      hints: ['The README says where the label goes. One line is enough.', '`echo TEXT > FILE` writes a line into a file.', `Type:  echo relay 14 > ${OUT}/LABEL`],
    },
    {
      id: 'take-tape',
      text: 'Take the cartridge out of the drive in the tape archive',
      check: worldFlag('tape-taken'),
      hints: ['The rest is done on foot.', 'Leave the terminal (Esc). The tape archive is through the wide arch on the west side of the hall, towards the vault.', 'Press E on the tape drive, on the desk to the left of the arch as you go in.'],
    },
  ],
  xp: { base: 250, bonus: 75 },
  learned: [
    { command: 'cp FILE PLACE', what: 'copy a file. The original stays' },
    { command: 'cp -r', what: 'copy a folder with everything in it' },
    { command: 'cp OLD NEW', what: 'copy under another name: the simplest backup there is' },
  ],
  debrief: {
    lines: [
      'You have it? In your hand? Good. Don’t put it down.',
      'That’s Mira’s proof and Oren’s word, and there are two of each now. Whatever WARDEN does to that building tonight, it can’t undo that.',
    ],
    consequence: 'The cartridge is in your pocket. The tape drive went quiet, its work done for the first time in years.',
  },
  worldReaction: 'evidence-out',
  teach: {
    'tape-readme': { title: 'Same habit, new machine', body: 'A folder that does something usually says how. README first.', examples: [['ls /srv/tape', 'what is there']] },
    'copy-mira': {
      title: 'Copying folders',
      body: 'cp copies files. For a folder it wants -r, like rm does. If the destination is an existing folder, the copy goes inside it under the same name: that’s what you want here.',
      examples: [['cp notes.txt notes.bak', 'a file, under another name'], ['cp -r photos /srv/tape/out', 'a folder, into another'], ['ls -R /srv/tape/out', 'check the result']],
    },
    'copy-oren': { title: 'One file', body: 'No -r for a single file. Tab finishes long paths for you: type a few letters of each part and press Tab.', examples: [['find /srv -name "oren*"', 'where was it again?']] },
    label: { title: 'Starting a machine with a file', body: 'You’ve done this before: some programs wait for a file to appear. > writes what a command prints into one.', examples: [['echo some words > note.txt', 'write a line'], ['cat note.txt', 'check it']] },
    'take-tape': { title: 'By hand', body: 'The tape is written. Go and get it.', examples: [] },
  },
};

function orenOnTape(c: MissionContext): boolean {
  return names(c.machine, OUT).some((n) => peek(c.machine, `${OUT}/${n}`) === OREN_TEXT) || peek(c.machine, `${OUT}/relay-14/${base(OREN)}`) === OREN_TEXT;
}
