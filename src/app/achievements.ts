/** Which achievements a playthrough has earned (content/achievements.ts lists them). Pure: unit-tested. */
import { ACHIEVEMENTS, isEarned, type Achievement, type Progress } from '../content/achievements';
import { ACTS } from '../content/acts';
import { loreUnlocked } from '../content/hideout/lore';
import { LORE } from '../content/lore';
import type { CodexAchievement } from '../ui/codex';
import type { GameSession } from './game-session';

export function progressOf(g: GameSession): Progress {
  const done = g.done();
  return {
    done,
    missions: g.missions,
    acts: ACTS.map((a) => a.missions.map((m) => m.id)),
    uses: g.uses,
    feats: g.feats,
    lore: { found: LORE.filter((l) => loreUnlocked(l, done, g.read)).length, total: LORE.length },
  };
}

/** Notes what has been earned since the last look, and returns it. What is earned stays earned. */
export function collect(g: GameSession): Achievement[] {
  const now = progressOf(g);
  const fresh = ACHIEVEMENTS.filter((a) => !g.earned.has(a.id) && isEarned(a, now));
  for (const a of fresh) g.earned.add(a.id);
  return fresh;
}

/** The codex's page. A secret keeps its text, and how far it is, to itself. */
export function achievementList(g: GameSession): CodexAchievement[] {
  const v = progressOf(g);
  return ACHIEVEMENTS.map((a) => {
    const earned = g.earned.has(a.id);
    const [now, goal] = a.progress(v);
    return { id: a.id, title: a.title, text: a.secret && !earned ? 'A secret. You’ll know it when it happens.' : a.text, earned, now: earned ? goal : Math.min(now, goal), goal };
  });
}
