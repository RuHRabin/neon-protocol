/**
 * Every machine outside the Hideout, by location: which terminal opens which machine, the login banner,
 * and ECHO's notes. One table, so the game session and the terminals don't care where a machine stands.
 */
import type { MachineImage } from '../sim/image';
import { DC_ECHO, DC_TERMINALS, dcBanner } from './datacenter/machines';
import { SF_ECHO, SF_TERMINALS, sfBanner } from './security/machines';

export interface StationInfo {
  image: MachineImage;
  /** Shown in the terminal's title bar. */
  title: string;
  banner(host: string, motd: string): string;
  echo: readonly string[];
}

const from = (terminals: Readonly<Record<string, { image: MachineImage; title: string }>>, banner: StationInfo['banner'], echo: Readonly<Record<string, string[]>>): [string, StationInfo][] =>
  Object.entries(terminals).map(([id, t]) => [id, { ...t, banner, echo: echo[t.image.hostname] ?? [] }]);

/** Terminal (interactable id) → machine. */
export const STATION_TERMINALS: Readonly<Record<string, StationInfo>> = Object.fromEntries([...from(DC_TERMINALS, dcBanner, DC_ECHO), ...from(SF_TERMINALS, sfBanner, SF_ECHO)]);

/** Host name → machine. */
export const STATIONS: Readonly<Record<string, StationInfo>> = Object.fromEntries(Object.values(STATION_TERMINALS).map((s) => [s.image.hostname, s]));
