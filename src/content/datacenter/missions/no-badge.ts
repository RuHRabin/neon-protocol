/**
 * Data Center · Mission 4 — "No Badge".
 * Goal in the world: prove who goes into the vault, and follow Mira's last words.
 * Linux skills: `grep` over many files, pipes (`grep | grep`), saving a result with `>`, `grep -r`.
 */
import type { ImageEntry } from '../../../sim/image';
import type { MissionContext, MissionDef } from '../../../game/missions/types';
import { all, wasReadSinceStart } from '../../../game/missions/checks';
import { peek } from '../../../game/missions/files';
import { before } from './story-files';

const DOORS = '/var/log/doors';
export const REPORT = '/home/tech/visits.txt';
export const HANDOVER = '/srv/plant/handover/10-31.txt';

/** Visits to the vault without a badge: the answer. */
export const NO_BADGE = ['2089-10-29 02:12:40', '2089-10-30 02:07:15', '2089-10-31 02:10:44', '2089-11-02 22:15:09', '2089-11-02 22:58:47'].map((t) => `${t} badge ---- relay vault`);
const PLACES = ['server hall', 'operations room', 'cooling plant', 'tape archive', 'main exit'];
const PEOPLE = ['0417 (oren)', '0388 (mira)', '0402 (tomas)', '0371 (ines)'];
const EXTRA = [
  '2089-08-14 09:30:12 badge ---- loading dock',
  '2089-09-20 11:05:51 badge ---- loading dock',
  '2089-10-12 10:44:08 badge ---- loading dock',
  '2089-10-29 14:20:33 badge 0402 (tomas) relay vault: DENIED',
  '2089-10-30 21:15:02 badge 0388 (mira) relay vault: DENIED',
  '2089-10-31 23:52:19 badge 0388 (mira) cooling plant',
];

/** One month's door log: about fifty ordinary entries with the ones that matter among them. */
function month(m: string, days: number): ImageEntry {
  const lines = [...NO_BADGE, ...EXTRA].filter((l) => l.startsWith(`2089-${m}`));
  const mira = m === '11' ? PEOPLE.filter((p) => !p.includes('mira')) : PEOPLE; // she never badged in again
  for (let i = 0; i < 44; i++) {
    const day = 1 + ((i * 7 + 3) % days);
    const who = mira[(i * 5 + day) % mira.length]!;
    lines.push(`2089-${m}-${String(day).padStart(2, '0')} ${String(6 + ((i * 3) % 14)).padStart(2, '0')}:${String((i * 17) % 60).padStart(2, '0')}:${String((i * 29) % 60).padStart(2, '0')} badge ${who} ${PLACES[(i * 3 + day) % PLACES.length]}`);
  }
  return { path: `${DOORS}/2089-${m}.log`, type: 'file', content: lines.sort().join('\n') + '\n', ageMinutes: before(m === '11' ? '2089-11-02T23:47:00Z' : `2089-${String(Number(m) + 1).padStart(2, '0')}-01T00:00:00Z`) };
}
export const DOOR_LOGS = [month('08', 28), month('09', 28), month('10', 28), month('11', 2)];

const handover = (d: string, text: string): ImageEntry => ({ path: `/srv/plant/handover/${d}.txt`, type: 'file', content: text, ageMinutes: before(`2089-${d}T23:59:00Z`) });
export const HANDOVER_FILES: ImageEntry[] = [
  ...Array.from({ length: 18 }, (_, i) => handover(`10-${String(i + 12).padStart(2, '0')}`, `loops A and B normal. ${['filters cleaned.', 'pump 2 noisy.', 'nothing to report.'][i % 3]}\nsigned: ${['tomas', 'ines', 'oren'][i % 3]}\n`)),
  handover('10-31', 'Loop C is on no drawing. It feeds the relay vault and nothing else. Shut its valve and\nthe vault cooks in minutes. I stood there with my hand on the wheel and did not dare.\nsigned: mira\n'),
];

/** Lines of the report without what grep may put in front (file name, line number). */
function reportLines(c: MissionContext): string[] {
  return (peek(c.machine, REPORT) ?? '').split('\n').map((l) => l.replace(/^(?:[^\s]*\.log:)?(?:\d+:)?/, '').trim()).filter(Boolean);
}

export const NO_BADGE_MISSION: MissionDef = {
  id: 'datacenter-04-no-badge',
  act: 'Data Center · 4',
  title: 'No Badge',
  machine: 's9-noc-01',
  briefing: {
    from: 'Kestrel',
    live: true,
    lines: [
      'You’re in the operations room. Every door in that building reported to this machine, every time it opened, for years.',
      'Mira says people went into the vault without a badge. I believe her. But believing isn’t proof. There are hundreds of lines in those logs, and we need five or six.',
      'grep reads files and keeps only the lines with your word in them. And one command’s output can be the next one’s input: that upright bar, the pipe. Ask one question, pipe the answer into the next.',
      'Then find me the last thing Mira wrote. Somebody in the cooling plant kept handover notes.',
    ],
  },
  files: [...DOOR_LOGS, ...HANDOVER_FILES],
  objectives: [
    {
      id: 'door-logs',
      text: 'Search the door logs (/var/log/doors) for the vault',
      check: all(...DOOR_LOGS.map((f) => wasReadSinceStart(f.path))),
      hints: ['One log per month. You don’t have to read them: ask all of them the same question.', '`grep WORD FILES` prints the lines that contain WORD. `/var/log/doors/*.log` means all of them.', `Type:  grep vault ${DOORS}/*.log`],
    },
    {
      id: 'report',
      text: 'Save every visit to the vault without a badge in visits.txt, in your home folder',
      check: (c) => {
        const got = reportLines(c);
        return NO_BADGE.every((l) => got.includes(l)) && got.every((l) => NO_BADGE.includes(l));
      },
      hints: [
        'Two questions: was it the vault, and was there no badge? A missing badge is written as four dashes.',
        '`grep vault FILES | grep "badge ----"` keeps lines that pass both. When the list on the screen is right (five lines), run it again with `> ~/visits.txt` at the end.',
        `Type:  grep vault ${DOORS}/*.log | grep "badge ----" > ${REPORT}`,
      ],
    },
    {
      id: 'mira-last',
      text: 'Find the handover note Mira signed, somewhere under /srv/plant',
      check: wasReadSinceStart(HANDOVER),
      hints: ['You know a word that must be in it, and the place. You don’t know the file.', '`grep -r WORD FOLDER` searches every file under a folder, however deep.', 'Type:  grep -r mira /srv/plant'],
    },
  ],
  xp: { base: 275, bonus: 75 },
  learned: [
    { command: 'grep WORD FILES', what: 'only the lines that contain a word' },
    { command: 'grep … | grep …', what: 'a pipe: one command’s output is the next one’s input' },
    { command: 'grep -r', what: 'search every file under a folder' },
    { command: '… > file', what: 'save an answer once it’s right' },
  ],
  debrief: {
    lines: [
      'Five visits. Three nights in a row before it happened, and two on the night itself. Nobody in that building opened that door. The building did.',
      'And one more thing, and I’ve checked it twice. Mira’s badge stopped on the thirty-first. But the list of visits in her folder was last changed on the second, at ten past eleven. She was still in there, operator. Forty minutes before the lights went out.',
    ],
    consequence: 'The dead screens on the video wall came back, one by one, with everything the doors had seen.',
  },
  worldReaction: 'wall-live',
  teach: {
    'door-logs': {
      title: 'grep: the lines you want',
      body: 'grep takes a word and some files, and prints every line that contains the word. With several files it puts the file’s name in front of each line.',
      examples: [['grep oren /var/log/doors/2089-11.log', 'one word, one file'], ['grep -c vault /var/log/doors/*.log', '-c: only count them'], ['grep -v oren /var/log/doors/2089-11.log', '-v: every line without the word']],
    },
    report: {
      title: 'Pipes',
      body: 'A | B runs both: what A prints goes into B instead of onto the screen. Each step makes the list shorter. Put quotes around a pattern with a space in it. When the answer looks right, press ↑ and add > FILE.',
      examples: [['grep dock /var/log/doors/*.log | grep ines', 'the dock, and Ines'], ['cat ~/visits.txt', 'check what you saved']],
    },
    'mira-last': {
      title: 'When you don’t know the file',
      body: 'find looks for names. grep -r looks inside: every file under a folder. -l prints only the names of the files that match.',
      examples: [['grep -r pump /srv/plant', 'every line about pumps'], ['grep -rl pump /srv/plant', 'just the file names']],
    },
  },
};
