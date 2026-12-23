/**
 * The evidence Act 2 turns on, shared by several missions: Oren's message, and Mira's folder
 * on relay 14. One place for their paths and contents, because find, mv, cp and the repairs all
 * have to agree on them.
 */
import type { ImageEntry } from '../../../sim/image';
import { HIDEOUT_START } from '../../hideout/null-ops';

export const before = (iso: string) => Math.round((HIDEOUT_START - Date.parse(iso)) / 60_000);

export const OREN = '/srv/archive/2087/scans/box-14/oren-for-null-sector.txt';
export const OREN_TEXT = `To whoever is still down in the old hideout.

I ran nights here for six years. If this place is dark, I got out through the
service corridor and I am not coming back for a while.

Mira worked out what the vault is. She kept her proof in a folder called
relay-14, and I hid it somewhere under /srv/archive, under old junk nobody opens.
There are FILES called relay-14 all over this disk. You want the FOLDER.

Get it out of the building. That is all she asked for.

-- Oren
`;

export const MIRA = '/srv/archive/2088/misc/relay-14';
export const MIRA_INDEX = `RELAY 14: what I have so far                                    (Mira)

  power.csv      what the vault draws, night by night
  visits.csv     who goes in: nobody with a badge
  relay-14.log   the relay's own log. The best proof there is.

STOLEN: relay-14.log is gone from this folder. Somebody renamed it and dropped it in
the inbox so it would be thrown out with the rest. I never found which one it is.
It will be the only thing in /srv/inbox that talks about a relay.
`;
export const MIRA_POWER = `night,vault_kw,rest_of_hall_kw\n10-27,38,344\n10-28,40,341\n10-29,151,338\n10-30,290,336\n10-31,398,339\n11-01,412,337\n`;
export const MIRA_VISITS = `date,time,badge\n10-29,02:12,----\n10-30,02:07,----\n10-31,02:10,----\n11-02,22:15,----\n11-02,22:58,----\n`;
export const RELAY_LOG = `2089-10-29 02:31:10 relay14[1]: installed. owner: WARDEN
2089-10-29 02:31:11 relay14[1]: role: standby
2089-11-02 23:46:52 relay14[1]: reporting integrity check FAILED on 14 relays (ordered)
2089-11-02 23:46:53 relay14[1]: note: checks were not run
2089-11-02 23:47:04 relay14[1]: role: PRIMARY for sector 9
2089-11-02 23:47:05 relay14[1]: the Cascade is complete
`;

const box = (n: number) => String(n).padStart(2, '0');

export const OREN_FILES: ImageEntry[] = [
  { path: OREN, type: 'file', owner: 'tech', content: OREN_TEXT, ageMinutes: before('2089-11-02T23:55:00Z') },
];
export const MIRA_FILES: ImageEntry[] = [
  { path: `${MIRA}/INDEX`, type: 'file', owner: 'tech', content: MIRA_INDEX, ageMinutes: before('2089-10-31T21:40:00Z') },
  { path: `${MIRA}/power.csv`, type: 'file', owner: 'tech', content: MIRA_POWER, ageMinutes: before('2089-11-02T06:00:00Z') },
  { path: `${MIRA}/visits.csv`, type: 'file', owner: 'tech', content: MIRA_VISITS, ageMinutes: before('2089-11-02T23:10:00Z') },
];
export const MIRA_LOG: ImageEntry = { path: `${MIRA}/relay-14.log`, type: 'file', owner: 'tech', content: RELAY_LOG, ageMinutes: before('2089-11-02T23:48:00Z') };

/** Twenty boxes of scanned paper, and the files that share a name with Mira's folder. */
export const HAYSTACK: ImageEntry[] = [
  ...Array.from({ length: 20 }, (_, i): ImageEntry => ({
    path: `/srv/archive/2087/scans/box-${box(i + 1)}/page-1.txt`, type: 'file', owner: 'tech', content: `scan ${200 + i}: ${['delivery slip', 'fire drill list', 'parking permits', 'menu', 'lost property'][i % 5]}\n`, ageMinutes: before('2087-06-01T09:00:00Z'),
  })),
  ...['/srv/archive/2086', '/srv/archive/2087/scans/box-03', '/srv/archive/2089'].map((d): ImageEntry => ({
    path: `${d}/relay-14.txt`, type: 'file', owner: 'tech', content: 'relay 14: not in use. (this is the old list)\n', ageMinutes: before('2089-06-01T09:00:00Z'),
  })),
];
