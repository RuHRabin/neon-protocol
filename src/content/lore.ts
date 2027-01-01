import { LORE as HIDEOUT_LORE } from './hideout/lore';
import { DC_LORE } from './datacenter/lore';
import { MF_LORE } from './mainframe/lore';
import { ND_LORE } from './network/lore';
import { SF_LORE } from './security/lore';

/** Every lore entry in the game, in codex order. */
export const LORE = [...HIDEOUT_LORE, ...DC_LORE, ...SF_LORE, ...ND_LORE, ...MF_LORE];
