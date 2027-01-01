/**
 * Save files: versioned JSON, three slots in the browser,
 * export/import as a file. Autosaved after every objective. The full state of every NeonOS
 * machine is saved (files, owners, modes, times, the operator's session and history).
 *
 * Everything read back is validated: a damaged or hand-edited save is refused with a clear
 * message, never half-loaded. Saves stay on the player's device; nothing is uploaded.
 */
import type { NetSnapshot } from '../sim/network/network';
import type { ServicesSnapshot, SessionSnapshot, VfsSnapshot } from '../sim/index';
import type { MissionProgress } from './missions/types';
import { parseCodex, type CodexSave } from './codex';

export const SAVE_VERSION = 1;
export const SLOTS = [1, 2, 3] as const;
export type Slot = (typeof SLOTS)[number];
/** The plan's budget for one save. */
export const SAVE_BUDGET_BYTES = 256 * 1024;

export interface MachineSave {
  /** Simulated clock at save time (ms). */
  simNow: number;
  vfs: VfsSnapshot;
  session: SessionSnapshot;
  /** Its network cards and roads (M8b); only machines that have any. */
  net?: NetSnapshot;
  /** Its services and what they wrote in the journal (M9a); only machines with a service manager. */
  services?: ServicesSnapshot;
}

export interface SaveData {
  v: typeof SAVE_VERSION;
  /** Real time of saving (ISO), for the slot list. */
  savedAt: string;
  build: string;
  playMs: number;
  /** Which location the player is in. Optional: older saves are all in the Hideout. */
  location?: 'hideout' | 'datacenter' | 'security' | 'network' | 'mainframe';
  player: { x: number; z: number; yaw: number };
  doors: string[];
  xp: number;
  learned: string[];
  /** World flags set by mission reactions (e.g. "echo-awake"). */
  world: string[];
  missions: Record<string, MissionProgress>;
  machines: Record<string, MachineSave>;
  /** Codex data: command uses and items read. Optional: older saves have none. */
  codex?: CodexSave;
  /** Achievements earned, by id. Optional: saves before v0.0.23 have none. */
  achievements?: string[];
  /** Rooms the player has been in. Optional: saves before v0.0.25 have none. */
  rooms?: string[];
}

export interface SlotSummary {
  slot: Slot;
  savedAt: string;
  playMs: number;
  xp: number;
  /** Title of the active mission, or of the last one finished. */
  label: string;
  bytes: number;
}

export class SaveError extends Error {}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStrArray = (v: unknown, max = 500): v is string[] => Array.isArray(v) && v.length <= max && v.every((x) => typeof x === 'string' && x.length < 200);

/** The names in a list that look like names; what doesn't is dropped. */
const names = (v: unknown, like: RegExp): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && like.test(x)).slice(0, 100) : []);

/** Checks the shape of a save. Throws SaveError with a readable reason. Deep checks (filesystem,
 * mission progress) happen when the parts are restored, which also refuse damaged data. */
export function parseSave(text: string): SaveData {
  if (text.length > 4 * SAVE_BUDGET_BYTES) throw new SaveError('This file is too large to be a NEON PROTOCOL save.');
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new SaveError('This file is not a NEON PROTOCOL save (it is not valid JSON).');
  }
  if (!o || typeof o !== 'object') throw new SaveError('This file is not a NEON PROTOCOL save.');
  if (o.v !== SAVE_VERSION) throw new SaveError(typeof o.v === 'number' && o.v > SAVE_VERSION ? 'This save comes from a newer version of the game.' : 'This file is not a NEON PROTOCOL save.');
  const p = o.player as Record<string, unknown> | undefined;
  if (!p || !isNum(p.x) || !isNum(p.z) || !isNum(p.yaw) || Math.abs(p.x) > 100 || Math.abs(p.z) > 100) throw new SaveError('The save is damaged (player position).');
  if (!isNum(o.xp) || o.xp < 0 || !isNum(o.playMs) || o.playMs < 0) throw new SaveError('The save is damaged (progress).');
  if (!isStrArray(o.doors, 32) || !isStrArray(o.learned) || !isStrArray(o.world, 64)) throw new SaveError('The save is damaged (lists).');
  if (!o.missions || typeof o.missions !== 'object' || !o.machines || typeof o.machines !== 'object') throw new SaveError('The save is damaged (missions or machines).');
  for (const [host, m] of Object.entries(o.machines as Record<string, unknown>)) {
    const ms = m as Partial<MachineSave> | null;
    if (!/^[a-z0-9-]{1,32}$/.test(host) || !ms || !isNum(ms.simNow) || !ms.vfs || !ms.session) throw new SaveError('The save is damaged (a machine).');
  }
  return {
    v: SAVE_VERSION,
    savedAt: typeof o.savedAt === 'string' ? o.savedAt : new Date(0).toISOString(),
    build: typeof o.build === 'string' ? o.build : 'unknown',
    playMs: o.playMs,
    location: o.location === 'datacenter' || o.location === 'security' || o.location === 'network' || o.location === 'mainframe' ? o.location : 'hideout',
    player: { x: p.x, z: p.z, yaw: p.yaw },
    doors: o.doors,
    xp: Math.floor(o.xp),
    learned: o.learned,
    world: o.world,
    missions: o.missions as Record<string, MissionProgress>,
    machines: o.machines as Record<string, MachineSave>,
    codex: parseCodex(o.codex),
    achievements: names(o.achievements, /^[a-z0-9-]{1,32}$/),
    rooms: names(o.rooms, /^[a-z0-9_]{1,32}$/),
  };
}

export function serializeSave(s: SaveData): string {
  return JSON.stringify(s);
}

/** Where saves live. The browser storage wrapper (engine/storage.ts) in the game; a Map in tests. */
export interface SaveStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

const key = (slot: Slot) => `save:${slot}`;

export function writeSlot(store: SaveStore, slot: Slot, s: SaveData): number {
  const text = serializeSave(s);
  store.set(key(slot), text);
  store.set('save:last', String(slot));
  return new TextEncoder().encode(text).length;
}

export function readSlot(store: SaveStore, slot: Slot): SaveData | null {
  const text = store.get(key(slot));
  if (!text) return null;
  return parseSave(text);
}

export function deleteSlot(store: SaveStore, slot: Slot): void {
  store.remove(key(slot));
}

export function lastSlot(store: SaveStore): Slot | null {
  const v = Number(store.get('save:last'));
  return (SLOTS as readonly number[]).includes(v) && store.get(key(v as Slot)) ? (v as Slot) : null;
}

export function summaries(store: SaveStore, titleOf: (missionId: string) => string): (SlotSummary | null)[] {
  return SLOTS.map((slot) => {
    const text = store.get(key(slot));
    if (!text) return null;
    try {
      const s = parseSave(text);
      const missions = Object.values(s.missions);
      const active = missions.find((m) => m?.status === 'active');
      const done = missions.filter((m) => m?.status === 'complete');
      const label = active ? `On: ${titleOf(active.id)}` : done.length ? `Done: ${titleOf(done[done.length - 1]!.id)}` : 'Just arrived';
      return { slot, savedAt: s.savedAt, playMs: s.playMs, xp: s.xp, label, bytes: text.length };
    } catch {
      return { slot, savedAt: '', playMs: 0, xp: 0, label: 'Damaged save', bytes: text.length };
    }
  });
}

/** File name for an exported save: letters, digits, dashes only. */
export function exportName(s: SaveData): string {
  const d = s.savedAt.slice(0, 16).replace(/[^0-9]/g, '-');
  return `neon-protocol-save-${d}.json`;
}
