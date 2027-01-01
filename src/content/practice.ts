/**
 * The codex sandbox: the ops terminal with every command, some scripts and services to try them on, and a
 * little network of its own for ip, ping, ssh and scp. Made fresh each time the sandbox opens and never
 * saved. Not part of the story's machines.
 *
 *   console (you) ── street ── gate ── tower ── board
 *        │                └── kiosk
 *        └── yard (cable plugged in, interface down) ── yard-cam
 */
import { buildMachine, type ImageEntry, type MachineImage } from '../sim/image';
import type { Program } from '../sim/service/services';
import type { Clock, Machine } from '../sim/machine';
import { Network, type NetSpec } from '../sim/network/network';
import { playKey, privateKeyFile } from '../sim/network/keys';
import { ROOT } from '../sim/vfs';

const HOSTS = (self: string) =>
  `127.0.0.1 localhost\n127.0.1.1 ${self}\n\n# the practice network\n10.8.0.1   gate\n10.8.0.30  kiosk\n10.8.0.44  lantern\n10.9.0.20  board notices\n10.30.0.5  yard-cam\n`;

const own = (path: string, content: string, mode = 0o644): ImageEntry => ({ path, type: 'file', owner: 'operator', mode, content, ageMinutes: 60 });
const unit = (name: string, content: string): ImageEntry => ({ path: `/etc/systemd/system/${name}.service`, type: 'file', content, ageMinutes: 60 * 24 });

const PRACTICE_README = `Things to try in here. Nothing is saved, so nothing can go wrong.

SCRIPTS (in this folder)
  cat hello.sh          read a script before you run it
  ./hello.sh            run it; it asks you a question
  ./count.sh 5          give it a number
  ./guess.sh            a game: Ctrl+C gives up
  nano hello.sh         change it: Ctrl+O saves, Ctrl+X leaves

PROCESSES
  ps aux                everything that runs
  top                   the busiest first; q leaves
  pkill moth            something is eating the processor. Does it stay gone?

SERVICES
  systemctl --failed    what should run and doesn't
  systemctl status kettle
  journalctl -u kettle  why not. The file it reads is yours: kettle.conf
  sudo systemctl start kettle
  sudo systemctl stop moth
`;

const HELLO = `#!/bin/bash
# Asks for a name, then answers.
read -p "Who is there? " name
if [ -z "$name" ]; then
  echo "Nobody, then."
else
  echo "Hello, $name. You are on $(hostname)."
fi
`;

const COUNT = `#!/bin/bash
# Counts up to the number you give it: ./count.sh 5
last=\${1:-3}
for ((i = 1; i <= last; i++)); do
  echo "$i"
  sleep 0.5
done
echo "done"
`;

const GUESS = `#!/bin/bash
# Guess the number.
secret=$((RANDOM % 20 + 1))
tries=0
while true; do
  read -p "A number from 1 to 20: " guess || exit 1
  tries=$((tries + 1))
  if [ "$guess" -eq "$secret" ] 2> /dev/null; then
    echo "Yes, after $tries tries."
    break
  elif [ "$guess" -lt "$secret" ] 2> /dev/null; then
    echo "Higher."
  else
    echo "Lower."
  fi
done
`;

const LANTERNS = `#!/bin/bash
# Keeps the practice lanterns lit.
while true; do
  echo "all lanterns lit"
  sleep 60
done
`;

const KETTLE = `#!/bin/bash
# Reads its settings, then keeps the water hot.
source /home/operator/practice/kettle.conf
if [ "$water" != yes ]; then
  echo "kettle.conf says water=$water: I won't boil an empty kettle" >&2
  exit 1
fi
echo "boiling at $degrees degrees"
while true; do sleep 60; done
`;

/** Eats the processor until somebody stops the service. */
const MOTH: Program = function* ({ machine, proc, say }) {
  machine.procs.setCpu(proc, 87);
  say('drawn to the light');
  for (;;) yield { kind: 'sleep', until: machine.now() + 3_600_000 };
};

/** The ops terminal as the sandbox has it: with scripts, processes and services to practise on. */
export function practiceImage(base: MachineImage): MachineImage {
  const dir = `${HOME}/practice`;
  return {
    ...base,
    commands: undefined, // every NeonOS command, later acts' too: it is only practice
    sudoers: [{ who: 'operator', as: ['ALL'], run: ['ALL'] }],
    entries: [
      ...base.entries,
      { path: dir, type: 'dir', owner: 'operator', ageMinutes: 60 },
      own(`${dir}/README.txt`, PRACTICE_README),
      own(`${dir}/hello.sh`, HELLO, 0o755),
      own(`${dir}/count.sh`, COUNT, 0o755),
      own(`${dir}/guess.sh`, GUESS, 0o755),
      own(`${dir}/kettle.conf`, '# settings of the practice kettle\nwater=no\ndegrees=95\n'),
      { path: '/srv/practice', type: 'dir', ageMinutes: 60 * 24 },
      { path: '/srv/practice/lanterns.sh', type: 'file', mode: 0o755, content: LANTERNS, ageMinutes: 60 * 24 },
      { path: '/srv/practice/kettle.sh', type: 'file', mode: 0o755, content: KETTLE, ageMinutes: 60 * 24 },
      { path: '/srv/practice/moth', type: 'file', mode: 0o755, content: 'NeonOS program: moth\n', ageMinutes: 60 * 24 },
      { path: '/etc/systemd', type: 'dir', ageMinutes: 60 * 24 },
      { path: '/etc/systemd/system', type: 'dir', ageMinutes: 60 * 24 },
      unit('lanterns', '[Unit]\nDescription=Practice lanterns\n\n[Service]\nExecStart=/srv/practice/lanterns.sh\n\n[Install]\nWantedBy=multi-user.target\n'),
      unit('kettle', '[Unit]\nDescription=Practice kettle\n\n[Service]\nExecStart=/srv/practice/kettle.sh\n\n[Install]\nWantedBy=multi-user.target\n'),
      unit('moth', '[Unit]\nDescription=A moth in the lamp\n\n[Service]\nExecStart=/srv/practice/moth\nRestart=always\nRestartSec=2\n\n[Install]\nWantedBy=multi-user.target\n'),
    ],
    processes: [
      { command: '[kthreadd]', pid: 2 },
      { command: '/usr/lib/systemd/systemd-journald', pid: 214, rss: 18_304, vsz: 48_212, usedSeconds: 3 },
      { command: '/usr/sbin/sshd -D', pid: 402, rss: 7_680, vsz: 15_436 },
      { command: '/opt/echo/core/listen --quiet', user: 'echo', pid: 455, rss: 88_140, vsz: 412_600, cpu: 1.3, usedSeconds: 96 },
    ],
    services: {
      enabled: ['kettle.service', 'lanterns.service', 'moth.service'],
      running: [{ unit: 'lanterns.service', pid: 511 }, { unit: 'moth.service', ageMinutes: 44, pid: 640 }],
      programs: { '/srv/practice/moth': MOTH },
      journal: [
        { ident: 'systemd', text: 'Started lanterns.service - Practice lanterns.', unit: 'lanterns.service', ageMinutes: 180 },
        { ident: 'lanterns.sh', pid: 511, text: 'all lanterns lit', unit: 'lanterns.service', ageMinutes: 180 },
        { ident: 'systemd', text: 'Started moth.service - A moth in the lamp.', unit: 'moth.service', ageMinutes: 44 },
        { ident: 'moth', pid: 640, text: 'drawn to the light', unit: 'moth.service', ageMinutes: 44 },
      ],
    },
  };
}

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
  const mine = (path: string, mode: number) => vfs.setAttrs(path, { uid: 1000, gid: 1000, mode });
  vfs.writeFile('/etc/hosts', HOSTS(console.hostname), ROOT);
  vfs.mkdir(`${HOME}/.ssh`, ROOT);
  vfs.writeFile(`${HOME}/.ssh/id_ed25519`, privateKeyFile(OPERATOR_KEY), ROOT);
  vfs.writeFile(`${HOME}/.ssh/id_ed25519.pub`, `${OPERATOR_KEY}\n`, ROOT);
  mine(`${HOME}/.ssh`, 0o700);
  mine(`${HOME}/.ssh/id_ed25519`, 0o600);
  mine(`${HOME}/.ssh/id_ed25519.pub`, 0o644);
  for (const m of MACHINES) net.connect(buildMachine(m.image, clock), m.net);
  void console.services?.start('kettle.service'); // has no water: something to find and fix
  return net;
}
