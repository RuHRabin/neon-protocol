/**
 * What the Hideout's interactables say and do as the act goes on: the same breaker cabinet,
 * hatch or holo-table reads differently before and after the player's missions change the world.
 *
 * Pure: everything comes from a WorldView the App builds from the game session, so these rules
 * are unit-tested without a browser. Static texts stay in interactables.ts.
 */
import type { InteractableMeta } from '../../world/locations/hideout/meta';
import { BREAKERS, MAST, OPS_BOARD, SHUTTER } from '../../world/locations/hideout/layout';
import { INTERACTABLES, type InteractableText } from './interactables';

export interface WorldView {
  /** Game-world flags (mission reactions and actions). */
  flags: ReadonlySet<string>;
  /** The mission in progress and its current objective index, if any. */
  active: { id: string; objective: number } | null;
  /** Has anything been written to the hatch controller's override file? */
  overrideWritten: boolean;
}

export interface InteractionView extends InteractableText {
  /** Overrides the interactable's kind: "action" runs a world action (onAction) on E. */
  kind?: 'action' | 'locked' | 'info' | 'read';
}

/** Interactables added at runtime (not in the bake): the breakers, the shutter, the relay mast. */
export const EXTRA_INTERACTABLES: InteractableMeta[] = [
  ...BREAKERS.z.map((z, i): InteractableMeta => ({ id: `breaker_${'abcd'[i]}`, kind: 'info', pos: [BREAKERS.x - 0.05, 1.4, z], radius: 0.4, zone: 'gen' })),
  { id: 'shutter_work', kind: 'locked', pos: [SHUTTER.x + 0.05, 1.4, (SHUTTER.z0 + SHUTTER.z1) / 2], radius: 1.2, zone: 'ops' },
  { id: 'relay_mast', kind: 'info', pos: [MAST.x, 0.6, MAST.z], radius: 0.45, zone: 'ops' },
  { id: 'ops_board', kind: 'action', pos: [OPS_BOARD.x + 0.1, OPS_BOARD.y, OPS_BOARD.z], radius: 0.6, zone: 'ops' },
];

const LIGHTS_OUT = 'hideout-02-lights-out';
const WAY_OUT = 'hideout-05-way-out';

const has = (v: WorldView, f: string) => v.flags.has(f);
const at = (v: WorldView, mission: string, objective: number) => v.active?.id === mission && v.active.objective === objective;

/**
 * The text (and kind) for interactable `id` right now, or null if there is nothing to do there
 * (an open shutter, an open hatch).
 */
export function describeInteractable(id: string, v: WorldView): InteractionView | null {
  const powered = has(v, 'power-on');
  const base = INTERACTABLES[id];

  const breaker = /^breaker_([abcd])$/.exec(id);
  if (breaker) {
    const letter = breaker[1]!.toUpperCase();
    const label = `Breaker ${letter}`;
    if (powered) return { label, verb: 'Check', text: `Breaker ${letter}: closed. The generator is running.` };
    if (letter === 'C' && at(v, LIGHTS_OUT, 2)) return { label, verb: 'Throw breaker', kind: 'action' };
    if (v.active?.id === LIGHTS_OUT && v.active.objective < 2)
      return { label, verb: 'Check', text: 'The panel’s trip lock holds every lever until an operator has checked the logs. Use the console: find the breaker that moved.' };
    if (letter === 'C') return { label, verb: 'Check', text: 'Tripped, and locked out. The generator controller won’t release it until an operator checks the logs.' };
    return { label, verb: 'Check', text: `Breaker ${letter}: closed.` };
  }

  switch (id) {
    case 'ops_board':
      return { label: 'Operations board', verb: 'Open the codex', kind: 'action' };
    case 'shutter_work':
      return powered ? null : { label: 'Workshop shutter', verb: 'Try', text: 'A motorised roller shutter, and the motor has no power. It won’t lift by hand.' };
    case 'relay_mast':
      return has(v, 'relay-online')
        ? { label: 'Relay mast', verb: 'Inspect', text: 'Up, through the ceiling port to the street. A steady uplink to Kestrel’s relay.' }
        : { label: 'Relay mast housing', verb: 'Inspect', text: 'A telescoping antenna mast, folded into its floor housing. It can push up to the street through the port in the ceiling.' };
    case 'hatch': {
      if (has(v, 'hatch-open') || has(v, 'hatch-opened')) return null;
      if (at(v, WAY_OUT, 3)) return { label: 'Blast hatch', verb: 'Open the hatch', kind: 'action' };
      if (v.active?.id === WAY_OUT)
        return {
          label: 'Blast hatch',
          verb: 'Try the hatch',
          kind: 'locked',
          text: v.overrideWritten ? 'The seal flares: override rejected. The controller in /srv/hatch has the wrong code.' : 'The seal pulses. The controller wants an override code first: see /srv/hatch.',
        };
      if (powered) return { label: 'Blast hatch', verb: 'Try the hatch', kind: 'locked', text: 'Sealed by NEXUS. The keypad has power now, but nobody here has the code.' };
      return base ?? null;
    }
    case 'way_out': // at the end of the service corridor: on to the Data Center
      return base ? { ...base, kind: 'action' } : null;
    case 'keypad':
      return powered ? { label: 'Hatch keypad', verb: 'Inspect', text: 'Powered now. It takes its codes from the controller in /srv/hatch, not from fingers.' } : (base ?? null);
    case 'bay_terminal':
      return powered ? { label: 'Bay terminal', verb: 'Inspect', text: 'GENERATOR ONLINE // LOAD 61 % // FUEL 4 DAYS. Someone should find more fuel.' } : (base ?? null);
    case 'transformer':
      return powered ? { label: 'Generator', verb: 'Inspect', text: 'Running, hot and loud. The scorched cable was bypassed years ago: whoever wired this place planned for nights like the Cascade.' } : (base ?? null);
    case 'ops_breaker':
      return powered ? { label: 'Breaker box', verb: 'Inspect', text: 'MAINS. The backup cells are charging again.' } : (base ?? null);
    case 'holo_table':
      return has(v, 'relay-online')
        ? { label: 'Holo-table', verb: 'Inspect', text: 'Live: Sector 9’s grid with traffic and signals moving through it, fed by Kestrel’s relay.' }
        : (base ?? null);
    case 'crew_board':
      if (!base || !has(v, 'crew-live')) return base ?? null;
      return { ...base, text: `${base.text ?? ''}\n\nPINNED ON TOP, GLOWING: LIVE // KESTREL // RELAY. Channel open. Use the console.` };
    default:
      return base ?? null;
  }
}
