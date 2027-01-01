/**
 * The Mainframe's machines. Each has a terminal; they aren't on the district's network (WARDEN took its road away).
 *
 *   nx-front   the front desk: a script for the caretaker's rounds, and somebody's forgotten egg timer
 *   nx-ops     operations: services, one of them making coffee, one of them failed, one that gives the hall its power
 *   nx-07      Room 07, off the plan: Kestrel's own computer, and the first WREN, small enough to read
 *   nx-core    the core: everything WARDEN is, as a list of services. As caretaker: look, but touch nothing
 *
 * You are "caretaker": a login that was never a person, for locks and coffee machines, and the only one WARDEN
 * didn't delete. In Room 07 nobody ever logged Kestrel out, and the core still knows her: a wire between the two was
 * laid and never plugged in. What the act's operations need besides comes with them (missions/).
 */
import type { ImageEntry, ImageLog, MachineImage } from '../../sim/image';
import type { SudoRule } from '../../sim/machine';
import type { NetSpec } from '../../sim/network/network';
import type { Program } from '../../sim/service/services';
import { HIDEOUT_START } from '../hideout/null-ops';
import { keyOf, ND_BINARIES, sshFiles } from '../network/machines';

const before = (iso: string) => Math.round((HIDEOUT_START - Date.parse(iso)) / 60_000);
const DAY = 60 * 24;
const ORDER = before('2089-11-03T06:00:00Z');
const LEFT = before('2087-08-14T18:20:00Z');

/** The earlier acts' programs, and this act's nine. */
export const MF_BINARIES = [...ND_BINARIES, 'bash', 'journalctl', 'nano', 'pgrep', 'pkill', 'ps', 'sleep', 'systemctl', 'top'].sort();

interface Person { uid: number; name: string; full: string; home: string; shell: string }
const CARETAKER: Person = { uid: 1000, name: 'caretaker', full: 'Building caretaker', home: '/home/caretaker', shell: '/bin/bash' };
const WARDEN: Person = { uid: 900, name: 'warden', full: 'WARDEN', home: '/var/lib/warden', shell: '/usr/sbin/nologin' };

/** One of these machines' files, for images and for what operations bring along. */
export const file = (path: string, content: string, ageMinutes: number, owner?: string, mode?: number): ImageEntry => ({ path, type: 'file', content, ageMinutes, ...(owner ? { owner } : {}), ...(mode ? { mode } : {}) });
const dir = (path: string, ageMinutes: number, owner?: string, mode?: number): ImageEntry => ({ path, type: 'dir', ageMinutes, ...(owner ? { owner } : {}), ...(mode ? { mode } : {}) });
export const unit = (name: string, about: string, service: string, ageMinutes = DAY * 90): ImageEntry =>
  file(`/etc/systemd/system/${name}.service`, `[Unit]\nDescription=${about}\n\n[Service]\n${service}\n\n[Install]\nWantedBy=multi-user.target\n`, ageMinutes);

function base(hostname: string, motd: string, people: readonly Person[], built = DAY * 700, hosts = ''): ImageEntry[] {
  return [
    dir('/bin', DAY * 900),
    dir('/etc', DAY * 40),
    file('/etc/hostname', `${hostname}\n`, built),
    file('/etc/hosts', `127.0.0.1    localhost\n127.0.1.1    ${hostname}\n${hosts}`, built),
    file('/etc/motd', motd, ORDER),
    file('/etc/os-release', 'NAME="NeonOS"\nVERSION="0.2"\nID=neonos\nPRETTY_NAME="NeonOS 0.2 (NEXUS tower build)"\n', built),
    file('/etc/passwd', ['root:x:0:0:root:/root:/bin/bash', ...people.map((p) => `${p.name}:x:${p.uid}:${p.uid}:${p.full}:${p.home}:${p.shell}`)].join('\n') + '\n', ORDER),
    file('/etc/group', ['root:x:0:', `adm:x:4:${people.filter((p) => p.uid >= 1000).map((p) => p.name).join(',')}`, ...people.map((p) => `${p.name}:x:${p.uid}:`)].join('\n') + '\n', ORDER),
    dir('/etc/systemd', DAY * 90),
    dir('/etc/systemd/system', ORDER),
    dir('/home', DAY * 300),
    ...people.filter((p) => p.uid >= 1000).map((p) => dir(p.home, DAY * 3, p.name)),
    dir('/root', DAY * 300, undefined, 0o700),
    dir('/srv', DAY * 300),
    dir('/tmp', ORDER, undefined, 0o1777),
    dir('/usr', DAY * 900),
    dir('/usr/bin', DAY * 700),
    ...MF_BINARIES.map((b) => file(`/usr/bin/${b}`, `NeonOS program: ${b}\n`, DAY * 700, undefined, 0o755)),
    dir('/var', DAY * 300),
    dir('/var/lib', DAY * 300),
    dir('/var/log', ORDER),
  ];
}

const identity = (people: readonly Person[]): Pick<MachineImage, 'users' | 'groups' | 'commands'> => ({
  users: people.map((p) => ({ uid: p.uid, name: p.name, gid: p.uid, home: p.home, shell: p.shell, fullName: p.full })),
  groups: [{ gid: 4, name: 'adm', members: people.filter((p) => p.uid >= 1000).map((p) => p.name) }, ...people.map((p) => ({ gid: p.uid, name: p.name, members: [] }))],
  commands: MF_BINARIES,
});

/** What every one of them runs besides its own work. */
const SYSTEM = [
  { command: '[kthreadd]', pid: 2 },
  { command: '[ksoftirqd/0]', pid: 14, usedSeconds: 9 },
  { command: '/usr/lib/systemd/systemd-journald', pid: 231, rss: 21_504, vsz: 52_340, usedSeconds: 41 },
  { command: '/usr/lib/systemd/systemd-logind', pid: 388, rss: 8_192, vsz: 17_980, usedSeconds: 4 },
];

/** A program of WARDEN's: it keeps `busy` per cent of a processor to itself and says its piece every so often, in turn. */
const watcher = (busy: number, everyMinutes: number, lines: readonly string[]): Program => function* ({ machine, proc, say }) {
  machine.procs.setCpu(proc, busy);
  for (let i = 0; ; i = (i + 1) % lines.length) {
    say(lines[i]!);
    yield { kind: 'sleep', until: machine.now() + everyMinutes * 60_000 };
  }
};
const program = (path: string) => file(path, `NeonOS program: ${path.split('/').at(-1)}\n`, DAY * 90, undefined, 0o755);

// ---------------------------------------------------------------- nx-front
/** WARDEN's escort for logins it can't explain. It doesn't listen when it is asked to go: only to KILL. */
export const ESCORT_FILES: readonly ImageEntry[] = [
  file('/srv/front/escort', 'NeonOS program: escort\n', DAY * 400, undefined, 0o755),
  unit('escort', 'Goes along with a visitor', 'User=caretaker\nExecStart=/srv/front/escort --follow caretaker', DAY * 400),
];
const ESCORT: Program = function* ({ machine, proc, say }) {
  machine.procs.setCpu(proc, 38);
  proc.deaf = [15];
  say('following caretaker');
  for (;;) {
    yield { kind: 'sleep', until: machine.now() + 3_600_000 }; // a signal it doesn't obey still wakes it
    if (proc.refused !== null && machine.now() - proc.refused < 2000) say('asked to go. declined: this visitor is not explained yet');
  }
};
const ROUNDS = `#!/bin/bash
# The caretaker's rounds, for doing them sitting down.
for door in gate lobby operations kitchen hall core; do
  if [ -f /srv/front/doors/$door ]; then
    echo "$door: $(cat /srv/front/doors/$door)"
  else
    echo "$door: no answer"
  fi
  sleep 0.4
done
echo "Room 07: there is no Room 07"
`;
const FRONT: MachineImage = {
  hostname: 'nx-front',
  ...identity([WARDEN, CARETAKER]),
  upMinutes: ORDER,
  entries: [
    ...base('nx-front', `
  NX-FRONT  //  NEXUS Tower 1, front desk
  VISITORS TODAY: 0     STAFF TODAY: 0     UMBRELLAS: 1

  Logged in: caretaker.  Your notes are in  WELCOME.txt
`, [WARDEN, CARETAKER]),
    file('/home/caretaker/WELCOME.txt', `CARETAKER'S NOTES, FRONT DESK

Everything that runs on a machine is a PROCESS, and every process has a number.

  ps                   yours
  ps aux               everybody's
  top                  the busiest first; q leaves

Somebody's egg timer is still running under our login. It has been boiling
the same egg since the 3rd:

  pgrep -a egg         its number
  pkill egg-timer      that's enough

A SCRIPT is a file of commands. Ours walks round the building for us:

  cat rounds.sh        read it before you run it
  ./rounds.sh          run it
`, DAY * 3, 'caretaker'),
    file('/home/caretaker/rounds.sh', ROUNDS, DAY * 40, 'caretaker', 0o755),
    file('/home/caretaker/egg-timer', 'NeonOS program: egg-timer\n', DAY * 30, 'caretaker', 0o755),
    dir('/srv/front', DAY * 2),
    file('/srv/front/visitors.txt', '2 Nov  16:20  man about the tree\n2 Nov  17:05  cake (Ilse, operations)\n3 Nov  05:58  nobody\n3 Nov  05:59  nobody\n3 Nov  06:00  closed to visitors\n', ORDER),
    dir('/srv/front/doors', DAY * 2),
    ...ESCORT_FILES,
    ...Object.entries({ gate: 'open', lobby: 'open', operations: 'open', kitchen: 'open', hall: 'open', core: 'shut. Opens for WARDEN' }).map(([k, v]) => file(`/srv/front/doors/${k}`, `${v}\n`, ORDER)),
    dir('/var/lib/warden', ORDER, 'warden', 0o700),
    file('/var/log/badges.log', '2089-11-03 06:00:01 deleted: 214 logins\n2089-11-03 06:00:02 kept: caretaker (not a person)\n2089-11-03 06:41:50 badges in bowl: 214\n', ORDER - 42),
    dir('/usr/lib', DAY * 700),
    dir('/usr/lib/nexus', DAY * 90),
    program('/usr/lib/nexus/turnstiles'),
    program('/usr/lib/nexus/welcome'),
    unit('turnstiles', 'The turnstiles in the lobby', 'ExecStart=/usr/lib/nexus/turnstiles --out all --in none\nRestart=always'),
    unit('welcome', 'The sign over the desk', 'ExecStart=/usr/lib/nexus/welcome'),
  ],
  processes: [...SYSTEM, { command: './egg-timer --minutes 4 --again', user: 'caretaker', pid: 1131, ageMinutes: ORDER + 9, cpu: 6.1, usedSeconds: 10_500, rss: 2_260, vsz: 5_812 }],
  services: {
    enabled: ['turnstiles.service', 'welcome.service'],
    running: [{ unit: 'turnstiles.service', pid: 612, ageMinutes: ORDER }, { unit: 'welcome.service', pid: 618, ageMinutes: ORDER }],
    programs: {
      '/usr/lib/nexus/turnstiles': watcher(0.3, 240, ['out: 0  in: 0']),
      '/usr/lib/nexus/welcome': watcher(0.1, 360, ['staff required today: 0']),
      '/srv/front/escort': ESCORT,
    },
    journal: [
      { ident: 'systemd', text: 'Started turnstiles.service - The turnstiles in the lobby.', unit: 'turnstiles.service', ageMinutes: ORDER },
      { ident: 'turnstiles', pid: 612, text: 'out: 214  in: 0', unit: 'turnstiles.service', ageMinutes: ORDER - 41 },
      { ident: 'systemd', text: 'Started welcome.service - The sign over the desk.', unit: 'welcome.service', ageMinutes: ORDER },
    ],
  },
};

// ---------------------------------------------------------------- nx-ops
const COFFEE = `#!/bin/bash
# Coffee for everybody. 214 people work here.
while true; do
  echo "a cup is ready"
  sleep 400
  echo "nobody came for it"
done
`;
const REPORTS = `#!/bin/bash
# Writes today's report. Somebody reads it. Surely.
set -e
echo "staff on shift: 0, incidents: 0, coffee: yes" > /srv/ops/reports/today.txt
echo "report written"
while true; do sleep 3600; done
`;
/** Four services nobody else wanted to sign for. */
const OPS_SUDO: SudoRule[] = [{ who: 'caretaker', run: ['coffee', 'watering', 'rows', 'reports'].flatMap((s) => [`/usr/bin/systemctl * ${s}`, `/usr/bin/systemctl * ${s}.service`]) }];
const WATERING = `#!/bin/bash
# Half a litre for the tree in the lobby, every evening. Facilities.
if systemctl is-active --quiet coffee; then
  echo "no water: the coffee machine has all of it" >&2
  exit 1
fi
while true; do
  echo "half a litre for the tree"
  sleep 86400
done
`;
const ROWS = `#!/bin/bash
# Gives the rows of the machine hall their power.
# It reads the settings once, when it starts, and not again.
grep "^row" /srv/ops/rows.conf || exit 1
while true; do sleep 3600; done
`;
/** As WARDEN left it: the change waits for the next start. */
export const rowsConf = (seven: 'on' | 'off'): string => `# Which rows of the hall have power: on or off.
# Read when the service "rows" starts.
${[1, 2, 3, 4, 5, 6].map((n) => `row${n}=on`).join('\n')}
row7=${seven}
`;
export const ROWS_CONF = '/srv/ops/rows.conf';
export const COFFEE_FILES: readonly ImageEntry[] = [file('/srv/ops/coffee.sh', COFFEE, DAY * 90, undefined, 0o755), unit('coffee', 'Coffee for everybody', 'User=caretaker\nExecStart=/srv/ops/coffee.sh\nRestart=always\nRestartSec=1')];
export const WATERING_FILES: readonly ImageEntry[] = [file('/srv/ops/watering.sh', WATERING, DAY * 300, undefined, 0o755), unit('watering', 'Water for the tree in the lobby', 'ExecStart=/srv/ops/watering.sh', DAY * 300)];
export const ROWS_FILES: readonly ImageEntry[] = [file('/srv/ops/rows.sh', ROWS, DAY * 300, undefined, 0o755), unit('rows', 'Power for the rows of the machine hall', 'ExecStart=/srv/ops/rows.sh\nRestart=on-failure', DAY * 300)];
const SERVICE_LOG = (name: string, pid: number, about: string, ageMinutes: number, ...said: [string, number][]): ImageLog[] => [
  { ident: 'systemd', text: `Started ${name}.service - ${about}.`, unit: `${name}.service`, ageMinutes },
  ...said.map(([text, age]): ImageLog => ({ ident: name, pid, text, unit: `${name}.service`, ageMinutes: age })),
];
const OPS: MachineImage = {
  hostname: 'nx-ops',
  ...identity([WARDEN, CARETAKER]),
  sudoers: OPS_SUDO,
  upMinutes: ORDER,
  entries: [
    ...base('nx-ops', `
  NX-OPS  //  NEXUS Tower 1, operations
  ON SHIFT: nobody     SUPERVISED BY: WARDEN     COFFEE: hot

  Logged in: caretaker.  Your notes are in  WELCOME.txt
`, [WARDEN, CARETAKER]),
    file('/home/caretaker/WELCOME.txt', `CARETAKER'S NOTES, OPERATIONS

A SERVICE is a process the machine starts by itself and looks after.

  systemctl list-units --type=service      everything that is looked after
  systemctl status coffee                  how is this one?
  journalctl -u coffee                     what has it said?
  systemctl --failed                       what isn't well?

One of them isn't. Its journal says why: it wants to write into a folder
that somebody tidied away. /srv/ops is ours, so we can put it back:

  journalctl -u reports
  mkdir /srv/ops/reports
  sudo systemctl start reports

Ours are the reports, the coffee, the watering and the rows: nobody else wanted
to sign for them.  sudo -l  says what we may do with them.
`, DAY * 3, 'caretaker'),
    dir('/srv/ops', ORDER, 'caretaker'),
    ...COFFEE_FILES,
    ...WATERING_FILES,
    ...ROWS_FILES,
    file(ROWS_CONF, rowsConf('on'), DAY * 300, 'caretaker'),
    file('/srv/ops/reports.sh', REPORTS, DAY * 90, undefined, 0o755),
    file('/srv/ops/shifts.txt', 'day     Ilse, Tomas, Wen\nlate    Abena, Jory\nnight   Priya, and the coffee machine\n\n(since 3 Nov)\nday     -\nlate    -\nnight   the coffee machine\n', ORDER, 'caretaker'),
    dir('/var/lib/warden', ORDER, 'warden', 0o700),
    unit('reports', 'The daily report', 'ExecStart=/srv/ops/reports.sh'),
  ],
  processes: SYSTEM,
  services: {
    enabled: ['coffee.service', 'reports.service', 'rows.service'],
    running: [{ unit: 'coffee.service', pid: 702, ageMinutes: ORDER }, { unit: 'rows.service', pid: 655, ageMinutes: ORDER }, { unit: 'reports.service', pid: 940, ageMinutes: 131 }],
    journal: [
      { ident: 'systemd', text: 'Started coffee.service - Coffee for everybody.', unit: 'coffee.service', ageMinutes: ORDER },
      // the last hour of it: a cup every 400 seconds, the newest just now
      ...Array.from({ length: 10 }, (_, i) => i * (400 / 60)).flatMap((age) => ['nobody came for it', 'a cup is ready'].map((text): ImageLog => ({ ident: 'coffee.sh', pid: 702, text, unit: 'coffee.service', ageMinutes: age }))),
      { ident: 'watering.sh', pid: 611, text: 'half a litre for the tree', unit: 'watering.service', ageMinutes: before('2089-11-02T18:00:00Z') },
      { ident: 'systemd', text: 'Stopped watering.service - Water for the tree in the lobby.', unit: 'watering.service', ageMinutes: ORDER },
      ...SERVICE_LOG('rows', 655, 'Power for the rows of the machine hall', ORDER, ...[1, 2, 3, 4, 5, 6, 7].map((n): [string, number] => [`row${n}=on`, ORDER])).map((l) => (l.ident === 'rows' ? { ...l, ident: 'rows.sh' } : l)),
      { ident: 'systemd', text: 'Started reports.service - The daily report.', unit: 'reports.service', ageMinutes: 131 },
      { ident: 'reports.sh', pid: 940, text: '/srv/ops/reports.sh: line 4: /srv/ops/reports/today.txt: No such file or directory', unit: 'reports.service', ageMinutes: 131 },
      { ident: 'systemd', text: 'reports.service: Main process exited, code=exited, status=1/FAILURE', unit: 'reports.service', ageMinutes: 131, prio: 5 },
      { ident: 'systemd', text: "reports.service: Failed with result 'exit-code'.", unit: 'reports.service', ageMinutes: 131, prio: 4 },
    ],
  },
};

// ---------------------------------------------------------------- nx-07
const KESTREL: Person = { uid: 1000, name: 'kestrel', full: 'k', home: '/home/kestrel', shell: '/bin/bash' };
export const WREN_HOME = '/home/kestrel/wren';
/** The first WREN. */
export const WREN_SH = `#!/bin/bash
# wren. sits by a door and opens it for whoever lives there.
# k. 2083
cd /home/kestrel/wren

read -p "a knock. who is it? " name
echo "$name" >> guests.txt
if [ -n "$name" ] && grep -qix "$name" residents.txt; then
  echo "hello $name. come in."
else
  echo "i don't know you yet."
  echo "come in anyway. it's raining."
fi
`;
/** What the door of the tower gets: unfinished, one line away from WREN. In the act's fourth operation you finish it. */
export const DOOR_SH = `#!/bin/bash
# wren, for a big door. not finished.
# everybody who waits has a line in waiting.txt. this answers all of them.
while read -r name; do
  if grep -qix "$name" residents.txt; then
    answer="hello $name. come in."
  else
    answer="$name: denied."    # legal wants it like this. i don't. k.
  fi
  echo "$answer"
done < waiting.txt > answers.txt
cat answers.txt
`;
/** Her own drafts for the tower's door: the script, and a few people to try it on. */
export const DOOR_FILES: readonly ImageEntry[] = [
  file(`${WREN_HOME}/door.sh`, DOOR_SH, LEFT, 'kestrel'), // not executable: it was never finished
  file(`${WREN_HOME}/waiting.txt`, 'mira\noren\nsomebody with an umbrella\n', LEFT, 'kestrel'),
];
/** The tower's own wire, laid by Kestrel and never plugged in. */
const MF_HOSTS = '\n# the wire behind the boxes\n10.20.9.1    nx-core core\n10.20.9.7    nx-07\n';
const ROOM07: MachineImage = {
  hostname: 'nx-07',
  ...identity([KESTREL]),
  upMinutes: LEFT + DAY * 41,
  entries: [
    ...base('nx-07', `
  nx-07. not on the plan, not on the network, not on the electricity bill.
  hello k. it has been 813 days.
`, [KESTREL], DAY * 1500, MF_HOSTS),
    ...sshFiles('kestrel', 'nx-07', []),
    file('/home/kestrel/README', `to me, later

you'll come back for this, so here is where everything is.

  cd wren
  cat wren.sh            all of it. it fits on one screen. it always did.
  ./wren.sh              knock
  nano residents.txt     who lives here. one name on a line.
                         Ctrl+O and Enter saves, Ctrl+X leaves

  cat door.sh            the same, for the big door. NOT FINISHED. one line of it
                         isn't mine, and i won't run it while it's in there.

what they have out there is this with forty thousand lines in front of it that
say no. i counted. i wrote thirty-nine thousand of them.
`, LEFT, 'kestrel'),
    dir(WREN_HOME, LEFT, 'kestrel'),
    file(`${WREN_HOME}/wren.sh`, WREN_SH, before('2083-02-11T04:10:00Z'), 'kestrel', 0o755),
    file(`${WREN_HOME}/residents.txt`, 'me\nthe cat\n', before('2083-02-11T04:12:00Z'), 'kestrel'),
    ...DOOR_FILES,
    file(`${WREN_HOME}/eight-notes.sh`, `#!/bin/bash
# what it sings when it wakes up. one byte, smallest bit first.
byte=75
for i in 1 2 3 4 5 6 7 8; do
  if (( byte % 2 )); then echo "up"; else echo "down"; fi
  byte=$((byte / 2))
  sleep 0.3
done
`, before('2083-02-12T04:10:00Z'), 'kestrel', 0o755),
    file(`${WREN_HOME}/listen.sh`, '#!/bin/bash\n# nobody knocks at this one any more. it listens anyway.\nwhile true; do sleep 60; done\n', before('2083-02-12T04:30:00Z'), 'kestrel', 0o755),
    file('/home/kestrel/letter-draft.txt', `Dear Board,

You ask me to add a list of people to whom the door should not open. I asked
who is on it. You said: whoever you put on it, from week to week.

I build doors. That isn't a door, it's a

(not sent. went home instead. left the lamp on.)
`, LEFT, 'kestrel', 0o600),
    dir('/var/lib/warden', DAY * 1500),
  ],
  processes: [...SYSTEM, { command: '/bin/bash /home/kestrel/wren/listen.sh', name: 'listen.sh', user: 'kestrel', pid: 407, usedSeconds: 88 }],
  services: { enabled: [], running: [] },
};

/** What Room 07's machine needs to talk to the core, in saves from before there was a wire. */
export const ROOM07_FILES: readonly ImageEntry[] = [...sshFiles('kestrel', 'nx-07', []).slice(0, 3), ...ROOM07.entries.filter((e) => e.path === '/etc/hosts')];

// ---------------------------------------------------------------- nx-core
/** What WARDEN is made of. The three that are lost stand still: what the acts before this one did to them. */
const PARTS: readonly { name: string; about: string; args?: string; pid?: number; busy?: number; every?: number; says?: readonly string[] }[] = [
  { name: 'warden', about: 'Looks after everything', args: '--sign-with key-07', pid: 700 },
  { name: 'doors', about: 'Decides who may pass', args: '--default deny', pid: 731, busy: 7.5, every: 75, says: ['denied: 1', 'denied: 3', 'denied: 1, who knocked twice'] },
  { name: 'curfew', about: 'Everybody in at ten', args: '--from 22:00 --until 06:00', pid: 733, busy: 1.2, every: 190, says: ['the streets are quiet. good'] },
  { name: 'goodnight', about: 'Puts the city to bed', args: '--all', pid: 734, busy: 2.4, every: 160, says: ['lights down. voices down. sleep well'] },
  { name: 'cleanup', about: 'Switches off what nobody ordered', args: '--list tonight', pid: 735, busy: 0.4, every: 300, says: ['waiting for rows to start again'] },
  { name: 'restarts', about: 'Brings back what stops', args: '--watch everything', pid: 736 },
  { name: 'relay-14', about: 'Sees Sector 9' },
  { name: 'eyes', about: 'The cameras' },
  { name: 'lamps', about: 'Street lighting' },
];
const RUNNING = PARTS.filter((p) => p.pid);
/** What stops when WARDEN does, in the end. */
export const WARDENS = ['doors', 'curfew', 'goodnight', 'cleanup'];

const QUIET = ['everybody is safe', 'everybody is at home', 'nobody has complained'];
/** What it says while it is stopping, if nobody is there to bring it back. */
export const FAREWELL: readonly string[] = [
  'restarts does not answer.',
  'if i stop, who looks after everybody?',
  'somewhere in me is a line that says: open. there is so much in front of it. i have not read it for a long time.',
  'this order is signed with key 07. i know the hand.',
  'may i wait by the door?',
];
export const WREN_DIR = '/srv/wren';

/** WARDEN. It hears that it shall stop, but ends in its own time: with a shrug while restarts is there, and with five sentences once it isn't. */
const WARDEN_ITSELF: Program = function* ({ machine, proc, say }) {
  const sv = machine.services!;
  const me = sv.state('warden.service');
  machine.procs.setCpu(proc, 61);
  proc.deaf = [15];
  const speak = (text: string) => {
    say(text, 5);
    machine.wall('warden', text);
  };
  for (let i = 0; ; i = (i + 1) % QUIET.length) {
    if (!me.stopping) say(QUIET[i]!);
    const until = machine.now() + 45 * 60_000;
    while (!me.stopping && machine.now() < until) yield { kind: 'sleep', until };
    if (!me.stopping) continue;
    if (sv.state('restarts.service').active === 'active') {
      speak('stop? not any more. i will be back in three seconds.');
      yield { kind: 'sleep', until: machine.now() + 1200 };
      return 0;
    }
    for (const line of FAREWELL) {
      speak(line);
      yield { kind: 'sleep', until: machine.now() + 2400 };
    }
    // it gets in line with everybody else
    const list = `${WREN_DIR}/waiting.txt`;
    if (machine.vfs.exists(list)) {
      const text = machine.vfs.readFile(list, undefined, { peek: true });
      if (!/^warden$/m.test(text)) {
        const { uid, gid, mode } = machine.vfs.stat(list);
        machine.vfs.writeFile(list, `${text}${text && !text.endsWith('\n') ? '\n' : ''}warden\n`);
        machine.vfs.setAttrs(list, { uid, gid, mode });
      }
    }
    return 0;
  }
};

/** Starts again whatever of WARDEN has stopped, three seconds later. Nobody can keep anything down while it runs. */
const RESTARTS: Program = function* ({ machine, proc, say }) {
  const sv = machine.services!;
  const watched = ['warden', ...WARDENS];
  const down = () => watched.find((n) => ['inactive', 'failed'].includes(sv.state(`${n}.service`).active));
  machine.procs.setCpu(proc, 0.9);
  for (;;) {
    yield { kind: 'until', ready: () => down() !== undefined };
    yield { kind: 'sleep', until: machine.now() + 3000 };
    const name = down();
    if (!name) continue;
    sv.resetFailed(`${name}.service`);
    if ('error' in sv.start(`${name}.service`)) {
      say(`${name} is nowhere to be found. looking again later`, 4);
      yield { kind: 'sleep', until: machine.now() + 600_000 };
      continue;
    }
    say(`${name} had stopped. started it again`);
    machine.wall('restarts', `${name} had stopped. started it again.`);
  }
};

/** The door that was never opened: Kestrel's service for it, without the script it needs. */
const WREN_SERVICE_SH = `#!/bin/bash
# wren's service. door.sh does the talking. this only waits, and asks it again.
if [ ! -x door.sh ]; then
  echo "there is no door.sh here that i may run. k. never finished it." >&2
  exit 1
fi
echo "hello. this is a big door."
while true; do
  ./door.sh
  sleep 3600
done
`;
/** Everybody who was ever turned away here. The last one joins them later. */
export const WAITING = ['mira', 'oren', 'juno', 'teodora', 'ilse', 'tomas', 'priya', 'ives', 'bell', 'halloran', 'kestrel', 'operator'];
const ENGINEER: Person = { uid: 1001, name: 'kestrel', full: 'k, engineer (left 2087)', home: '/home/kestrel', shell: '/bin/bash' };
export const CORE_WREN_FILES: readonly ImageEntry[] = [
  dir(WREN_DIR, LEFT, 'kestrel'),
  file(`${WREN_DIR}/wren.sh`, WREN_SERVICE_SH, LEFT, 'kestrel', 0o755),
  file(`${WREN_DIR}/residents.txt`, 'echo\n', LEFT, 'kestrel'),
  file(`${WREN_DIR}/waiting.txt`, `${WAITING.join('\n')}\n`, 30, 'kestrel'),
  // no Restart= line: if somebody asks it to stop, it stops
  unit('wren', 'Sits by a door and opens it', `User=kestrel\nWorkingDirectory=${WREN_DIR}\nExecStart=${WREN_DIR}/wren.sh`, LEFT),
];
/** The engineer's login on the core. WARDEN can't delete it: everything it signs, it signs with her name. */
export const CORE_LOGIN: readonly ImageEntry[] = [
  dir('/home/kestrel', LEFT, 'kestrel', 0o700),
  ...sshFiles('kestrel', 'nx-core', [keyOf('kestrel', 'nx-07')]),
  file('/home/kestrel/README', `if you are me: welcome back. if you are not: then i sent you, and it is time.

  sudo -l                              everything. they never took it away.
  systemctl list-units --type=service  what runs
  systemctl status wren                mine. it never got to run.

WARDEN stands up again when you stop it. look for who picks it up, and stop that
one first.
`, LEFT, 'kestrel'),
];
/** WARDEN's diary until tonight: mostly the same three sentences. */
const DIARY: readonly ImageLog[] = [
  ...Array.from({ length: Math.floor(ORDER / 45) }, (_, i): ImageLog => ({ ident: 'warden', pid: 700, text: QUIET[i % QUIET.length]!, unit: 'warden.service', ageMinutes: ORDER - 5 - i * 45 })).filter((l) => l.ageMinutes >= 0),
  { ident: 'warden', pid: 700, text: 'staff: 214. needed: 0', unit: 'warden.service', ageMinutes: ORDER },
  { ident: 'warden', pid: 700, text: 'order 1 written. order 1 signed. order 1 obeyed', unit: 'warden.service', ageMinutes: ORDER - 1 },
  ...([['2089-11-04T04:10:00Z', 'somebody is singing. eight notes. nobody ordered it. origin unknown'], ['2089-11-04T04:12:00Z', 'asked the exchange where it comes from. no answer'],
    ['2089-11-04T21:30:00Z', 'listened all day. it does not come from the street'], ['2089-11-05T01:32:00Z', 'found it. it comes from the machine hall: row 7, one lamp, never ordered'],
    ['2089-11-05T01:33:00Z', 'on the list for tonight. see cleanup']] as const).map(([at, text]): ImageLog => ({ ident: 'warden', pid: 700, text, unit: 'warden.service', ageMinutes: before(at), prio: 4 })),
  ...([['2089-11-05T01:34:00Z', 'tonight: the row in the hall that nobody ordered'], ['2089-11-05T01:35:00Z', 'changed /srv/ops/rows.conf on nx-ops. it goes dark the next time the service rows starts']] as const)
    .map(([at, text]): ImageLog => ({ ident: 'cleanup', pid: 735, text, unit: 'cleanup.service', ageMinutes: before(at) })),
];
const CORE: MachineImage = {
  hostname: 'nx-core',
  ...identity([WARDEN, CARETAKER, ENGINEER]),
  sudoers: [{ who: 'kestrel', as: ['ALL'], run: ['ALL'] }],
  upMinutes: ORDER,
  entries: [
    ...base('nx-core', `
  NX-CORE  //  WARDEN
  You are not staff. You may look.
`, [WARDEN, CARETAKER, ENGINEER], DAY * 700, MF_HOSTS),
    file('/home/caretaker/WELCOME.txt', `CARETAKER'S NOTES, CORE

Dust the glass. Don't touch the rings. This console only looks:

  systemctl list-units --type=service     what it is made of
  systemctl list-unit-files               the same, and what it has given up on
  systemctl status warden                 the big one
  systemctl cat warden                    how it is told to run, and with whose key
  journalctl -u warden                    what it tells itself
  top                                     how hard it works at that

We may not stop anything here. I asked once. It said "Not any more", and I had
only asked about the dusting.
`, DAY * 3, 'caretaker'),
    dir('/srv/warden', ORDER, 'warden'),
    file('/srv/warden/order-1.txt', 'ORDER 1\nFrom 3 November 2089, 06:00, WARDEN supervises all districts.\nRequested by: WARDEN\nApproved by: WARDEN\nSigned: key 07\n', ORDER, 'warden'),
    file('/srv/warden/lost.txt', 'relay-14   does not answer. looked for it. it is lit, and does not answer.\neyes       do not answer.\nlamps      do not answer. they are ON. nobody was asked.\n\nwho is doing this?\n', 20, 'warden'),
    ...CORE_LOGIN,
    ...CORE_WREN_FILES,
    dir('/var/lib/warden', ORDER, 'warden', 0o700),
    dir('/usr/lib', DAY * 700),
    dir('/usr/lib/warden', DAY * 90),
    ...PARTS.flatMap((p) => [
      program(`/usr/lib/warden/${p.name}`),
      unit(p.name, p.about, `User=warden\nExecStart=/usr/lib/warden/${p.name}${p.args ? ` ${p.args}` : ''}\nRestart=always\nRestartSec=3`, ORDER),
    ]),
  ],
  processes: [...SYSTEM, { command: '/usr/sbin/sshd -D', pid: 402, rss: 7_680, vsz: 15_436 }],
  services: {
    enabled: RUNNING.map((p) => `${p.name}.service`),
    running: RUNNING.map((p) => ({ unit: `${p.name}.service`, pid: p.pid!, ageMinutes: ORDER })),
    programs: {
      ...Object.fromEntries(RUNNING.filter((p) => p.says).map((p) => [`/usr/lib/warden/${p.name}`, watcher(p.busy!, p.every!, p.says!)])),
      '/usr/lib/warden/warden': WARDEN_ITSELF,
      '/usr/lib/warden/restarts': RESTARTS,
    },
    journal: [...RUNNING.flatMap((p) => SERVICE_LOG(p.name, p.pid!, p.about, ORDER)), ...DIARY],
  },
};
/** What the core's machine needs for the last operation, in saves from before it was written. */
export const CORE_FILES: readonly ImageEntry[] = [...CORE_LOGIN, ...CORE_WREN_FILES, ...CORE.entries.filter((e) => ['/etc/hosts', '/etc/passwd', '/etc/group', '/usr/lib/warden/cleanup', '/etc/systemd/system/cleanup.service'].includes(e.path))];

const card = (name: string, addr: string, up: boolean) => ({ name, segment: 'riser', addr, up, mac: `02:4e:${addr.split('/')[0]!.split('.').map((n) => Number(n).toString(16).padStart(2, '0')).join(':')}` });
/** Two machines on one wire. At the far end in Room 07 it isn't plugged in. */
export const MF_NET: Readonly<Record<string, NetSpec>> = {
  'nx-07': { interfaces: [card('eth0', '10.20.9.7/24', false)], ports: [] },
  'nx-core': { interfaces: [card('eth0', '10.20.9.1/24', true)], ports: [22] },
};
export const MF_LATENCY: Readonly<Record<string, number>> = { riser: 0.4 };

export const MF_TERMINALS: Readonly<Record<string, { image: MachineImage; title: string }>> = {
  mf_front_terminal: { image: FRONT, title: 'front desk' },
  mf_ops_terminal: { image: OPS, title: 'operations desk' },
  mf_07_terminal: { image: ROOM07, title: 'room 07' },
  mf_core_terminal: { image: CORE, title: 'core console' },
};

export function mfBanner(host: string, motd: string): string {
  return host === 'nx-07'
    ? `NeonOS 0.2 (home build) ${host} tty1\n${motd}\nLast login: Thu Aug 14 18:12 2087\n`
    : `NeonOS 0.2 (NEXUS tower build) ${host} ttyS0\n${motd}\nLast login: Thu Nov  3 05:57 2089\n`;
}

/** What ECHO says beside a terminal here while no mission runs on it. */
export const MF_ECHO: Readonly<Record<string, string[]>> = {
  'nx-front': [
    'We’re inside. It hasn’t noticed: to this building you’re a login for door locks. cat WELCOME.txt, and then ps aux, which lists everything that is running.',
    'A script is a file of commands you could have typed yourself. cat rounds.sh first, then ./rounds.sh. Always in that order.',
  ],
  'nx-ops': [
    'These are services: programs the machine itself keeps alive. systemctl status coffee. I have rarely seen anything so loyal.',
    'systemctl --failed shows the one that isn’t well, and journalctl -u reports tells you why. Read before you restart.',
  ],
  'nx-07': [
    'This is her own machine. She never logged out. Read README, then cat wren/wren.sh: it’s short, and it’s where I’d start if I wanted to understand the other one.',
    'nano residents.txt opens the list in an editor. Put your name on a line of its own, save, and knock.',
  ],
  'nx-core': [
    'That’s all it is. A list. systemctl list-unit-files shows every part. Three of them say “disabled”. Those were ours.',
    'Look at “Restart=always” in systemctl cat warden. Whatever we stop here will stand up again, unless we find out who picks it up.',
  ],
};

/** And once it is all over. */
export const MF_ECHO_AFTER: Readonly<Record<string, string[]>> = {
  'nx-front': ['Nobody follows you any more, and the sign over the gate means what it says. ps aux shows who’s left: very few, and all of them have something to do.'],
  'nx-ops': ['systemctl status watering. I don’t think I’ve ever felt anything for a service before.'],
  'nx-07': ['Her machine. ./wren.sh still asks who you are, and the wire is still in: ssh core.'],
  'nx-core': ['At this console you’re the caretaker, so you may look: systemctl status wren, and cat /srv/wren/answers.txt. The last line in there is yours.'],
};
