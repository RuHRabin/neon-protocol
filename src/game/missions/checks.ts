/**
 * State checks for objectives. Each one reads the machine as the game (root, without stamping
 * access times), so checking never changes what it checks.
 */
import type { MissionContext } from './types';

const norm = (p: string) => (p.length > 1 ? p.replace(/\/+$/, '') : p);

/** The file was read (by any command) since the mission started. */
export function wasReadSinceStart(path: string) {
  return (c: MissionContext): boolean => {
    try {
      const st = c.machine.vfs.stat(path);
      return st.type === 'file' && st.atime >= c.startedAt;
    } catch {
      return false;
    }
  };
}

/** The operator's working directory is `path` or inside it. */
export function standsIn(path: string) {
  const p = norm(path);
  return (c: MissionContext): boolean => {
    const cwd = norm(c.session.cwd);
    return cwd === p || cwd.startsWith(p === '/' ? '/' : `${p}/`);
  };
}

export function fileExists(path: string) {
  return (c: MissionContext): boolean => {
    try {
      return c.machine.vfs.stat(path).type === 'file';
    } catch {
      return false;
    }
  };
}

export function dirExists(path: string) {
  return (c: MissionContext): boolean => c.machine.vfs.isDir(path);
}

export function fileContains(path: string, text: string | RegExp) {
  return (c: MissionContext): boolean => {
    try {
      const body = c.machine.vfs.readFile(path, undefined, { peek: true });
      return typeof text === 'string' ? body.includes(text) : text.test(body);
    } catch {
      return false;
    }
  };
}

export function hasMode(path: string, mode: number) {
  return (c: MissionContext): boolean => {
    try {
      return (c.machine.vfs.stat(path).mode & 0o7777) === mode;
    } catch {
      return false;
    }
  };
}

export const all =
  (...checks: ((c: MissionContext) => boolean)[]) =>
  (c: MissionContext): boolean =>
    checks.every((f) => f(c));

/** A fact about the game world (set by an action in the world, such as throwing a breaker). */
export function worldFlag(flag: string) {
  return (c: MissionContext): boolean => c.world.has(flag);
}
