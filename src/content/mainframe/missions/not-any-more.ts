/**
 * Mainframe · Mission 5 — "Not Any More" (the game's finale).
 * Goal in the world: let WARDEN stop, and put WREN at the door.
 * Linux skills: everything, with no command named by the briefing: ssh, services that bring each other back, scp, enable --now.
 * On the core you are root for the first time where it counts, so whatever is broken there has to be put right (repair).
 */
import type { MissionContext, MissionDef } from '../../../game/missions/types';
import type { Machine } from '../../../sim/index';
import { ensureFiles, peek, putText } from '../../../game/missions/files';
import { worldFlag } from '../../../game/missions/checks';
import { CORE_FILES, DOOR_SH, ROOM07_FILES, WAITING, WARDENS, WREN_DIR, WREN_HOME } from '../machines';
import { allAskedIn, answerTo, asksIn, at, attrs, isActive, isEnabled, isOver, keepText, keepUnits, putBack, setService } from './story-files';

export const CORE_DOOR = `${WREN_DIR}/door.sh`;
export const CORE_ANSWERS = `${WREN_DIR}/answers.txt`;
const CORE_WAITING = `${WREN_DIR}/waiting.txt`;
const MY_DOOR = `${WREN_HOME}/door.sh`;
/** The door as it could be finished: for whoever lost their own. */
const FINISHED = DOOR_SH.replace(/answer="\$name: denied\.".*/, 'answer="come in, $name. it is raining."').replace(' not finished.', '');

const core = (c: Pick<MissionContext, 'machine' | 'at'>): Machine => at(c, 'nx-core');
const goodDoor = (m: Machine, path: string): boolean => asksIn(peek(m, path));
const canRun = (m: Machine, path: string): boolean => ((attrs(m, path)?.mode ?? 0) & 0o100) !== 0;

/** Both ends of the wire, and the login it is for. */
function keepWay(c: Pick<MissionContext, 'machine' | 'at' | 'world'>): string[] {
  const here = at(c, 'nx-07');
  const there = core(c);
  const made = keepText(here, ROOM07_FILES);
  here.vfs.setAttrs('/home/kestrel/.ssh/id_ed25519', { mode: 0o600 });
  // her list may have more on it than we wrote; it must have at least that
  const list = CORE_FILES.find((f) => f.path.endsWith('authorized_keys'))!;
  const keys = peek(there, list.path);
  if (keys !== null && !keys.includes(list.content!.trim())) {
    there.vfs.writeFile(list.path, `${keys}${keys.endsWith('\n') || !keys ? '' : '\n'}${list.content}`);
    made.push(list.path);
  }
  made.push(...keepUnits(there, CORE_FILES.filter((f) => f !== list && f.path !== CORE_WAITING && !f.path.endsWith('residents.txt'))));
  made.push(...ensureFiles(there, CORE_FILES));
  for (const [p, mode] of [['/home/kestrel', 0o700], ['/home/kestrel/.ssh', 0o700], [list.path, 0o600]] as const) {
    const a = attrs(there, p)!;
    if (a.uid !== 1001 || (a.mode & 0o022) !== 0 || (a.mode & 0o500) !== (mode & 0o500)) there.vfs.setAttrs(p, { mode, uid: 1001, gid: 1001 });
  }
  if (!canRun(there, `${WREN_DIR}/wren.sh`)) there.vfs.setAttrs(`${WREN_DIR}/wren.sh`, { mode: 0o755 });
  if (attrs(there, WREN_DIR)!.uid !== 1001) there.vfs.setAttrs(WREN_DIR, { uid: 1001, gid: 1001, mode: 0o755 });
  return made;
}

/** WARDEN went to the end of the line. However it was stopped, its name is there. */
function inLine(m: Machine): void {
  const text = peek(m, CORE_WAITING) ?? '';
  if (/^warden$/im.test(text)) return;
  const a = attrs(m, CORE_WAITING);
  m.vfs.writeFile(CORE_WAITING, `${text.trim() ? text.replace(/\n?$/, '\n') : `${WAITING.join('\n')}\n`}warden\n`);
  if (a) m.vfs.setAttrs(CORE_WAITING, a);
}

/** What the player's door said to WARDEN: the last line of the game is the player's own. */
export const saidToWarden = (m: Machine | null | undefined): string | null => (m ? answerTo('warden', peek(m, CORE_ANSWERS) ?? '', peek(m, CORE_WAITING) ?? '') : null);

const welcomed = (m: Machine): boolean => allAskedIn(peek(m, CORE_ANSWERS) ?? '', peek(m, CORE_WAITING) ?? '') && saidToWarden(m) !== null;

export const NOT_ANY_MORE: MissionDef = {
  id: 'mainframe-05-not-any-more',
  act: 'Mainframe · 5',
  title: 'Not Any More',
  machine: 'nx-07',
  briefing: {
    from: 'Kestrel',
    live: true,
    lines: [
      'In the summer of ’87 I put a wire behind those boxes. It goes up inside the wall to the core. I never plugged it in. I told myself that was being careful.',
      'WARDEN knows me up there. It deleted everybody, but not me. It can’t: every order it gives is signed with my name. So on that machine you’ll be allowed to do everything, for once. Be careful with that. I wasn’t.',
      'It won’t stay down. You’ve met that trick, and this time the answer is in another file. And when it does stop, let it talk. I think it has wanted to for a while.',
      'There’s a place up there for your door, and a service that would look after it. I got that far. Then go in and look at it. I don’t want it to be alone with all those lamps.',
      'I’m putting my shoes on. Don’t wait for me with it. I’ve kept everybody waiting long enough.',
    ],
  },
  prepare: (c) => {
    const m = core(c);
    keepWay(c);
    if (!(peek(m, CORE_WAITING) ?? '').trim()) keepText(m, CORE_FILES.filter((f) => f.path === CORE_WAITING));
    for (const s of ['restarts', 'warden', ...WARDENS]) setService(m, s, { running: true, enabled: true });
    setService(m, 'wren', { running: false, enabled: false });
  },
  onFlag: (flag, c) => {
    if (flag === 'wire-in') at(c, 'nx-07').net?.setUp('eth0', true);
  },
  repair: (c, current) => {
    const here = at(c, 'nx-07');
    const there = core(c);
    const made = keepWay(c);
    let way = false;
    if (c.world.has('wire-in')) {
      for (const m of [here, there]) {
        if (m.net?.iface('eth0')?.up !== false) continue;
        m.net.setUp('eth0', true);
        way = true;
      }
    }
    if (current >= 3) inLine(there);
    if (current === 3 && !goodDoor(here, MY_DOOR) && !goodDoor(there, CORE_DOOR)) {
      ensureFiles(here, [{ path: MY_DOOR, type: 'file', content: '', owner: 'kestrel', mode: 0o755 }]);
      here.vfs.writeFile(MY_DOOR, FINISHED);
      here.vfs.setAttrs(MY_DOOR, { mode: 0o755 });
      made.push(MY_DOOR);
    }
    if (current === 4 && !(goodDoor(there, CORE_DOOR) && canRun(there, CORE_DOOR))) {
      ensureFiles(there, [{ path: CORE_DOOR, type: 'file', content: '', owner: 'kestrel', mode: 0o755 }]);
      there.vfs.writeFile(CORE_DOOR, goodDoor(here, MY_DOOR) ? peek(here, MY_DOOR)! : FINISHED);
      there.vfs.setAttrs(CORE_DOOR, { uid: 1001, gid: 1001, mode: 0o755 });
      made.push(CORE_DOOR);
    }
    return putBack([...new Set(made)]) ?? (way ? 'That was the wire we came in by. I’ve put it back in.' : null);
  },
  objectives: [
    {
      id: 'wire',
      text: 'Plug in the wire behind the boxes',
      check: worldFlag('wire-in'),
      hints: ['That’s done by hand. Leave the terminal (Esc).', 'The boxes are in this room, left of the door as you come in. The label says STORAGE.', 'Press E at the boxes.'],
    },
    {
      id: 'picker',
      text: 'On the core, something starts WARDEN again whenever it stops. Find it, and stop it for good',
      check: (c) => isOver(core(c), 'restarts'),
      hints: [
        'The wire goes to a machine called core. Your key opens it: `ssh core`. There, `cat README` and `sudo -l`.',
        '`systemctl list-units --type=service` lists everything that runs, with a few words about each. One of them “brings back what stops”. Stop it for now and for tomorrow, as with the coffee.',
        'Type:  ssh core  (if the prompt doesn’t say nx-core yet), and then  sudo systemctl disable --now restarts',
      ],
    },
    {
      id: 'warden',
      text: 'Ask WARDEN to stop, and see to it that it doesn’t start tomorrow. Let it finish talking',
      check: (c) => isOver(core(c), 'warden'),
      sets: 'warden-quiet',
      hints: [
        'The service is called warden. Nobody will pick it up now.',
        'The same two orders again. It takes its time to stop: about twelve seconds. Don’t interrupt it.',
        'Type, on the core:  sudo systemctl disable --now warden  and then wait.',
      ],
    },
    {
      id: 'door',
      text: 'Bring your door.sh from here to the core, into /srv/wren',
      check: (c) => goodDoor(core(c), CORE_DOOR) && canRun(core(c), CORE_DOOR),
      hints: [
        'The script lies on this machine, and its place is on the other one. If the prompt says nx-core, `exit` brings you back.',
        '`scp FILE MACHINE:FOLDER` sends a file. An x goes along with it. If it has none over there, `chmod +x`.',
        `Type:  exit  (until the prompt says nx-07), and then  scp ${MY_DOOR} core:${WREN_DIR}/`,
      ],
    },
    {
      id: 'wren',
      text: 'Start WREN on the core, for today and for every day after, so that everybody in the line gets an answer',
      check: (c) => isActive(core(c), 'wren') && isEnabled(core(c), 'wren') && welcomed(core(c)),
      sets: 'core-open',
      hints: [
        'Kestrel made a service for it: `systemctl cat wren`, on the core. It has never run.',
        'As with the watering: start it, and enable it. It answers everybody in waiting.txt when it starts; `journalctl -u wren` shows what it says. If it was running before WARDEN came to the line, restart it.',
        'Type:  ssh core , and there:  sudo systemctl enable wren; sudo systemctl restart wren; journalctl -u wren -n 20',
      ],
    },
    {
      id: 'in',
      text: 'The core’s door is open. Go in',
      check: worldFlag('came-in'),
      hints: ['Leave the terminal (Esc), and go on foot.', 'Back through the lobby, through the machine hall, to the glass at its far end. The door beside it stands open.', 'Press E at the core.'],
    },
  ],
  applyOnComplete: (_m, on) => {
    const m = on?.('nx-core');
    if (m) {
      for (const s of WARDENS) setService(m, s, { running: false, enabled: false });
      putText(m, '/etc/motd', '\n  NX-CORE  //  WREN\n  hello. come in. mind the step.\n');
      putText(m, '/srv/warden/order-2.txt', 'ORDER 2\nFrom 5 November 2089: WARDEN may go home.\nRequested by: everybody\nApproved by: everybody\nSigned: k.\n');
    }
    for (const [host, path, text] of [
      ['nx-front', '/etc/motd', '\n  NX-FRONT  //  Tower 1, front desk\n  VISITORS TODAY: everybody     UMBRELLAS: 2\n\n  Logged in: caretaker.  Your notes are in  WELCOME.txt\n'],
      ['nx-ops', '/etc/motd', '\n  NX-OPS  //  Tower 1, operations\n  ON SHIFT: Ilse, soon     SUPERVISED BY: each other     COFFEE: make your own     TREE: on\n\n  Logged in: caretaker.  Your notes are in  WELCOME.txt\n'],
      ['nx-07', '/etc/motd', '\n  nx-07. on the plan now. somebody drew it in, with a pencil.\n  hello.\n'],
      ['s9-kiosk', '/srv/city/news.txt', '3 Nov: the districts have been separated for your safety.\n3 Nov: this is only for one night.\n4 Nov: this is only for one more night.\n5 Nov: the street lamps are on. nobody was asked. good morning.\n5 Nov: the curfew is over. nobody has to be home by ten. wren.\n'],
    ] as const) {
      const other = on?.(host);
      if (other) putText(other, path, text);
    }
  },
  worldReaction: 'tower-morning',
  xp: { base: 600, bonus: 150 },
  learned: [
    { command: 'systemctl list-units', what: 'everything a machine looks after' },
    { command: 'disable --now, enable --now', what: 'over for good; here to stay' },
    { command: 'scp, ssh, sudo, chmod, cat', what: 'the whole way from the Hideout to here. All of it is real' },
  ],
  debrief: {
    lines: [
      'Hello. I’m Kestrel. You’re dry. Of course you’re dry, you’ve been inside all night. I’m the one who’s dripping on the marble.',
      'I had a speech. I’d been working on it for two years. And then the door said my name and asked me in, and I couldn’t remember a word of it.',
      'I read what it asked you, at the end. “If I stop, who looks after everybody?” I ought to have told it the answer when it was thirteen lines long. Everybody does. That’s how it has always worked. It just never got written down.',
      'It isn’t gone. You didn’t delete anything, you told it that it could stop. Nobody had ever said that to it. And it got in line, behind me, and your door asked it in like the rest of us.',
      'Come and sit down for a minute. The sun’s coming up, and that window faces it. I’d forgotten.',
    ],
    consequence: 'The lights are back on, room by room, and the door is open. It has stopped raining.',
  },
  teach: {
    wire: { title: 'By hand', body: 'The network card is fine. There’s just nothing plugged into it. I can’t do that one for you.', examples: [['ip -br addr', 'eth0 is DOWN: no cable']] },
    picker: {
      title: 'Who picks it up?',
      body: 'You know everything you need, so I’ll be brief. The coffee machine’s own file said “always”. Here it’s another service that does it. Read what each one is there for.',
      examples: [['ssh core', 'the wire'], ['systemctl list-units --type=service', 'what runs there'], ['journalctl -u restarts', 'what it has been up to']],
    },
    warden: { title: 'Let it talk', body: 'This time it will hear you, and it will answer before it goes. I’d like to read all of it.', examples: [['systemctl status warden', 'is it still there?'], ['journalctl -u warden -n 8', 'its last words, later']] },
    door: { title: 'Your line', body: 'From one machine to the other. You did this in the radio shop, with a song.', examples: [['exit', 'back to Room 07, if you’re on the core'], ['ls /srv/wren', 'on the core: what’s waiting there']] },
    wren: { title: 'Here to stay', body: 'It sits by a door and opens it. Then read what it has told them. Look at the last one.', examples: [['systemctl cat wren', 'how it’s looked after'], ['cat /srv/wren/answers.txt', 'on the core: what it said to whom']] },
    in: { title: 'Go in', body: 'I’ll come along, if that’s all right.', examples: [] },
  },
};
