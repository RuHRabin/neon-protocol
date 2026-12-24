/** The game's acts in order: their missions, names, and what their ending says. */
import type { MissionDef } from '../game/missions/types';
import { HIDEOUT_MISSIONS } from './hideout/missions/index';
import { DATACENTER_MISSIONS } from './datacenter/missions/index';
import { SECURITY_MISSIONS } from './security/missions/index';

export interface Act {
  id: 'hideout' | 'datacenter' | 'security';
  name: string;
  /** "In the Hideout": the heading over what a mission changed. */
  where: string;
  missions: readonly MissionDef[];
  ending: { lead: string; next: string; back: string };
}

export const ACTS: readonly Act[] = [
  {
    id: 'hideout',
    name: 'The Hideout',
    where: 'In the Hideout',
    missions: HIDEOUT_MISSIONS,
    ending: {
      lead: 'ECHO is awake, the power is on, the crew can hear you, and the hatch is open. Beyond it: the Data Center.',
      next: 'Go on when you’re ready: through the hatch, to the end of the service corridor. Kestrel has work for you at the storage server in the hall. The Hideout stays yours to come back to.',
      back: 'Back to the Hideout',
    },
  },
  {
    id: 'datacenter',
    name: 'The Data Center',
    where: 'In the Data Center',
    missions: DATACENTER_MISSIONS,
    ending: {
      lead: 'Relay 14 is yours. The hall has its lights back, the evidence is out, and WARDEN has lost sight of Sector 9. Beyond the east door: NEXUS’s Security Facility.',
      next: 'Go on when you’re ready: that door has opened. Kestrel has work for you at the desk in the checkpoint. The Hideout and the Data Center stay yours to come back to.',
      back: 'Back to the Data Center',
    },
  },
  {
    id: 'security',
    name: 'The Security Facility',
    where: 'In the Security Facility',
    missions: SECURITY_MISSIONS,
    ending: {
      lead: 'The ring is yours. The alarm is silent, the cameras rest, and WARDEN has to ask before it does anything here. The lift to the street is unlocked. It goes to the Network District, and to Mira.',
      next: 'The lift is at the checkpoint, and it answers now. The Network District is open to explore, with a real network to practise on. Its operations are still being built, so keep your save.',
      back: 'Back to the Security Facility',
    },
  },
];

export const ALL_MISSIONS: readonly MissionDef[] = ACTS.flatMap((a) => a.missions);

export function actOf(missionId: string): Act {
  return ACTS.find((a) => a.missions.some((m) => m.id === missionId)) ?? ACTS[0]!;
}
