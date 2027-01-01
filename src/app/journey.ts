/** The way through the game, for the map: the five acts, what is done in each, and where the next operation is. Pure. */
import { ACTS, actOf } from '../content/acts';
import { STATION_TERMINALS } from '../content/stations';
import type { MissionDef } from '../game/missions/types';
import type { LocationId } from '../world/locations/location';
import type { GameSession } from './game-session';
import type { Journey } from '../ui/goto';
import { PLACE } from './mission-flow';

/** The terminal (interactable id) a machine is used from. */
export function terminalOf(host: string): string {
  return Object.entries(STATION_TERMINALS).find(([, s]) => s.image.hostname === host)?.[0] ?? 'ops_terminal';
}

/** Terminals are named after their place: dc_noc_terminal. */
const PLACE_OF: Readonly<Record<string, LocationId>> = { dc: 'datacenter', sf: 'security', nd: 'network', mf: 'mainframe' };
export const placeOf = (terminal: string): LocationId => PLACE_OF[terminal.split('_')[0]!] ?? 'hideout';

export function journey(g: GameSession): Journey {
  const done = g.done();
  const active = g.active();
  const next: MissionDef | null = active?.def ?? g.nextAvailable();
  const terminal = next ? terminalOf(next.machine) : null;
  const goal = terminal ? { place: placeOf(terminal), terminal } : null;
  const where = next ? (PLACE[next.machine] ?? next.machine) : '';
  return {
    stops: ACTS.map((a) => ({
      id: a.id,
      name: a.name,
      done: a.missions.filter((m) => done.has(m.id)).length,
      total: a.missions.length,
      here: g.location === a.id,
      next: goal?.place === a.id,
    })),
    line: !next ? 'Every operation is done. Everything stays open.' : active ? `On: ${next.title}, at ${where}. To do: ${next.objectives[active.p.current]?.text ?? ''}.` : `Next: ${next.title} (${actOf(next.id).name}), at ${where}.`,
    goal,
  };
}
