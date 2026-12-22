/**
 * M5b: codex data (mastery, command counting, lore unlocks, the record), saves with and without
 * codex data, the intro script, the new app state, transition timing.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { commandsIn, masteryFor, parseCodex } from '../../src/game/codex';
import { GameSession } from '../../src/app/game-session';
import { buildCodexData } from '../../src/app/codex-data';
import { LORE, loreUnlocked } from '../../src/content/hideout/lore';
import { HIDEOUT_MISSIONS } from '../../src/content/hideout/missions/index';
import { INTERACTABLES } from '../../src/content/hideout/interactables';
import { parseSave, serializeSave } from '../../src/game/save';
import { REGISTRY } from '../../src/sim/index';
import { StateMachine, TRANSITIONS } from '../../src/app/state';
import { transitionMs } from '../../src/ui/transition';
import { INTRO } from '../../src/ui/intro';

const known = new Set(REGISTRY.keys());

describe('codex: counting commands and mastery', () => {
  it('mastery levels: not used, novice (1), practised (5), mastered (15)', () => {
    expect([0, 1, 4, 5, 14, 15, 99].map((n) => masteryFor(n).title)).toEqual(['Not used yet', 'Novice', 'Novice', 'Practised', 'Practised', 'Mastered', 'Mastered']);
    expect(masteryFor(3).next).toBe(5);
    expect(masteryFor(20).next).toBeNull();
  });
  it('finds every command a line runs: pipes, lists, redirections, quotes, assignments', () => {
    expect(commandsIn('ls -a | cat > out.txt; cd ..', known)).toEqual(['ls', 'cat', 'cd']);
    expect(commandsIn('echo "ls | cat" && pwd', known)).toEqual(['echo', 'pwd']);
    expect(commandsIn('cat < notes.txt>>copy', known)).toEqual(['cat']);
    expect(commandsIn('X=1 ls', known)).toEqual(['ls']);
    expect(commandsIn('LS; ./run', known)).toEqual([]);
    expect(commandsIn('sudo ls | cat; sudo -u kestrel grep x y; sudo -l; sudo -ukestrel cat a', known)).toEqual(['sudo', 'ls', 'cat', 'sudo', 'grep', 'sudo', 'sudo', 'cat']); // M7a: sudo's command counts too
    expect(commandsIn('', known)).toEqual([]);
  });
  it('a session counts only lines that succeeded', () => {
    const g = GameSession.fresh(() => 1);
    g.run('ls');
    g.run('ls /nope'); // fails: not counted
    g.run('cd /opt && pwd');
    g.run('ech hello');
    expect(Object.fromEntries(g.uses)).toEqual({ ls: 1, cd: 1, pwd: 1 });
  });
  it('damaged codex data in a save is cleaned, not fatal', () => {
    expect(parseCodex(null)).toEqual({ uses: {}, read: [] });
    expect(parseCodex({ uses: { ls: 3, 'rm -rf': 2, cd: -1, cat: 'x', pwd: 2.7 }, read: ['crew_board', 7, '<script>'] })).toEqual({ uses: { ls: 3, pwd: 2 }, read: ['crew_board'] });
  });
});

describe('codex: saves', () => {
  it('uses and reads survive a save; a v0.0.9 save without codex data still loads', () => {
    const g = GameSession.fresh(() => 1);
    g.run('ls');
    g.run('ls -a');
    g.recordRead('crew_board');
    expect(g.recordRead('crew_board')).toBe(false); // not new the second time
    const text = serializeSave(g.toSave({ x: 0, z: 0, yaw: 0 }, []));
    const g2 = GameSession.fromSave(parseSave(text));
    expect(g2.uses.get('ls')).toBe(2);
    expect([...g2.read]).toEqual(['crew_board']);
    const old = JSON.parse(text) as Record<string, unknown>;
    delete old.codex;
    const g3 = GameSession.fromSave(parseSave(JSON.stringify(old)));
    expect(g3.uses.size).toBe(0);
    expect(g3.read.size).toBe(0);
  });
});

describe('codex: what it shows', () => {
  it('a new game: no commands met, the three opening lore entries, Mission 1 waiting', () => {
    const d = buildCodexData(GameSession.fresh(() => 1));
    expect(d.commands.filter((c) => c.met)).toEqual([]);
    // the ops terminal's commands: the Data Center's (cp mv rm find grep) live on its own machines
    expect(d.commands.map((c) => c.name).sort()).toEqual(['cat', 'cd', 'clear', 'echo', 'exit', 'help', 'history', 'ls', 'man', 'mkdir', 'pwd', 'rmdir', 'touch']);
    expect(d.lore.filter((l) => l.unlocked).map((l) => l.id)).toEqual(['sector-9', 'nexus', 'null-sector']);
    expect(d.record.missions.filter((m) => m.actId === 'hideout').map((m) => m.status)).toEqual(['available', 'locked', 'locked', 'locked', 'locked']);
    expect(d.record).toMatchObject({ xp: 0, rank: 'Recruit', commandsMet: 0, commandsMastered: 0 });
  });
  it('after Mission 1: its commands are met and credited to it, ECHO\'s entry unlocks, Mission 2 waits', () => {
    let t = 1000;
    const g = GameSession.fresh(() => t);
    g.start('hideout-01-cold-boot');
    for (const l of ['cat README.txt', 'cd /opt/echo', 'cd core', 'cat wake.log']) {
      t += 1000;
      g.run(l);
    }
    const d = buildCodexData(g);
    const cd = d.commands.find((c) => c.name === 'cd')!;
    expect(cd).toMatchObject({ met: true, uses: 2, learnedIn: 'Cold Boot' });
    expect(cd.examples.length).toBeGreaterThan(0);
    expect(d.lore.find((l) => l.id === 'echo')!.unlocked).toBe(true);
    expect(d.record.missions.filter((m) => m.actId === 'hideout').map((m) => m.status)).toEqual(['complete', 'available', 'locked', 'locked', 'locked']);
    expect(d.record.missions[0]!.xp).toBeGreaterThan(0);
  });
  it('lore: unique ids; every unlock points at a real mission or a readable thing', () => {
    expect(new Set(LORE.map((l) => l.id)).size).toBe(LORE.length);
    const meta = JSON.parse(readFileSync('public/models/hideout/hideout-meta.json', 'utf8')) as { interactables: { id: string; kind: string }[] };
    for (const l of LORE) {
      const u = l.unlock;
      if ('mission' in u) expect(HIDEOUT_MISSIONS.some((m) => m.id === u.mission), l.id).toBe(true);
      if ('read' in u) {
        expect(meta.interactables.find((i) => i.id === u.read)?.kind, l.id).toBe('read');
        expect(INTERACTABLES[u.read]?.text, l.id).toBeTruthy();
      }
      expect(l.body.join(' ').length).toBeGreaterThan(40);
    }
    // the whole act unlocks every story entry
    const all = new Set(HIDEOUT_MISSIONS.map((m) => m.id));
    expect(LORE.filter((l) => !('read' in l.unlock)).every((l) => loreUnlocked(l, all, new Set()))).toBe(true);
  });
});

describe('presentation', () => {
  it('intro: NEXUS breaks off mid-sentence, Kestrel cuts in, then the stairwell', () => {
    expect(INTRO.map((p) => p.kind)).toEqual(['nexus', 'kestrel', 'wake']);
    expect(INTRO[0]!.lines.at(-1)).toMatch(/and$/);
    expect(INTRO[1]!.lines.join(' ')).toMatch(/flashlight/);
  });
  it('app states: title → intro → location; nothing goes back into the intro', () => {
    const fsm = new StateMachine('boot');
    fsm.go('title');
    fsm.go('intro');
    fsm.go('location');
    expect(TRANSITIONS.intro).toEqual(['location']);
    for (const [from, to] of Object.entries(TRANSITIONS)) if (from !== 'title') expect(to.includes('intro'), from).toBe(false);
  });
  it('transitions stay under the plan\'s 600 ms', () => {
    expect(transitionMs(false)).toBeLessThan(600);
    expect(transitionMs(true)).toBeLessThan(600);
  });
});
