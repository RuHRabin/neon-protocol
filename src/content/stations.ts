/**
 * Every machine outside the Hideout, by location: which terminal opens which machine, the login banner,
 * and ECHO's notes. One table, so the game session and the terminals don't care where a machine stands.
 */
import type { MachineImage } from '../sim/image';
import { DC_ECHO, DC_TERMINALS, dcBanner } from './datacenter/machines';
import type { NetSpec } from '../sim/network/network';
import { ND_ECHO, ND_IMAGES, ND_LATENCY, ND_NET, ND_TERMINALS, ndBanner } from './network/machines';
import { MF_ECHO, MF_ECHO_AFTER, MF_LATENCY, MF_NET, MF_TERMINALS, mfBanner } from './mainframe/machines';
import { SF_ECHO, SF_TERMINALS, sfBanner } from './security/machines';

export interface StationInfo {
  image: MachineImage;
  /** Shown in the terminal's title bar. */
  title: string;
  banner(host: string, motd: string): string;
  echo: readonly string[];
  /** What ECHO says here instead once the game is won. */
  after?: readonly string[];
  /** Its place on a network. */
  net?: NetSpec;
  /** Which network that is: the machines of one are switched on together. */
  grid?: string;
}

const from = (terminals: Readonly<Record<string, { image: MachineImage; title: string }>>, banner: StationInfo['banner'], echo: Readonly<Record<string, string[]>>): [string, StationInfo][] =>
  Object.entries(terminals).map(([id, t]) => [id, { ...t, banner, echo: echo[t.image.hostname] ?? [] }]);

/** Terminal (interactable id) → machine. */
export const STATION_TERMINALS: Readonly<Record<string, StationInfo>> = Object.fromEntries([...from(DC_TERMINALS, dcBanner, DC_ECHO), ...from(SF_TERMINALS, sfBanner, SF_ECHO), ...from(ND_TERMINALS, ndBanner, ND_ECHO), ...from(MF_TERMINALS, mfBanner, MF_ECHO)]);

/** One-way milliseconds of every cable there is. */
export const LATENCY: Readonly<Record<string, number>> = { ...ND_LATENCY, ...MF_LATENCY };

function placeOf(host: string): Pick<StationInfo, 'net' | 'grid'> {
  if (ND_NET[host]) return { net: ND_NET[host], grid: 'district' };
  if (MF_NET[host]) return { net: MF_NET[host], grid: 'tower' };
  return {};
}

/** Host name → machine, those without a terminal of their own included (they are reached with ssh, or not at all). */
export const STATIONS: Readonly<Record<string, StationInfo>> = Object.fromEntries(
  [...Object.values(STATION_TERMINALS), ...ND_IMAGES.map((image): StationInfo => ({ image, title: image.hostname, banner: ndBanner, echo: [] }))]
    .reverse() // a machine with a terminal keeps that entry
    .map((s) => [s.image.hostname, { ...s, ...placeOf(s.image.hostname), ...(MF_ECHO_AFTER[s.image.hostname] ? { after: MF_ECHO_AFTER[s.image.hostname] } : {}) }]),
);

