/**
 * The Network District's machines, and the wires between them:
 *
 *   s9-kiosk     10.20.1.10   the city information kiosk in the street
 *   s9-radio     10.20.1.20   the radio shop's computer; a second card to the old set on the bench, switched off
 *   noodles      10.20.1.30   the stall's till: answers ping, nothing else
 *   s9-exchange  10.20.1.1 and 10.20.8.1   the router between the street and the junction
 *   junction-8   10.20.8.8    lets in only who brings a key it knows: Kestrel's. A second card to the lamps' back door
 *   s9-lamps     10.20.8.40   in everybody's /etc/hosts, and not there: its card to the junction is switched off
 *                10.44.8.2    its back door, wired to junction 8 and nothing else
 *   old-set      10.44.0.2    behind the radio shop's second card
 *
 * The first three have terminals; the others are reached over the network or not at all. You are
 * "runner" on those, the login Null Sector's couriers use, and "kestrel" on junction-8 and s9-lamps. What the
 * act's operations put on them is in missions/.
 */
import type { ImageEntry, MachineImage } from '../../sim/image';
import type { NetSpec } from '../../sim/network/network';
import type { SudoRule } from '../../sim/machine';
import { playKey, privateKeyFile } from '../../sim/network/keys';
import { HIDEOUT_START } from '../hideout/null-ops';
import { SF_BINARIES } from '../security/machines';

const before = (iso: string) => Math.round((HIDEOUT_START - Date.parse(iso)) / 60_000);
const DAY = 60 * 24;
const CUT = before('2089-11-03T06:00:00Z');

/** The earlier acts' programs, and this act's six. */
export const ND_BINARIES = [...SF_BINARIES, 'hostname', 'ip', 'ping', 'scp', 'ssh', 'ssh-keygen'].sort();

const HOME = '/home/runner';
/** The public key of a login, as its .pub file has it. */
export const keyOf = (user: string, host: string) => `${playKey(`${user} on ${host}`)} ${user}@${host}`;
const key = (host: string) => keyOf('runner', host);
/** The first key Kestrel ever made. It is the only one junction 8 knows. */
export const KESTREL_KEY = `${playKey('kestrel 2083')} kestrel@home`;

const HOSTS = (self: string) => `127.0.0.1    localhost
127.0.1.1    ${self}

# Cable Street
10.20.1.1    s9-exchange exchange
10.20.1.10   s9-kiosk kiosk
10.20.1.20   s9-radio radio
10.20.1.30   noodles

# the junction, past the exchange
10.20.8.8    junction-8 j8
10.20.8.40   s9-lamps lamps
`;

/** A login's .ssh folder: its own key, and the keys that open it. */
export function sshFiles(user: string, host: string, accepts: readonly string[]): ImageEntry[] {
  const dir = `/home/${user}/.ssh`;
  const age = { owner: user, ageMinutes: DAY * 7 };
  return [
    { path: dir, type: 'dir', mode: 0o700, ...age },
    { path: `${dir}/id_ed25519`, type: 'file', mode: 0o600, content: privateKeyFile(keyOf(user, host)), ...age },
    { path: `${dir}/id_ed25519.pub`, type: 'file', content: `${keyOf(user, host)}\n`, ...age },
    ...(accepts.length ? [{ path: `${dir}/authorized_keys`, type: 'file' as const, mode: 0o600, content: accepts.map((k) => `${k}\n`).join(''), ...age }] : []),
  ];
}

interface Person { uid: number; name: string; full: string }
const RUNNER: Person = { uid: 1000, name: 'runner', full: 'Courier' };

function base(hostname: string, motd: string, people: Person[], extra: string, keys: string[]): ImageEntry[] {
  const all = [RUNNER, ...people];
  return [
    { path: '/bin', type: 'dir', ageMinutes: DAY * 900 },
    { path: '/etc', type: 'dir', ageMinutes: DAY * 40 },
    { path: '/etc/hostname', type: 'file', content: `${hostname}\n`, ageMinutes: DAY * 700 },
    { path: '/etc/hosts', type: 'file', content: HOSTS(hostname) + extra, ageMinutes: DAY * 60 },
    { path: '/etc/motd', type: 'file', content: motd, ageMinutes: CUT },
    { path: '/etc/os-release', type: 'file', content: 'NAME="NeonOS"\nVERSION="0.2"\nID=neonos\nPRETTY_NAME="NeonOS 0.2 (city build)"\n', ageMinutes: DAY * 700 },
    { path: '/etc/passwd', type: 'file', content: ['root:x:0:0:root:/root:/bin/bash', ...all.map((p) => `${p.name}:x:${p.uid}:${p.uid}:${p.full}:/home/${p.name}:/bin/bash`)].join('\n') + '\n', ageMinutes: DAY * 60 },
    { path: '/etc/group', type: 'file', content: ['root:x:0:', ...all.map((p) => `${p.name}:x:${p.uid}:`)].join('\n') + '\n', ageMinutes: DAY * 60 },
    { path: '/home', type: 'dir', ageMinutes: DAY * 300 },
    ...all.map((p): ImageEntry => ({ path: `/home/${p.name}`, type: 'dir', owner: p.name, mode: p.uid === 1000 ? 0o755 : 0o700, ageMinutes: DAY * 7 })),
    ...sshFiles('runner', hostname, keys.map(key)),
    { path: '/root', type: 'dir', mode: 0o700, ageMinutes: DAY * 300 },
    { path: '/srv', type: 'dir', ageMinutes: DAY * 300 },
    { path: '/tmp', type: 'dir', mode: 0o1777, ageMinutes: CUT },
    { path: '/usr', type: 'dir', ageMinutes: DAY * 900 },
    { path: '/usr/bin', type: 'dir', ageMinutes: DAY * 700 },
    ...ND_BINARIES.map((b): ImageEntry => ({ path: `/usr/bin/${b}`, type: 'file', mode: 0o755, content: `NeonOS program: ${b}\n`, ageMinutes: DAY * 700 })),
    { path: '/var', type: 'dir', ageMinutes: DAY * 300 },
    { path: '/var/log', type: 'dir', ageMinutes: CUT },
  ];
}

const identity = (people: Person[]) => ({
  users: [RUNNER, ...people].map((p) => ({ uid: p.uid, name: p.name, gid: p.uid, home: `/home/${p.name}`, shell: '/bin/bash', fullName: p.full })),
  groups: [RUNNER, ...people].map((p) => ({ gid: p.uid, name: p.name, members: [] })),
  commands: ND_BINARIES,
});

/** The machines with terminals, whose logins open to each other. */
export const TRIO = ['s9-kiosk', 's9-radio', 's9-exchange'];
const TEODORA: Person = { uid: 1001, name: 'teodora', full: 'T. Marsh, night operator' };
const KESTREL: Person = { uid: 1001, name: 'kestrel', full: 'k' };
const JUNO: Person = { uid: 1001, name: 'juno', full: 'Juno, radio repair' };
const file = (path: string, content: string, ageMinutes: number, owner?: string): ImageEntry => ({ path, type: 'file', content, ageMinutes, ...(owner ? { owner } : {}) });

// ---------------------------------------------------------------- s9-kiosk
const KIOSK: MachineImage = {
  hostname: 's9-kiosk',
  ...identity([]),
  entries: [
    ...base('s9-kiosk', `
  S9-KIOSK  //  Sector 9 city information, Cable Street
  NETWORK: PARTLY     WEATHER: YES

  New here? Read  WELCOME.txt
`, [], '', TRIO),
    file(`${HOME}/WELCOME.txt`, `WELCOME TO CABLE STREET

This kiosk is one machine. There are others, and wires between them.

  hostname             which machine you are on
  ip -br addr          its network cards and addresses
  cat /etc/hosts       the names it knows
  ping -c 2 radio      ask another machine if it is there
  ssh radio            go and work on it   (exit  brings you back)
  scp FILE radio:      send it a file

Your key opens the kiosk, the radio shop and the exchange. If a machine says
"Permission denied", it is there, and it does not know you.
`, DAY * 7, 'runner'),
    { path: '/srv/city', type: 'dir', ageMinutes: DAY * 30 },
    file('/srv/city/news.txt', '3 Nov: the districts have been separated for your safety.\n3 Nov: this is only for one night.\n4 Nov: this is only for one more night.\n', 60 * 4),
    file('/srv/city/map.txt', 'lift -> Cable Street -> archway -> junction 8\neast: telephone exchange     west: radio repair, noodles\n', DAY * 200),
    file('/var/log/kiosk.log', '2089-11-03 04:12:20 question at the screen: "which way is junction 8"\n2089-11-03 06:00:01 lost: s9-lamps\n2089-11-03 06:00:01 lost: mainframe\n', CUT),
  ],
};

// ---------------------------------------------------------------- s9-radio
const RADIO_SUDO: SudoRule[] = [{ who: 'runner', run: ['/usr/bin/ip link set eth1 up', '/usr/bin/ip link set eth1 down'] }];
const RADIO: MachineImage = {
  hostname: 's9-radio',
  ...identity([JUNO]),
  sudoers: RADIO_SUDO,
  entries: [
    ...base('s9-radio', `
  S9-RADIO  //  Juno's radio repair
  If it has a wire in it, I can fix it. If it has feelings, sit down.
`, [JUNO], '\n# on the bench\n10.44.0.2    old-set\n', TRIO),
    file(`${HOME}/bench.txt`, `The big old set on the bench has a network card. I gave it one. Don't ask.

It hangs on this machine's SECOND card, eth1, and I keep that switched off,
because the set talks at night.

  ip -br addr                    eth1 is DOWN
  sudo ip link set eth1 up       now it isn't
  ping -c 1 old-set              see?

-- Juno
`, DAY * 5, 'runner'),
    { path: '/srv/repairs', type: 'dir', ageMinutes: DAY * 2 },
    file('/srv/repairs/october.txt', 'toaster (not a radio)\nradio\nradio\nradio that was a bomb. returned to sender\nradio\n', DAY * 6),
    file('/srv/repairs/november.txt', '3 Nov  long-wave receiver for the lady in the uniform coat. she paid with a swan\n', DAY * 2),
    file('/var/log/heard.log', '04:10 eight notes\n04:10 eight notes\n04:10 eight notes, and somebody laughed\n', DAY * 1),
  ],
};

// ---------------------------------------------------------------- s9-exchange
const EXCHANGE: MachineImage = {
  hostname: 's9-exchange',
  ...identity([TEODORA]),
  entries: [
    ...base('s9-exchange', `
  S9-EXCHANGE  //  Sector 9 telephone exchange
  One foot in every street. Mind the cables.
`, [TEODORA], '', TRIO),
    file(`${HOME}/night-shift.txt`, `If you are reading this I have gone home on foot, like everybody.

This machine is a ROUTER: it has a card in the street and a card at the junction,
and it passes on what comes from one side for the other.

  ip -br addr        both feet
  ip route           which way everything goes
  ip route get 10.20.8.8

The road to the towers used to be in that table. WARDEN took it out.

-- Teodora
`, DAY * 7, 'runner'),
    { path: '/srv/exchange', type: 'dir', ageMinutes: DAY * 7 },
    file('/srv/exchange/streets.txt', '10.20.1.0/24   Cable Street\n10.20.8.0/24   the junction\n10.20.9.0/24   the towers (no road since 3 Nov)\n', CUT),
    file('/var/log/router.log', '2089-11-03 06:00:00 route to 10.20.9.0/24 deleted by warden\n2089-11-04 04:10:02 junction-8 -> everywhere: 8 packets\n', 60 * 22),
  ],
};

// ---------------------------------------------------------------- reached only over the wires
const NOODLES: MachineImage = { hostname: 'noodles', ...identity([]), entries: base('noodles', '', [], '', []) };
const JUNCTION: MachineImage = {
  hostname: 'junction-8',
  ...identity([KESTREL]),
  entries: [
    ...base('junction-8', '\n  junction-8. you are early.\n', [KESTREL], '\n# the back door, one wire, nobody else is on it\n10.44.8.2    lamps-back\n', []),
    ...sshFiles('kestrel', 'junction-8', [KESTREL_KEY]),
    { path: '/srv/junction', type: 'dir', owner: 'kestrel', ageMinutes: DAY * 3 },
  ],
};
/** Only what brings the lamps back: the card's switch, and the road home. The back door can't be shut from inside. */
const LAMPS_SUDO: SudoRule[] = [{ who: 'kestrel', run: ['/usr/bin/ip link set eth0 up', '/usr/bin/ip link set eth0 down', '/usr/bin/ip route add default *', '/usr/bin/ip route replace default *', '/usr/bin/ip route del default*'] }];
const LAMPS: MachineImage = {
  hostname: 's9-lamps',
  ...identity([KESTREL]),
  sudoers: LAMPS_SUDO,
  entries: [
    ...base('s9-lamps', '\n  S9-LAMPS  //  street lighting, sector 9\n  LAMPS: off     ORDERED BY: warden     LAST VISITOR: nobody\n', [KESTREL], '', []),
    ...sshFiles('kestrel', 's9-lamps', [keyOf('kestrel', 'junction-8')]),
  ],
};
const OLD_SET: MachineImage = {
  hostname: 'old-set',
  ...identity([]),
  entries: [
    ...base('old-set', '\n  hello juno. it is dark in here when you are away.\n', [], '', ['s9-radio']),
    file(`${HOME}/tonight.txt`, '104.6 MHz, 04:10. eight notes. the same eight as always:\nup up down up, down down up down.\ni think it is not a song. i think it is a name.\n', DAY * 1, 'runner'),
  ],
};

export const ND_IMAGES: readonly MachineImage[] = [KIOSK, RADIO, EXCHANGE, NOODLES, JUNCTION, LAMPS, OLD_SET];

const card = (name: string, segment: string, addr: string, up = true) => ({
  name, segment, addr, up,
  mac: `02:4e:${addr.split('/')[0]!.split('.').map((n) => Number(n).toString(16).padStart(2, '0')).join(':')}`,
});
const VIA_EXCHANGE = (gate: string) => [{ to: 'default', via: gate, dev: 'eth0' }];

/** Every machine's cards, addresses and roads when the player arrives. */
export const ND_NET: Readonly<Record<string, NetSpec>> = {
  's9-kiosk': { interfaces: [card('eth0', 'street', '10.20.1.10/24')], routes: VIA_EXCHANGE('10.20.1.1'), ports: [22] },
  's9-radio': { interfaces: [card('eth0', 'street', '10.20.1.20/24'), card('eth1', 'bench', '10.44.0.1/24', false)], routes: VIA_EXCHANGE('10.20.1.1'), ports: [22] },
  's9-exchange': { interfaces: [card('eth0', 'street', '10.20.1.1/24'), card('eth1', 'junction', '10.20.8.1/24')], forwarding: true, ports: [22] },
  noodles: { interfaces: [card('eth0', 'street', '10.20.1.30/24')], routes: VIA_EXCHANGE('10.20.1.1') },
  'junction-8': { interfaces: [card('eth0', 'junction', '10.20.8.8/24'), card('eth1', 'backdoor', '10.44.8.1/24')], routes: VIA_EXCHANGE('10.20.8.1'), ports: [22] },
  's9-lamps': { interfaces: [card('eth0', 'junction', '10.20.8.40/24', false), card('eth1', 'backdoor', '10.44.8.2/24')], ports: [22] },
  'old-set': { interfaces: [card('eth0', 'bench', '10.44.0.2/24')], ports: [22] },
};
/** One-way milliseconds of each cable. */
export const ND_LATENCY: Readonly<Record<string, number>> = { street: 0.3, junction: 1.1, bench: 0.15, backdoor: 0.2 };

export const ND_TERMINALS: Readonly<Record<string, { image: MachineImage; title: string }>> = {
  nd_kiosk_terminal: { image: KIOSK, title: 'city kiosk' },
  nd_exchange_terminal: { image: EXCHANGE, title: 'telephone exchange' },
  nd_shop_terminal: { image: RADIO, title: 'radio shop' },
};

export function ndBanner(host: string, motd: string): string {
  return `NeonOS 0.2 (city build) ${host} ttyS0\n${motd}\nLast login: Thu Nov  3 05:41 2089\n`;
}

/** What ECHO says beside a terminal here while no mission runs on it. */
export const ND_ECHO: Readonly<Record<string, string[]>> = {
  's9-kiosk': [
    'Open air, and rain. And for the first time, more than one machine we can talk to: cat WELCOME.txt, then ping -c 2 radio.',
    'ssh radio takes you there without getting wet. Watch the prompt: the name after the @ is where you are. exit brings you back.',
  ],
  's9-radio': [
    'Juno’s bench.txt has a puzzle in it: a machine behind a network card that is switched off. sudo -l shows what you may switch.',
    'You can fetch files from here too: scp exchange:/srv/exchange/streets.txt . (the dot is “here”).',
  ],
  's9-exchange': [
    'A router: one machine in two networks. ip -br addr shows both cards, ip route shows who goes where.',
    'A machine that turns down your key isn’t broken. Somebody there decides who comes in: the list is ~/.ssh/authorized_keys. Yours is worth a look.',
  ],
};
