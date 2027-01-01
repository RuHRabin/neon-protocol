/** Codex entries of the Mainframe: what was read there, word for word. Its operations will add theirs. */
import type { LoreEntry } from '../hideout/lore';
import { MF_INTERACTABLES } from './interactables';

const FOUND = ['mf_order', 'mf_vitrine', 'mf_directory', 'mf_board', 'mf_note', 'mf_runbook', 'mf_fridge', 'mf_calendar', 'mf_whiteboard'];

export const MF_LORE: readonly LoreEntry[] = FOUND.map((id): LoreEntry => {
  const t = MF_INTERACTABLES[id]!;
  return { id: `found-${id}`, group: 'Found in the Mainframe', title: t.title ?? t.label, body: (t.text ?? '').split('\n\n'), unlock: { read: id } };
});
