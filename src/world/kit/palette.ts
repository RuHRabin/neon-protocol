/**
 * The NEON PROTOCOL palette. Colour carries meaning (see ART_BIBLE):
 *   cyan    = player, allies, interactable
 *   magenta = NEXUS, threat
 *   amber   = objectives, warnings
 * Everything else stays dark and quiet.
 */
export const PALETTE = {
  void: '#06080d',
  base: '#0a0d14',
  concrete: '#161a22',
  steel: '#1d222c',
  rubber: '#0c0e12',
  cyan: '#22e3ff',
  magenta: '#ff2e88',
  amber: '#ffb020',
  text: '#d7e3f0',
  textDim: '#7d8a9c',
} as const;
