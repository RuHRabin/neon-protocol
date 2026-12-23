/** The Data Center act's missions, in order. */
import type { MissionDef } from '../../../game/missions/types';
import { NIGHT_SHIFT } from './night-shift';
import { MAKE_ROOM } from './make-room';
import { TWO_COPIES } from './two-copies';
import { NO_BADGE_MISSION } from './no-badge';
import { COLD_LOOP } from './cold-loop';

export const DATACENTER_MISSIONS: readonly MissionDef[] = [NIGHT_SHIFT, MAKE_ROOM, TWO_COPIES, NO_BADGE_MISSION, COLD_LOOP];
