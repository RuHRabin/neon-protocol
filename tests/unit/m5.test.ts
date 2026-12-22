/**
 * M5: Missions 2–5, played through GameSession with real commands in NeonOS. For each: the
 * intended solution, alternative correct methods, and wrong attempts that must not count.
 * World actions (a breaker thrown, the hatch opened) are game-state facts set by setFlag().
 */
import { describe, expect, it } from 'vitest';
import { GameSession } from '../../src/app/game-session';
import { HIDEOUT_MISSIONS } from '../../src/content/hideout/missions/index';
import { HATCH_CODE } from '../../src/content/hideout/missions/way-out';
import { parseSave, serializeSave, SAVE_BUDGET_BYTES } from '../../src/game/save';

const ids = HIDEOUT_MISSIONS.map((m) => m.id);

/** A session where every mission before `id` is complete and `id` has just started. */
function at(id: string) {
  let t = 1_000_000;
  const g = GameSession.fresh(() => t);
  const before = ids.slice(0, ids.indexOf(id));
  for (const m of before) {
    const p = g.missions.get(m)!;
    p.status = 'complete';
    p.current = g.def(m)!.objectives.length;
    g.def(m)!.applyOnComplete?.(g.machine);
    if (g.def(m)!.worldReaction) g.world.add(g.def(m)!.worldReaction!);
  }
  expect(g.nextAvailable()?.id).toBe(id);
  t += 1000;
  g.start(id);
  const run = (...lines: string[]) => {
    for (const l of lines) {
      t += 1000;
      g.run(l);
    }
  };
  const cur = () => g.missions.get(id)!;
  return { g, run, cur };
}

describe('the act', () => {
  it('has five missions in order, each with teaching cards for every objective and three hints', () => {
    expect(ids).toEqual(['hideout-01-cold-boot', 'hideout-02-lights-out', 'hideout-03-dead-drop', 'hideout-04-signal', 'hideout-05-way-out']);
    for (const m of HIDEOUT_MISSIONS) {
      for (const o of m.objectives) {
        expect(m.teach[o.id], `${m.id}/${o.id}`).toBeTruthy();
        expect(o.hints).toHaveLength(3);
      }
      expect(m.worldReaction).toBeTruthy();
    }
  });
  it('typed level-3 hints work as written (terminal objectives)', () => {
    for (const m of HIDEOUT_MISSIONS.slice(1)) {
      const { run, cur } = at(m.id);
      for (const o of m.objectives) {
        const h = o.hints[2];
        if (h.startsWith('Type:  ')) run(h.slice(7));
        expect(cur().current, `${m.id}: after the hint for ${o.id}`).toBeGreaterThan(m.objectives.indexOf(o) - (h.startsWith('Type:') ? 0 : 1));
        if (!h.startsWith('Type:')) break; // world objective: needs the world
      }
    }
  });
});

describe('Mission 2 "Lights Out"', () => {
  it('intended path: absolute cd, ls -l, read the newest log, throw breaker C by hand', () => {
    const { g, run, cur } = at('hideout-02-lights-out');
    run('cd /srv/power');
    expect(cur().current).toBe(1);
    run('ls -l breakers', 'man ls', 'cat breakers/C.log');
    expect(cur().current).toBe(2);
    const ev = g.setFlag('breaker-c-reset');
    expect(ev.at(-1)).toMatchObject({ type: 'complete' });
    expect(g.world.has('power-on')).toBe(true);
    expect(g.machine.vfs.readFile('/srv/power/STATUS')).toContain('ONLINE');
  });
  it('the Cascade breaker really is the newest log (ls -l tells the truth)', () => {
    const { g } = at('hideout-02-lights-out');
    const t = (n: string) => g.machine.vfs.stat(`/srv/power/breakers/${n}.log`).mtime;
    expect(Math.max(t('A'), t('B'), t('D'))).toBeLessThan(t('C'));
    expect(g.shell.execute('ls -l /srv/power/breakers').events.map((e) => e.text).join('')).toMatch(/Nov {2}2 23:47 C\.log/);
  });
  it('alternatives pass: relative cd, deeper folder, reading every log', () => {
    const { run, cur } = at('hideout-02-lights-out');
    run('cd ../../srv/power/breakers'); // relative from home, standing inside counts
    expect(cur().current).toBe(1);
    run('cat A.log B.log C.log D.log');
    expect(cur().current).toBe(2);
  });
  it('wrong attempts do not count; throwing the breaker early waits for the earlier steps', () => {
    const { g, run, cur } = at('hideout-02-lights-out');
    run('cd /srv', 'ls power', 'cd srv/power', 'cat power/README');
    expect(cur().current).toBe(0);
    g.setFlag('breaker-c-reset'); // done early, by hand
    expect(cur().current).toBe(0);
    run('cd /srv/power', 'cat breakers/A.log', 'ls -l breakers/C.log');
    expect(cur().current).toBe(1);
    run('cat breakers/C.log');
    expect(cur().status).toBe('complete'); // the breaker was already thrown
  });
});

describe('Mission 3 "Dead Drop"', () => {
  it('intended path: ls -a, the hand-off, Kestrel\'s history, the hidden drop', () => {
    const { run, cur, g } = at('hideout-03-dead-drop');
    run('ls', 'ls -a', 'cd .handoff', 'ls -a', 'cat README');
    expect(cur().current).toBe(1);
    run('cat kestrel.history');
    expect(cur().current).toBe(2);
    run('cd /var/spool/relay', 'ls -a', 'cd .drop');
    expect(cur().current).toBe(3);
    run('ls', 'cat notes.txt');
    expect(cur().current).toBe(3); // the decoy
    run('ls -a', 'cat .msg-1104');
    expect(cur().status).toBe('complete');
    expect(g.world.has('crew-live')).toBe(true);
  });
  it('plain ls shows none of it (the point of the mission)', () => {
    const { g } = at('hideout-03-dead-drop');
    const out = (l: string) => g.shell.execute(l).events.map((e) => e.text).join('');
    expect(out('ls ~')).not.toMatch(/handoff/);
    expect(out('ls -a ~')).toMatch(/\.handoff/);
    expect(out('ls /var/spool/relay')).not.toMatch(/drop/);
    expect(out('ls /var/spool/relay/.drop')).not.toMatch(/msg/);
  });
  it('wrong attempts do not count', () => {
    const { run, cur } = at('hideout-03-dead-drop');
    run('cat ~/handoff/README', 'ls -a ~/.handoff', 'cat .handoff');
    expect(cur().current).toBe(0);
    run('cat ~/.handoff/README', 'ls -a ~/.handoff', 'history');
    expect(cur().current).toBe(1);
    run('cat ~/.handoff/kestrel.history', 'cd /var/spool/relay', 'cd drop');
    expect(cur().current).toBe(2);
  });
});

describe('Mission 4 "Signal"', () => {
  it('intended path: the spec, mkdir -p, touch, echo >', () => {
    const { run, cur, g } = at('hideout-04-signal');
    run('cat /srv/relay/SPEC');
    run('mkdir -p /srv/relay/outbox/ops /srv/relay/outbox/crew/kestrel /srv/relay/outbox/crew/operator');
    expect(cur().current).toBe(2);
    run('touch /srv/relay/outbox/ops/manifest');
    expect(cur().current).toBe(3);
    run('echo operator online > /srv/relay/outbox/crew/operator/hello');
    expect(cur().status).toBe('complete');
    expect(g.machine.vfs.readFile('/srv/relay/inbox/kestrel/hello')).toMatch(/kestrel online/);
  });
  it('alternatives pass: one folder at a time, relative paths, an echo-made manifest, >>', () => {
    const { run, cur } = at('hideout-04-signal');
    run('cat < /srv/relay/SPEC', 'cd /srv/relay', 'mkdir outbox', 'cd outbox', 'mkdir ops crew', 'mkdir crew/kestrel', 'mkdir crew/operator');
    expect(cur().current).toBe(2);
    run('echo > ops/manifest'); // not empty (one blank line) but it exists: the relay only needs it to exist
    expect(cur().current).toBe(3);
    run('echo "Operator Online" >> crew/operator/hello');
    expect(cur().status).toBe('complete');
  });
  it('wrong attempts do not count', () => {
    const { run, cur } = at('hideout-04-signal');
    run('cat /srv/relay/SPEC', 'mkdir /srv/relay/outbox/ops', 'mkdir -p /srv/relay/outbox/crew', 'mkdir -p /srv/relay/outbox/crew/operator');
    expect(cur().current).toBe(1); // ops missing (first mkdir failed), kestrel missing
    run('mkdir -p /srv/relay/outbox/ops /srv/relay/outbox/crew/kestrel');
    expect(cur().current).toBe(2);
    run('touch /srv/relay/outbox/manifest', 'mkdir /srv/relay/outbox/ops/manifest');
    expect(cur().current).toBe(2); // wrong place; a folder is not a file
    run('touch /srv/relay/outbox/ops/manifest', 'touch /srv/relay/outbox/ops/manifest2');
    expect(cur().current).toBe(2); // touch on a folder leaves it a folder
    run('rmdir /srv/relay/outbox/ops/manifest', 'touch /srv/relay/outbox/ops/manifest', 'echo hello > /srv/relay/outbox/crew/operator/hello', 'echo operator online');
    expect(cur().current).toBe(3);
  });
});

describe('Mission 5 "Way Out"', () => {
  it('intended path: README, the rotated log, write the code, open the hatch', () => {
    const { run, cur, g } = at('hideout-05-way-out');
    run('ls /srv/hatch', 'cat /srv/hatch/README');
    run('ls -l /var/log/nexus', 'cat /var/log/nexus/seal.log');
    expect(cur().current).toBe(1);
    run('cat /var/log/nexus/seal.log.1');
    expect(cur().current).toBe(2);
    run(`echo ${HATCH_CODE} > /srv/hatch/override`);
    expect(cur().current).toBe(3);
    g.setFlag('hatch-opened');
    expect(cur().status).toBe('complete');
    expect(g.world.has('hatch-open')).toBe(true);
    expect(g.xp).toBeGreaterThan(0);
  });
  it('the expired code and wrong formats are refused', () => {
    const { run, cur } = at('hideout-05-way-out');
    run('cat /srv/hatch/README', 'cat /var/log/nexus/seal.log.1');
    for (const bad of ['echo 4471 > /srv/hatch/override', `echo code ${HATCH_CODE} > /srv/hatch/override`, `echo ${HATCH_CODE}0 > /srv/hatch/override`, `echo ${HATCH_CODE} > /srv/hatch/overide`, `echo ${HATCH_CODE}`]) {
      run(bad);
      expect(cur().current, bad).toBe(2);
    }
    run(`echo "  ${HATCH_CODE}  " > /srv/hatch/override`); // spaces around it are forgiven
    expect(cur().current).toBe(3);
  });
});

describe('the whole act', () => {
  it('plays start to finish in one session; a save at the end stays well within budget and reloads', () => {
    let t = 5_000_000;
    const g = GameSession.fresh(() => t);
    const run = (...lines: string[]) => lines.forEach((l) => ((t += 1000), g.run(l)));
    for (const m of HIDEOUT_MISSIONS) {
      g.start(m.id);
      for (const o of m.objectives) {
        if (o.hints[2].startsWith('Type:  ')) run(o.hints[2].slice(7));
        else g.setFlag(m.id.endsWith('lights-out') ? 'breaker-c-reset' : 'hatch-opened');
      }
      expect(g.missions.get(m.id)!.status, m.id).toBe('complete');
    }
    expect(g.nextAvailable()?.id).toBe('datacenter-01-night-shift'); // Act 2 is next
    expect([...g.world].sort()).toEqual(['breaker-c-reset', 'crew-live', 'echo-awake', 'hatch-open', 'hatch-opened', 'power-on', 'relay-online']);
    expect(g.xp).toBe(HIDEOUT_MISSIONS.reduce((a, m) => a + m.xp.base + m.xp.bonus, 0));
    const text = serializeSave(g.toSave({ x: 0, z: 0, yaw: 0 }, []));
    expect(text.length).toBeLessThan(SAVE_BUDGET_BYTES);
    const g2 = GameSession.fromSave(parseSave(text));
    expect([...g2.world].sort()).toEqual([...g.world].sort());
    expect(g2.machine.vfs.readFile('/srv/hatch/override').trim()).toBe(HATCH_CODE);
  });
});

describe('rmdir (added in M5 so a mistaken folder can be undone)', () => {
  const sh = () => GameSession.fresh(() => 1).shell;
  const run = (s: ReturnType<typeof sh>, l: string) => {
    const r = s.execute(l);
    return { out: r.events.map((e) => e.text).join(''), code: r.exit };
  };
  it('removes an empty folder and refuses everything else with real Linux messages', () => {
    const s = sh();
    run(s, 'mkdir -p a/b');
    run(s, 'touch f');
    expect(run(s, 'rmdir a').out).toBe("rmdir: failed to remove ‘a’: Directory not empty\n");
    expect(run(s, 'rmdir f').out).toBe("rmdir: failed to remove ‘f’: Not a directory\n");
    expect(run(s, 'rmdir nope').out).toBe("rmdir: failed to remove ‘nope’: No such file or directory\n");
    expect(run(s, 'rmdir .').out).toBe("rmdir: failed to remove ‘.’: Invalid argument\n");
    expect(run(s, 'rmdir /opt').out).toBe("rmdir: failed to remove ‘/opt’: Directory not empty\n");
    expect(run(s, 'rmdir').out).toMatch(/missing operand/);
    expect(run(s, 'rmdir -v a/b a').out).toBe("rmdir: removing directory, 'a/b'\nrmdir: removing directory, 'a'\n");
    expect(run(s, 'ls').out).not.toMatch(/\ba\b/);
  });
  it('needs write permission on the parent, and keeps you out of a deleted folder', () => {
    const s = sh();
    expect(run(s, 'rmdir /home/kestrel').out).toMatch(/Permission denied|Directory not empty/);
    run(s, 'mkdir x');
    run(s, 'cd x');
    expect(run(s, 'rmdir ../x').out).toBe("rmdir: failed to remove ‘../x’: Device or resource busy\n");
    run(s, 'cd ..');
    expect(run(s, 'rmdir x').code).toBe(0);
  });
  it('a removed folder stays removed across a save', () => {
    const g = GameSession.fresh(() => 1);
    g.shell.execute('mkdir oops');
    g.shell.execute('rmdir oops');
    const g2 = GameSession.fromSave(parseSave(serializeSave(g.toSave({ x: 0, z: 0, yaw: 0 }, []))));
    expect(g2.machine.vfs.exists('/home/operator/oops')).toBe(false);
  });
});

// ---------------------------------------------------------------- world reactions (pure parts)
import { BATTERY_LEVEL, crossed, hatchState, HATCH_EVENTS, powerState, POWER_EVENTS, POWER_SWEEP } from '../../src/world/locations/hideout/reactions';
import { describeInteractable, EXTRA_INTERACTABLES, type WorldView } from '../../src/content/hideout/interaction-states';
import { WORLD_ACTIONS } from '../../src/app/mission-flow';
import { readFileSync } from 'node:fs';
import { parseHideoutMeta, zoneAt } from '../../src/world/locations/hideout/meta';

describe('power timeline (Mission 2)', () => {
  it('starts on battery and ends fully powered, for both motion settings', () => {
    for (const reduced of [false, true]) {
      const before = powerState(-1, reduced);
      expect(before).toMatchObject({ genLamp: 0, gen: 1, genPowered: false, beacons: 1 });
      expect(before.zones).toEqual(BATTERY_LEVEL);
      const after = powerState(Infinity, reduced);
      expect(after).toMatchObject({ genLamp: 1, gen: 1, genPowered: true, beacons: 0 });
      for (const z of Object.keys(BATTERY_LEVEL)) expect(after.zones[z]).toBeCloseTo(1);
      expect(powerState(5.2, reduced)).toEqual(after); // the timeline's end matches the loaded state
    }
  });
  it('rooms come back one at a time, nearest first, and never go darker than battery', () => {
    for (const [z, at] of POWER_SWEEP) {
      expect(powerState(at - 0.01).zones[z]).toBeCloseTo(BATTERY_LEVEL[z]!);
      expect(powerState(at + 0.7).zones[z]).toBeCloseTo(1);
    }
    for (let e = 0; e < 5.2; e += 0.05) {
      const s = powerState(e);
      for (const [z, b] of Object.entries(BATTERY_LEVEL)) {
        expect(s.zones[z]!).toBeGreaterThanOrEqual(b - 1e-9);
        expect(s.zones[z]!).toBeLessThanOrEqual(1.16); // the surge is small
      }
    }
  });
  it('reduced motion: no stutter, no surge (levels only rise)', () => {
    let prev = powerState(0.6, true);
    for (let e = 0.65; e < 5.2; e += 0.05) {
      const s = powerState(e, true);
      expect(s.genLamp).toBeGreaterThanOrEqual(prev.genLamp - 1e-9);
      for (const z of Object.keys(BATTERY_LEVEL)) expect(s.zones[z]!).toBeGreaterThanOrEqual(prev.zones[z]! - 1e-9);
      prev = s;
    }
  });
  it('events fire once each, in order, however the frames fall', () => {
    for (const step of [1 / 144, 1 / 30, 0.5, 2]) {
      const seen: string[] = [];
      let prev = -1;
      for (let e = 0; e <= 6; e += step) {
        seen.push(...crossed(POWER_EVENTS, prev, e));
        prev = e;
      }
      seen.push(...crossed(POWER_EVENTS, prev, Infinity));
      expect(seen).toEqual(POWER_EVENTS.map(([n]) => n));
    }
  });
});

describe('hatch timeline (Mission 5)', () => {
  it('the seal dies, the room dips, then takes the open bake', () => {
    expect(hatchState(-1)).toEqual({ seal: 1, room: 1, open: false });
    expect(hatchState(0.95).seal).toBe(0);
    expect(hatchState(1.0).room).toBeLessThan(1);
    expect(hatchState(1.2).open).toBe(true);
    expect(hatchState(Infinity)).toEqual({ seal: 0, room: 1, open: true });
    expect(HATCH_EVENTS.map(([n]) => n)).toEqual(['seal-break', 'door', 'done']);
  });
});

describe('interactables as the act goes on', () => {
  const view = (flags: string[], active: WorldView['active'] = null, overrideWritten = false): WorldView => ({ flags: new Set(flags), active, overrideWritten });
  const L2 = 'hideout-02-lights-out';
  const W5 = 'hideout-05-way-out';
  it('breaker C can only be thrown once the logs are read (Mission 2, last objective)', () => {
    expect(describeInteractable('breaker_c', view(['echo-awake']))!.kind).toBeUndefined();
    expect(describeInteractable('breaker_c', view(['echo-awake'], { id: L2, objective: 1 }))!.text).toMatch(/logs/);
    expect(describeInteractable('breaker_c', view(['echo-awake'], { id: L2, objective: 2 }))!.kind).toBe('action');
    for (const b of ['breaker_a', 'breaker_b', 'breaker_d']) expect(describeInteractable(b, view([], { id: L2, objective: 2 }))!.kind).toBeUndefined();
    expect(describeInteractable('breaker_c', view(['power-on']))!.text).toMatch(/running/);
  });
  it('the hatch: sealed, then waiting for a code, then rejecting a wrong one, then opens, then gone', () => {
    expect(describeInteractable('hatch', view([]))!.text).toMatch(/Sealed/);
    expect(describeInteractable('hatch', view(['power-on']))!.text).toMatch(/keypad has power/);
    expect(describeInteractable('hatch', view(['power-on'], { id: W5, objective: 1 }))!.text).toMatch(/wants an override/);
    expect(describeInteractable('hatch', view(['power-on'], { id: W5, objective: 2 }, true))!.text).toMatch(/rejected/);
    expect(describeInteractable('hatch', view(['power-on'], { id: W5, objective: 3 }, true))!.kind).toBe('action');
    expect(describeInteractable('hatch', view(['power-on', 'hatch-open']))).toBeNull();
  });
  it('the shutter is there until the power comes on; the holo-table, crew board and mast change', () => {
    expect(describeInteractable('shutter_work', view([]))).not.toBeNull();
    expect(describeInteractable('shutter_work', view(['power-on']))).toBeNull();
    expect(describeInteractable('crew_board', view(['crew-live']))!.text).toMatch(/LIVE/);
    expect(describeInteractable('holo_table', view(['relay-online']))!.text).toMatch(/Live/);
    expect(describeInteractable('relay_mast', view(['relay-online']))!.label).toBe('Relay mast');
  });
  it('every baked and runtime interactable has a text in every state of the act', () => {
    const states = [view([]), view(['echo-awake', 'power-on']), view(['echo-awake', 'power-on', 'crew-live', 'relay-online']), view(['power-on', 'hatch-open', 'crew-live', 'relay-online'])];
    const meta = parseHideoutMeta(JSON.parse(readFileSync('public/models/hideout/hideout-meta.json', 'utf8')));
    const all = [...meta.interactables, ...EXTRA_INTERACTABLES];
    const nullable = new Set(['shutter_work', 'hatch']);
    for (const s of states) for (const i of all) {
      const d = describeInteractable(i.id, s);
      if (!nullable.has(i.id)) expect(d, i.id).not.toBeNull();
      if (d && (d.kind ?? i.kind) !== 'door' && (d.kind ?? i.kind) !== 'terminal' && (d.kind ?? i.kind) !== 'action') expect(d.text, i.id).toBeTruthy();
    }
  });
  it('runtime interactables stand in their rooms; world actions map to the flags the missions check', () => {
    const meta = parseHideoutMeta(JSON.parse(readFileSync('public/models/hideout/hideout-meta.json', 'utf8')));
    for (const i of EXTRA_INTERACTABLES) {
      // the shutter sits on the ops/workshop wall: its prompt belongs to the ops side
      if (i.id === 'shutter_work') expect(zoneAt(meta.zones, i.pos[0] + 0.3, i.pos[2])?.id).toBe('ops');
      else expect(zoneAt(meta.zones, i.pos[0], i.pos[2])?.id, i.id).toBe(i.zone);
    }
    expect(WORLD_ACTIONS).toMatchObject({ breaker_c: 'breaker-c-reset', hatch: 'hatch-opened' }); // Act 2 adds its own (m6c.test.ts)
    const flags = HIDEOUT_MISSIONS.flatMap((m) => m.objectives.map((o) => o.hints.join(' ')));
    expect(flags.join(' ')).toMatch(/breaker C/);
  });
});
