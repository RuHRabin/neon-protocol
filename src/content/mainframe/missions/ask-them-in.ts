/**
 * Mainframe · Mission 4 — "Ask Them In".
 * Goal in the world: finish the script Kestrel couldn't: a door that turns nobody away.
 * Linux skills: reading a script (read, if, while), running it, changing one line of it, chmod +x.
 */
import type { MissionContext, MissionDef } from '../../../game/missions/types';
import { ensureFiles, peek } from '../../../game/missions/files';
import { DOOR_FILES, DOOR_SH, WREN_HOME, WREN_SH } from '../machines';
import { allAskedIn, asksIn, at, before, keepText, putBack, readOn } from './story-files';

export const WREN = `${WREN_HOME}/wren.sh`;
export const GUESTS = `${WREN_HOME}/guests.txt`;
export const DOOR = `${WREN_HOME}/door.sh`;
const WREN_FILE = { path: WREN, type: 'file', content: WREN_SH, owner: 'kestrel', mode: 0o755, ageMinutes: before('2083-02-11T04:10:00Z') } as const;
const RESIDENTS = { path: `${WREN_HOME}/residents.txt`, type: 'file', content: 'me\nthe cat\n', owner: 'kestrel' } as const;

const newFile = (c: MissionContext, path: string): string | null => {
  const m = at(c, 'nx-07');
  const text = peek(m, path);
  return text !== null && text.trim() && m.vfs.stat(path).mtime >= c.startedAt ? text : null;
};

export const ASK_THEM_IN: MissionDef = {
  id: 'mainframe-04-ask-them-in',
  act: 'Mainframe · 4',
  title: 'Ask Them In',
  machine: 'nx-07',
  briefing: {
    from: 'Kestrel',
    live: true,
    lines: [
      'You found it. It smells of pencils, doesn’t it? That was my room. It wasn’t on the plan, so nobody could tell me to tidy it.',
      'On that machine is WREN. All of it. It’s a script: a file of commands, one under the other, that the shell reads from top to bottom. I wrote it in one night, it has thirteen lines, and it asks one question.',
      'Next to it is door.sh. That was for this building. Same idea, bigger door. And in the middle there’s a line I typed because Legal stood behind me: whoever isn’t on the list gets “denied”. That one line is all WARDEN ever grew out of.',
      'I’ve opened that file a hundred times and closed it again. I can’t explain it. Would you? Put in something you’d want to hear yourself, if you were the one standing outside.',
    ],
  },
  prepare: (c) => {
    const m = at(c, 'nx-07');
    keepText(m, [WREN_FILE]);
    ensureFiles(m, [...DOOR_FILES, RESIDENTS]);
  },
  repair: (c, current) => {
    const m = at(c, 'nx-07');
    const made = ensureFiles(m, [...DOOR_FILES, RESIDENTS, ...(current <= 1 ? [WREN_FILE] : [])]);
    if (!(peek(m, `${WREN_HOME}/waiting.txt`) ?? '').trim()) made.push(...keepText(m, DOOR_FILES.filter((f) => f.path.endsWith('waiting.txt'))));
    // somebody emptied it by accident: the player's own changes are never touched
    if (!(peek(m, DOOR) ?? '').trim()) {
      m.vfs.writeFile(DOOR, DOOR_SH);
      made.push(DOOR);
    }
    if (current <= 1 && !(peek(m, WREN) ?? '').trim()) made.push(...keepText(m, [WREN_FILE]));
    return putBack([...new Set(made)]);
  },
  objectives: [
    {
      id: 'read',
      text: 'Read the first WREN: wren/wren.sh',
      check: readOn('nx-07', WREN),
      hints: ['A script is a text file. Always read it before you run it.', '`cd wren`, and then `cat wren.sh`.', `Type:  cat ${WREN}`],
    },
    {
      id: 'knock',
      text: 'Run it, and tell it who you are',
      check: (c) => newFile(c, GUESTS) !== null,
      hints: [
        'The file may already be run: `ls -l wren` shows an x. To run a script in the folder you’re in, put ./ in front of its name.',
        '`cd wren` and `./wren.sh`. It asks a question and waits. Type a name and press Enter.',
        `Type:  ${WREN}  and then any name, and Enter.`,
      ],
    },
    {
      id: 'change',
      text: 'In wren/door.sh, whoever isn’t on the list hears “denied”. Change that line, so that everybody is asked in',
      check: (c) => asksIn(peek(at(c, 'nx-07'), DOOR)),
      hints: [
        '`cat wren/door.sh` first. Between “else” and “fi” stands what a stranger gets to hear. $name is the name from the list.',
        '`nano wren/door.sh`. Go to the line with “denied” and change what’s between the quotes. Leave answer= and both quotes as they are. Ctrl+O and Enter saves, Ctrl+X leaves.',
        `Type:  nano ${DOOR}  In there: arrow down to the line with “denied”, Ctrl+K takes it out. Type  answer="come in, $name. it is raining."  and Enter. Then Ctrl+O, Enter, Ctrl+X.`,
      ],
    },
    {
      id: 'run',
      text: 'Make door.sh a program that can be run, and let it answer everybody in waiting.txt',
      check: (c) => {
        const m = at(c, 'nx-07');
        const answers = newFile(c, `${WREN_HOME}/answers.txt`);
        return answers !== null && allAskedIn(answers, peek(m, `${WREN_HOME}/waiting.txt`) ?? '') && (m.vfs.stat(DOOR).mode & 0o100) !== 0;
      },
      hints: [
        '`ls -l wren`: door.sh has no x yet. You know how to give a file a permission. This one is called x, for execute.',
        'In the folder wren: `chmod +x door.sh`, then `./door.sh`. It looks for waiting.txt in the folder you’re standing in, so `cd wren` comes first.',
        `Type:  cd ${WREN_HOME}; chmod +x door.sh; ./door.sh`,
      ],
    },
  ],
  worldReaction: 'first-machine',
  xp: { base: 400, bonus: 80 },
  learned: [
    { command: './script.sh', what: 'run a script in this folder' },
    { command: 'read NAME', what: 'in a script: wait for a line and keep it in $NAME' },
    { command: 'if … then … else … fi', what: 'in a script: one way or the other' },
    { command: 'while read -r name; do … done < FILE', what: 'in a script: the same for every line of a file' },
    { command: 'chmod +x FILE', what: 'make a script something that can be run' },
  ],
  debrief: {
    lines: [
      'I watched you do it. I had my hand over my eyes, but I watched. It took you what, a minute?',
      'You know what I was afraid of? That I’d change it, and it would work, and then I’d have to ask myself why I hadn’t done it six years ago.',
      'In the lobby there’s a glass case with my kitchen computer in it. “Please do not wake.” Have a look at it on your way out. I think somebody has woken it.',
      'Now there’s a door that turns nobody away, and it’s lying in a storage room. It should be up there. Come back to this machine when you’re ready. I have to tell you about a wire.',
    ],
    consequence: 'In the lobby, under glass, the first computer WREN ever ran on has switched itself on, and says hello.',
  },
  teach: {
    read: {
      title: 'Scripts',
      body: 'Everything you’ve typed so far could have stood in a file. A script is exactly that: commands, one under the other. The first line says who reads it (bash), and lines with # are notes for people.',
      examples: [['cat wren/wren.sh', 'all of WREN'], ['cat README', 'her note to herself']],
    },
    knock: {
      title: 'A question',
      body: 'read stops the script until somebody types a line, and keeps it under a name. $name puts it in again. grep -q looks it up in a file and only says yes or no, and if goes one way or the other.',
      examples: [['cd wren', 'into its folder'], ['./wren.sh', 'run it from there'], ['cat guests.txt', 'who has knocked']],
    },
    change: {
      title: 'One line',
      body: 'door.sh does the same as WREN, for every name in a file: while read … done < waiting.txt. What a stranger hears is decided in one place. I can’t tell you what to put there. Anything but no.',
      examples: [['cat wren/door.sh', 'read it first'], ['nano wren/door.sh', 'then change it'], ['bash wren/door.sh', 'bash reads any script, even without the x']],
    },
    run: {
      title: 'The x',
      body: 'A text file isn’t a program until its owner says so. That’s the third letter in rwx, the one you haven’t needed yet.',
      examples: [['ls -l', 'who has an x?'], ['chmod +x door.sh', 'give it one'], ['./door.sh', 'run it here'], ['cat answers.txt', 'what it told them']],
    },
  },
};
