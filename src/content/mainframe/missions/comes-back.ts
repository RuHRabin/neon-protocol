/**
 * Mainframe · Mission 2 — "It Comes Back".
 * Goal in the world: water for the tree in the lobby. The coffee machine has all of it, and it can't be ended.
 * Linux skills: services. systemctl status, cat, stop, disable, enable, start; why a process comes back.
 */
import type { MissionDef } from '../../../game/missions/types';
import { putText } from '../../../game/missions/files';
import { COFFEE_FILES, WATERING_FILES } from '../machines';
import { at, isActive, isEnabled, isOver, keepUnits, putBack, readOn, setService, since } from './story-files';

export const COFFEE_UNIT = '/etc/systemd/system/coffee.service';

export const COMES_BACK: MissionDef = {
  id: 'mainframe-02-comes-back',
  act: 'Mainframe · 2',
  title: 'It Comes Back',
  machine: 'nx-ops',
  briefing: {
    from: 'Ilse',
    live: true,
    lines: [
      'Hello? Is this on? Kestrel said I’d just have to talk. I’m Ilse. Operations, day shift, until the third. You’ll have found my cake. Please have some.',
      'I want to ask you something silly. There’s a tree in the lobby. It gets half a litre every evening, and the program that waters it has refused since Thursday, because the coffee machine is taking all the water. For two hundred and fourteen people. Who aren’t there.',
      'I tried to end it on my last morning. It came back. I ended it again and it came back again. Eleven times, and then my login was gone.',
      'So somebody is starting it. Find out who, and then talk to them and not to the coffee machine. You may, I think: nobody ever wanted to sign for the coffee, so it’s yours.',
    ],
  },
  prepare: (c) => {
    const m = at(c, 'nx-ops');
    keepUnits(m, [...COFFEE_FILES, ...WATERING_FILES]);
    setService(m, 'watering', { running: false, enabled: false });
    setService(m, 'coffee', { running: true, enabled: true });
  },
  repair: (c, current) => putBack(keepUnits(at(c, 'nx-ops'), [...(current <= 2 ? COFFEE_FILES : []), ...WATERING_FILES])),
  objectives: [
    {
      id: 'end',
      text: 'End the coffee machine’s program, and see what happens',
      check: (c) => since(at(c, 'nx-ops'), 'coffee') >= c.startedAt,
      hints: [
        'You’ve done this at the front desk. Here the program is called coffee.sh, and it runs under your login.',
        '`pkill coffee.sh` ends it. Then look again, twice: `pgrep -a coffee`. Is the number still the same?',
        'Type:  pkill coffee.sh; sleep 2; pgrep -a coffee',
      ],
    },
    {
      id: 'who',
      text: 'Find out who starts it again: read the service’s own file',
      check: readOn('nx-ops', COFFEE_UNIT),
      hints: [
        'It isn’t a person. The machine itself looks after some programs. They’re called services, and for each of them there’s a small file that says how. `systemctl status coffee` tells you where it is.',
        '`systemctl cat NAME` shows that file. Look for a line that begins with “Restart”.',
        'Type:  systemctl cat coffee',
      ],
    },
    {
      id: 'stop',
      text: 'Stop the coffee machine, and see to it that it doesn’t start tomorrow either',
      check: (c) => isOver(at(c, 'nx-ops'), 'coffee'),
      hints: [
        'Don’t end the program. Tell the machine to stop looking after it. That’s two different orders: one for now, and one for the next time the machine starts.',
        '`sudo systemctl stop NAME` is for now. `sudo systemctl disable NAME` is for tomorrow. `sudo systemctl disable --now NAME` is both.',
        'Type:  sudo systemctl disable --now coffee',
      ],
    },
    {
      id: 'water',
      text: 'Start “watering”, for today and for every day after',
      check: (c) => isActive(at(c, 'nx-ops'), 'watering') && isEnabled(at(c, 'nx-ops'), 'watering'),
      hints: [
        'The same two orders, the other way round. One starts it now, the other starts it every time the machine does.',
        '`start` is for now, `enable` is for every day, and `enable --now` is both. If it won’t stay on, `journalctl -u watering` says why.',
        'Type:  sudo systemctl enable --now watering',
      ],
    },
  ],
  applyOnComplete: (m) => {
    putText(m, '/etc/motd', '\n  NX-OPS  //  NEXUS Tower 1, operations\n  ON SHIFT: somebody     SUPERVISED BY: WARDEN     COFFEE: off     TREE: on\n\n  Logged in: caretaker.  Your notes are in  WELCOME.txt\n');
  },
  worldReaction: 'tree-watered',
  xp: { base: 325, bonus: 60 },
  learned: [
    { command: 'systemctl status NAME', what: 'how a service is, and what it said last' },
    { command: 'systemctl cat NAME', what: 'the file that says how it’s looked after' },
    { command: 'systemctl stop / start', what: 'for now' },
    { command: 'systemctl disable / enable', what: 'for every time the machine starts (--now: both)' },
    { command: 'Restart=always', what: 'why a program comes back when you end it' },
  ],
  debrief: {
    lines: [
      'I can hear it. No, really, I’ve still got the lobby’s microphone in my phone’s favourites, don’t ask. It’s dripping. Oh, well done. Well done.',
      '“Restart=always.” Two words. So it was never stubborn. Somebody told it once that it must never stop, and it believed them.',
      'I’ve been thinking about that. WARDEN’s the same, isn’t it? We told it to keep everybody safe, and to keep doing it. I don’t think any of us ever said when it could go home.',
      'I’ve got to go, the launderette is closing. If you find my coat: it’s the good one. Leave it there. I’m coming back for it.',
    ],
    consequence: 'The coffee machine has stopped. In the lobby, water runs into the dry soil of the tree.',
  },
  teach: {
    end: {
      title: 'The same trick',
      body: 'You know how to end a program. Do it, and then count slowly to three and look again.',
      examples: [['pgrep -a coffee', 'its number now'], ['pkill coffee.sh', 'end it'], ['systemctl status coffee', 'what the machine says about it']],
    },
    who: {
      title: 'Services',
      body: 'Process 1, systemd, starts everything else. Some programs it also looks after: those are services. Each has a unit file with a few plain lines: what to run, as whom, and what to do when it ends.',
      examples: [['systemctl status coffee', 'state, number, last words'], ['systemctl cat coffee', 'its unit file'], ['systemctl list-units --type=service', 'all of them']],
    },
    stop: {
      title: 'Today and tomorrow',
      body: 'stop ends a service and keeps it ended, until the next start of the machine. disable takes it off the list of things that start by themselves, but doesn’t stop it now. People forget one of the two all the time.',
      examples: [['sudo -l', 'what you may do here'], ['sudo systemctl stop coffee', 'now'], ['sudo systemctl disable coffee', 'not tomorrow'], ['systemctl is-enabled coffee', 'did it work?']],
    },
    water: {
      title: 'And the other way',
      body: 'start and enable belong together in the same way. Start it, then ask how it is: a service can also fail a second later.',
      examples: [['sudo systemctl enable --now watering', 'both at once'], ['systemctl status watering', 'is it well?'], ['journalctl -u watering', 'everything it ever said']],
    },
  },
};
