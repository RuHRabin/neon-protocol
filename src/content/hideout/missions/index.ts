/** The Hideout act's missions, in order. */
import type { MissionDef } from '../../../game/missions/types';
import { COLD_BOOT } from './cold-boot';
import { LIGHTS_OUT } from './lights-out';
import { DEAD_DROP } from './dead-drop';
import { SIGNAL } from './signal';
import { WAY_OUT } from './way-out';

export const HIDEOUT_MISSIONS: readonly MissionDef[] = [COLD_BOOT, LIGHTS_OUT, DEAD_DROP, SIGNAL, WAY_OUT];
