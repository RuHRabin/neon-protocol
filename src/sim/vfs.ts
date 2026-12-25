/**
 * NeonOS virtual filesystem: an inode tree held entirely in memory.
 *
 * Behaves like a Linux filesystem for everything the game teaches: paths, directories,
 * files, owners, permission bits, timestamps and the same error codes. It cannot reach
 * the player's real files; there is no code path to them (see tests/unit/sim-isolation).
 */
import { SimError } from './errors';
import { basename, dirname, parts, resolve } from './path';

export type NodeType = 'dir' | 'file';

export interface Inode {
  readonly id: number;
  type: NodeType;
  /** Permission bits, with setuid (4000), setgid (2000) and sticky (1000), e.g. 0o755 or 0o1777. */
  mode: number;
  uid: number;
  gid: number;
  /** Simulated time in ms since the Unix epoch. */
  mtime: number;
  ctime: number;
  /** Last read (access time). Every read stamps it, so missions can tell a file was read by any means. */
  atime: number;
  /** File content (files only). */
  content: string;
  /** name → inode id (directories only). */
  children: Map<string, number>;
}

/** Who is asking: user id plus every group they belong to. */
export interface Cred {
  uid: number;
  gids: number[];
}

export const ROOT: Cred = { uid: 0, gids: [0] };

export interface Stat {
  id: number;
  type: NodeType;
  mode: number;
  uid: number;
  gid: number;
  mtime: number;
  atime: number;
  size: number;
  nlink: number;
}

const encoder = new TextEncoder();

export function byteLength(s: string): number {
  return encoder.encode(s).length;
}

export interface VfsSnapshot {
  v: 1;
  nextId: number;
  umask: number;
  /** [id, 'd'|'f', mode, uid, gid, mtime, ctime, atime, content, [name, id][]] */
  nodes: [number, 'd' | 'f', number, number, number, number, number, number, string, [string, number][]][];
}

export class Vfs {
  private nodes = new Map<number, Inode>();
  private nextId = 2;
  readonly rootId = 1;
  umask = 0o022;

  constructor(private readonly clock: () => number) {
    const now = clock();
    this.nodes.set(1, { id: 1, type: 'dir', mode: 0o755, uid: 0, gid: 0, mtime: now, ctime: now, atime: now, content: '', children: new Map() });
  }

  // ------------------------------------------------------------------ permissions

  static can(node: Inode, cred: Cred, want: 'r' | 'w' | 'x'): boolean {
    if (cred.uid === 0) {
      // root ignores read/write bits; execute still needs at least one x bit (or a directory)
      return want !== 'x' || node.type === 'dir' || (node.mode & 0o111) !== 0;
    }
    const bit = want === 'r' ? 4 : want === 'w' ? 2 : 1;
    if (node.uid === cred.uid) return ((node.mode >> 6) & bit) !== 0;
    if (cred.gids.includes(node.gid)) return ((node.mode >> 3) & bit) !== 0;
    return (node.mode & bit) !== 0;
  }

  // ------------------------------------------------------------------ lookup

  private node(id: number): Inode {
    const n = this.nodes.get(id);
    if (!n) throw new Error(`NeonOS: dangling inode ${id}`);
    return n;
  }

  /** Walk an absolute path. Every directory passed through needs search (x) permission. */
  private walk(abs: string, cred: Cred): Inode {
    let cur = this.node(this.rootId);
    for (const name of parts(abs)) {
      if (cur.type !== 'dir') throw new SimError('ENOTDIR', abs);
      if (!Vfs.can(cur, cred, 'x')) throw new SimError('EACCES', abs);
      const next = cur.children.get(name);
      if (next === undefined) throw new SimError('ENOENT', abs);
      cur = this.node(next);
    }
    return cur;
  }

  /** The directory that would hold `abs`, checked for search permission. */
  private parentOf(abs: string, cred: Cred): Inode {
    const parent = this.walk(dirname(abs), cred);
    if (parent.type !== 'dir') throw new SimError('ENOTDIR', abs);
    if (!Vfs.can(parent, cred, 'x')) throw new SimError('EACCES', abs);
    return parent;
  }

  exists(abs: string, cred: Cred = ROOT): boolean {
    try {
      this.walk(abs, cred);
      return true;
    } catch {
      return false;
    }
  }

  stat(abs: string, cred: Cred = ROOT): Stat {
    return this.statOf(this.walk(abs, cred));
  }

  private statOf(n: Inode): Stat {
    let nlink = 1;
    if (n.type === 'dir') {
      nlink = 2;
      for (const id of n.children.values()) if (this.node(id).type === 'dir') nlink++;
    }
    return {
      id: n.id, type: n.type, mode: n.mode, uid: n.uid, gid: n.gid, mtime: n.mtime, atime: n.atime,
      size: n.type === 'dir' ? 4096 : byteLength(n.content), nlink,
    };
  }

  /** Whether `cred` can reach `abs` and has the given permission on it. */
  canAccess(abs: string, cred: Cred, want: 'r' | 'w' | 'x'): boolean {
    try {
      return Vfs.can(this.walk(abs, cred), cred, want);
    } catch {
      return false;
    }
  }

  isDir(abs: string, cred: Cred = ROOT): boolean {
    try {
      return this.walk(abs, cred).type === 'dir';
    } catch {
      return false;
    }
  }

  /** Entry names in a directory (no "." or ".."), unsorted. Needs read permission. */
  readdir(abs: string, cred: Cred = ROOT): string[] {
    const n = this.walk(abs, cred);
    if (n.type !== 'dir') throw new SimError('ENOTDIR', abs);
    if (!Vfs.can(n, cred, 'r')) throw new SimError('EACCES', abs);
    return [...n.children.keys()];
  }

  // ------------------------------------------------------------------ files

  /**
   * Read a file. Stamps its access time (like Linux with `strictatime`; real systems usually
   * use `relatime`, which updates less often — a difference no command in the game can show).
   * `peek` reads without stamping, for the game itself (e.g. the login banner).
   */
  readFile(abs: string, cred: Cred = ROOT, opts: { peek?: boolean } = {}): string {
    const n = this.walk(abs, cred);
    if (n.type === 'dir') throw new SimError('EISDIR', abs);
    if (!Vfs.can(n, cred, 'r')) throw new SimError('EACCES', abs);
    if (!opts.peek) n.atime = this.clock();
    return n.content;
  }

  /** Create or overwrite (or append to) a file, like a shell redirection. */
  writeFile(abs: string, content: string, cred: Cred = ROOT, opts: { append?: boolean; mode?: number } = {}): void {
    const parent = this.parentOf(abs, cred);
    const name = basename(abs);
    const existing = parent.children.get(name);
    const now = this.clock();
    if (existing !== undefined) {
      const n = this.node(existing);
      if (n.type === 'dir') throw new SimError('EISDIR', abs);
      if (!Vfs.can(n, cred, 'w')) throw new SimError('EACCES', abs);
      if (cred.uid !== 0) n.mode &= ~0o6000; // writing to a file takes its setuid and setgid bits away
      n.content = opts.append ? n.content + content : content;
      n.mtime = n.ctime = now;
      return;
    }
    if (!Vfs.can(parent, cred, 'w')) throw new SimError('EACCES', abs);
    this.create(parent, name, 'file', (opts.mode ?? 0o666) & ~this.umask, cred, content);
  }

  /** Create an empty file, or update the timestamp of an existing one (touch). */
  touch(abs: string, cred: Cred = ROOT): void {
    const parent = this.parentOf(abs, cred);
    const existing = parent.children.get(basename(abs));
    if (existing === undefined) {
      if (!Vfs.can(parent, cred, 'w')) throw new SimError('EACCES', abs);
      this.create(parent, basename(abs), 'file', 0o666 & ~this.umask, cred, '');
      return;
    }
    const n = this.node(existing);
    // Linux lets the owner (or anyone with write permission) set the time to "now".
    if (cred.uid !== 0 && n.uid !== cred.uid && !Vfs.can(n, cred, 'w')) throw new SimError('EACCES', abs);
    n.mtime = n.ctime = this.clock();
  }

  // ------------------------------------------------------------------ directories

  mkdir(abs: string, cred: Cred = ROOT, mode = 0o777): void {
    if (abs === '/') throw new SimError('EEXIST', abs);
    const parent = this.parentOf(abs, cred);
    if (parent.children.has(basename(abs))) throw new SimError('EEXIST', abs);
    if (!Vfs.can(parent, cred, 'w')) throw new SimError('EACCES', abs);
    this.create(parent, basename(abs), 'dir', mode & ~this.umask, cred, '');
  }

  /** Remove an empty directory (rmdir). Needs write permission on the folder it is in. */
  rmdir(abs: string, cred: Cred = ROOT): void {
    if (abs === '/') throw new SimError('EBUSY', abs);
    const parent = this.parentOf(abs, cred);
    const id = parent.children.get(basename(abs));
    if (id === undefined) throw new SimError('ENOENT', abs);
    const n = this.node(id);
    if (n.type !== 'dir') throw new SimError('ENOTDIR', abs);
    if (n.children.size) throw new SimError('ENOTEMPTY', abs);
    if (!Vfs.can(parent, cred, 'w') || !Vfs.can(parent, cred, 'x')) throw new SimError('EACCES', abs);
    this.sticky(parent, n, cred, abs);
    parent.children.delete(basename(abs));
    this.nodes.delete(id);
    parent.mtime = parent.ctime = this.clock();
  }

  /** Remove a file (rm). Needs write and search permission on the folder it is in. */
  unlink(abs: string, cred: Cred = ROOT): void {
    if (abs === '/') throw new SimError('EISDIR', abs);
    const parent = this.parentOf(abs, cred);
    const id = parent.children.get(basename(abs));
    if (id === undefined) throw new SimError('ENOENT', abs);
    const n = this.node(id);
    if (n.type === 'dir') throw new SimError('EISDIR', abs);
    if (!Vfs.can(parent, cred, 'w') || !Vfs.can(parent, cred, 'x')) throw new SimError('EACCES', abs);
    this.sticky(parent, n, cred, abs);
    parent.children.delete(basename(abs));
    this.nodes.delete(id);
    parent.mtime = parent.ctime = this.clock();
  }

  /**
   * Rename or move (mv), keeping the same inode: contents, owner, mode and times travel with it.
   * Replaces a file at `to`, or an empty directory when moving a directory, like rename(2).
   */
  rename(from: string, to: string, cred: Cred = ROOT): void {
    if (from === '/' || to === '/') throw new SimError('EBUSY', from === '/' ? from : to);
    const srcParent = this.parentOf(from, cred);
    const id = srcParent.children.get(basename(from));
    if (id === undefined) throw new SimError('ENOENT', from);
    const dstParent = this.parentOf(to, cred);
    const node = this.node(id);
    const existing = dstParent.children.get(basename(to));
    if (existing === id) return; // the same file: nothing to do
    if (node.type === 'dir' && (to === from || to.startsWith(from + '/'))) throw new SimError('EINVAL', to);
    if (existing !== undefined) {
      const old = this.node(existing);
      if (node.type === 'dir' && old.type !== 'dir') throw new SimError('ENOTDIR', to);
      if (node.type !== 'dir' && old.type === 'dir') throw new SimError('EISDIR', to);
      if (old.type === 'dir' && old.children.size) throw new SimError('ENOTEMPTY', to);
    }
    for (const p of [srcParent, dstParent]) {
      if (!Vfs.can(p, cred, 'w') || !Vfs.can(p, cred, 'x')) throw new SimError('EACCES', from);
    }
    this.sticky(srcParent, node, cred, from);
    if (existing !== undefined) this.sticky(dstParent, this.node(existing), cred, to);
    if (existing !== undefined) this.nodes.delete(existing);
    srcParent.children.delete(basename(from));
    dstParent.children.set(basename(to), id);
    const now = this.clock();
    srcParent.mtime = srcParent.ctime = now;
    dstParent.mtime = dstParent.ctime = now;
    node.ctime = now;
  }

  // ------------------------------------------------------------------ owners and modes

  /**
   * In a sticky folder (mode 1xxx, like /tmp) only a file's owner, the folder's owner or root may
   * remove or rename it, whoever may write there.
   */
  private sticky(parent: Inode, n: Inode, cred: Cred, abs: string): void {
    if (parent.mode & 0o1000 && cred.uid !== 0 && n.uid !== cred.uid && parent.uid !== cred.uid) throw new SimError('EPERM', abs);
  }

  /** chmod(2): only the owner or root. */
  chmod(abs: string, mode: number, cred: Cred = ROOT): void {
    const n = this.walk(abs, cred);
    if (cred.uid !== 0 && n.uid !== cred.uid) throw new SimError('EPERM', abs);
    if (cred.uid !== 0 && n.type === 'file' && !cred.gids.includes(n.gid)) mode &= ~0o2000;
    n.mode = mode & 0o7777;
    n.ctime = this.clock();
  }

  /**
   * chown(2): root may give a file to anyone; its owner may only change its group, and only to one
   * of their own groups. null leaves that part as it is.
   */
  chown(abs: string, uid: number | null, gid: number | null, cred: Cred = ROOT): void {
    const n = this.walk(abs, cred);
    if (cred.uid !== 0 && (uid !== null || gid !== null)) {
      if (n.uid !== cred.uid || (uid !== null && uid !== n.uid) || (gid !== null && gid !== n.gid && !cred.gids.includes(gid))) throw new SimError('EPERM', abs);
    }
    if (uid !== null) n.uid = uid;
    if (gid !== null) n.gid = gid;
    if (n.type === 'file' && (uid !== null || gid !== null)) n.mode &= n.mode & 0o010 ? ~0o6000 : ~0o4000;
    n.ctime = this.clock();
  }

  // ------------------------------------------------------------------ machine building (no permission checks)

  /** Set ownership, mode or time directly. For building machine images and for tests. */
  setAttrs(abs: string, attrs: Partial<Pick<Inode, 'mode' | 'uid' | 'gid' | 'mtime' | 'atime'>>): void {
    const n = this.walk(abs, ROOT);
    Object.assign(n, attrs);
  }

  private create(parent: Inode, name: string, type: NodeType, mode: number, cred: Cred, content: string): Inode {
    const now = this.clock();
    // in a setgid folder (mode 2xxx) new entries belong to the folder's group, and new folders pass it on
    const shared = (parent.mode & 0o2000) !== 0;
    if (shared && type === 'dir') mode |= 0o2000;
    const n: Inode = {
      id: this.nextId++, type, mode, uid: cred.uid, gid: shared ? parent.gid : (cred.gids[0] ?? cred.uid),
      mtime: now, ctime: now, atime: now, content, children: new Map(),
    };
    this.nodes.set(n.id, n);
    parent.children.set(name, n.id);
    parent.mtime = parent.ctime = now;
    return n;
  }

  // ------------------------------------------------------------------ saving

  /** The whole tree as plain JSON (for save files). */
  snapshot(): VfsSnapshot {
    return {
      v: 1,
      nextId: this.nextId,
      umask: this.umask,
      nodes: [...this.nodes.values()].map((n) => [
        n.id, n.type === 'dir' ? 'd' : 'f', n.mode, n.uid, n.gid, n.mtime, n.ctime, n.atime, n.content,
        [...n.children].map(([name, id]) => [name, id] as [string, number]),
      ]),
    };
  }

  /** Replace the whole tree with a snapshot. Throws (and changes nothing) if it is damaged. */
  restore(snap: unknown): void {
    const s = snap as Partial<VfsSnapshot> | null;
    if (!s || s.v !== 1 || !Array.isArray(s.nodes) || !Number.isInteger(s.nextId) || !Number.isInteger(s.umask)) throw new Error('NeonOS: damaged filesystem snapshot');
    const nodes = new Map<number, Inode>();
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
    for (const row of s.nodes) {
      if (!Array.isArray(row) || row.length !== 10) throw new Error('NeonOS: damaged filesystem snapshot');
      const [id, t, mode, uid, gid, mtime, ctime, atime, content, children] = row as unknown[];
      const n: Inode = {
        id: num(id), type: t === 'd' ? 'dir' : 'file', mode: num(mode) & 0o7777, uid: num(uid), gid: num(gid),
        mtime: num(mtime), ctime: num(ctime), atime: num(atime), content: typeof content === 'string' ? content : '',
        children: new Map(Array.isArray(children) ? (children as unknown[]).filter((c): c is [string, number] => Array.isArray(c) && typeof c[0] === 'string' && typeof c[1] === 'number') : []),
      };
      if ([n.id, n.uid, n.gid, n.mtime, n.ctime, n.atime].some((x) => !Number.isFinite(x)) || Number.isNaN(n.mode)) throw new Error('NeonOS: damaged filesystem snapshot');
      if (t !== 'd' && t !== 'f') throw new Error('NeonOS: damaged filesystem snapshot');
      nodes.set(n.id, n);
    }
    // every child must exist, the root must be a directory, and there must be no cycles
    const root = nodes.get(this.rootId);
    if (!root || root.type !== 'dir') throw new Error('NeonOS: damaged filesystem snapshot');
    const seen = new Set<number>();
    const visit = (n: Inode) => {
      if (seen.has(n.id)) throw new Error('NeonOS: damaged filesystem snapshot');
      seen.add(n.id);
      for (const [name, id] of n.children) {
        const c = nodes.get(id);
        if (!c || !name || name.includes('/') || name === '.' || name === '..') throw new Error('NeonOS: damaged filesystem snapshot');
        visit(c);
      }
    };
    visit(root);
    this.nodes = nodes;
    this.nextId = Math.max(s.nextId!, ...nodes.keys()) + 1;
    this.umask = s.umask! & 0o777;
  }

  /** Resolve a possibly relative path against a working directory. */
  static abs(cwd: string, path: string): string {
    return resolve(cwd, path);
  }

  /**
   * Resolve a path as typed, the way Linux looks it up. "nope/../logs" needs a folder nope, and
   * "notes.txt/" needs notes.txt to be a folder. Where the way is broken, the result is a path that
   * gives the right error whatever is done with it: "/x/." is "Not a directory" for a file x and
   * "No such file or directory" when there is no x. A missing last name is fine: it may be about to be made.
   */
  locate(cwd: string, path: string, cred: Cred = ROOT): string {
    if (path === '') return '/\0/.'; // no such name can exist
    let abs = path.startsWith('/') ? '/' : cwd;
    for (const p of parts(path)) {
      if ((p === '.' || p === '..') && !this.isDir(abs, cred)) return `${abs}/.`;
      abs = resolve(abs, p);
    }
    return path.endsWith('/') && this.exists(abs, cred) && !this.isDir(abs, cred) ? `${abs}/.` : abs;
  }

  /** Every path in the tree (depth-first), for tests and save files. */
  listAll(abs = '/'): string[] {
    const out: string[] = [];
    const visit = (path: string, n: Inode) => {
      out.push(path);
      if (n.type !== 'dir') return;
      for (const [name, id] of [...n.children].sort(([a], [b]) => (a < b ? -1 : 1))) {
        visit(path === '/' ? `/${name}` : `${path}/${name}`, this.node(id));
      }
    };
    visit(abs, this.walk(abs, ROOT));
    return out;
  }
}
