/**
 * Machine images: a plain-data description of a machine (users, files, owners, modes, ages)
 * that buildMachine() turns into a live NeonOS Machine. Game content lives in src/content/
 * as images, so writers never touch filesystem code.
 */
import { Machine, type Clock, type SudoRule } from './machine';
import { UserDb, type Group, type User } from './users';
import { ROOT } from './vfs';

export interface ImageEntry {
  path: string;
  type: 'dir' | 'file';
  content?: string;
  /** Octal permission bits; default 0o755 for dirs, 0o644 for files. */
  mode?: number;
  owner?: string;
  group?: string;
  /** How long before the machine's start time this was last modified. */
  ageMinutes?: number;
}

export interface MachineImage {
  hostname: string;
  users: User[];
  groups: Group[];
  entries: ImageEntry[];
  /** Programs installed (see Machine.installed); leave out for every NeonOS command. */
  commands?: string[];
  /** Who may use sudo, and for what. */
  sudoers?: SudoRule[];
}

export function buildMachine(image: MachineImage, clock: Clock): Machine {
  const m = new Machine(image.hostname, new UserDb(image.users, image.groups), clock);
  if (image.commands) m.installed = new Set(image.commands);
  if (image.sudoers) m.sudoers = image.sudoers;
  const now = clock.now();
  const sorted = [...image.entries].sort((a, b) => a.path.split('/').length - b.path.split('/').length);
  for (const e of sorted) {
    if (e.type === 'dir') {
      if (!m.vfs.exists(e.path)) m.vfs.mkdir(e.path, ROOT);
    } else {
      m.vfs.writeFile(e.path, e.content ?? '', ROOT);
    }
    const uid = e.owner ? m.users.userByName(e.owner)?.uid : 0;
    const gid = e.group ? image.groups.find((g) => g.name === e.group)?.gid : (e.owner ? m.users.userByName(e.owner)?.gid : 0);
    if (uid === undefined || gid === undefined) throw new Error(`image ${image.hostname}: unknown owner/group on ${e.path}`);
    m.vfs.setAttrs(e.path, { uid, gid, mode: e.mode ?? (e.type === 'dir' ? 0o755 : 0o644) });
  }
  // times last, deepest first, so creating children doesn't overwrite a directory's time
  for (const e of [...sorted].reverse()) {
    const t = now - (e.ageMinutes ?? 0) * 60_000;
    m.vfs.setAttrs(e.path, { mtime: t, atime: t });
  }
  return m;
}
