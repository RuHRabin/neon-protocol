/** The Security Facility act's missions, in order. */
import type { MissionDef } from '../../../game/missions/types';
import { NOBODY } from './nobody';
import { EYES_DOWN } from './eyes-down';
import { CLOSED_FOLDER } from './closed-folder';
import { BORROWED_RIGHTS } from './borrowed-rights';
import { THE_RING } from './the-ring';

export const SECURITY_MISSIONS: readonly MissionDef[] = [NOBODY, EYES_DOWN, CLOSED_FOLDER, BORROWED_RIGHTS, THE_RING];
