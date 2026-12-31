/**
 * Mission engine: runs one mission at a time over a machine. Pure (no DOM, no three.js).
 *
 * - evaluate() checks the current objective against the machine's state and advances through
 *   every objective that is already satisfied, in order. It returns what happened (events), so
 *   the app can autosave, show toasts and trigger world reactions.
 * - Hints come in three levels per objective; each level used costs bonus XP. Missions can't be
 *   failed: pressure comes only from optional bonuses.
 */
import type { MissionContext, MissionDef, MissionEvent, MissionProgress } from './types';

export const HINT_COST = 10;

export function newProgress(def: MissionDef): MissionProgress {
  return { id: def.id, status: 'available', current: 0, startedAt: 0, hints: {}, playedMs: 0 };
}

export function startMission(p: MissionProgress, simNow: number): void {
  if (p.status !== 'available') return;
  p.status = 'active';
  p.current = 0;
  p.startedAt = simNow;
}

export function hintsUsed(p: MissionProgress): number {
  return Object.values(p.hints).reduce((a, b) => a + b, 0);
}

export function bonusLeft(def: MissionDef, p: MissionProgress): number {
  return Math.max(0, def.xp.bonus - hintsUsed(p) * HINT_COST);
}

/** Checks the machine and advances. Safe to call as often as wanted. */
export function evaluate(def: MissionDef, p: MissionProgress, ctx: Omit<MissionContext, 'startedAt'>): MissionEvent[] {
  if (p.status !== 'active') return [];
  const events: MissionEvent[] = [];
  const full: MissionContext = { ...ctx, startedAt: p.startedAt };
  while (p.current < def.objectives.length) {
    const obj = def.objectives[p.current]!;
    let done: boolean;
    try {
      done = obj.check(full);
    } catch {
      done = false; // a broken check never completes an objective, and never crashes the game
    }
    if (!done) break;
    events.push({ type: 'objective', mission: def.id, objective: obj.id, index: p.current });
    p.current++;
  }
  if (p.current >= def.objectives.length) {
    const bonus = bonusLeft(def, p);
    p.status = 'complete';
    p.awardedXp = def.xp.base + bonus;
    events.push({ type: 'complete', mission: def.id, xp: p.awardedXp, bonus });
  }
  return events;
}

/** Puts back what the active mission still needs (see MissionDef.repair). ECHO's words, or null. */
export function repairMission(def: MissionDef, p: MissionProgress, ctx: Omit<MissionContext, 'startedAt'>): string | null {
  if (p.status !== 'active' || !def.repair) return null;
  try {
    return def.repair({ ...ctx, startedAt: p.startedAt }, p.current);
  } catch {
    return null;
  }
}

/** The next hint for the current objective (levels 1→3), or null when none are left. */
export function nextHint(def: MissionDef, p: MissionProgress): { level: number; text: string } | null {
  if (p.status !== 'active') return null;
  const obj = def.objectives[p.current];
  if (!obj) return null;
  const used = p.hints[obj.id] ?? 0;
  if (used >= 3) return null;
  p.hints[obj.id] = used + 1;
  return { level: used + 1, text: obj.hints[used]! };
}

/** Hints already shown for the current objective (to show them again after reopening the terminal). */
export function shownHints(def: MissionDef, p: MissionProgress): string[] {
  const obj = def.objectives[p.current];
  if (!obj) return [];
  return obj.hints.slice(0, p.hints[obj.id] ?? 0);
}

/** Validates saved progress against the mission it claims to be (damaged saves don't crash the game). */
export function parseProgress(def: MissionDef, raw: unknown): MissionProgress {
  const o = (raw ?? {}) as Partial<MissionProgress>;
  const p = newProgress(def);
  if (o.status === 'active' || o.status === 'complete') p.status = o.status;
  if (typeof o.current === 'number' && Number.isInteger(o.current)) p.current = Math.max(0, Math.min(def.objectives.length, o.current));
  if (typeof o.startedAt === 'number' && Number.isFinite(o.startedAt)) p.startedAt = o.startedAt;
  if (typeof o.playedMs === 'number' && Number.isFinite(o.playedMs)) p.playedMs = Math.max(0, o.playedMs);
  if (o.hints && typeof o.hints === 'object') {
    for (const obj of def.objectives) {
      const v = (o.hints as Record<string, unknown>)[obj.id];
      if (typeof v === 'number' && Number.isInteger(v)) p.hints[obj.id] = Math.max(0, Math.min(3, v));
    }
  }
  if (p.status === 'complete') {
    p.current = def.objectives.length;
    p.awardedXp = typeof o.awardedXp === 'number' && Number.isFinite(o.awardedXp) ? Math.max(0, Math.min(def.xp.base + def.xp.bonus, o.awardedXp)) : def.xp.base;
  }
  return p;
}

/** Operator rank from total XP (shown in the debrief and the pause menu). */
export const RANKS: readonly { xp: number; title: string }[] = [
  { xp: 0, title: 'Recruit' },
  { xp: 150, title: 'Operator' },
  { xp: 500, title: 'Runner' },
  { xp: 1200, title: 'Specialist' },
  { xp: 2500, title: 'Ghost' },
  { xp: 4500, title: 'Pathfinder' },
  { xp: 7000, title: 'Architect' },
];

export function rankFor(xp: number): { title: string; next: number | null; floor: number } {
  let i = 0;
  while (i + 1 < RANKS.length && xp >= RANKS[i + 1]!.xp) i++;
  return { title: RANKS[i]!.title, floor: RANKS[i]!.xp, next: RANKS[i + 1]?.xp ?? null };
}
