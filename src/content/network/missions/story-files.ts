/**
 * Shared by the Network District's missions. They look at several machines at once, so a check asks for
 * a machine by name (`at`), and it doesn't matter from which chair the player did the work.
 */
import type { MissionContext } from '../../../game/missions/types';
import type { Machine } from '../../../sim/index';
import type { ImageEntry } from '../../../sim/image';
import { ensureFiles, names, peek } from '../../../game/missions/files';
import { authorises } from '../../../sim/network/keys';
import { parseIp } from '../../../sim/network/ipv4';
import { attrs, before, keepText, putBack } from '../../security/missions/story-files';
import { keyOf, sshFiles, TRIO } from '../machines';

export { attrs, before, keepText, putBack };
export const HOME = '/home/runner';

/** A machine of the network. All of them are switched on together, so it is there. */
export const at = (c: Pick<MissionContext, 'machine' | 'at'>, host: string): Machine => c.at?.(host) ?? c.machine;

/** The file was read on that machine since the mission started. */
export const readOn = (host: string, path: string) => (c: MissionContext): boolean => {
  try {
    const st = at(c, host).vfs.stat(path);
    return st.type === 'file' && st.atime >= c.startedAt;
  } catch {
    return false;
  }
};

/** Has `host` had an answer from this address since the mission started? */
export const heardFrom = (c: MissionContext, host: string, ip: string): boolean => (at(c, host).net?.heard.get(parseIp(ip)!) ?? -1) >= c.startedAt;

/** Every file under a folder (nothing is stamped as read). */
export function filesUnder(m: Machine, dir: string, depth = 8): string[] {
  return names(m, dir).flatMap((n) => {
    const p = `${dir}/${n}`;
    return m.vfs.isDir(p) ? (depth ? filesUnder(m, p, depth - 1) : []) : [p];
  });
}

/** Some file under `dir` on `host` holds this text. */
export const holds = (c: Pick<MissionContext, 'machine' | 'at'>, host: string, dir: string, test: (text: string) => boolean): boolean => {
  const m = at(c, host);
  return filesUnder(m, dir).some((p) => test(peek(m, p) ?? ''));
};

/**
 * The player has rm and chmod, and these logins are the only way from machine to machine: whatever is missing
 * from the .ssh folders, or would make ssh ignore them, is put right. Keys the player added stay.
 */
export function keepLogins(c: Pick<MissionContext, 'machine' | 'at'>): string[] {
  const made: string[] = [];
  for (const host of TRIO) {
    const m = at(c, host);
    const dir = `${HOME}/.ssh`;
    const [folder, secret, pub, list] = sshFiles('runner', host, TRIO.map((h) => keyOf('runner', h))) as [ImageEntry, ImageEntry, ImageEntry, ImageEntry];
    made.push(...keepText(m, [folder, secret, pub]));
    if (ensureFiles(m, [list]).length) made.push(list.path);
    const text = peek(m, list.path) ?? '';
    const missing = TRIO.map((h) => keyOf('runner', h)).filter((k) => !authorises(text, k.split(' ').slice(0, 2).join(' ')));
    if (missing.length) {
      const a = attrs(m, list.path)!;
      m.vfs.writeFile(list.path, `${text}${text && !text.endsWith('\n') ? '\n' : ''}${missing.join('\n')}\n`);
      m.vfs.setAttrs(list.path, a);
      made.push(list.path);
    }
    for (const [p, allowed, needed] of [[HOME, 0o755, 0o700], [dir, 0o755, 0o700], [secret.path, 0o700, 0o400], [list.path, 0o755, 0o400]] as const) {
      const mode = attrs(m, p)!.mode;
      const want = (mode & allowed) | needed;
      if (want !== mode) {
        m.vfs.setAttrs(p, { mode: want });
        made.push(p);
      }
    }
  }
  return made;
}

/** What ECHO says when only the logins had to be put right. */
export const LOGINS_BACK = 'Without those keys there’s no way from one machine to the next. I put them back the way they were.';

/** Repairs in one go: the logins first, then the mission's own files. */
export function keep(c: MissionContext, files: readonly (readonly [host: string, files: readonly ImageEntry[]])[]): string | null {
  const logins = keepLogins(c);
  const made = files.flatMap(([host, f]) => keepText(at(c, host), f));
  return putBack(made) ?? (logins.length ? LOGINS_BACK : null);
}
