/**
 * Machine images: a plain-data description of a machine (users, files, owners, modes, ages)
 * that buildMachine() turns into a live NeonOS Machine. Game content lives in src/content/
 * as images, so writers never touch filesystem code.
 */
import { Machine, type Clock, type SudoRule } from './machine';
import { UserDb, type Group, type User } from './users';
import { ROOT } from './vfs';
import { Services, type Program } from './service/services';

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

/** Something that runs on the machine, apart from its services. */
export interface ImageProcess {
  command: string;
  name?: string;
  user?: string;
  pid?: number;
  /** Command of the process that started it, if that is another one of these; default: process 1. */
  parent?: string;
  /** Since when, in minutes before the story reaches the machine; default: since it was switched on. */
  ageMinutes?: number;
  state?: string;
  marks?: string;
  nice?: number;
  /** Per cent of a processor, and processor time used so far in seconds. */
  cpu?: number;
  usedSeconds?: number;
  /** Memory in KB. */
  rss?: number;
  vsz?: number;
  deaf?: number[];
}

/** One line of the journal. */
export interface ImageLog {
  unit?: string;
  ident: string;
  pid?: number;
  text: string;
  /** 3 error, 4 warning, 5 notice, 6 information. */
  prio?: number;
  ageMinutes: number;
  /** -1: before the machine was last switched on. */
  boot?: number;
}

export interface ImageServices {
  /** Started when the machine is switched on. */
  enabled: string[];
  /** Running now, each with its process number if the texts mention it. */
  running: { unit: string; ageMinutes?: number; pid?: number }[];
  /** Programs with a life of their own, by path. Their files must exist and be executable. */
  programs?: Record<string, Program>;
  journal?: ImageLog[];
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
  /** How long ago it was switched on; default: three hours. */
  upMinutes?: number;
  processes?: ImageProcess[];
  /** Leave out for a machine without a service manager. */
  services?: ImageServices;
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
  m.booted = now - (image.upMinutes ?? 180) * 60_000;
  m.procs.get(1)!.started = m.booted;
  const pids = new Map<string, number>();
  for (const p of image.processes ?? []) {
    const uid = p.user ? m.users.userByName(p.user)?.uid : 0;
    if (uid === undefined) throw new Error(`image ${image.hostname}: unknown user ${p.user}`);
    const added = m.procs.add({ ...p, uid, ppid: p.parent ? pids.get(p.parent) : p.command.startsWith('[') && p.command !== '[kthreadd]' ? 2 : p.command === '[kthreadd]' ? 0 : 1, started: p.ageMinutes === undefined ? m.booted : now - p.ageMinutes * 60_000, used: (p.usedSeconds ?? 0) * 1000 }, p.pid);
    pids.set(p.command, added.pid);
  }
  if (image.services) {
    const sv = new Services(m);
    m.services = sv;
    sv.programs = image.services.programs ?? {};
    image.services.enabled.forEach((n) => sv.enabled.add(n));
    for (const r of image.services.running) sv.already(r.unit, r.ageMinutes === undefined ? m.booted : now - r.ageMinutes * 60_000, r.pid);
    const logs = [...(image.services.journal ?? [])].sort((a, b) => b.ageMinutes - a.ageMinutes);
    for (const l of logs) sv.journal.add({ t: now - l.ageMinutes * 60_000, ident: l.ident, pid: l.pid ?? 1, text: l.text, prio: l.prio ?? 6, unit: l.unit ?? null, boot: l.boot ?? 0, run: l.boot ? 0 : 1 });
    sv.settle();
  }
  return m;
}
