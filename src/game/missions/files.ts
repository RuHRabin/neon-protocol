/**
 * Mission files. In the Data Center the player has rm and mv, so a mission can't assume its
 * files are where they were. Files are put on the machine when the mission starts, only where they
 * are missing, and a mission can put back what it still needs (MissionDef.repair): missions can't
 * be failed, not even with rm -r.
 */
import type { ImageEntry } from '../../sim/image';
import { ROOT, type Machine } from '../../sim/index';

function isType(m: Machine, path: string, type: 'dir' | 'file'): boolean {
  try {
    return m.vfs.stat(path).type === type;
  } catch {
    return false;
  }
}

/**
 * Creates every entry that is missing (and its folders). What exists is left alone, except
 * something of the wrong type standing in the way, which is moved aside as NAME.old.
 * Returns the paths that were created.
 */
export function ensureFiles(m: Machine, entries: readonly ImageEntry[]): string[] {
  const made: string[] = [];
  for (const e of [...entries].sort((a, b) => a.path.split('/').length - b.path.split('/').length)) {
    if (isType(m, e.path, e.type)) continue;
    const parts = e.path.split('/').slice(1);
    for (let i = 1; i < parts.length; i++) {
      const dir = `/${parts.slice(0, i).join('/')}`;
      if (isType(m, dir, 'dir')) continue;
      aside(m, dir);
      m.vfs.mkdir(dir, ROOT);
      own(m, dir, e);
      m.vfs.setAttrs(dir, { mode: 0o755 });
    }
    aside(m, e.path);
    if (e.type === 'dir') m.vfs.mkdir(e.path, ROOT);
    else m.vfs.writeFile(e.path, e.content ?? '', ROOT);
    own(m, e.path, e);
    const t = m.clock.now() - (e.ageMinutes ?? 0) * 60_000;
    // nobody has read it yet: a file that is put back during a mission must not count as read
    m.vfs.setAttrs(e.path, { mode: e.mode ?? (e.type === 'dir' ? 0o755 : 0o644), mtime: t, atime: 0 });
    made.push(e.path);
  }
  return made;
}

/** Writes a text, whatever the player has done to its folder. An existing file keeps its owner and mode. */
export function putText(m: Machine, path: string, content: string): void {
  ensureFiles(m, [{ path, type: 'file', content }]);
  const { uid, gid, mode } = m.vfs.stat(path);
  m.vfs.writeFile(path, content);
  m.vfs.setAttrs(path, { uid, gid, mode });
}

function own(m: Machine, path: string, e: ImageEntry): void {
  const u = e.owner ? m.users.userByName(e.owner) : undefined;
  const g = e.group ? m.users.groupByName(e.group) : undefined;
  m.vfs.setAttrs(path, { uid: u?.uid ?? 0, gid: g?.gid ?? u?.gid ?? 0 });
}

function aside(m: Machine, path: string): void {
  if (!m.vfs.exists(path)) return;
  let to = `${path}.old`;
  for (let i = 2; m.vfs.exists(to); i++) to = `${path}.old${i}`;
  m.vfs.rename(path, to, ROOT);
}

/** The file's contents, or null (missing, or a folder). Never stamps the access time. */
export function peek(m: Machine, path: string): string | null {
  try {
    return m.vfs.readFile(path, undefined, { peek: true });
  } catch {
    return null;
  }
}

/** Names in a folder ([] if it isn't one). */
export function names(m: Machine, dir: string): string[] {
  try {
    return m.vfs.readdir(dir);
  } catch {
    return [];
  }
}
