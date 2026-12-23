/**
 * The Security Facility's machines:
 *
 *   s9-gate-01   the desk at the checkpoint: who came in, and small jobs left for temporary staff
 *   s9-watch-01  the watch room: rounds, shared folders, and a great deal you may not open
 *
 * Both have Act 3's commands (whoami id groups chmod chown chgrp sudo) besides the earlier ones.
 * What's here is story and practice material; the missions bring their own files (missions/).
 * You log in as "temp", the temporary-staff account nobody closed: it is in the group staff.
 */
import type { ImageEntry, MachineImage } from '../../sim/image';
import type { SudoRule } from '../../sim/machine';
import { HIDEOUT_START } from '../hideout/null-ops';
import { DC_BINARIES } from '../datacenter/machines';

const before = (iso: string) => Math.round((HIDEOUT_START - Date.parse(iso)) / 60_000);
const DAY = 60 * 24;
const TAKEOVER = before('2089-11-03T06:00:00Z');

/** The earlier acts' programs, and the act's seven. */
export const SF_BINARIES = [...DC_BINARIES, 'chgrp', 'chmod', 'chown', 'groups', 'id', 'sudo', 'whoami'].sort();

const PEOPLE = [
  { uid: 900, name: 'warden', home: '/var/lib/warden', shell: '/usr/sbin/nologin', fullName: 'WARDEN' },
  { uid: 1000, name: 'temp', home: '/home/temp', shell: '/bin/bash', fullName: 'Temporary staff' },
  { uid: 1001, name: 'halloran', home: '/home/halloran', shell: '/bin/bash', fullName: 'R. Halloran, chief' },
  { uid: 1002, name: 'ives', home: '/home/ives', shell: '/bin/bash', fullName: 'M. Ives, watch officer' },
  { uid: 1003, name: 'duarte', home: '/home/duarte', shell: '/bin/bash', fullName: 'S. Duarte, watch' },
  { uid: 1004, name: 'bell', home: '/home/bell', shell: '/bin/bash', fullName: 'A. Bell, records' },
];
const GROUPS = [
  { gid: 900, name: 'warden', members: [] },
  ...PEOPLE.slice(1).map((p) => ({ gid: p.uid, name: p.name, members: [] })),
  { gid: 1100, name: 'staff', members: ['temp', 'halloran', 'ives', 'duarte', 'bell'] },
  { gid: 1101, name: 'watch', members: ['halloran', 'ives', 'duarte'] },
  { gid: 1102, name: 'records', members: ['halloran', 'bell'] },
  { gid: 1103, name: 'keys', members: ['halloran'] },
];
const PASSWD = ['root:x:0:0:root:/root:/bin/bash', ...PEOPLE.map((p) => `${p.name}:x:${p.uid}:${p.uid}:${p.fullName}:${p.home}:${p.shell}`)].join('\n') + '\n';
const GROUP = ['root:x:0:', ...GROUPS.map((g) => `${g.name}:x:${g.gid}:${g.members.join(',')}`)].join('\n') + '\n';

function system(hostname: string, motd: string): ImageEntry[] {
  return [
    { path: '/bin', type: 'dir', ageMinutes: DAY * 900 },
    { path: '/etc', type: 'dir', ageMinutes: DAY * 40 },
    { path: '/etc/hostname', type: 'file', content: `${hostname}\n`, ageMinutes: DAY * 700 },
    { path: '/etc/motd', type: 'file', content: motd, ageMinutes: TAKEOVER },
    { path: '/etc/os-release', type: 'file', content: 'NAME="NeonOS"\nVERSION="0.2"\nID=neonos\nPRETTY_NAME="NeonOS 0.2 (NEXUS security build)"\n', ageMinutes: DAY * 700 },
    { path: '/etc/passwd', type: 'file', content: PASSWD, ageMinutes: DAY * 60 },
    { path: '/etc/group', type: 'file', content: GROUP, ageMinutes: DAY * 60 },
    { path: '/etc/sudoers', type: 'file', mode: 0o440, content: 'If you can read this, you do not need it.\n', ageMinutes: DAY * 60 },
    { path: '/home', type: 'dir', ageMinutes: DAY * 300 },
    ...PEOPLE.slice(1).map((p): ImageEntry => ({ path: p.home, type: 'dir', owner: p.name, mode: p.name === 'temp' ? 0o755 : 0o700, ageMinutes: TAKEOVER + 60 })),
    { path: '/root', type: 'dir', mode: 0o700, ageMinutes: DAY * 300 },
    { path: '/srv', type: 'dir', ageMinutes: DAY * 300 },
    { path: '/tmp', type: 'dir', mode: 0o1777, ageMinutes: TAKEOVER },
    { path: '/usr', type: 'dir', ageMinutes: DAY * 900 },
    { path: '/usr/bin', type: 'dir', ageMinutes: DAY * 700 },
    ...SF_BINARIES.map((b): ImageEntry => ({ path: `/usr/bin/${b}`, type: 'file', mode: 0o755, content: `NeonOS program: ${b}\n`, ageMinutes: DAY * 700 })),
    { path: '/var', type: 'dir', ageMinutes: DAY * 300 },
    { path: '/var/lib', type: 'dir', ageMinutes: DAY * 300 },
    { path: '/var/lib/warden', type: 'dir', owner: 'warden', mode: 0o700, ageMinutes: TAKEOVER },
    { path: '/var/log', type: 'dir', ageMinutes: TAKEOVER },
  ];
}

const IDENTITY = { users: PEOPLE.map((p) => ({ ...p, gid: p.uid })), groups: GROUPS, commands: SF_BINARIES };

// ---------------------------------------------------------------- s9-gate-01
const GATE_MOTD = `
  S9-GATE-01  //  sector 9 security, checkpoint
  SUPERVISED BY: WARDEN     STAFF ON SITE: 0     ALARM: SILENT

  Temporary staff: your login is "temp". Your list is in  WELCOME.txt
`;
const WELCOME = `WELCOME, TEMPORARY STAFF

You are "temp". That matters here: this machine cares who you are.

  whoami        who you are
  id            your number, and the groups you are in
  ls -l         who owns each file, and who may do what with it

You are in the group  staff,  so you can read what is shared with staff.
You are not in  watch,  records  or  keys,  so do not take it personally.

Small job, if you are bored: the script  lamps.sh  in this folder tests the desk lamps.
It is yours, but it will not run until you say it may:  chmod u+x lamps.sh

There is one thing you may do with somebody else's rights. To see it:  sudo -l

-- Bell, Records
`;
const GATE_SUDO: SudoRule[] = [{ who: 'temp', run: ['/usr/bin/cat /var/log/gate/entry.log'] }];
const gateEntries: ImageEntry[] = [
  ...system('s9-gate-01', GATE_MOTD),
  { path: '/home/temp/WELCOME.txt', type: 'file', owner: 'temp', content: WELCOME, ageMinutes: DAY * 20 },
  { path: '/home/temp/lamps.sh', type: 'file', owner: 'temp', content: '#!/bin/bash\n# desk lamp test. does nothing exciting.\necho "lamp 1: ok"\necho "lamp 2: ok"\necho "lamp 3: has been replaced with a photograph of a lamp"\n', ageMinutes: DAY * 20 },
  { path: '/srv/gate', type: 'dir', group: 'staff', mode: 0o750, ageMinutes: TAKEOVER },
  { path: '/srv/gate/duties.txt', type: 'file', group: 'staff', mode: 0o640, content: 'mornings   duarte\nevenings   ives\nnights     ives, or whoever is awake\ntemp       wait for instructions\n', ageMinutes: DAY * 6 },
  { path: '/srv/gate/visitors.txt', type: 'file', owner: 'duarte', group: 'watch', mode: 0o640, content: 'October: 0 visitors. 11 deliveries. 1 cat.\n', ageMinutes: DAY * 5 },
  { path: '/srv/gate/badges', type: 'dir', owner: 'halloran', group: 'watch', mode: 0o750, ageMinutes: DAY * 12 },
  { path: '/srv/gate/badges/lost.txt', type: 'file', owner: 'halloran', group: 'watch', mode: 0o640, content: '0388 not returned\n', ageMinutes: DAY * 3 },
  { path: '/var/log/gate', type: 'dir', group: 'watch', ageMinutes: TAKEOVER },
  { path: '/var/log/gate/public.log', type: 'file', content: '2089-11-03 06:00:00 notice: staff dismissed\n2089-11-03 06:00:01 notice: accounts scheduled for closing\n2089-11-03 06:00:01 error: account "temp" has no supervisor to confirm. skipped\n', ageMinutes: TAKEOVER },
  { path: '/var/log/gate/entry.log', type: 'file', group: 'watch', mode: 0o640, content: '2089-10-31 23:57 in   badge 1002 (ives) + 1 without badge\n2089-11-02 23:47 all  WARDEN override\n2089-11-03 04:12 out  badge ---- + 1 without badge, by the lift\n2089-11-03 05:58 out  badge 1002 (ives)\n2089-11-03 05:59 out  badge 1003 (duarte)\n2089-11-03 06:31 out  badge 1004 (bell)\n', ageMinutes: TAKEOVER - 31 },
];

// ---------------------------------------------------------------- s9-watch-01
const WATCH_MOTD = `
  S9-WATCH-01  //  sector 9 security, watch room
  CAMERAS: 6 of 8     CELLS OCCUPIED: 0 of 6     SUPERVISED BY: WARDEN

  Shared folder: /srv/shared     Drop folder: /srv/drop
`;
/**
 * What temporary staff may borrow here (Mission 4 and 5). Whole paths for the two things that change
 * owner, so the rules can't be stretched to anything else.
 */
const WATCH_SUDO: SudoRule[] = [
  { who: 'temp', as: ['halloran'], run: ['/usr/bin/ls', '/usr/bin/cat'] },
  { who: 'temp', run: ['/usr/bin/chown temp /srv/evidence/cell-3.slip', '/usr/bin/chown temp /srv/keyroom/ring/key-07'] },
];
const watchEntries: ImageEntry[] = [
  ...system('s9-watch-01', WATCH_MOTD),
  { path: '/home/temp/note.txt', type: 'file', owner: 'temp', content: 'If you are filling in for the night watch: do not touch the cells.\nThings for the next shift go in /srv/drop. Everyone can put something in,\nand nobody can take out what is not theirs. Look at the last letter of  ls -ld /srv/drop\n', ageMinutes: DAY * 9 },
  { path: '/srv/drop', type: 'dir', mode: 0o1777, ageMinutes: TAKEOVER + 40 },
  { path: '/srv/drop/for-duarte.txt', type: 'file', owner: 'ives', content: 'Your turn to feed the cat.\n', ageMinutes: DAY * 4 },
  { path: '/srv/drop/for-ives.txt', type: 'file', owner: 'duarte', content: 'It is not our cat.\n', ageMinutes: DAY * 3 },
  { path: '/srv/shared', type: 'dir', group: 'staff', mode: 0o2775, ageMinutes: TAKEOVER + 90 },
  { path: '/srv/shared/rounds.txt', type: 'file', owner: 'ives', group: 'staff', mode: 0o664, content: '22:00 all quiet\n00:00 all quiet\n02:00 cell 3 is singing\n04:00 all quiet\n', ageMinutes: before('2089-11-02T04:05:00Z') },
  { path: '/srv/watch', type: 'dir', group: 'watch', mode: 0o2750, ageMinutes: TAKEOVER },
  { path: '/srv/watch/incidents.txt', type: 'file', owner: 'ives', group: 'watch', mode: 0o640, content: '2 Nov 22:40: cell 3 opened from the key room. Not by us. I am writing this down\nbecause nobody will believe me: the building did it.\n', ageMinutes: before('2089-11-03T00:10:00Z') },
  { path: '/srv/cells', type: 'dir', owner: 'warden', mode: 0o700, ageMinutes: TAKEOVER },
  { path: '/var/log/watch.log', type: 'file', content: '2089-11-02 23:47:02 cameras: 2 of 8 lost\n2089-11-03 04:10:44 cell 3: opened by key room\n2089-11-03 06:00:00 watch dismissed\n', ageMinutes: TAKEOVER },
];

export const GATE_01: MachineImage = { hostname: 's9-gate-01', entries: gateEntries, sudoers: GATE_SUDO, ...IDENTITY };
export const WATCH_01: MachineImage = { hostname: 's9-watch-01', entries: watchEntries, sudoers: WATCH_SUDO, ...IDENTITY };

export const SF_TERMINALS: Readonly<Record<string, { image: MachineImage; title: string }>> = {
  sf_gate_terminal: { image: GATE_01, title: 'checkpoint' },
  sf_watch_terminal: { image: WATCH_01, title: 'watch room' },
};

export function sfBanner(host: string, motd: string): string {
  return `NeonOS 0.2 (NEXUS security build) ${host} ttyS0\n${motd}\nLast login: Thu Nov  3 05:52 2089 from ${host === 's9-gate-01' ? 's9-watch-01' : 's9-gate-01'}\n`;
}

/** What ECHO says beside a terminal here while no mission runs on it. */
export const SF_ECHO: Readonly<Record<string, string[]>> = {
  's9-gate-01': [
    'We’re inside NEXUS’s own house now. This machine cares who you are, so start there: whoami, then id.',
    'Bell’s WELCOME.txt explains the rest: cat WELCOME.txt. There’s a script to wake up, and one file you may read with somebody else’s rights. sudo -l lists it.',
  ],
  's9-watch-01': [
    'The watch’s own terminal. Most of it is shared with a group you aren’t in. Compare: ls -l /srv, then id.',
    'Try a few doors and read what the machine says. Being refused is safe, and every refusal tells you which rule stopped you.',
  ],
};
