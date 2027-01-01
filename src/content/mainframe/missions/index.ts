/** The Mainframe act's missions, in order. */
import type { MissionDef } from '../../../game/missions/types';
import { ESCORT_MISSION } from './escort';
import { COMES_BACK } from './comes-back';
import { RESERVED } from './reserved';
import { ASK_THEM_IN } from './ask-them-in';
import { NOT_ANY_MORE } from './not-any-more';

export const MAINFRAME_MISSIONS: readonly MissionDef[] = [ESCORT_MISSION, COMES_BACK, RESERVED, ASK_THEM_IN, NOT_ANY_MORE];
