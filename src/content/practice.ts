/**
 * The codex sandbox's own little network, to practise ip, ping, ssh and scp on. Made fresh each
 * time the sandbox opens and never saved. Not part of the story's machines.
 *
 *   console (you) ── street ── gate ── tower ── board
 *        │                └── kiosk
 *        └── yard (cable plugged in, interface down) ── yard-cam
 */
import { buildMachine, type ImageEntry, type MachineImage } from '../sim/image';
import type { Clock, Machine } from '../sim/machine';
import { Network, type NetSpec } from '../sim/network/network';
import { playKey, privateKeyFile } from '../sim/network/keys';
import { ROOT } from '../sim/vfs';

const HOSTS = (self: string) =>
  `127.0.0.1 localhost\n127.0.1.1 ${self}\n\n# the practice network\n10.8.0.1   gate\n10.8.0.30  kiosk\n10.8.0.44  lantern\n10.9.0.20  board notices\n10.30.0.5  yard-cam\n`;

const OPERATOR_KEY = `${playKey('practice operator')} operator@null-ops`;
const HOME = '/home/operator';

function remote(hostname: string, motd: string, files: ImageEntry[], ssh = true): MachineImage {
  return {
    hostname,
    users: [
      { uid: 1000, name: 'operator', gid: 1000, home: HOME, shell: '/bin/bash' },
      { uid: 1001, name: 'keeper', gid: 1001, home: '/home/keeper', shell: '/bin/bash' },
    ],
    groups: [{ gid: 1000, name: 'operator', members: [] }, { gid: 1001, name: 'keeper', members: [] }],
    entries: [
      { path: '/etc', type: 'dir' },
      { path: '/etc/hostname', type: 'file', content: `${hostname}\n` },
      { path: '/etc/hosts', type: 'file', content: HOSTS(hostname) },
      { path: '/etc/motd', type: 'file', content: motd },
      { path: '/tmp', type: 'dir', mode: 0o1777 },
      { path: '/home', type: 'dir' },
      { path: '/home/keeper', type: 'dir', owner: 'keeper', mode: 0o700 },
      { path: HOME, type: 'dir', owner: 'operator' },
      ...(ssh
        ? [
            { path: `${HOME}/.ssh`, type: 'dir' as const, owner: 'operator', mode: 0o700 },
            { path: `${HOME}/.ssh/authorized_keys`, type: 'file' as const, owner: 'operator', mode: 0o600, content: `${OPERATOR_KEY}\n` },
          ]
        : []),
      ...files,
    ],
  };
}

const MACHINES: { image: MachineImage; net: NetSpec }[] = [
  {
    image: remote('gate', 'gate: everything between the street and the tower goes through here.\n', []),
    net: {
      interfaces: [
        { name: 'eth0', mac: '02:4e:0a:08:00:01', segment: 'street', addr: '10.8.0.1/24' },
        { name: 'eth1', mac: '02:4e:0a:09:00:01', segment: 'tower', addr: '10.9.0.1/24' },
      ],
      forwarding: true, ports: [22],
    },
  },
  {
    image: remote('board', 'board: the practice notice board. Look in notices/ and logs/.\n', [
      { path: `${HOME}/notices`, type: 'dir', owner: 'operator' },
      { path: `${HOME}/notices/lost-cat.txt`, type: 'file', owner: 'operator', content: 'Lost: one cat. Black, or possibly very dark orange. Answers to "sudo".\n' },
      { path: `${HOME}/notices/noodles.txt`, type: 'file', owner: 'operator', content: 'Noodles, level 2, open all night. Say the board sent you.\n' },
      { path: `${HOME}/logs`, type: 'dir', owner: 'operator' },
      { path: `${HOME}/logs/visits.log`, type: 'file', owner: 'operator', content: '21:04 gate   2 readers\n21:40 kiosk  1 reader\n22:15 gate   5 readers\n' },
    ]),
    net: { interfaces: [{ name: 'eth0', mac: '02:4e:0a:09:00:14', segment: 'tower', addr: '10.9.0.20/24' }], routes: [{ to: 'default', via: '10.9.0.1', dev: 'eth0' }], ports: [22] },
  },
  {
    image: remote('kiosk', '', [], false),
    net: { interfaces: [{ name: 'eth0', mac: '02:4e:0a:08:00:1e', segment: 'street', addr: '10.8.0.30/24' }], routes: [{ to: 'default', via: '10.8.0.1', dev: 'eth0' }] },
  },
  {
    image: remote('yard-cam', 'yard-cam: you found the way. Few do.\n', [{ path: `${HOME}/frame-001.txt`, type: 'file', owner: 'operator', content: 'rain, a fence, more rain\n' }]),
    net: { interfaces: [{ name: 'eth0', mac: '02:4e:0a:1e:00:05', segment: 'yard', addr: '10.30.0.5/24' }], ports: [22] },
  },
];

/** Plugs a machine into a new practice network and gives its operator a key. */
export function connectPractice(console: Machine, clock: Clock): Network {
  const net = new Network({ street: 0.35, tower: 1.4, yard: 0.5 });
  net.connect(console, {
    interfaces: [
      { name: 'eth0', mac: '02:4e:0a:08:00:0a', segment: 'street', addr: '10.8.0.10/24' },
      { name: 'eth1', mac: '02:4e:0a:1e:00:0a', segment: 'yard', addr: '10.30.0.10/24', up: false },
    ],
    routes: [{ to: 'default', via: '10.8.0.1', dev: 'eth0' }],
  });
  const { vfs } = console;
  const own = (path: string, mode: number) => vfs.setAttrs(path, { uid: 1000, gid: 1000, mode });
  vfs.writeFile('/etc/hosts', HOSTS(console.hostname), ROOT);
  vfs.mkdir(`${HOME}/.ssh`, ROOT);
  vfs.writeFile(`${HOME}/.ssh/id_ed25519`, privateKeyFile(OPERATOR_KEY), ROOT);
  vfs.writeFile(`${HOME}/.ssh/id_ed25519.pub`, `${OPERATOR_KEY}\n`, ROOT);
  own(`${HOME}/.ssh`, 0o700);
  own(`${HOME}/.ssh/id_ed25519`, 0o600);
  own(`${HOME}/.ssh/id_ed25519.pub`, 0o644);
  for (const m of MACHINES) net.connect(buildMachine(m.image, clock), m.net);
  return net;
}
