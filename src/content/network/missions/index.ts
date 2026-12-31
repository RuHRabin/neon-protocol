/** The Network District act's missions, in order. */
import type { MissionDef } from '../../../game/missions/types';
import { WHOS_THERE } from './whos-there';
import { CHAIR_TO_CHAIR } from './chair-to-chair';
import { EIGHT_NOTES_MISSION } from './eight-notes';
import { RIGHT_KEY } from './right-key';
import { WAY_BACK } from './way-back';

export const NETWORK_MISSIONS: readonly MissionDef[] = [WHOS_THERE, CHAIR_TO_CHAIR, EIGHT_NOTES_MISSION, RIGHT_KEY, WAY_BACK];
