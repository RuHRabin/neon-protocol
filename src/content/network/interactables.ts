/**
 * What the player can look at and use in the Network District. Ids match the interactables in
 * public/models/network/network-meta.json.
 */
import type { InteractionView, WorldView } from '../hideout/interaction-states';

export const ND_ZONE_LABELS: Record<string, string> = {
  nd_lift: 'Lift',
  nd_street: 'Cable Street',
  nd_exchange: 'Telephone exchange',
  nd_shop: 'Radio shop',
  nd_junction: 'Junction 8',
  nd_den: 'Behind the bars',
};

export const ND_INTERACTABLES: Record<string, InteractionView> = {
  nd_exit: { label: 'Lift', verb: 'Go down to the Security Facility', kind: 'action' },
  door_nd_lift: { label: 'Lift door', verb: 'Open' },
  door_nd_exchange: { label: 'Exchange door', verb: 'Open' },
  door_nd_shop: { label: 'Shop door', verb: 'Open' },
  nd_kiosk_terminal: { label: 'City kiosk s9-kiosk', verb: 'Use terminal' },
  nd_exchange_terminal: { label: 'Exchange console s9-exchange', verb: 'Use terminal' },
  nd_shop_terminal: { label: 'Shop computer s9-radio', verb: 'Use terminal' },
  nd_liftwall: {
    label: 'Lift wall',
    verb: 'Read',
    title: 'SCRATCHED INTO THE LIFT',
    text: 'Eight strokes, side by side. The metal in the last one is still bright.\n\nWhoever did it wasn’t counting days. All eight were made in one go, by somebody with a few seconds and a hairpin.',
  },
  nd_noodles: { label: 'Noodle stall', verb: 'Look', text: 'The pot is hot, the bowls are out, and there’s nobody behind the counter. A card says “back when the phones are”. Somebody has left the right money anyway.' },
  nd_menu: { label: 'Till', verb: 'Read', title: 'THE TILL SAYS', text: 'CARD PAYMENTS: NO ROUTE TO HOST\n\nCASH: YES\n\nHUNGRY AND NO CASH: ALSO YES' },
  nd_shopwindow: { label: 'Shop window', verb: 'Look in', text: 'Three radios, and a repair lamp left on. The middle one is lit. If you put your ear to the glass, there’s a voice in it, far away, reading out numbers.' },
  nd_plate: { label: 'Brass plate', verb: 'Read', title: 'SECTOR 9 TELEPHONE EXCHANGE', text: 'Every line in this district passes through this building.\n\nPlease be kind to it.' },
  nd_vending: { label: 'Vending machine', verb: 'Inspect', text: 'It hums, it glows, and it hasn’t been able to ask anybody’s permission to sell you something since the third of November.' },
  nd_cart: { label: 'Delivery cart', verb: 'Inspect', text: 'It stopped in the middle of the road when the network did. Its lamp still blinks. The parcel inside is addressed to “J8, the door with the bird”.' },
  nd_shutters: { label: 'Shutter', verb: 'Read', title: 'TAPED TO THE SHUTTER', text: 'Closed until we can phone our suppliers.\n\n(Underneath, in another hand:) It’s been seven weeks. Just open. People are hungry, not picky.' },
  nd_board: {
    label: 'Notice board',
    verb: 'Read',
    title: 'NOTICE BOARD, CABLE STREET',
    text:
      'NO SIGNAL? We don’t know either. Your phone reaches the exchange. The exchange reaches nothing. If you find out why, come in and tell us. The door is open.\n— the exchange\n\n' +
      'CURFEW 22:00 by order of WARDEN. (Crossed out. Crossed out again.)\n\nLOST CAT. Orange. Answers to anything.',
  },
  nd_drain: { label: 'Manhole', verb: 'Listen', text: 'Water, and under the water a hum. The cables run down there, side by side, all the way to the junction.' },
  nd_lamp: { label: 'Street lamp', verb: 'Inspect', text: 'Dead. There’s a small plate on it: “If this lamp is out, it can’t reach s9-lamps.” So can’t you.' },
  nd_frames: { label: 'Distribution frame', verb: 'Look', text: 'Forty thousand pairs of wires, each one led by hand to its place, and labelled. Somebody loved this. Three of the blocks have been cut clean through, and nobody who loved it did that.' },
  nd_rack: { label: 'Router', verb: 'Inspect', text: 'One machine with a foot in every street. Whatever wants to go from one part of the district to another has to pass through here, if it is let.' },
  nd_logbook: {
    label: 'Yellow logbook',
    verb: 'Read',
    title: 'EXCHANGE LOGBOOK',
    text:
      '3 Nov, 06:00 — Order from WARDEN: “separate the districts for their safety”. It took the roads out of the table by itself. I was still holding my tea.\n\n' +
      '3 Nov, 06:40 — Told them it needs people for this. It said: “Not any more.” Badge doesn’t work now. The key to the front door is an actual key, so I’ve left it open.\n\n' +
      '4 Nov — Somebody at junction 8 is awake. Traffic at 04:10, every night, for a minute. It isn’t one of ours.\n\n— Teodora, night operator',
  },
  nd_map: {
    label: 'Network map',
    verb: 'Read',
    title: 'WHO IS CONNECTED TO WHOM',
    text:
      'Cable Street, 10.20.1.x: the kiosk (.10), the radio shop (.20), the noodle stall’s till (.30).\n\nThe junction, 10.20.8.x: junction 8 (.8), the street lamps (.40).\n\n' +
      'The exchange has a foot in both: .1 here and .1 there.\n\nSomebody has drawn a red ring round junction 8: “who is this?”',
  },
  nd_phone: { label: 'Telephone', verb: 'Lift the receiver', text: 'A dial tone. A real one. Then a click, and breathing, and somebody hangs up.' },
  nd_radios: { label: 'Shelves of radios', verb: 'Look', text: 'Twenty-odd sets, and every one of them has been mended by the same careful person. Four are on, very quietly, all tuned to the same place between stations.' },
  nd_bench: { label: 'Workbench', verb: 'Inspect', text: 'A radio with its back off and its valves glowing. The solder is still soft. Whoever works here left when they heard the lift.' },
  nd_receipt: { label: 'Receipt', verb: 'Read', title: 'RECEIPT, UNPAID', text: '1 long-wave receiver, repaired\n1 aerial, twenty metres\n1 paper swan (gift)\n\nCollected 3 Nov, before opening. Customer wrote her name as “0388”.\n\nPaid: “later”. I believe her.' },
  nd_pinned: {
    label: 'Cork board',
    verb: 'Read',
    title: 'PINNED OVER THE COUNTER',
    text:
      '104.6: she sings at 04:10, every night. Always eight notes.\n\nTO REACH ANOTHER SET you must know its name, know the way there, and have a key it knows. It’s the same with people.\n\nOWES ME: everybody.',
  },
  nd_junction: { label: 'Junction 8', verb: 'Inspect', text: 'Eight lines come down to it from every roof. Five of its lamps are blue. Three are amber: alive, and shut out. It’s warm to the touch, like something asleep.' },
  nd_ad: { label: 'Billboard', verb: 'Read', title: 'NEXUS BILLBOARD', text: 'SLEEP WELL.\nWARDEN is awake for you.\n\nNetwork restored: soon.\n\nIt has said “soon” for seven weeks.' },
  nd_booth: { label: 'Phone box', verb: 'Try the phone', text: 'It rings before you touch it. One ring, then nothing. The display says LAST CALLER: 0388.' },
  nd_umbrellas: { label: 'Umbrellas', verb: 'Look', text: 'Take one, leave one. There are more in it than there are people left in the street.' },
  nd_camera: { label: 'Camera', verb: 'Look up', text: 'It hangs its head. You did that, two floors down, with chmod. It still feels good.' },
  nd_barrier: { label: 'Barrier', verb: 'Inspect', text: 'The east lane is closed. It goes to the towers: past the shutter it’s NEXUS ground, all of it, up to the core. Not tonight.' },
  nd_window: { label: 'Barred window', verb: 'Look in', text: 'Five old monitors, three of them awake. A mattress, a blanket. Nine paper swans on a string.\n\nNobody’s there. The chair is still turning.' },
  nd_door8: { label: 'Door with a chalk bird', verb: 'Try the door', text: 'No handle on this side. A slot at eye height, shut. You knock. After a while a small screen beside the slot lights up: “not like that. from inside the wires.”' },
  nd_den_terminal: { label: 'Monitors', verb: 'Look', text: 'It waits for somebody else.' },
};

/** The text and kind for an interactable now. The district's operations (M8c) will change some of them. */
export function describeNetwork(id: string, v: WorldView): InteractionView | null {
  void v;
  return ND_INTERACTABLES[id] ?? null;
}
