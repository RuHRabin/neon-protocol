/**
 * Data Center · Mission 5 — "Cold Loop" (the act's finale).
 * Goal in the world: starve WARDEN's relay of cooling, and take it.
 * Linux skills: everything from the act together, with no command named by the briefing.
 */
import type { ImageEntry } from '../../../sim/image';
import type { MissionContext, MissionDef } from '../../../game/missions/types';
import { wasReadSinceStart, worldFlag } from '../../../game/missions/checks';
import { ensureFiles, names, peek } from '../../../game/missions/files';
import { before } from './story-files';

const PLANT = '/srv/plant';
const ORDERS = `${PLANT}/orders`;
const TEMPLATE = `${PLANT}/templates/close.order`;
export const VAULT_VALVE = 'valve-27';
const two = (n: number) => String(n).padStart(2, '0');

const README = `COOLING PLANT: VALVES AND ORDERS

  valves/     one file per valve: which loop it is on and what it feeds
  orders/     what the plant is told to do. It obeys every file ending in .order
  templates/  ready-made orders

To shut a valve:
  1. No other order may forbid it. An order from WARDEN beats one from the crew.
     So its orders have to go first. The crew's own orders stay.
  2. Copy  templates/close.order  into  orders  under the name of the valve,
     for example  orders/valve-99.order
  3. The wheel in the cooling plant unlocks. Turn it by hand.

One valve at a time. An order for the wrong valve keeps the wheel locked: remove it.
`;
const FEEDS = ['server hall, row A', 'server hall, row B', 'server hall, row C', 'server hall, row D', 'operations room', 'tape archive (the old vault)', 'battery room'];
const CREW = 'crew-pump-2.order';
const CREW_TEXT = 'order: keep pump 2 off, it is dangerous\nsigned: ines\n';
const root = (path: string, content: string, iso = '2089-10-28T08:00:00Z'): ImageEntry => ({ path, type: 'file', content, ageMinutes: before(iso) });
const CREW_FILE: ImageEntry = { ...root(`${ORDERS}/${CREW}`, CREW_TEXT), owner: 'tech' };

export const PLANT_FILES: ImageEntry[] = [
  root(`${PLANT}/README`, README),
  root(TEMPLATE, 'order: close this valve\nsigned: night shift\n'),
  root(`${PLANT}/templates/open.order`, 'order: open this valve\nsigned: night shift\n'),
  ...Array.from({ length: 40 }, (_, i): ImageEntry => {
    const name = `valve-${two(i + 1)}`;
    const vault = name === VAULT_VALVE;
    return root(`${PLANT}/valves/${name}`, `loop: ${vault ? 'C' : i % 2 ? 'B' : 'A'}\nfeeds: ${vault ? 'relay vault' : FEEDS[i % FEEDS.length]}\n`);
  }),
  { path: ORDERS, type: 'dir', owner: 'tech', ageMinutes: before('2089-11-02T23:47:30Z') },
  ...Array.from({ length: 6 }, (_, i): ImageEntry => ({ ...root(`${ORDERS}/warden-${i + 1}.order`, `order: every valve on loop C stays open\nsigned: WARDEN\npriority: ${i + 1}\n`, '2089-11-02T23:47:30Z'), owner: 'tech' })),
  CREW_FILE,
];

const orders = (c: MissionContext) => names(c.machine, ORDERS).filter((n) => n.endsWith('.order'));
const wardenGone = (c: MissionContext) => c.machine.vfs.isDir(ORDERS) && !orders(c).some((n) => /WARDEN/.test(peek(c.machine, `${ORDERS}/${n}`) ?? '')) && peek(c.machine, CREW_FILE.path) === CREW_TEXT;
/** Exactly one valve order, for the right valve, saying close. */
export const rightOrder = (c: MissionContext) => {
  const valves = orders(c).filter((n) => /^valve-/.test(n));
  return wardenGone(c) && valves.length === 1 && valves[0] === `${VAULT_VALVE}.order` && /order: close/.test(peek(c.machine, `${ORDERS}/${valves[0]}`) ?? '');
};

export const COLD_LOOP: MissionDef = {
  id: 'datacenter-05-cold-loop',
  act: 'Data Center · 5',
  title: 'Cold Loop',
  machine: 's9-noc-01',
  briefing: {
    from: 'Kestrel',
    live: true,
    lines: [
      'Here’s where we are. That relay runs the sector, it has its own power, and it’s behind glass I can’t break from here. But Mira found the one thing it can’t live without. It’s hot, and somebody has to keep it cold.',
      'One valve. The plant’s files are in /srv/plant, and WARDEN has left orders there to keep it open.',
      'I’m not going to tell you which commands. You’ve used every one of them tonight. Look first, remove what has to go, keep what has to stay, and put the right thing in the right place.',
      'Then turn the wheel. When the relay lets go, be at the glass. If nobody takes it, it’ll restart as WARDEN’s. I want it to wake up as ours.',
    ],
  },
  files: PLANT_FILES,
  repair: (c, current) => {
    if (current > 2) return null;
    const made = ensureFiles(c.machine, [{ path: ORDERS, type: 'dir', owner: 'tech', ageMinutes: 0 }, CREW_FILE]);
    return made.length ? 'The crew’s own order has to stay: pump 2 is dangerous. I’ve put it back.' : null;
  },
  objectives: [
    {
      id: 'plant-readme',
      text: 'Learn how the plant takes its orders (/srv/plant)',
      check: wasReadSinceStart(`${PLANT}/README`),
      hints: ['The same first step as always.', '`ls /srv/plant`, then read the README.', `Type:  cat ${PLANT}/README`],
    },
    {
      id: 'warden-orders',
      text: 'Remove WARDEN’s orders, and keep the crew’s',
      check: wardenGone,
      hints: ['Its orders are all named the same way.', 'Look first: `ls /srv/plant/orders/warden*`. Then `rm` the same pattern.', `Type:  rm ${ORDERS}/warden-*.order`],
    },
    {
      id: 'close-order',
      text: 'Order the valve that feeds the relay vault to close',
      check: rightOrder,
      sets: 'valve-unlocked',
      hints: [
        'Forty valves, one of them feeds the relay vault. Each valve’s file says what it feeds.',
        '`grep -r "relay vault" /srv/plant/valves` names the valve. Then `cp` the template into orders, under that valve’s name and ending in .order.',
        `Type:  cp ${TEMPLATE} ${ORDERS}/${VAULT_VALVE}.order`,
      ],
    },
    {
      id: 'turn-valve',
      text: 'Turn the wheel in the cooling plant',
      check: worldFlag('valve-closed'),
      hints: ['The order unlocked it. Now it needs a hand.', 'Leave the terminal (Esc). The cooling plant is on the far side of the hall from here, behind the heavy door: hold E to force it.', 'Press E on the coolant pump: the wheel is on its pipe, to the right as you come in.'],
    },
    {
      id: 'take-relay',
      text: 'Take the relay, at the vault’s glass',
      check: worldFlag('relay-taken'),
      hints: ['It’s failing. Be there when it lets go.', 'Walk up the middle aisle to the magenta light at its end.', 'Press E at the glass of the relay vault.'],
    },
  ],
  xp: { base: 350, bonus: 100 },
  learned: [
    { command: 'grep -r "two words"', what: 'quotes keep a phrase together' },
    { command: 'cp TEMPLATE NEW-NAME', what: 'start from a copy of something that works' },
    { command: 'ls, then rm', what: 'look first, every time' },
  ],
  debrief: {
    lines: [
      'It’s ours. Operator, it’s OURS. Sector 9’s relay just said hello to me in my own words.',
      'The trains won’t run tonight. But WARDEN used to see this whole sector, and as of a minute ago it’s looking at a wall.',
      'There’s a door on the east side of that hall with NEXUS on the other side of it. They’ll come through it, or we will. Go home first. Eat something. Oren’s soup, if you can find it.',
    ],
    consequence: 'WARDEN’s core went dark and came back cyan. Power that had been hidden from the building for a week ran back into the server hall, and its lights came on.',
  },
  worldReaction: 'relay-ours',
  teach: {
    'plant-readme': { title: 'You know this', body: 'I’ll keep quiet unless you ask. Everything you need is in what you’ve learned tonight.', examples: [['ls -R /srv/plant', 'the whole plant at a glance']] },
    'warden-orders': { title: 'Look, then remove', body: 'Same pattern twice: once with ls to see it, once with rm to do it. Something in that folder has to stay.', examples: [['ls /srv/plant/orders', 'what is there'], ['grep signed /srv/plant/orders/*', 'and who signed each one']] },
    'close-order': { title: 'Find, then copy', body: 'Search inside the valve files for what they feed. Then copy the template under the new name. If you ordered the wrong valve, remove that order.', examples: [['grep "row A" /srv/plant/valves/*', 'every valve that feeds row A'], ['cp draft.txt final.txt', 'a copy under another name']] },
    'turn-valve': { title: 'The wheel', body: 'The order is in. The wheel is unlocked.', examples: [] },
    'take-relay': { title: 'Now', body: 'It’s losing its grip. Get to the glass.', examples: [] },
  },
};
