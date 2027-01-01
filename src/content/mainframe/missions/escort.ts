/**
 * Mainframe · Mission 1 — "The Escort".
 * Goal in the world: shake off the program that goes wherever you go.
 * Linux skills: ps aux, top, pkill / kill, and the signal that isn't a request: kill -9.
 */
import type { ImageEntry } from '../../../sim/image';
import type { MissionContext, MissionDef } from '../../../game/missions/types';
import { putText } from '../../../game/missions/files';
import { fileContains, wasReadSinceStart } from '../../../game/missions/checks';
import { ESCORT_FILES } from '../machines';
import { at, isActive, keepText, keepUnits, putBack, setService } from './story-files';

const BUSIEST = '/home/caretaker/busiest.txt';
export const TRAIL = '/srv/front/trail.txt';
const TRAIL_FILE: ImageEntry = {
  path: TRAIL, type: 'file', ageMinutes: 2,
  content: `ESCORT REPORT: caretaker                          (copy to nx-ops)

the visitor is not explained yet. following at a polite distance.

came in by the gate. did not take an umbrella. there is only one, so: kind.
looked at the tree for a long time.
read everything. EVERYTHING. the fridge, too.
rang the bell.
sat down at the front desk. nobody has sat there since the 3rd.
the chair squeaks. i had forgotten that.

question for nx-ops: a caretaker is a login for door locks. why does it read?
answer from nx-ops: a cup is ready.
`,
};

const escort = (c: Pick<MissionContext, 'machine' | 'at'>) => at(c, 'nx-front').procs.all().find((p) => p.name === 'escort');

export const ESCORT_MISSION: MissionDef = {
  id: 'mainframe-01-escort',
  act: 'Mainframe · 1',
  title: 'The Escort',
  machine: 'nx-front',
  briefing: {
    from: 'Kestrel',
    live: true,
    lines: [
      'You’re in the lobby. I used to hate that lobby. Is the tree still alive?',
      'Listen. The building doesn’t know what you are. You’re logged in as “caretaker”, and that was never a person. So it has done what it does with things it can’t explain: it has put a program next to you. An escort. It goes where you go and writes down what you do.',
      'Every running program is a process, and every process has an owner, a number and an appetite. This one is working very hard, and it’s running under your login. So you can send it away.',
      'Ask it nicely first. If it won’t listen, there’s a way that isn’t asking.',
    ],
  },
  prepare: (c) => {
    const m = at(c, 'nx-front');
    keepUnits(m, ESCORT_FILES);
    keepText(m, [TRAIL_FILE]);
    setService(m, 'escort', { running: true, enabled: false });
  },
  repair: (c, current) => {
    if (current > 3) return null;
    return putBack(keepText(at(c, 'nx-front'), [TRAIL_FILE]));
  },
  objectives: [
    {
      id: 'busiest',
      text: 'Find the program that works the hardest, and write its name into busiest.txt, in your home',
      check: fileContains(BUSIEST, /\bescort\b/i),
      hints: [
        '`ps` shows only what belongs to this terminal. `ps aux` shows everything on the machine. The third column, %CPU, says how hard each one works.',
        '`top` sorts them for you, the busiest first. `q` leaves it. Then write the name down: `echo NAME > busiest.txt`.',
        `Type:  echo escort > ${BUSIEST}`,
      ],
    },
    {
      id: 'ask',
      text: 'Ask it to stop',
      check: (c) => {
        const p = escort(c);
        return !p || (p.refused !== null && p.refused >= c.startedAt);
      },
      hints: [
        '`kill` doesn’t have to mean what it sounds like. Without anything else it sends a polite request: “please end now”.',
        '`pkill NAME` sends it to a program by its name, `kill NUMBER` by its number. `ps aux` and `pgrep NAME` show the number.',
        'Type:  pkill escort',
      ],
    },
    {
      id: 'end',
      text: 'It’s still there. Don’t ask this time',
      check: (c) => !escort(c) && !isActive(at(c, 'nx-front'), 'escort'),
      hints: [
        'Look: `pgrep -a escort`. It got your request and went on. A program may ignore the polite signal. There’s one it can’t ignore, because it never gets to see it.',
        'Signal 9 is called KILL. The machine itself takes the program away. `kill -9 NUMBER`, or `pkill -9 NAME`.',
        'Type:  pkill -9 escort',
      ],
    },
    {
      id: 'trail',
      text: 'Read what it wrote about you (/srv/front/trail.txt)',
      check: wasReadSinceStart(TRAIL),
      hints: ['It’s a text file like any other.', '`cat` and the path. The objective has it.', `Type:  cat ${TRAIL}`],
    },
  ],
  applyOnComplete: (m) => {
    putText(m, '/srv/front/visitors.txt', '2 Nov  16:20  man about the tree\n2 Nov  17:05  cake (Ilse, operations)\n3 Nov  05:58  nobody\n3 Nov  05:59  nobody\n3 Nov  06:00  closed to visitors\n5 Nov         somebody\n');
  },
  worldReaction: 'eye-closed',
  xp: { base: 300, bonus: 60 },
  learned: [
    { command: 'ps aux', what: 'every process on the machine, and who owns it' },
    { command: 'top', what: 'the same, live, the busiest first (q leaves)' },
    { command: 'pgrep NAME', what: 'the number of a process' },
    { command: 'kill / pkill', what: 'ask a process to end: by number, by name' },
    { command: 'kill -9 / pkill -9', what: 'end it without asking. Only when asking didn’t help' },
  ],
  debrief: {
    lines: [
      '“The chair squeaks. I had forgotten that.” It’s not supposed to remember chairs.',
      'The eye over the hall’s door went dark when you ended that process. It was the same program, looking at you from two places. Now nobody in there is looking at you at all. For a while.',
      'Go on to operations, the door on the left. There’s somebody on the line who used to work there, and she’s got a bone to pick with a coffee machine.',
      'And if anybody asks: signal 9 is a bad habit. A program that gets it can’t save anything or say goodbye. Ask first. You did. Good.',
    ],
    consequence: 'The eye over the machine hall’s door is dark. Nobody follows you any more.',
  },
  teach: {
    busiest: {
      title: 'Processes',
      body: 'A program lies in a file. When somebody starts it, it becomes a process: it has a number (PID), an owner, and it uses up some of the processor’s time. ps lists them. top shows them while they work.',
      examples: [['ps', 'what runs in this terminal'], ['ps aux', 'everything; %CPU is the third column'], ['top', 'live, busiest first; q to leave']],
    },
    ask: {
      title: 'Signals',
      body: 'You can’t talk to a process, but you can send it a signal: a tap on the shoulder with a number. kill sends number 15, TERM, unless you say otherwise. It means “please finish”. Most programs tidy up and go.',
      examples: [['pgrep -a egg', 'who is that? number and name'], ['pkill egg-timer', 'tap it on the shoulder'], ['kill -l', 'every signal there is']],
    },
    end: {
      title: 'Number nine',
      body: 'TERM is a request, and a program may be deaf to it. Number 9, KILL, doesn’t go to the program at all: the machine just stops running it. Nothing gets saved and nobody says goodbye, so it’s the last thing you try, not the first.',
      examples: [['pgrep -a escort', 'still there?'], ['kill -9 1234', 'end process 1234, now']],
    },
    trail: { title: 'What it saw', body: 'Programs like this one write everything down. I’d like to know what it makes of you.', examples: [['ls -l /srv/front', 'what’s in that folder']] },
  },
};
