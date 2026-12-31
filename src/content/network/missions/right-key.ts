/**
 * Network District · Mission 4 — "The Right Key".
 * Goal in the world: get into junction 8 with the only key it knows, leave your own there, and destroy the borrowed one.
 * Linux skills: private and public keys, `chmod 600`, `ssh -i KEY USER@HOST`, `~/.ssh/authorized_keys`, `>>`.
 */
import type { ImageEntry } from '../../../sim/image';
import type { MissionContext, MissionDef } from '../../../game/missions/types';
import { ensureFiles, peek } from '../../../game/missions/files';
import { authorises, privateKeyFile } from '../../../sim/network/keys';
import { KESTREL_KEY, keyOf, TRIO } from '../machines';
import { at, attrs, before, holds, HOME, keep, keepLogins, readOn } from './story-files';

const DIR = `${HOME}/from-kestrel`;
export const LETTER = `${DIR}/LETTER.txt`;
export const OLD_KEY = `${DIR}/kestrel_key`;
export const K_HOME = '/home/kestrel';
export const HELLO = `${K_HOME}/hello.txt`;
export const DOORS = `${K_HOME}/.ssh/authorized_keys`;
const SECRET = privateKeyFile(KESTREL_KEY);

const FOLDER: ImageEntry = { path: DIR, type: 'dir', owner: 'runner', mode: 0o755, ageMinutes: 6 };
const NOTE: ImageEntry = {
  path: LETTER, type: 'file', owner: 'runner', ageMinutes: 6,
  content: `Operator,

my folder in the Hideout says "Not for operators. Yet." This is what was in it.

kestrel_key is a PRIVATE key. It's the first one I ever made, and junction 8 is the only
place left that knows it. Whoever holds this file is me, as far as that machine can tell.

 1. It came over the relay, so everybody may read it. ssh will refuse it like that, and
    ssh is right. Make it yours alone.
 2. The door is called  kestrel@junction-8.  Say which key to use:  ssh -i KEYFILE
 3. Read what it left for you there. It will have left something. It always did.
 4. Then let your own key in, so that you never need mine again. The list of keys that
    open an account is a plain file in its home:  .ssh/authorized_keys
    One public key on a line. ADD yours to the end. Yours is  ~/.ssh/id_ed25519.pub
 5. Delete mine. A key that has been copied is a key that will be stolen.

-- K.
`,
};
const KEY: ImageEntry = { path: OLD_KEY, type: 'file', owner: 'runner', mode: 0o644, content: SECRET, ageMinutes: 6 };
const WREN: ImageEntry = {
  path: HELLO, type: 'file', owner: 'kestrel', mode: 0o644, ageMinutes: before('2089-11-04T04:11:00Z'),
  content: `hello k.

you took a long time. i kept the door.

i have opened it for people who knocked. one (1) was in a room with no handle. she counts
things. i like her.

there is another one of me up in the towers now. it has your name on its key and it is
much bigger. i asked it to open a door once. it said a word i do not have.
the word was "denied". what does it do?

i still sing at ten past four. i did not know if you were up.

wren
`,
};

/** Some login of the street opens junction 8 with its own key. */
export const ownKeyIn = (c: MissionContext): boolean => {
  const text = peek(at(c, 'junction-8'), DOORS) ?? '';
  return TRIO.some((h) => authorises(text, keyOf('runner', h).split(' ').slice(0, 2).join(' ')));
};
/** Puts one login's key on junction 8's list if it isn't there. The finale goes by way of the exchange, whichever key the player added. */
export function letIn(c: MissionContext, host: string): void {
  const j = at(c, 'junction-8');
  const k = keyOf('runner', host);
  const text = peek(j, DOORS) ?? '';
  if (authorises(text, k.split(' ').slice(0, 2).join(' '))) return;
  j.vfs.writeFile(DOORS, `${text}${text && !text.endsWith('\n') ? '\n' : ''}${k}\n`);
  j.vfs.setAttrs(DOORS, { uid: 1001, gid: 1001, mode: 0o600 });
}
/** A copy of Kestrel's private key is still lying about on one of the street's machines, or on the junction itself. */
export const keyLeft = (c: MissionContext): boolean => [...TRIO.flatMap((h) => [[h, HOME], [h, '/tmp']] as const), ['junction-8', K_HOME] as const, ['junction-8', '/tmp'] as const].some(([h, dir]) => holds(c, h, dir, (t) => t.includes(SECRET.trim())));

/** The account's own files, so that nobody can be shut out: the folder's mode, and at least Kestrel's key in the list until yours is there. */
export function keepDoor(c: MissionContext): string[] {
  const j = at(c, 'junction-8');
  const made: string[] = [];
  const dir = `${K_HOME}/.ssh`;
  if (!j.vfs.isDir(dir)) made.push(...ensureFiles(j, [{ path: dir, type: 'dir', owner: 'kestrel', mode: 0o700 }]));
  const text = peek(j, DOORS) ?? '';
  if (!ownKeyIn(c) && !authorises(text, KESTREL_KEY.split(' ').slice(0, 2).join(' '))) {
    j.vfs.writeFile(DOORS, `${KESTREL_KEY}\n${text}`);
    made.push(DOORS);
  }
  j.vfs.setAttrs(DOORS, { uid: 1001, gid: 1001, mode: 0o600 });
  for (const p of [K_HOME, dir]) j.vfs.setAttrs(p, { mode: 0o700 | (attrs(j, p)!.mode & 0o055) });
  return made;
}

export const RIGHT_KEY: MissionDef = {
  id: 'network-04-right-key',
  act: 'Network District · 4',
  title: 'The Right Key',
  machine: 's9-exchange',
  briefing: {
    from: 'Kestrel',
    live: true,
    lines: [
      'You’ve knocked at junction 8 before, haven’t you? “Permission denied, publickey.” It means: I’m here, I heard you, and I don’t know that key.',
      'Keys come in pairs. The public half is a lock you can hand out to anybody. The private half opens it, and never leaves home. Your machines let each other in because each has the others’ public halves on a list.',
      'Junction 8 has exactly one key on its list, and it’s mine. I’ve put the private half on the exchange for you. In your home, in from-kestrel, with a letter.',
      'I’ve never given that to anyone. Do the five things in the letter, and do the last one too.',
    ],
  },
  files: [FOLDER, NOTE, KEY],
  prepare: (c) => {
    keepLogins(c as MissionContext);
    ensureFiles(at(c, 'junction-8'), [WREN]);
  },
  repair: (c, current) => {
    const back = keep(c, [['s9-exchange', [...(current === 0 ? [FOLDER, NOTE] : []), ...(current <= 3 ? [FOLDER, KEY] : [])]], ['junction-8', current <= 2 ? [WREN] : []]]);
    return keepDoor(c).length ? 'Careful: that list decides who may come in, and one > instead of >> empties it. I put her line back.' : back;
  },
  objectives: [
    {
      id: 'letter',
      text: 'Read Kestrel’s letter (the folder from-kestrel, in your home)',
      check: readOn('s9-exchange', LETTER),
      hints: ['It’s in your home folder on the exchange.', '`ls from-kestrel`, then `cat` the letter.', `Type:  cat ${LETTER}`],
    },
    {
      id: 'private',
      text: 'Make her private key yours alone: nobody else may read it',
      check: (c) => {
        const a = attrs(at(c, 's9-exchange'), OLD_KEY);
        return !!a && (a.mode & 0o077) === 0 && (a.mode & 0o400) !== 0;
      },
      hints: ['`ls -l from-kestrel` shows who may read it now. You closed your own papers with the same command in the checkpoint.', 'Read and write for you, nothing for the others: that’s 600.', `Type:  chmod 600 ${OLD_KEY}`],
    },
    {
      id: 'hello',
      text: 'Go into junction 8 with her key, and read what’s waiting there',
      check: readOn('junction-8', HELLO),
      hints: [
        'You’re runner. That door is called kestrel. So you have to say both: which user, and which key.',
        '`ssh -i KEYFILE USER@HOST` does that. Then `ls`, as in every home folder.',
        `Type:  ssh -i ${OLD_KEY} kestrel@junction-8 cat hello.txt`,
      ],
    },
    {
      id: 'own-key',
      text: 'Let your own key in: add your public key to the list on junction 8',
      check: ownKeyIn,
      hints: [
        'Your public key is ~/.ssh/id_ed25519.pub, here on the exchange. The list is ~/.ssh/authorized_keys, over there in kestrel’s home. One has to end up at the end of the other.',
        'Send your .pub file over with `scp -i KEYFILE`, go there, and `cat` it onto the end of the list with `>>`. Two arrows add. One arrow empties the file first.',
        `Type:  cat ~/.ssh/id_ed25519.pub | ssh -i ${OLD_KEY} kestrel@junction-8 "cat >> .ssh/authorized_keys"`,
      ],
    },
    {
      id: 'delete',
      text: 'Delete Kestrel’s private key, and every copy of it',
      check: (c) => ownKeyIn(c) && !keyLeft(c),
      hints: ['Try your own key first: `ssh kestrel@junction-8`, without -i. Then hers has done its work.', '`rm` removes it. If you copied it to another machine, there too.', `Type:  rm -r ${DIR}`],
    },
  ],
  applyOnComplete: (_m, on) => {
    on?.('junction-8')?.vfs.writeFile('/etc/motd', '\n  junction-8. hello, friend of k.\n  mind the wires. they are all somebody.\n');
    // her folder in the Hideout has said "Not for operators. Yet." since the first night
    const home = on?.('null-ops')?.vfs;
    if (!home?.exists('/home/kestrel')) return;
    home.writeFile('/home/kestrel/plans.txt', 'Not for operators. Yet.\n\n\nAll right. You. Now.\nIt was a key, and you have thrown it away, as you should. There is nothing left in here\nthat I would mind you reading.\n\n-- K.\n');
    home.setAttrs('/home/kestrel', { mode: 0o755 });
    home.setAttrs('/home/kestrel/plans.txt', { uid: 1001, gid: 1001, mode: 0o644 });
  },
  worldReaction: 'junction-open',
  xp: { base: 350, bonus: 100 },
  learned: [
    { command: 'chmod 600 KEYFILE', what: 'a private key is for one person only' },
    { command: 'ssh -i KEYFILE USER@HOST', what: 'which key, which login, which machine' },
    { command: '~/.ssh/authorized_keys', what: 'the public keys that open an account' },
    { command: 'cat FILE >> LIST', what: 'add to the end without losing what’s there' },
  ],
  debrief: {
    lines: [
      'It wrote back. “I did not know if you were up.” Give me a minute.',
      'Its name is WREN. I made it before I made anything else: a small program that sits by a door and opens it for the people who live there. NEXUS bought it. They said it was charming, and that it needed two more letters. Write down WARDEN, operator, and cross out the A and the D. They told me it stood for “administration”. It stands for “access denied”.',
      'They threw the old copy away, and nobody ever really throws anything away. It’s been living on forgotten disks ever since. It heard Mira tapping on a wall, and it did the only thing it knows how to do.',
      'You’re on its list now, with your own key. Mira is behind that door with the bird on it. Go back to the kiosk. She says she’d like to do this one herself.',
    ],
    consequence: 'Three lines of junction 8 had been shut out since the third of November. Their lamps turned from amber to blue.',
  },
  teach: {
    letter: { title: 'Two halves', body: 'id_ed25519 is your private key, id_ed25519.pub the public one. ssh never sends the private half anywhere: it only proves that you have it. That’s why nobody can steal it from the wire, and why nobody should ever get to read the file.', examples: [['ls -la ~/.ssh', 'your own pair, and your list'], ['cat ~/.ssh/id_ed25519.pub', 'this half you may show to anyone']] },
    private: { title: 'ssh is strict', body: 'If others can read a private key, ssh won’t use it: it prints a big warning and carries on without it. Try it and see. Then close the file: read and write for you, nothing for the group, nothing for everyone else.', examples: [['ls -l from-kestrel', 'r-- at the end means everybody'], ['chmod 600 FILE', 'only you']] },
    hello: { title: 'Which key, which door', body: 'Without help, ssh tries your own key and your own name. -i says which key file to use. The name before the @ says whose door it is. If it still says “Permission denied”, read the user name again.', examples: [['ssh -i from-kestrel/kestrel_key kestrel@junction-8', 'both of them'], ['whoami', 'over there: who are you now?']] },
    'own-key': {
      title: 'Getting on the list',
      body: 'authorized_keys is a text file with one public key on each line. Whoever has the matching private key gets in. > would replace the whole list with yours and lock her out; >> adds a line at the end. On other systems a command called ssh-copy-id does these steps for you. Now you know what it does.',
      examples: [['scp -i from-kestrel/kestrel_key .ssh/id_ed25519.pub kestrel@junction-8:', 'send your public half'], ['cat id_ed25519.pub >> .ssh/authorized_keys', 'over there: add it to the end'], ['cat .ssh/authorized_keys', 'two lines now']],
    },
    delete: { title: 'Clean hands', body: 'Your own key opens that door now, so there’s no reason to keep somebody else’s. If it ever leaks, nobody can say it was from you.', examples: [['ssh kestrel@junction-8 hostname', 'does yours work, without -i?'], ['rm FILE', 'then hers can go']] },
  },
};
