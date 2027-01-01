/** M10a: the achievements. What earns each of them, what doesn't, saves with and without them, and the codex's page. */
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { achievementList, collect, progressOf } from '../../src/app/achievements';
import { buildCodexData } from '../../src/app/codex-data';
import { GameSession } from '../../src/app/game-session';
import { ACHIEVEMENTS, SIGHTS } from '../../src/content/achievements';
import { ACTS, ALL_MISSIONS } from '../../src/content/acts';
import { LORE } from '../../src/content/lore';
import { parseCodex } from '../../src/game/codex';
import { featsIn } from '../../src/game/feats';
import { parseSave, serializeSave } from '../../src/game/save';
import { REGISTRY } from '../../src/sim/index';

const ids = (g: GameSession) => collect(g).map((a) => a.id);
const PLACE = { x: 0, z: 0, yaw: 0 };
const again = (g: GameSession) => GameSession.fromSave(parseSave(serializeSave(g.toSave(PLACE, []))));
const interactables = readdirSync('public/models').flatMap((d) => {
  try {
    return (JSON.parse(readFileSync(`public/models/${d}/${d}-meta.json`, 'utf8')) as { interactables: { id: string; kind: string }[] }).interactables;
  } catch {
    return [];
  }
});

describe('the list', () => {
  it('has twenty-five, each with its own id and title, and a text', () => {
    expect(ACHIEVEMENTS).toHaveLength(25);
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(25);
    expect(new Set(ACHIEVEMENTS.map((a) => a.title)).size).toBe(25);
    for (const a of ACHIEVEMENTS) {
      expect(a.id).toMatch(/^[a-z0-9-]{1,32}$/);
      expect(a.text).toMatch(/\.$/);
    }
  });

  it('a new game has none', () => expect(ids(GameSession.fresh())).toEqual([]));

  it('every one can be earned in one game', () => {
    const g = GameSession.fresh();
    ACTS.forEach((_, i) => g.finishAct(i));
    for (const c of [...REGISTRY.keys()].slice(0, 40)) g.uses.set(c, 15);
    g.uses.set('man', 15);
    for (const i of interactables) g.recordRead(i.id);
    for (const f of ['practice', 'plumber', 'loop', 'deep', 'typo', 'clumsy', ...Object.values(SIGHTS)]) g.feats.add(f);
    collect(g);
    expect(ACHIEVEMENTS.filter((a) => !g.earned.has(a.id)).map((a) => a.id)).toEqual([]);
  });

  it('the numbers in it are the game’s', () => {
    const v = progressOf(GameSession.fresh());
    const goal = (id: string) => ACHIEVEMENTS.find((a) => a.id === id)!.progress(v)[1];
    expect(goal('unaided-all')).toBe(ALL_MISSIONS.length);
    for (const a of ACTS) expect(goal('unaided-act')).toBe(a.missions.length);
    expect(goal('lore-all')).toBe(LORE.length);
    expect(goal('words-40')).toBeLessThan(REGISTRY.size);
  });

  it('everything to be read for the lore is a thing in the world, and so are the sights', () => {
    const there = new Set(interactables.map((i) => i.id));
    for (const l of LORE) if ('read' in l.unlock) expect(there.has(l.unlock.read), l.unlock.read).toBe(true);
    for (const id of Object.keys(SIGHTS)) expect(interactables.find((i) => i.id === id)?.kind).toBe('info');
  });
});

describe('operations', () => {
  it('a finished act earns its own, and no other act’s', () => {
    const g = GameSession.fresh();
    g.finishAct(0);
    expect(ids(g)).toEqual(['act-1', 'unaided', 'unaided-act']);
    g.finishAct(1);
    expect(ids(g)).toEqual(['act-2']);
  });

  it('a hint costs the act without hints, and nothing else', () => {
    const g = GameSession.fresh();
    g.finishAct(0);
    g.missions.get(ACTS[0]!.missions[2]!.id)!.hints = { x: 1 };
    expect(ids(g)).toEqual(['act-1', 'unaided']);
    const list = achievementList(g);
    expect(list.find((a) => a.id === 'unaided-act')).toMatchObject({ earned: false, now: 4, goal: 5 });
    expect(list.find((a) => a.id === 'unaided-all')).toMatchObject({ earned: false, now: 4, goal: 25 });
  });

  it('a hint taken with the button counts', () => {
    const g = GameSession.fresh();
    g.start(ALL_MISSIONS[0]!.id);
    g.hint();
    g.missions.get(ALL_MISSIONS[0]!.id)!.status = 'complete';
    expect(ids(g)).not.toContain('unaided');
  });
});

describe('commands', () => {
  it('the first that works, not one that fails', () => {
    const g = GameSession.fresh();
    g.run('cat nothing-here');
    expect(ids(g)).toEqual([]);
    g.run('pwd');
    expect(ids(g)).toEqual(['first-words']);
    expect(ids(g)).toEqual([]);
  });

  it('fifteen uses, and five manual pages', () => {
    const g = GameSession.fresh();
    for (let i = 0; i < 14; i++) g.run('pwd');
    expect(ids(g)).not.toContain('mastered-1');
    g.run('pwd');
    expect(ids(g)).toContain('mastered-1');
    for (const c of ['ls', 'cd', 'cat', 'pwd']) g.run(`man ${c}`);
    g.run('man nothing');
    expect(ids(g)).not.toContain('manual');
    g.run('man man');
    expect(ids(g)).toContain('manual');
  });

  it('a name that doesn’t exist', () => {
    const g = GameSession.fresh();
    g.run('sl');
    expect(ids(g)).toEqual(['typo']);
  });

  it.each([
    ['cat /etc/passwd | grep a | grep b', 0, ['plumber']],
    ['cat x |\n grep a', 0, []],
    ['cat x | grep a; cat y | grep b', 0, []],
    ['cat x || cat y || cat z', 0, []],
    ['echo "a | b | c"', 0, []],
    ["echo 'a | b' | cat", 0, []],
    ['echo a \\| b \\| c', 0, []],
    ['cat x | grep a | grep b', 1, []],
    ['for f in a b; do echo $f; done', 0, ['loop']],
    ['for f in a b\ndo\n  echo $f\ndone\n', 0, ['loop']],
    ['cd /tmp && while read x; do echo $x; done < f', 0, ['loop']],
    ['if true; then until true; do :; done; fi', 0, ['loop']],
    ['echo for you, until we are done', 0, []],
    ['echo "for x; do; done"', 0, []],
    ['grep for x', 0, []],
    ['nonsense | cat | cat', 127, ['typo']],
  ])('%j (exit %i) shows %j', (line, exit, feats) => expect(featsIn(line, exit)).toEqual(feats));

  it('a loop typed over several lines counts once it is finished', () => {
    const g = GameSession.fresh();
    for (const line of ['for n in 1 2', 'do', 'echo $n']) g.moveOn('null-ops', { do: 'run', line });
    expect(g.feats.has('loop')).toBe(false);
    g.moveOn('null-ops', { do: 'run', line: 'done' });
    expect(g.feats.has('loop')).toBe(true);
  });

  it('three machines away, not two', () => {
    let t = 1_000_000;
    const g = GameSession.fresh(() => t);
    for (let i = 0; i < 4; i++) g.finishAct(i);
    const ssh = (line: string) => {
      let m = g.moveOn('s9-kiosk', { do: 'run', line });
      for (let i = 0; i < 40 && m.result.waiting; i++) {
        t += 1000;
        m = g.moveOn('s9-kiosk', m.result.waiting.kind === 'line' ? { do: 'answer', text: 'yes' } : { do: 'wake' });
      }
      return g.on('s9-kiosk').shell.hops;
    };
    const names = g.on('s9-kiosk').machine.vfs.readFile('/etc/hosts', { uid: 0, gid: 0, groups: [] } as never);
    expect(String(names)).toContain('radio');
    expect(ssh('ssh radio')).toBe(1);
    expect(ssh('ssh exchange')).toBe(2);
    expect(g.feats.has('deep')).toBe(false);
    expect(ssh('ssh radio')).toBe(3);
    expect(ids(g)).toContain('deep');
  });

  it('ECHO putting something back', () => {
    const g = GameSession.fresh();
    g.finishAct(0);
    g.start('datacenter-01-night-shift');
    g.runOn('s9-store-03', 'rm -f /srv/nothing');
    expect(ids(g)).not.toContain('clumsy');
    const { echo } = g.runOn('s9-store-03', 'rm -r /srv/archive/2087 /srv/archive/2088');
    expect(echo).not.toBeNull();
    expect(ids(g)).toContain('clumsy');
  });
});

describe('saves', () => {
  it('keep what is earned, and it isn’t announced twice', () => {
    const g = GameSession.fresh();
    g.run('pwd');
    g.run('sl');
    g.feats.add('cake');
    expect(ids(g)).toEqual(['first-words', 'typo', 'cake']);
    const b = again(g);
    expect([...b.earned]).toEqual(['first-words', 'typo', 'cake']);
    expect(ids(b)).toEqual([]);
  });

  it('a save from before there were any gets what its game has earned', () => {
    const g = GameSession.fromSave(parseSave(readFileSync('tests/unit/fixtures/save-m9b.json', 'utf8')));
    expect([...g.earned]).toEqual([]);
    const got = ids(g);
    expect(got).toEqual(expect.arrayContaining(['first-words', 'act-1', 'act-2', 'act-3', 'act-4', 'unaided-act']));
    expect(got).not.toContain('act-5');
  });

  it('odd entries are dropped, unknown ones are harmless', () => {
    const s = JSON.parse(serializeSave(GameSession.fresh().toSave(PLACE, []))) as Record<string, unknown>;
    for (const [raw, kept] of [[['typo', 7, 'NO GOOD', null, 'from-later'], ['typo', 'from-later']], ['typo', []], [undefined, []]] as const) {
      const p = parseSave(JSON.stringify({ ...s, achievements: raw }));
      expect(p.achievements).toEqual(kept);
      expect(buildCodexData(GameSession.fromSave(p)).record.achievements).toBe(kept.length ? 1 : 0);
    }
  });

  it('uses of ssh-keygen and [ survive (they were lost until v0.0.22)', () => {
    const uses = Object.fromEntries([...REGISTRY.keys()].map((c) => [c, 3]));
    expect(parseCodex({ uses, read: [] }).uses).toEqual(uses);
    expect(Object.keys(parseCodex({ uses: { __proto__x: 1, 'A B': 2, '../x': 3 }, read: [] }).uses)).toEqual([]);
  });
});

describe('the codex’s page', () => {
  it('keeps secrets until they are out', () => {
    const g = GameSession.fresh();
    const secret = () => achievementList(g).find((a) => a.id === 'typo')!;
    expect(secret().text).toMatch(/^A secret/);
    g.run('sl');
    collect(g);
    expect(secret()).toMatchObject({ earned: true, text: 'Type a command that doesn’t exist.' });
  });

  it('counts them in the record, and never shows more than the goal', () => {
    const g = GameSession.fresh();
    for (let i = 0; i < 20; i++) g.run('pwd');
    collect(g);
    const d = buildCodexData(g);
    expect(d.record).toMatchObject({ achievements: 2, achievementsTotal: 25 });
    for (const a of d.achievements) expect(a.now).toBeLessThanOrEqual(a.goal);
  });
});
