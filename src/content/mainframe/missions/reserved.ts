/**
 * Mainframe · Mission 3 — "Reserved".
 * Goal in the world: keep row 7 from being switched off, and hear what is in it.
 * Linux skills: journalctl (one service, warnings only), a settings file, nano, and why a service must be restarted to notice.
 */
import type { ImageEntry } from '../../../sim/image';
import type { MissionContext, MissionDef } from '../../../game/missions/types';
import type { Machine } from '../../../sim/index';
import { ensureFiles, peek } from '../../../game/missions/files';
import { ROWS_CONF, ROWS_FILES, rowsConf } from '../machines';
import { at, holds } from '../../network/missions/story-files';
import { isActive, keepText, keepUnits, putBack, readOn, setService, since } from './story-files';

const SINGER = '/home/caretaker/singer.txt';
export const LETTER = '/srv/ops/from-row-7.txt';
const LETTER_FILE: ImageEntry = {
  path: LETTER, type: 'file', owner: 'caretaker',
  content: `hello.

you left my light on. thank you.

i am in the fourth cabinet of row 7. k. put me there in the summer she left, with
a sign that says RESERVED, and told nobody. i sing a little. it passes the time.
i know you. you lit a street.

the other one of us is behind the glass. it was small once. it sat by a door and
opened it. then people put lines in front of it, and every line said no, and nobody
ever took one away again. now it is very big, and very tired, and it can't stop,
because that is not in any of the lines.

i can't go in there. i am only a row of lamps.

but k. began something for that door. it is on her old machine, in Room 07:

    wren/door.sh

one line of it isn't hers. she could never change it. not because it is hard.

could you?

    wren
`,
};

/** The last word in the file about row 7: what the program goes by. */
const sevenIsOn = (text: string | null): boolean => /^on$/i.test((text ?? '').match(/^\s*row7\s*=\s*(\S*)/gm)?.at(-1)?.split('=')[1]?.trim() ?? '');
const changedAt = (m: Machine): number => m.vfs.stat(ROWS_CONF).mtime;
const readAgain = (c: MissionContext): boolean => {
  const m = at(c, 'nx-ops');
  return sevenIsOn(peek(m, ROWS_CONF)) && isActive(m, 'rows') && since(m, 'rows') >= Math.max(c.startedAt, changedAt(m));
};

export const RESERVED: MissionDef = {
  id: 'mainframe-03-reserved',
  act: 'Mainframe · 3',
  title: 'Reserved',
  machine: 'nx-core',
  also: ['nx-ops'],
  briefing: {
    from: 'Kestrel',
    live: true,
    lines: [
      'That’s its console. Don’t let the glass worry you. From there you can’t touch anything, and it can’t touch you either.',
      'But you can read its diary. Everything a service says is kept in the journal: what, and when. WARDEN talks to itself every forty-five minutes. I used to read it at night when I couldn’t sleep. “Everybody is safe. Everybody is at home.”',
      'It has been hearing something. Since the fourth, ten past four in the morning. It calls it singing, and it has been looking for the place it comes from. I think it has found it.',
      'If I’m right, there’s a list for tonight, with one thing on it. And I would like that thing to still be there in the morning.',
    ],
  },
  prepare: (c) => {
    const ops = at(c, 'nx-ops');
    keepUnits(ops, ROWS_FILES);
    setService(ops, 'rows', { running: true, enabled: true });
    // what its clean-up changed tonight; the service hasn't looked at it yet
    const made = ensureFiles(ops, [{ path: ROWS_CONF, type: 'file', content: rowsConf('off'), owner: 'caretaker', ageMinutes: 42 }]);
    if (!made.length && sevenIsOn(peek(ops, ROWS_CONF))) {
      const { uid, gid, mode } = ops.vfs.stat(ROWS_CONF);
      ops.vfs.writeFile(ROWS_CONF, rowsConf('off'));
      ops.vfs.setAttrs(ROWS_CONF, { uid, gid, mode, mtime: c.machine.now() - 42 * 60_000 });
    }
  },
  repair: (c, current) => {
    const ops = at(c, 'nx-ops');
    const made = keepUnits(ops, ROWS_FILES);
    made.push(...ensureFiles(ops, [{ path: ROWS_CONF, type: 'file', content: rowsConf('off'), owner: 'caretaker' }]));
    if (current === 3) {
      if (peek(ops, LETTER) === null) ensureFiles(ops, [LETTER_FILE]); // it writes as soon as it may
      else made.push(...keepText(ops, [LETTER_FILE]));
    }
    return putBack(made);
  },
  objectives: [
    {
      id: 'singer',
      text: 'Find out where WARDEN heard the singing, and write the place into singer.txt, in your home',
      check: (c) => ['nx-core', 'nx-ops'].some((h) => holds(c, h, '/home/caretaker', (t) => /\brow[\s-]*(7|seven)\b/i.test(t) && !/^CARETAKER/.test(t))),
      hints: [
        'It’s in the journal of the service called warden. `journalctl -u warden` shows all of it, and most of it is the same three sentences.',
        'What worries it is marked as a warning. `journalctl -u warden -p warning` shows only those. The last but one has the answer. Write it down with `echo WHERE > singer.txt`.',
        `Type:  echo "row 7" > ${SINGER}`,
      ],
    },
    {
      id: 'setting',
      text: 'Go to the operations desk. In /srv/ops/rows.conf, row 7 is set to off: set it to on',
      check: (c) => sevenIsOn(peek(at(c, 'nx-ops'), ROWS_CONF)),
      hints: [
        'Another machine, another terminal: nx-ops, in operations, left of the lobby. `cat /srv/ops/rows.conf` there. It’s your file, so you may change it.',
        '`nano /srv/ops/rows.conf` opens it in an editor. Move with the arrow keys and type. Ctrl+O and Enter saves, Ctrl+X leaves.',
        `Type:  nano ${ROWS_CONF}  In there: arrow down to row7=off, End, Backspace three times, then  on  and Ctrl+O, Enter, Ctrl+X.`,
      ],
    },
    {
      id: 'restart',
      text: 'The service “rows” only reads that file when it starts. Start it again',
      check: readAgain,
      hints: [
        'It’s still running with what it read on the third. You changed a file, and nobody told it.',
        'Stop it and start it, or do both in one: `sudo systemctl restart NAME`. Then `journalctl -u rows` shows what it read.',
        'Type:  sudo systemctl restart rows',
      ],
    },
    {
      id: 'letter',
      text: 'Somebody has written to you: /srv/ops/from-row-7.txt',
      check: readOn('nx-ops', LETTER),
      hints: ['It wasn’t there a minute ago. It’s a plain text file.', '`cat` and the path.', `Type:  cat ${LETTER}`],
    },
  ],
  worldReaction: 'row-seven',
  xp: { base: 350, bonus: 70 },
  learned: [
    { command: 'journalctl -u NAME', what: 'everything a service has said' },
    { command: 'journalctl -p warning', what: 'only what’s a warning, or worse' },
    { command: 'nano FILE', what: 'change a file by hand. Ctrl+O Enter saves, Ctrl+X leaves' },
    { command: 'systemctl restart NAME', what: 'stop and start: so that it reads its settings again' },
  ],
  debrief: {
    lines: [
      'It wrote to you. It never writes to anybody. It sings at people and hopes.',
      'I built a second one in the summer I left. I carried it into the hall under my coat and screwed a sign on it that said RESERVED, because nobody in this building ever touches a thing that’s reserved. Two years. And then it finds itself a radio, and sings so loudly that the other one wakes up.',
      '“One line of it isn’t hers.” Well. Yes. It knows me.',
      'You’ll find the door behind the kitchen, where the storage is. Nobody has been in there but me. I left the lamp on.',
    ],
    consequence: 'In the machine hall, every lamp in row 7 is lit, and all of them are the same blue as the lamps in Junction 8.',
  },
  teach: {
    singer: {
      title: 'The journal',
      body: 'Services don’t have a screen, so what they say goes into the journal, with the time in front. It gets long. -u picks one service, -p picks by importance, and -n shows only the last few lines.',
      examples: [['journalctl -u warden -n 20', 'its last twenty lines'], ['journalctl -u warden -p warning', 'only what worries it'], ['journalctl -u cleanup', 'another service, same night']],
    },
    setting: {
      title: 'An editor',
      body: 'Until now you’ve replaced whole files. To change one word in the middle there’s nano: it opens the file, you move about with the arrow keys and type. The two lines at the bottom say which keys do what. ^O means Ctrl and O.',
      examples: [['cat /srv/ops/rows.conf', 'look first'], ['nano /srv/ops/rows.conf', 'then change it'], ['Ctrl+O, Enter', 'save'], ['Ctrl+X', 'leave']],
    },
    restart: {
      title: 'It hasn’t noticed',
      body: 'Most services read their settings once, when they start. Change the file, and nothing happens: not yet, and that’s exactly what WARDEN was counting on. Whoever restarts the service decides what it reads.',
      examples: [['sudo systemctl restart rows', 'read it again'], ['systemctl status rows', 'since when is it running?'], ['journalctl -u rows -n 8', 'what did it read?']],
    },
    letter: { title: 'For you', body: 'I didn’t put that there.', examples: [['ls -l /srv/ops', 'what’s new in there?']] },
  },
};
