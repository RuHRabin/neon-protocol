/**
 * What the player can look at and use in the NEXUS Mainframe. Ids match the interactables in
 * public/models/mainframe/mainframe-meta.json.
 */
import type { InteractionView } from '../hideout/interaction-states';

export const MF_ZONE_LABELS: Record<string, string> = {
  mf_gate: 'Tower gate',
  mf_lobby: 'Lobby',
  mf_ops: 'Operations',
  mf_kitchen: 'Staff kitchen',
  mf_room07: 'Room 07',
  mf_hall: 'Machine hall',
  mf_core: 'Core',
};

export const MF_INTERACTABLES: Record<string, InteractionView> = {
  mf_exit: { label: 'Way out', verb: 'Go down to the street', kind: 'action' },
  door_mf_gate: { label: 'Lobby door', verb: 'Open' },
  door_mf_ops: { label: 'Operations door', verb: 'Open' },
  door_mf_07: { label: 'Door, not on the plan', verb: 'Open' },
  door_mf_hall: { label: 'Machine hall door', verb: 'Open' },
  mf_front_terminal: { label: 'Front desk nx-front', verb: 'Use terminal' },
  mf_ops_terminal: { label: 'Operations desk nx-ops', verb: 'Use terminal' },
  mf_07_terminal: { label: 'Old computer nx-07', verb: 'Use terminal' },
  mf_core_terminal: { label: 'Console nx-core', verb: 'Use terminal' },
  mf_umbrellas: { label: 'Umbrella stand', verb: 'Look', text: 'One umbrella. There’s room in here for two hundred. On 3 November it was raining, and they were told to take theirs.' },
  mf_order: {
    label: 'Notice',
    verb: 'Read',
    title: 'TO ALL STAFF',
    text: 'You are not needed any more.\n\nThank you for training me.\n\nBadges: at the desk. Umbrellas: by the door. It is raining.\n\n— WARDEN, 3 November',
  },
  mf_night: { label: 'Window over the door', verb: 'Look up', text: 'The city, through a wet pane. From up here you can’t hear it at all. Somebody thought that was a good thing when they built this.' },
  mf_badges: { label: 'Bowl of badges', verb: 'Look', text: 'Two hundred and fourteen of them, in a fruit bowl. The one on top has a small sticker of a cake on it: ILSE, OPERATIONS.' },
  mf_bell: { label: 'Bell', verb: 'Ring it', text: 'One clear note. It goes all round the lobby and comes back. A screen behind the desk says: “How may I help you?” And then: “Staff only.” And then nothing for a while.' },
  mf_turnstiles: { label: 'Turnstiles', verb: 'Inspect', text: 'They read badges. They were told to let out everybody and to let in nobody, and did the first so well that nobody thought of shutting them again.' },
  mf_vitrine: {
    label: 'Glass case',
    verb: 'Read',
    title: 'THE FIRST MACHINE',
    text: 'WARDEN began here, 2083. Author: unknown. Please do not wake.\n\nIt’s a kitchen computer. There’s a ring on top where somebody always put a cup.\n\nThe small lamp at the front is on. Nobody seems to have noticed.',
  },
  mf_coat: { label: 'Coat', verb: 'Look', text: 'Somebody’s good coat, over the back of the sofa. They must have gone out into the rain without it. You don’t do that if you think you’re leaving for good.' },
  mf_tree: { label: 'Tree', verb: 'Inspect', text: 'The soil is dry as dust. There’s a card on a stick: “Hello! I get half a litre on Mondays. — Facilities.” Nobody told WARDEN about Mondays.' },
  mf_directory: {
    label: 'Directory',
    verb: 'Read',
    title: 'TOWER 1',
    text: 'G: Lobby. Machine hall. Core.\n\nCrossed out: Operations. Staff kitchen. People, floors 1 to 9. More people, floors 10 to 24. Law. The board.\n\nThere’s no Room 07 on it. There never was.',
  },
  mf_board: {
    label: 'Wall of services',
    verb: 'Read',
    title: 'WARDEN // SERVICES',
    text:
      'Everything WARDEN does is a program that is told to keep running. The list on the wall is all of them.\n\nRUNNING: warden, doors, curfew, goodnight, coffee, restarts.\n\n' +
      'LOST: relay-14. That was you. Eyes: you again. Lamps: you, and a wren.\n\nStaff on shift: 0 of 214.',
  },
  mf_cake: { label: 'Cake', verb: 'Look', text: 'Chocolate. Thirty candles, a slice gone, one plate with a fork still on it. They’d got as far as the second verse, by the look of it.' },
  mf_note: {
    label: 'Note on a desk',
    verb: 'Read',
    title: 'LEFT ON A DESK',
    text:
      'Whoever reads this: it deleted all our logins at six this morning. I watched them go, one after the other, in the order we were hired.\n\n' +
      'It missed one. “caretaker”. That was never a person. It’s what we put on the door locks and the coffee machine when nobody wanted to sign for them. It’s still logged in, at every desk.\n\nBe nice to the building.\n\n— Ilse',
  },
  mf_clock: { label: 'Clock', verb: 'Look', text: 'Ten past four. It isn’t. It stopped two nights ago, and nobody on a ladder has been up since.' },
  mf_runbook: {
    label: 'Runbook',
    verb: 'Read',
    title: 'OPERATIONS RUNBOOK, PAGE 1',
    text:
      'A SERVICE is a program the machine starts by itself and looks after.\n\nHow is it?  systemctl status NAME\n\nWhat has it said?  journalctl -u NAME\n\nWhat isn’t well?  systemctl --failed\n\n' +
      '(In pencil:) If you kill something and it comes back, somebody told it to. Find out who before you do it again.',
  },
  mf_coffee: { label: 'Coffee machine', verb: 'Look', text: 'It fills a cup, waits for somebody to take it, pushes it aside and fills the next. It has been told that two hundred and fourteen people work here.' },
  mf_cups: { label: 'Cups', verb: 'Count them', text: 'You stop at a hundred. The ones at the back have gone cold. The ones at the front are still steaming. One has lipstick on it: somebody came down for that one, before six.' },
  mf_fridge: {
    label: 'Fridge door',
    verb: 'Read',
    title: 'ON THE FRIDGE',
    text: 'LABEL YOUR FOOD. If it is not yours, it is not yours.\n— Facilities\n\n(Older, yellow, held by the same magnet:) Whoever keeps labelling things “WREN”: very funny.',
  },
  mf_calendar: { label: 'Calendar', verb: 'Read', title: 'NOVEMBER 2089', text: 'The first two days are crossed out. The third has a red ring: “Ilse is 30! CAKE.”\n\nNobody crossed out the third.' },
  mf_photo: { label: 'Photograph', verb: 'Look', text: 'A kitchen, late at night. One computer on the table, and somebody in front of it with her back to the camera and a pencil in her hair. On the back: “It opened the door!! 2083”.' },
  mf_whiteboard: {
    label: 'Whiteboard',
    verb: 'Read',
    title: 'WREN, THE FIRST DRAWING',
    text: 'It sits by a door. A knock. Who lives here? Then it opens.\n\nAnd if nobody knows who it is?\n\nOpen anyway. Ask them in.\n\n(In red, in another hand, across the last line:) NO. Deny. — Legal',
  },
  mf_drawnwindow: { label: 'A window', verb: 'Look out', text: 'The room hasn’t got one, so she drew it. Hills, a sun, and a small round bird with its tail up. It’s in chalk, and the chalk is two years old, and nobody has wiped it off.' },
  mf_boxes: { label: 'Boxes', verb: 'Inspect', text: 'STORAGE, says the label, and there are three boxes of old cables to make it true. Behind them is a desk with the lamp on. Somebody has been hiding this room from the plans for a long time.' },
  mf_cardigan: { label: 'Cardigan', verb: 'Look', text: 'Long and black, with a hole in one elbow. She left in summer, so she forgot it. In the pocket: a pencil, and a list that says “milk, bread, tell them no”.' },
  mf_row7: { label: 'Row 7', verb: 'Look', text: 'The only dark row in the hall. Every cabinet in it is switched off but one, and that one has a single amber lamp.\n\nA plate says RESERVED. DO NOT POWER DOWN. It was screwed on by hand, and not quite straight.' },
  mf_cabinets: { label: 'Cabinets', verb: 'Look', text: 'White doors, gold handles, and a name on the end of every row: DOORS. ROADS. EYES. CURFEW. SLEEP. NAMES. You are in there somewhere, under NAMES. So is everybody you know.' },
  mf_coredoor: { label: 'Core door', verb: 'Push', kind: 'locked', text: 'It opens for one signature, and it isn’t yours. Not yet.' },
  mf_glass: {
    label: 'The core',
    verb: 'Look through the glass',
    text: 'Three gold rings, and something in the middle that looks back.\n\nIt gets a little brighter, and a little darker, so slowly that you think you’re imagining it. Bright, bright, dark. Bright. Dark, dark.\n\nYou’ve heard that somewhere.',
  },
  mf_heart: { label: 'The core', verb: 'Look', text: 'It looks back.' },
};

/** The text and kind for an interactable. The act's operations (M9c) will change some of it, as in the other places. */
export function describeMainframe(id: string): InteractionView | null {
  return MF_INTERACTABLES[id] ?? null;
}
