/**
 * Builds what the codex shows (ui/codex.ts) from a playthrough: the commands met and their
 * mastery, lore unlocked, and the operator's record. Pure (no DOM): unit-tested.
 */
import { REGISTRY, manPageData } from '../sim/index';
import { masteryFor } from '../game/codex';
import { hintsUsed, rankFor } from '../game/missions/engine';
import { LORE as HIDEOUT_LORE, loreUnlocked } from '../content/hideout/lore';
import { DC_LORE } from '../content/datacenter/lore';
import { MF_LORE } from '../content/mainframe/lore';
import { ND_LORE } from '../content/network/lore';
import { SF_LORE } from '../content/security/lore';
import { actOf } from '../content/acts';
import type { CodexData } from '../ui/codex';
import type { GameSession } from './game-session';

/** Every lore entry in the game, in codex order. */
export const LORE = [...HIDEOUT_LORE, ...DC_LORE, ...SF_LORE, ...ND_LORE, ...MF_LORE];

/** Command order in the codex: roughly the order the act teaches them. */
const ORDER = ['pwd', 'ls', 'cd', 'cat', 'man', 'help', 'history', 'clear', 'echo', 'mkdir', 'touch', 'rmdir', 'cp', 'mv', 'rm', 'find', 'grep', 'whoami', 'id', 'groups', 'chmod', 'chown', 'chgrp', 'sudo', 'hostname', 'ip', 'ping', 'ssh', 'scp', 'ssh-keygen', 'exit', 'bash', 'ps', 'top', 'pgrep', 'pkill', 'kill', 'sleep', 'systemctl', 'journalctl', 'nano'];

export function buildCodexData(g: GameSession): CodexData {
  // where each command was first taught ("cd /path" teaches cd)
  const learnedIn = new Map<string, string>();
  for (const d of g.defs) {
    if (g.missions.get(d.id)?.status !== 'complete') continue;
    for (const l of d.learned) {
      const name = l.command.split(/\s+/)[0]!;
      if (REGISTRY.has(name) && !learnedIn.has(name)) learnedIn.set(name, d.title);
    }
  }
  // the commands of the machines used so far (the Data Center's arrive with its machines)
  const here = new Set(g.commandNames());
  const names = [...ORDER.filter((n) => here.has(n)), ...[...here].filter((n) => !ORDER.includes(n))];
  const commands = names.map((name) => {
    const spec = REGISTRY.get(name)!;
    const page = manPageData(name);
    const uses = g.uses.get(name) ?? 0;
    return {
      name,
      summary: spec.summary,
      description: page?.description ?? spec.summary,
      examples: (page?.examples ?? []).map(([a, b]) => [a, b] as [string, string]),
      uses,
      mastery: masteryFor(uses),
      met: uses > 0 || learnedIn.has(name),
      learnedIn: learnedIn.get(name) ?? null,
    };
  });
  const done = g.done();
  const lore = LORE.map((e) => ({ id: e.id, group: e.group, title: e.title, body: e.body, unlocked: loreUnlocked(e, done, g.read) }));
  const rank = rankFor(g.xp);
  // a mission is visible once the one before it is done (or it is the first)
  let prevDone = true;
  const missions = g.defs.map((d) => {
    const p = g.missions.get(d.id)!;
    const status = p.status === 'complete' || p.status === 'active' ? p.status : prevDone ? 'available' : 'locked';
    prevDone = p.status === 'complete';
    const act = actOf(d.id);
    return { title: d.title, act: d.act, actId: act.id, actName: act.name, status, hints: hintsUsed(p), xp: p.status === 'complete' ? (p.awardedXp ?? d.xp.base) : null } as const;
  });
  return {
    commands,
    lore,
    record: {
      rank: rank.title,
      xp: g.xp,
      toNext: rank.next === null ? null : rank.next - g.xp,
      playMs: g.playMs,
      missions,
      commandsMet: commands.filter((c) => c.met).length,
      commandsMastered: commands.filter((c) => c.mastery.level >= 3).length,
      commandsTotal: commands.length,
      loreFound: lore.filter((l) => l.unlocked).length,
      loreTotal: lore.length,
    },
  };
}
