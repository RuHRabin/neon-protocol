/**
 * Achievements: small extras for playing thoroughly, curiously or on one's own. Nothing depends on them. Each is a pure
 * question about the playthrough, except for "feats": those are noticed when they happen, and noted under the achievement's id.
 */
import type { MissionProgress } from '../game/missions/types';

export interface Achievement {
  id: string;
  title: string;
  /** How to get it, or how it was got. */
  text: string;
  /** The text is shown only once it is earned. */
  secret?: boolean;
  /** How far the player is, and how far it is. Earned when `now` reaches `goal`. */
  progress: (v: Progress) => readonly [now: number, goal: number];
}

/** What achievements may look at. */
export interface Progress {
  /** Finished operations by id. */
  done: ReadonlySet<string>;
  missions: ReadonlyMap<string, MissionProgress>;
  /** The operations of each act, in order. */
  acts: readonly (readonly string[])[];
  /** Successful uses by command. */
  uses: ReadonlyMap<string, number>;
  feats: ReadonlySet<string>;
  lore: { found: number; total: number };
}

const yes = (b: boolean) => [b ? 1 : 0, 1] as const;
const act = (i: number) => (v: Progress) => [v.acts[i]!.filter((m) => v.done.has(m)).length, v.acts[i]!.length] as const;
const unaided = (v: Progress, id: string) => v.done.has(id) && Object.values(v.missions.get(id)?.hints ?? {}).every((n) => !n);
const feat = (id: string) => (v: Progress) => yes(v.feats.has(id));
const different = (v: Progress) => [...v.uses.values()].filter((n) => n > 0).length;
const mastered = (v: Progress) => [...v.uses.values()].filter((n) => n >= 15).length;

export const ACHIEVEMENTS: readonly Achievement[] = [
  { id: 'first-words', title: 'First words', text: 'Run a command that works.', progress: (v) => yes(different(v) > 0) },
  { id: 'act-1', title: 'Out of the Hideout', text: 'Finish every operation of the first act.', progress: act(0) },
  { id: 'act-2', title: 'Cold iron', text: 'Finish every operation in the Data Center.', progress: act(1) },
  { id: 'act-3', title: 'Keyholder', text: 'Finish every operation in the Security Facility.', progress: act(2) },
  { id: 'act-4', title: 'Lamplighter', text: 'Finish every operation in the Network District.', progress: act(3) },
  { id: 'act-5', title: 'Not any more', text: 'Finish the story.', progress: act(4) },
  { id: 'unaided', title: 'I’ve got this', text: 'Finish an operation without a hint.', progress: (v) => yes([...v.done].some((m) => unaided(v, m))) },
  {
    id: 'unaided-act', title: 'No questions', text: 'Finish a whole act without a hint.',
    progress: (v) => [Math.max(...v.acts.map((a) => a.filter((m) => unaided(v, m)).length)), 5],
  },
  { id: 'unaided-all', title: 'By the manual', text: 'Finish all twenty-five operations without a hint.', progress: (v) => [[...v.done].filter((m) => unaided(v, m)).length, 25] },
  { id: 'words-10', title: 'Small talk', text: 'Use ten different commands.', progress: (v) => [different(v), 10] },
  { id: 'words-25', title: 'Conversation', text: 'Use twenty-five different commands.', progress: (v) => [different(v), 25] },
  { id: 'words-40', title: 'Fluent', text: 'Use forty different commands.', progress: (v) => [different(v), 40] },
  { id: 'mastered-1', title: 'Muscle memory', text: 'Master a command: use it fifteen times.', progress: (v) => [Math.max(0, ...v.uses.values()), 15] },
  { id: 'mastered-10', title: 'Old hand', text: 'Master ten commands.', progress: (v) => [mastered(v), 10] },
  { id: 'manual', title: 'Read the manual', text: 'Open five manual pages with man.', progress: (v) => [v.uses.get('man') ?? 0, 5] },
  { id: 'lore-half', title: 'Good listener', text: 'Find half of the codex’s lore.', progress: (v) => [v.lore.found, Math.ceil(v.lore.total / 2)] },
  { id: 'lore-all', title: 'Archivist', text: 'Find all of the codex’s lore.', progress: (v) => [v.lore.found, v.lore.total] },
  { id: 'practice', title: 'Sandcastle', text: 'Try something in the codex’s sandbox.', progress: feat('practice') },
  { id: 'plumber', title: 'Plumber', text: 'Join three commands with pipes, in one line that works.', progress: feat('plumber') },
  { id: 'loop', title: 'And again', text: 'Write a loop at the prompt.', progress: feat('loop') },
  { id: 'deep', title: 'Four chairs', text: 'Be three machines away from the one you’re sitting at.', progress: feat('deep') },
  { id: 'typo', title: 'Everybody does it', text: 'Type a command that doesn’t exist.', secret: true, progress: feat('typo') },
  { id: 'clumsy', title: 'I kept a copy', text: 'Make ECHO put something back.', secret: true, progress: feat('clumsy') },
  { id: 'noodles', title: 'Also yes', text: 'Stop at the noodle stall.', secret: true, progress: feat('noodles') },
  { id: 'cake', title: 'Second verse', text: 'Find the birthday cake.', secret: true, progress: feat('cake') },
];

/** Things only looked at that count, and for what. */
export const SIGHTS: Readonly<Record<string, string>> = { nd_noodles: 'noodles', mf_cake: 'cake' };

export const isEarned = (a: Achievement, v: Progress): boolean => {
  const [now, goal] = a.progress(v);
  return now >= goal;
};
