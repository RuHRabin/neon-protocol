/**
 * The Data Center's machines. Two of them still answer on battery power:
 *
 *   s9-store-03  the storage server on the crash cart in the server hall: years of archives
 *   s9-noc-01    the operations room's workstation: the site's logs and shift notes
 *
 * Both have the act's commands installed (cp mv rm find grep) besides the Hideout's. What's here is
 * story and practice material; the files the missions need arrive with the missions.
 * You log in as "tech", the night shift's shared account: it owns its own folders, and nothing else.
 */
import type { ImageEntry, MachineImage } from '../../sim/image';
import { HIDEOUT_START } from '../hideout/null-ops';

const before = (iso: string) => Math.round((HIDEOUT_START - Date.parse(iso)) / 60_000);
const DAY = 60 * 24;
const CASCADE = before('2089-11-02T23:47:00Z');

/** Programs on every Data Center machine: the Hideout's seven, and the act's five. */
export const DC_BINARIES = ['cat', 'clear', 'cp', 'find', 'grep', 'ls', 'man', 'mkdir', 'mv', 'rm', 'rmdir', 'touch'];

const PASSWD = `root:x:0:0:root:/root:/bin/bash
nexus:x:900:900:NEXUS site agent:/var/lib/nexus:/usr/sbin/nologin
tech:x:1000:1000:Night shift (shared):/home/tech:/bin/bash
`;

function system(hostname: string, motd: string): ImageEntry[] {
  return [
    { path: '/bin', type: 'dir', ageMinutes: DAY * 900 },
    { path: '/etc', type: 'dir', ageMinutes: DAY * 40 },
    { path: '/etc/hostname', type: 'file', content: `${hostname}\n`, ageMinutes: DAY * 700 },
    { path: '/etc/motd', type: 'file', content: motd, ageMinutes: DAY * 40 },
    { path: '/etc/os-release', type: 'file', content: 'NAME="NeonOS"\nVERSION="0.2"\nID=neonos\nPRETTY_NAME="NeonOS 0.2 (NEXUS site build)"\n', ageMinutes: DAY * 700 },
    { path: '/etc/passwd', type: 'file', content: PASSWD, ageMinutes: DAY * 300 },
    { path: '/home', type: 'dir', ageMinutes: DAY * 300 },
    { path: '/home/tech', type: 'dir', owner: 'tech', ageMinutes: CASCADE + 30 },
    { path: '/root', type: 'dir', mode: 0o700, ageMinutes: DAY * 300 },
    { path: '/srv', type: 'dir', ageMinutes: DAY * 300 },
    { path: '/tmp', type: 'dir', mode: 0o777, ageMinutes: CASCADE },
    { path: '/usr', type: 'dir', ageMinutes: DAY * 900 },
    { path: '/usr/bin', type: 'dir', ageMinutes: DAY * 700 },
    ...DC_BINARIES.map((b): ImageEntry => ({ path: `/usr/bin/${b}`, type: 'file', mode: 0o755, content: `NeonOS program: ${b}\n`, ageMinutes: DAY * 700 })),
    { path: '/var', type: 'dir', ageMinutes: DAY * 300 },
    { path: '/var/lib', type: 'dir', ageMinutes: DAY * 300 },
    { path: '/var/lib/nexus', type: 'dir', owner: 'nexus', mode: 0o700, ageMinutes: CASCADE },
    { path: '/var/log', type: 'dir', ageMinutes: CASCADE },
  ];
}

const USERS: Pick<MachineImage, 'users' | 'groups' | 'commands'> = {
  users: [
    { uid: 900, name: 'nexus', gid: 900, home: '/var/lib/nexus', shell: '/usr/sbin/nologin', fullName: 'NEXUS site agent' },
    { uid: 1000, name: 'tech', gid: 1000, home: '/home/tech', shell: '/bin/bash', fullName: 'Night shift (shared)' },
  ],
  groups: [
    { gid: 900, name: 'nexus', members: [] },
    { gid: 1000, name: 'tech', members: [] },
  ],
  commands: DC_BINARIES,
};

// ---------------------------------------------------------------- s9-store-03
const STORE_MOTD = `
  S9-STORE-03  //  sector 9 archive storage
  POWER: BATTERY 38%     DISKS: 6 of 24 online

  Night shift: the login is "tech". Yes, still. Nobody has fixed that.
  New to this machine? Type:  cat README.txt
`;
const STORE_README = `If you are reading this, you are standing at the crash cart in row C.

This server keeps the sector's archive in /srv/archive, one folder per year.
It is a mess. Things get dropped in /srv/inbox and nobody files them.

This machine has tools the smaller terminals don't:
  cp FILE COPY        make a copy
  mv OLD NEW          move or rename
  rm FILE             remove (there is no undo and no bin: look twice)
  find PLACE -name N  look for files by name
  grep WORD FILE      look for words inside files

Read about any of them with "man", for example: man find

-- Oren, nights
`;

const DISTRICTS = ['docks', 'harrow', 'lowline', 'mercer'];
const archive: ImageEntry[] = [2086, 2087, 2088, 2089].flatMap((year, yi) => {
  const age = before(`${year}-11-01T08:00:00Z`);
  return [
    { path: `/srv/archive/${year}`, type: 'dir', owner: 'tech', ageMinutes: Math.max(age, CASCADE) } as ImageEntry,
    { path: `/srv/archive/${year}/census.txt`, type: 'file', owner: 'tech', content: `Sector 9 census ${year}\nresidents: ${412_300 - yi * 9_140}\nregistered terminals: ${88_200 + yi * 31_400}\nunregistered terminals found: ${41 + yi * 212}\n`, ageMinutes: Math.max(age, CASCADE) } as ImageEntry,
    ...DISTRICTS.map((d, di): ImageEntry => ({
      path: `/srv/archive/${year}/power-${d}.csv`,
      type: 'file',
      owner: 'tech',
      content: `month,megawatts\n${['jan', 'apr', 'jul', 'oct'].map((m, mi) => `${m},${(18 + di * 7 + yi * 2 + ((mi * 5 + di) % 6)).toFixed(1)}`).join('\n')}\n`,
      ageMinutes: Math.max(age, CASCADE),
    })),
  ];
});

const storeEntries: ImageEntry[] = [
  ...system('s9-store-03', STORE_MOTD),
  { path: '/home/tech/README.txt', type: 'file', owner: 'tech', content: STORE_README, ageMinutes: DAY * 60 },
  { path: '/home/tech/todo.txt', type: 'file', owner: 'tech', content: 'free up the inbox\ncopy the 2089 archive to tape\nask Mira why the vault got its own power line\nask Mira again\n', ageMinutes: CASCADE + 95 },
  { path: '/srv/archive', type: 'dir', owner: 'tech', ageMinutes: CASCADE },
  ...archive,
  { path: '/srv/archive/2089/relay-map.txt', type: 'file', owner: 'tech', content: 'relay 1   harrow     ok\nrelay 2   docks      ok\nrelay 3   lowline    WARDEN\nrelay 4   mercer     ok\nrelay 5   lowline    WARDEN\nrelay 14  this site  WARDEN\n', ageMinutes: CASCADE + 12 },
  { path: '/srv/inbox', type: 'dir', owner: 'tech', ageMinutes: CASCADE + 5 },
  { path: '/srv/inbox/census (copy).txt', type: 'file', owner: 'tech', content: 'Sector 9 census 2088\nresidents: 394020\nregistered terminals: 151000\nunregistered terminals found: 465\n', ageMinutes: DAY * 9 },
  { path: '/srv/inbox/cam-04.tmp', type: 'file', owner: 'tech', content: 'partial upload\n', ageMinutes: DAY * 3 },
  { path: '/srv/inbox/cam-07.tmp', type: 'file', owner: 'tech', content: 'partial upload\n', ageMinutes: DAY * 3 },
  { path: '/srv/inbox/cam-11.tmp', type: 'file', owner: 'tech', content: 'partial upload\n', ageMinutes: DAY * 2 },
  { path: '/srv/inbox/note-from-mira.txt', type: 'file', owner: 'tech', content: 'Oren,\n\nThe vault pulls more power than the rest of the hall together, and it is not\non any plan I can find. I asked. I was told to stop asking.\n\nIf I am not in on Tuesday, copy what you can and get it out of the building.\n\nM.\n', ageMinutes: before('2089-10-31T16:20:00Z') },
  {
    path: '/var/log/storage.log', type: 'file', ageMinutes: CASCADE,
    content: ['2089-11-02 21:10:15 disk[04]: read errors, retrying', '2089-11-02 22:58:02 inbox: 3 partial uploads left behind', '2089-11-02 23:46:52 warden[7]: integrity check FAILED on relay 14', '2089-11-02 23:47:01 power: mains lost, running on battery', '2089-11-02 23:47:06 disk[07-24]: parked to save power', '2089-11-02 23:52:44 warden[7]: archive locked for review', '2089-11-02 23:53:10 tech: archive unlocked by hand'].join('\n') + '\n',
  },
];

// ---------------------------------------------------------------- s9-noc-01
const NOC_MOTD = `
  S9-NOC-01  //  sector 9 data center, operations room
  RACKS UP: 9 of 80     COOLING: 1 of 3     STAFF ON SITE: 0

  Login: tech        Site logs: /var/log/site
`;

/** A site log: mostly routine lines, a few that matter. */
function siteLog(name: string, lines: [string, string][]): ImageEntry {
  return { path: `/var/log/site/${name}.log`, type: 'file', content: lines.map(([t, m]) => `2089-11-02 ${t} ${m}`).join('\n') + '\n', ageMinutes: CASCADE - 20 };
}

const nocEntries: ImageEntry[] = [
  ...system('s9-noc-01', NOC_MOTD),
  { path: '/home/tech/shift-notes', type: 'dir', owner: 'tech', ageMinutes: CASCADE + 60 },
  { path: '/home/tech/shift-notes/2089-10-30.txt', type: 'file', owner: 'tech', content: 'Quiet. Cooling unit 2 rattles again.\nThe vault drew 40 kW all night with nothing booked in it.\n', ageMinutes: before('2089-10-31T06:00:00Z') },
  { path: '/home/tech/shift-notes/2089-10-31.txt', type: 'file', owner: 'tech', content: 'Two men from NEXUS went into the vault at 02:10 and came out at 05:40.\nThey asked for my badge number. I asked for theirs. They left.\n', ageMinutes: before('2089-11-01T06:00:00Z') },
  { path: '/home/tech/shift-notes/2089-11-01.txt', type: 'file', owner: 'tech', content: 'Mira did not come in.\nSomeone has renamed half the logs on store-03. I am going to find out who.\n', ageMinutes: before('2089-11-02T06:00:00Z') },
  { path: '/var/log/site', type: 'dir', ageMinutes: CASCADE - 20 },
  siteLog('access', [['21:02:11', 'badge 0417 (oren) server hall'], ['21:40:30', 'badge 0417 (oren) tape archive'], ['22:15:09', 'badge ---- relay vault'], ['22:58:47', 'badge ---- relay vault'], ['23:41:20', 'badge 0417 (oren) operations room'], ['23:47:01', 'all doors: WARDEN override'], ['23:49:33', 'badge 0417 (oren) DENIED main exit'], ['23:58:02', 'service corridor opened by hand']]),
  siteLog('cooling', [['20:00:00', 'unit 1 ok  unit 2 ok  unit 3 ok'], ['22:00:00', 'unit 1 ok  unit 2 WARN vibration  unit 3 ok'], ['23:47:01', 'unit 1 lost power'], ['23:47:01', 'unit 2 lost power'], ['23:47:02', 'unit 3 on battery, fan only'], ['23:59:00', 'hall temperature 19 C and falling']]),
  siteLog('power', [['20:00:00', 'mains 3.1 MW'], ['23:46:58', 'relay vault 412 kW'], ['23:47:01', 'mains lost'], ['23:47:01', 'relay vault 412 kW (own line)'], ['23:47:03', 'battery hall carrying 9 racks']]),
  siteLog('warden', [['23:46:52', 'WARDEN relay 14: integrity check FAILED'], ['23:47:00', 'WARDEN PROTOCOL ACTIVE'], ['23:47:04', 'relay 14 is now primary for sector 9'], ['23:52:30', 'tracing unregistered terminals'], ['23:59:59', 'site marked ABANDONED, staff list closed']]),
  { path: '/srv/reports', type: 'dir', owner: 'tech', ageMinutes: DAY * 30 },
  { path: '/srv/reports/monthly-10.txt', type: 'file', owner: 'tech', content: 'October: 4 disk failures, 1 cooling alarm, 0 visitors signed in.\n(The vault does not sign in.)\n', ageMinutes: DAY * 5 },
];

export const STORE_03: MachineImage = { hostname: 's9-store-03', entries: storeEntries, ...USERS };
export const NOC_01: MachineImage = { hostname: 's9-noc-01', entries: nocEntries, ...USERS };

/** Which machine each Data Center terminal logs into. */
export const DC_TERMINALS: Readonly<Record<string, { image: MachineImage; title: string }>> = {
  dc_store_terminal: { image: STORE_03, title: 'archive storage' },
  dc_noc_terminal: { image: NOC_01, title: 'operations room' },
};

export const DC_MACHINES: Readonly<Record<string, MachineImage>> = { 's9-store-03': STORE_03, 's9-noc-01': NOC_01 };

export function dcBanner(host: string, motd: string): string {
  return `NeonOS 0.2 (NEXUS site build) ${host} ttyS0\n${motd}\nLast login: Wed Nov  2 23:41 2089 from s9-noc-01\n`;
}

/** What ECHO says beside a Data Center terminal while no mission runs there. */
export const DC_ECHO: Readonly<Record<string, string[]>> = {
  's9-store-03': [
    'I’m still with you, through the relay. This is an old storage server, on battery.',
    'It has five commands the ops terminal doesn’t: cp, mv, rm, find and grep. Oren’s README explains them in a few lines: cat README.txt',
    'You own the archive and the inbox here. rm really removes things, and there is no bin to get them back from.',
  ],
  's9-noc-01': [
    'The operations room’s own workstation. Every door, fan and watt in this building was written down here.',
    'The site’s logs are in /var/log/site. To look for one word in all of them: grep vault /var/log/site/*.log',
    'You can read the logs but not change them: they belong to root.',
  ],
};
