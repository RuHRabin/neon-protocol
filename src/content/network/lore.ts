/** Codex entries of the Network District: for now what can be read there, word for word (its operations come in M8c). */
import type { LoreEntry } from '../hideout/lore';
import { ND_INTERACTABLES } from './interactables';

const FOUND = ['nd_liftwall', 'nd_board', 'nd_plate', 'nd_logbook', 'nd_map', 'nd_receipt', 'nd_pinned', 'nd_ad'];

export const ND_LORE: readonly LoreEntry[] = FOUND.map((id): LoreEntry => {
  const t = ND_INTERACTABLES[id]!;
  return { id: `found-${id}`, group: 'Found in the Network District', title: t.title ?? t.label, body: (t.text ?? '').split('\n\n'), unlock: { read: id } };
});
