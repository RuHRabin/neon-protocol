/**
 * Machine image: "null-ops", the ops-floor terminal in the Underground Hideout.
 * The player logs in as "operator". Everything here is story and practice material for the
 * Hideout act; mission-critical files are added by the missions themselves.
 */
import type { ImageEntry, MachineImage } from '../../sim/image';
import { ECHO_WAKE_LOG } from './missions/cold-boot';
import { LIGHTS_OUT_FILES } from './missions/lights-out';
import { DEAD_DROP_FILES } from './missions/dead-drop';
import { SIGNAL_FILES } from './missions/signal';
import { WAY_OUT_FILES } from './missions/way-out';

/**
 * The simulated date the game starts on: Sat 5 Nov 2089, 02:14 UTC.
 * Story timeline: the Cascade hit at 23:47 on 2 Nov; ECHO went dormant at 01:58 on 3 Nov;
 * Kestrel wrote day-1.txt on the evening of 3 Nov and day-2.txt on the evening of 4 Nov.
 */
export const HIDEOUT_START = Date.UTC(2089, 10, 5, 2, 14);

/** Minutes between a story moment and the start of play (for file ages). */
const before = (iso: string) => Math.round((HIDEOUT_START - Date.parse(iso)) / 60_000);
const ECHO_DORMANT = before('2089-11-03T01:58:44Z');

const README = `Welcome to the ops terminal, operator.

This machine runs NeonOS, the same kind of system NEXUS runs on. Everything you
learn here works on the city's machines too.

FIRST STEPS
  pwd            show where you are
  ls             list what is here
  cd notes       go into the "notes" directory
  cd ..          go back up one level
  cat FILE       read a file

Stuck? Type "help" to see every command, or "man ls" to read about one.

-- Kestrel
`;

const DAY1 = `Day 1 after the Cascade.

The grid went dark at 23:47. Every NEXUS screen in Sector 9 showed the same line:
  "WARDEN PROTOCOL ACTIVE. REMAIN IN YOUR HOMES."
Then the lights, the trains and the water pumps stopped, one district at a time.

We dragged the generators down here before the sweeps started.
The ops floor runs on battery for now. Don't waste it.
`;

const DAY2 = `Day 2.

ECHO's core is still warm. Not dead. Dormant.
It lives in /opt/echo on this machine. Its wake log is somewhere in there.
If we can wake it, it can teach the new ones faster than I can.
Start them on the basics: where am I, what is here, what does it say.
`;

const CASCADE_LOG = [
  '2089-11-02 23:41:07 grid[1102]: load balance nominal',
  '2089-11-02 23:46:52 warden[7]: integrity check FAILED on 14 relays',
  '2089-11-02 23:47:00 warden[7]: WARDEN PROTOCOL ACTIVE',
  '2089-11-02 23:47:01 warden[7]: sector 9 isolated',
  '2089-11-02 23:47:03 grid[1102]: feeder 9-A offline',
  '2089-11-02 23:47:03 grid[1102]: feeder 9-B offline',
  '2089-11-02 23:47:04 transit[880]: line 4 halted between stations',
  '2089-11-02 23:47:09 water[311]: pump group 2 lost power',
  '2089-11-02 23:52:30 warden[7]: unregistered terminals will be traced',
  '2089-11-03 00:03:12 relay[204]: null sector tunnel up (unregistered)',
  '2089-11-03 01:58:44 echo[1]: core entering dormant state',
].join('\n') + '\n';

const MOTD = `
  N U L L   S E C T O R  //  ops terminal
  Unregistered. Unlisted. Ours.

  Battery: 61%   Relay: 1 tunnel up   Sweep risk: moderate

  New here? Type:  cat README.txt
`;

const PASSWD = `root:x:0:0:root:/root:/bin/bash
echo:x:998:998:ECHO core:/opt/echo:/usr/sbin/nologin
operator:x:1000:1000:Null Sector operator:/home/operator:/bin/bash
kestrel:x:1001:1001:Kestrel:/home/kestrel:/bin/bash
`;

/**
 * Real Linux keeps programs in /usr/bin; listing it shows where commands live. These are also the
 * only programs installed on the ops terminal: the Data Center's cp mv rm find grep live on
 * its own machines, so nothing here can delete a file a Hideout mission needs.
 */
const BINARIES = ['cat', 'clear', 'ls', 'man', 'mkdir', 'rmdir', 'touch'];

const entries: ImageEntry[] = [
  // ---- system
  { path: '/bin', type: 'dir', ageMinutes: 60 * 24 * 900 },
  { path: '/etc', type: 'dir', ageMinutes: 60 * 3 },
  { path: '/etc/hostname', type: 'file', content: 'null-ops\n', ageMinutes: 60 * 24 * 200 },
  { path: '/etc/motd', type: 'file', content: MOTD, ageMinutes: 60 * 3 },
  { path: '/etc/os-release', type: 'file', content: 'NAME="NeonOS"\nVERSION="0.2"\nID=neonos\nPRETTY_NAME="NeonOS 0.2 (Null Sector build)"\n', ageMinutes: 60 * 24 * 200 },
  { path: '/etc/passwd', type: 'file', content: PASSWD, ageMinutes: 60 * 24 * 30 },
  { path: '/home', type: 'dir', ageMinutes: 60 * 24 * 30 },
  { path: '/opt', type: 'dir', ageMinutes: 60 * 24 * 30 },
  { path: '/opt/echo', type: 'dir', owner: 'echo', mode: 0o755, ageMinutes: ECHO_DORMANT },
  { path: '/opt/echo/STATUS', type: 'file', owner: 'echo', content: 'ECHO core: DORMANT\nlast heartbeat: 2089-11-03 01:58:44\n', ageMinutes: ECHO_DORMANT },
  // ECHO's core (Mission 1 "Cold Boot": reading wake.log wakes ECHO)
  { path: '/opt/echo/core', type: 'dir', owner: 'echo', mode: 0o755, ageMinutes: ECHO_DORMANT },
  { path: '/opt/echo/core/wake.log', type: 'file', owner: 'echo', content: ECHO_WAKE_LOG, ageMinutes: ECHO_DORMANT },
  { path: '/opt/echo/core/heartbeat', type: 'file', owner: 'echo', content: '0\n', ageMinutes: ECHO_DORMANT },
  { path: '/opt/echo/core/memory', type: 'dir', owner: 'echo', mode: 0o755, ageMinutes: ECHO_DORMANT },
  { path: '/opt/echo/core/memory/fragment-07.txt', type: 'file', owner: 'echo', content: '...maintenance routine 7 of 12... relay sweep... the operator is not the enemy...\n', ageMinutes: ECHO_DORMANT },
  { path: '/root', type: 'dir', mode: 0o700, ageMinutes: 60 * 24 * 30 },
  { path: '/srv', type: 'dir', ageMinutes: 60 * 5 },
  { path: '/srv/relay', type: 'dir', owner: 'operator', ageMinutes: 60 * 2 },
  { path: '/srv/relay/status.txt', type: 'file', content: 'tunnel 0: UP   hops: 3   latency: 212 ms\ntunnel 1: DOWN\n', ageMinutes: 12 },
  { path: '/tmp', type: 'dir', mode: 0o777, ageMinutes: 30 },
  { path: '/usr', type: 'dir', ageMinutes: 60 * 24 * 900 },
  { path: '/usr/bin', type: 'dir', ageMinutes: 60 * 24 * 200 },
  ...BINARIES.map((b): ImageEntry => ({ path: `/usr/bin/${b}`, type: 'file', mode: 0o755, content: `NeonOS program: ${b}\n`, ageMinutes: 60 * 24 * 200 })),
  { path: '/var', type: 'dir', ageMinutes: 60 * 24 * 30 },
  { path: '/var/log', type: 'dir', ageMinutes: ECHO_DORMANT },
  { path: '/var/log/cascade.log', type: 'file', content: CASCADE_LOG, ageMinutes: ECHO_DORMANT },

  // ---- the operator (the player)
  { path: '/home/operator', type: 'dir', owner: 'operator', ageMinutes: 40 },
  { path: '/home/operator/README.txt', type: 'file', owner: 'operator', content: README, ageMinutes: 60 * 6 },
  { path: '/home/operator/notes', type: 'dir', owner: 'operator', ageMinutes: before('2089-11-04T22:10:00Z') },
  { path: '/home/operator/notes/day-1.txt', type: 'file', owner: 'operator', content: DAY1, ageMinutes: before('2089-11-03T21:30:00Z') },
  { path: '/home/operator/notes/day-2.txt', type: 'file', owner: 'operator', content: DAY2, ageMinutes: before('2089-11-04T22:10:00Z') },
  { path: '/home/operator/.bashrc', type: 'file', owner: 'operator', content: '# NeonOS default shell settings\n', ageMinutes: 60 * 24 * 30 },

  // ---- Kestrel's home: private (a first look at permissions, taught in the Security act)
  { path: '/home/kestrel', type: 'dir', owner: 'kestrel', mode: 0o750, ageMinutes: 60 * 2 },
  { path: '/home/kestrel/plans.txt', type: 'file', owner: 'kestrel', mode: 0o600, content: 'Not for operators. Yet.\n', ageMinutes: 60 * 2 },

  // ---- the act's missions (each mission module owns its files)
  ...LIGHTS_OUT_FILES,
  ...DEAD_DROP_FILES,
  ...SIGNAL_FILES,
  ...WAY_OUT_FILES,
];

export const NULL_OPS: MachineImage = {
  hostname: 'null-ops',
  users: [
    { uid: 998, name: 'echo', gid: 998, home: '/opt/echo', shell: '/usr/sbin/nologin', fullName: 'ECHO core' },
    { uid: 1000, name: 'operator', gid: 1000, home: '/home/operator', shell: '/bin/bash', fullName: 'Null Sector operator' },
    { uid: 1001, name: 'kestrel', gid: 1001, home: '/home/kestrel', shell: '/bin/bash', fullName: 'Kestrel' },
  ],
  groups: [
    { gid: 998, name: 'echo', members: [] },
    { gid: 1000, name: 'operator', members: [] },
    { gid: 1001, name: 'kestrel', members: [] },
  ],
  entries,
  commands: BINARIES,
};

/** Shown once when the terminal first connects (like a login banner). */
export function loginBanner(motd: string): string {
  return `NeonOS 0.2 (Null Sector build) null-ops tty1\n${motd}\nLast login: Sat Nov  5 01:12 2089 from relay-0\n`;
}
