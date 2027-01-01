/** Shared by the Security Facility's missions: file helpers, and state checks on owners and modes. */
import type { ImageEntry } from '../../../sim/image';
import type { Machine } from '../../../sim/index';
import type { MissionContext } from '../../../game/missions/types';
import { ensureFiles, peek } from '../../../game/missions/files';
import { HIDEOUT_START } from '../../hideout/null-ops';

export const before = (iso: string) => Math.round((HIDEOUT_START - Date.parse(iso)) / 60_000);
export const TEMP = 1000;
export const STAFF = 1100;

/** Owner, group and permission bits of a path, or null. */
export function attrs(m: Machine, path: string): { uid: number; gid: number; mode: number } | null {
  try {
    const s = m.vfs.stat(path);
    return { uid: s.uid, gid: s.gid, mode: s.mode & 0o7777 };
  } catch {
    return null;
  }
}

/** The group staff may read it, and people outside the group may do nothing with it. */
export function staffOnly(c: MissionContext, path: string): boolean {
  const a = attrs(c.machine, path);
  return !!a && a.gid === STAFF && (a.mode & 0o040) !== 0 && (a.mode & 0o007) === 0;
}

/**
 * Puts back files that are missing or whose text was changed. Modes, owners and groups are left as
 * the player set them: those are what the act is about. Returns what was restored.
 */
export function keepText(m: Machine, files: readonly ImageEntry[]): string[] {
  const made = ensureFiles(m, files);
  for (const f of files) {
    if (f.type !== 'file' || peek(m, f.path) === (f.content ?? '')) continue;
    const a = attrs(m, f.path)!;
    m.vfs.writeFile(f.path, f.content ?? '');
    m.vfs.setAttrs(f.path, a);
    made.push(f.path);
  }
  return made;
}

export const putBack = (made: string[]): string | null => {
  const files = made.map((p) => p.split('/').pop()!);
  if (!files.length) return null;
  const some = files.length > 3 ? `${files.slice(0, 2).join(', ')} and ${files.length - 2} other things` : files.join(' and ');
  return `We still need ${some}. I kept a copy, and it’s back.`;
};
