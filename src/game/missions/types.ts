/**
 * Mission data types. Missions are content (src/content/<act>/missions/*.ts); this engine runs them.
 *
 * The rule: an objective is complete when the *state* of the simulated
 * machine says so — a file was read, a directory exists, the operator stands somewhere — never
 * because a particular command was typed. Any correct method passes. Command history may be used
 * only for teaching tips and hints.
 */
import type { Machine, Session } from '../../sim/index';
import type { ImageEntry } from '../../sim/image';

/** What a check can look at. */
export interface MissionContext {
  machine: Machine;
  session: Session;
  /** Simulated time (machine clock, ms) when the mission started. */
  startedAt: number;
  /** Facts about the game world set by actions in it (a breaker thrown by hand, a hatch opened). */
  world: ReadonlySet<string>;
  /** Another machine of the game by host name (Act 4: several machines on one network), or null. */
  at?: (host: string) => Machine | null;
}

export interface Objective {
  id: string;
  /** In the fiction: "Wake ECHO", not "use cd". */
  text: string;
  /** True when the machine's state shows the objective is done. */
  check: (ctx: MissionContext) => boolean;
  /** Three hint levels: a nudge, the concept, the exact answer. Each level used costs bonus XP. */
  hints: [string, string, string];
  /** A world flag set when this objective is done (the tape is ready: the drive can be opened). */
  sets?: string;
}

export interface MissionDef {
  id: string;
  /** e.g. "Hideout · 1" */
  act: string;
  title: string;
  /** Hostname of the machine the mission runs on. */
  machine: string;
  /** Other machines it is played on that no network joins with that one: ECHO looks after what is needed there as well. */
  also?: readonly string[];
  /** live: a two-way channel (after Mission 3 the crew talks in real time). */
  briefing: { from: string; lines: string[]; live?: boolean };
  objectives: Objective[];
  /** Base XP for finishing; bonus XP shrinks with every hint used. */
  xp: { base: number; bonus: number };
  /** Commands this mission teaches (for the debrief and the codex). */
  learned: { command: string; what: string }[];
  debrief: { lines: string[]; consequence: string };
  /** Files put on the machine when the mission starts, where they are missing. */
  files?: readonly ImageEntry[];
  /**
   * After every command, on machines with rm and mv (Act 4: on any machine of the network): puts back anything the current objective still
   * needs. Returns what ECHO says about it, or null. Missions can't be failed.
   */
  repair?: (ctx: MissionContext, current: number) => string | null;
  /** Sets up other machines than `machine` when the mission starts. */
  prepare?: (ctx: Omit<MissionContext, 'startedAt'>) => void;
  /** Something was done by hand in the world while the mission runs: what it does to the machines (a cable plugged in). */
  onFlag?: (flag: string, ctx: Omit<MissionContext, 'startedAt'>) => void;
  /** What finishing changes on the machine itself (new files, a status flipping), and on others through `at`. */
  applyOnComplete?: (machine: Machine, at?: MissionContext['at']) => void;
  /** Name of the world reaction the app plays on completion (lights, holograms, doors). */
  worldReaction?: string;
  /** ECHO's teaching card for each objective, shown in the terminal's side panel. */
  teach: Record<string, TeachCard>;
}

/** A concept explained just before it is needed (ECHO's side panel). */
export interface TeachCard {
  title: string;
  body: string;
  /** Example commands with what they do. */
  examples: [string, string][];
}

export type MissionStatus = 'available' | 'active' | 'complete';

/** Saved progress of one mission (plain JSON). */
export interface MissionProgress {
  id: string;
  status: MissionStatus;
  /** Index of the current objective. */
  current: number;
  startedAt: number;
  /** Hint levels used per objective id (0–3). */
  hints: Record<string, number>;
  /** Real milliseconds played inside this mission (for the debrief). */
  playedMs: number;
  /** XP awarded when it completed. */
  awardedXp?: number;
}

export type MissionEvent =
  | { type: 'objective'; mission: string; objective: string; index: number }
  | { type: 'complete'; mission: string; xp: number; bonus: number };
