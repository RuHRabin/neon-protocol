/**
 * M9b: the NEXUS Mainframe (real metadata), the way up to it and back, its floor and its core, its machines with their
 * processes and services, rooms drawn, sound data, codex and saves.
 */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseLocationMeta, zoneAt } from '../../src/world/locations/meta';
import { LOCATION_IDS } from '../../src/world/locations/location';
import { MF_ZONES, visibleZones } from '../../src/world/locations/mainframe/visibility';
import { coreGlow, coreNote, CORE_STEP, inlayPieces } from '../../src/world/locations/mainframe/lights';
import { PULSE } from '../../src/world/locations/mainframe/floor';
import { BOARD } from '../../src/world/locations/mainframe/signs';
import { BUILDING_NOTES } from '../../src/world/locations/mainframe/soundscape';
import { MF_INTERACTABLES, MF_ZONE_LABELS } from '../../src/content/mainframe/interactables';
import { MF_BINARIES, MF_ECHO, MF_TERMINALS } from '../../src/content/mainframe/machines';
import { MF_ROOM_TONE, mfSurfaceAt } from '../../src/content/mainframe/soundscape';
import { MF_LORE } from '../../src/content/mainframe/lore';
import { ND_BINARIES } from '../../src/content/network/machines';
import { EIGHT_NOTES } from '../../src/content/network/song';
import { describeNetwork } from '../../src/content/network/interactables';
import { HIDEOUT_START, NULL_OPS } from '../../src/content/hideout/null-ops';
import { STATIONS, STATION_TERMINALS } from '../../src/content/stations';
import { buildMachine } from '../../src/sim/image';
import { fixedClock } from '../../src/sim/index';
import { CollisionWorld } from '../../src/game/collision';
import { PLAYER } from '../../src/game/player';
import { parseSave, serializeSave } from '../../src/game/save';
import { GameSession } from '../../src/app/game-session';
import { buildCodexData } from '../../src/app/codex-data';
import { LOCATIONS, PASSAGES } from '../../src/app/locations';
import { drawOrder } from '../../src/world/kit/draw-order';
import { nextChord, seeded, TOWER_CHORDS, TOWER_NEXT } from '../../src/engine/audio-logic';

const DIR = 'public/models/mainframe/';
const load = (dir: string) => parseLocationMeta(JSON.parse(readFileSync(`public/models/${dir}/${dir}-meta.json`, 'utf8')), `${dir}-meta.json`);
const meta = load('mainframe');
const report = JSON.parse(readFileSync(`${DIR}mainframe-report.json`, 'utf8'));

/** Every 0.2 m standing spot reachable from the gate with the given doors open. */
function flood(open: string[]) {
  const world = new CollisionWorld([...meta.colliders], meta.ramps);
  for (const d of open) world.openDoors.add(d);
  const step = 0.2;
  const key = (x: number, z: number) => `${Math.round(x / step)},${Math.round(z / step)}`;
  const start: [number, number] = [meta.spawn.pos[0], meta.spawn.pos[2]];
  const seen = new Set([key(...start)]);
  const spots: [number, number][] = [start];
  const zones = new Set<string>();
  for (let i = 0; i < spots.length; i++) {
    const [x, z] = spots[i]!;
    const zn = zoneAt(meta.zones, x, z);
    if (zn) zones.add(zn.id);
    for (const [dx, dz] of [[step, 0], [-step, 0], [0, step], [0, -step]] as const) {
      const [nx, nz] = [x + dx, z + dz];
      const k = key(nx, nz);
      if (seen.has(k) || Math.abs(nx) > 60 || Math.abs(nz) > 60) continue;
      seen.add(k);
      if (!world.overlaps(nx, nz, PLAYER.radius)) spots.push([nx, nz]);
    }
  }
  return { spots, zones };
}
/** The doors a player can open. The core's is the story's (M9c). */
const DOORS = meta.doors.map((d) => d.id).filter((d) => d !== 'door_mf_core');
const WALKABLE = MF_ZONES.filter((z) => z !== 'mf_core');
/** Locked things say so; these are behind the glass. */
const BEHIND = ['mf_heart'];

describe('Mainframe metadata (real file)', () => {
  it('has its seven zones, each with a name and a room tone', () => {
    expect(meta.zones.map((z) => z.id).sort()).toEqual([...MF_ZONES].sort());
    for (const z of MF_ZONES) expect(MF_ZONE_LABELS[z] && MF_ROOM_TONE[z], z).toBeTruthy();
  });
  it('names files that exist, baked at full quality', () => {
    for (const f of Object.values(meta.lightmaps)) for (const n of [f.high, f.low]) expect(existsSync(DIR + n), n).toBe(true);
    const man = JSON.parse(readFileSync(`${DIR}manifest.json`, 'utf8'));
    expect(existsSync(DIR + man.scene) && existsSync(DIR + man.meta)).toBe(true);
    expect(report.scale).toBe(1);
    expect(report.samples).toBeGreaterThanOrEqual(384);
  });
  it('stays light enough for integrated graphics: fewer than 40,000 triangles, no lightmap over 1024 px', () => {
    expect(report.triangles.static + report.triangles.doors + report.triangles.dynamic).toBeLessThan(40000);
    for (const l of Object.values(report.lightmaps) as { res: number }[]) expect(l.res).toBeLessThanOrEqual(1024);
  });
  it('lets the player walk everywhere except behind the glass', () => {
    expect([...flood(DOORS).zones].sort()).toEqual([...WALKABLE].sort());
    expect(flood([...DOORS, 'door_mf_core']).zones.has('mf_core')).toBe(true); // and the story can open that one
  });
  it('every shut door seals its room; lobby and kitchen are one', () => {
    expect([...flood([]).zones]).toEqual(['mf_gate']);
    expect([...flood(['door_mf_gate']).zones].sort()).toEqual(['mf_gate', 'mf_kitchen', 'mf_lobby']);
    for (const [door, room] of [['door_mf_ops', 'mf_ops'], ['door_mf_07', 'mf_room07'], ['door_mf_hall', 'mf_hall']] as const)
      expect(flood(['door_mf_gate', door]).zones.has(room), door).toBe(true);
  });
  it('nobody walks out of the building', () => {
    for (const [x, z] of flood([...DOORS, 'door_mf_core']).spots) {
      const inside = meta.zones.some((r) => x > r.min[0] - 0.5 && x < r.max[0] + 0.5 && z > r.min[1] - 0.5 && z < r.max[1] + 0.5);
      expect(inside, `${x},${z}`).toBe(true);
    }
  });
  it('every interactable has a text and can be reached on foot, except the core itself', () => {
    const { spots } = flood(DOORS);
    for (const i of meta.interactables) {
      expect(MF_INTERACTABLES[i.id], i.id).toBeTruthy();
      const near = Math.min(...spots.map(([x, z]) => Math.hypot(x - i.pos[0], z - i.pos[2]))) - i.radius;
      if (!BEHIND.includes(i.id)) expect(near, i.id).toBeLessThan(1.6);
    }
    for (const id of Object.keys(MF_INTERACTABLES)) expect(meta.interactables.some((i) => i.id === id), `${id} is not in the scene`).toBe(true);
  });
  it('the benchmark route visits every walkable zone, and stays out of the walls', () => {
    const seen = new Set(meta.bench.positions.map((p) => zoneAt(meta.zones, p[0], p[2])?.id));
    for (const z of WALKABLE) expect(seen.has(z), z).toBe(true);
    const world = new CollisionWorld([...meta.colliders], meta.ramps);
    for (const d of meta.doors) world.openDoors.add(d.id);
    for (const p of meta.bench.positions) expect(world.overlaps(p[0], p[2], 0.1), p.join()).toBe(false);
  });
});

describe('the way up', () => {
  const view = (flags: string[]) => ({ flags: new Set(flags), active: null, overrideWritten: true });
  it('opens at the junction with the end of Act 4, and always leads back down', () => {
    expect(describeNetwork('nd_barrier', view([]))?.kind).toBeUndefined();
    expect(describeNetwork('nd_barrier', view(['street-lit']))?.kind).toBeUndefined();
    expect(describeNetwork('nd_barrier', view(['good-morning']))?.kind).toBe('action');
    expect(MF_INTERACTABLES.mf_exit!.kind).toBe('action');
    expect(PASSAGES.nd_barrier).toBe('mainframe');
    expect(PASSAGES.mf_exit).toBe('network');
    expect(Object.keys(LOCATIONS).sort()).toEqual([...LOCATION_IDS].sort());
  });
  it('the player arrives on free floor by the door just used', () => {
    for (const [m, a, door] of [
      [meta, LOCATIONS.mainframe.arrival, 'mf_exit'],
      [load('network'), LOCATIONS.network.arrivalFrom!.mainframe!, 'nd_barrier'],
    ] as const) {
      expect(new CollisionWorld([...m.colliders], m.ramps).overlaps(a.x, a.z, PLAYER.radius), door).toBe(false);
      const d = m.interactables.find((i) => i.id === door)!;
      expect(Math.hypot(d.pos[0] - a.x, d.pos[2] - a.z), door).toBeLessThan(2.2);
    }
  });
  it('door ids never clash between locations', () => {
    for (const other of ['hideout', 'datacenter', 'security', 'network']) for (const d of load(other).doors) expect(meta.doors.some((x) => x.id === d.id), d.id).toBe(false);
  });
});

describe('rooms drawn', () => {
  const shut = () => false;
  const open = () => true;
  it('solid doors hide what is behind them; glass and openings do not', () => {
    expect([...visibleZones('mf_gate', shut)]).toEqual(['mf_gate']);
    expect([...visibleZones('mf_room07', shut)]).toEqual(['mf_room07']);
    expect([...visibleZones('mf_lobby', shut)].sort()).toEqual(['mf_kitchen', 'mf_lobby', 'mf_ops']);
    expect([...visibleZones('mf_hall', shut)].sort()).toEqual(['mf_core', 'mf_hall']);
  });
  it('never hides the player\u2019s own room, and shows everything from a doorway', () => {
    for (const z of MF_ZONES) for (const o of [shut, open]) expect(visibleZones(z, o).has(z), z).toBe(true);
    expect(visibleZones(null, shut).size).toBe(MF_ZONES.length);
  });
  it('sight works both ways, through every combination of open doors', () => {
    const doors = ['door_mf_gate', 'door_mf_07', 'door_mf_hall'];
    for (let n = 0; n < 8; n++) {
      const o = (d: string) => (n & (1 << doors.indexOf(d))) !== 0;
      for (const a of MF_ZONES) for (const b of visibleZones(a, o)) expect(visibleZones(b, o).has(a), `${b} sees ${a}, doors ${n}`).toBe(true);
    }
  });
  it('walls are drawn after the things standing in front of them', () => {
    const at = (surface: string) => drawOrder({ zone: 'mf_lobby', surface, front: false }, 'mf_lobby');
    for (const shell of ['enamel', 'mf_ceiling']) expect(at(shell)).toBeGreaterThan(at('gold'));
  });
});

describe('the core and the lines in the floor', () => {
  it('goes through the eight notes, one every six seconds', () => {
    const heard = EIGHT_NOTES.map((_, i) => coreNote(i * CORE_STEP + 1).up);
    expect(heard).toEqual([...EIGHT_NOTES]);
    expect(coreNote(8 * CORE_STEP + 1)).toEqual({ index: 0, up: true });
    // bright on a high note, dim on a low one
    for (const [i, up] of EIGHT_NOTES.entries()) expect(coreGlow(i * CORE_STEP + 4) > 0.75, `${i}`).toBe(up);
    expect(BUILDING_NOTES.up / BUILDING_NOTES.down).toBeCloseTo(440 / 329.6, 2); // the same two notes as on the radio
  });
  it('never flashes: the light changes by less than a tenth in any tenth of a second', () => {
    let last = coreGlow(0);
    for (let t = 0.1; t < 120; t += 0.1) {
      const v = coreGlow(t);
      expect(Math.abs(v - last)).toBeLessThan(0.1);
      expect(v).toBeGreaterThan(0.4);
      expect(v).toBeLessThanOrEqual(1);
      last = v;
    }
  });
  it('the gold lines join up: the way is counted on from crossing to crossing', () => {
    const at = (x: number, z: number) => ({ x, z });
    const pieces = inlayPieces(new Map([
      ['fx_inlay_a_00', at(0, 0)], ['fx_inlay_a_01', at(0, -4)], ['fx_inlay_a_02', at(3, -8)],
      ['fx_inlay_b_00', at(0, -4)], ['fx_inlay_b_01', at(-3, -8)], ['fx_core', at(9, 9)],
    ]));
    expect(pieces).toHaveLength(3);
    expect(pieces.map((p) => [p.from, p.to])).toEqual([[0, 4], [4, 9], [4, 9]]);
  });
  it('the light on them runs at a walking pace, and lights never follow each other fast', () => {
    expect(PULSE.speed).toBeLessThan(5);
    expect(PULSE.spacing / PULSE.speed).toBeGreaterThan(1); // less than one a second at any spot
  });
  it('steps sound like the floor they are on', () => {
    expect(mfSurfaceAt(0, -10)).toBe('polished');
    expect(mfSurfaceAt(0, -28)).toBe('polished');
    expect(mfSurfaceAt(-14, -13)).toBe('rug');
    expect(mfSurfaceAt(11, -9)).toBe('concrete');
    expect(mfSurfaceAt(11.4, -15.3)).toBe('rug');
  });
  it('the score always finds its way home', () => {
    const r = seeded(9);
    let c = 0;
    let home = 0;
    for (let i = 0; i < 400; i++) {
      c = nextChord(c, r, TOWER_NEXT);
      expect(TOWER_CHORDS[c]).toBeTruthy();
      if (c === 0) home++;
    }
    expect(home).toBeGreaterThan(40);
  });
});

describe('its machines', () => {
  const HOSTS = ['nx-front', 'nx-ops', 'nx-07', 'nx-core'];
  const run = (g: GameSession, host: string, line: string) => {
    const r = g.runOn(host, line).result;
    return { exit: r.exit, text: r.events.map((e) => e.text).join('') };
  };
  it('four terminals in the scene, a note from ECHO for each, off the district\u2019s network', () => {
    expect(Object.values(MF_TERMINALS).map((t) => t.image.hostname).sort()).toEqual([...HOSTS].sort());
    for (const id of Object.keys(MF_TERMINALS)) {
      expect(meta.interactables.find((i) => i.id === id)?.kind).toBe('terminal');
      expect(STATION_TERMINALS[id]).toBeTruthy();
    }
    for (const h of HOSTS) {
      expect(MF_ECHO[h]!.length).toBeGreaterThan(1);
      expect(STATIONS[h]!.grid, h).not.toBe('district');
    }
    // Room 07 and the core have a wire of their own (M9c), and nobody has plugged it in
    expect(HOSTS.filter((h) => STATIONS[h]!.net).sort()).toEqual(['nx-07', 'nx-core']);
    expect(GameSession.fresh().station('nx-07').machine.net!.iface('eth0')!.up).toBe(false);
  });
  it('have the last act\u2019s programs; no machine before them does', () => {
    for (const c of ['bash', 'journalctl', 'nano', 'pgrep', 'pkill', 'ps', 'sleep', 'systemctl', 'top']) {
      expect(MF_BINARIES).toContain(c);
      expect(ND_BINARIES).not.toContain(c);
      expect(NULL_OPS.commands).not.toContain(c);
    }
  });
  it('the front desk: everything its welcome suggests works', () => {
    const g = GameSession.fresh();
    expect(run(g, 'nx-front', 'cat WELCOME.txt').exit).toBe(0);
    expect(run(g, 'nx-front', 'ps aux').text).toMatch(/caretak\+ +1131 .*egg-timer/);
    expect(run(g, 'nx-front', 'pgrep -a egg').text).toBe('1131 ./egg-timer --minutes 4 --again\n');
    expect(run(g, 'nx-front', 'pkill egg-timer').exit).toBe(0);
    expect(run(g, 'nx-front', 'pgrep egg').exit).toBe(1);
    expect(run(g, 'nx-front', 'pkill turnstiles').text).toMatch(/Operation not permitted/);
  });
  it('the rounds script walks the building and never mentions where she worked', () => {
    let real = 0;
    const g = GameSession.fresh(() => real);
    let out = '';
    let r = g.runOn('nx-front', './rounds.sh').result;
    for (let i = 0; i < 20; i++) {
      out += r.events.map((e) => e.text).join('');
      if (!r.waiting) break;
      real += 500;
      r = g.moveOn('nx-front', { do: 'wake' }).result;
    }
    expect(out).toBe('gate: open\nlobby: open\noperations: open\nkitchen: open\nhall: open\ncore: shut. Opens for WARDEN\nRoom 07: there is no Room 07\n');
  });
  it('operations: one service makes coffee, one has failed, and the notes say how to mend it', () => {
    const g = GameSession.fresh();
    expect(run(g, 'nx-ops', 'systemctl status coffee').text).toMatch(/active \(running\).*[\s\S]*a cup is ready/);
    expect(run(g, 'nx-ops', 'systemctl --failed').text).toMatch(/reports\.service/);
    expect(run(g, 'nx-ops', 'journalctl -u reports').text).toMatch(/today\.txt: No such file or directory[\s\S]*Failed with result 'exit-code'/);
    expect(run(g, 'nx-ops', 'sudo systemctl start reports').exit).toBe(0);
    expect(run(g, 'nx-ops', 'systemctl --failed').text, 'without the folder it fails again').toMatch(/reports\.service/);
    expect(run(g, 'nx-ops', 'mkdir /srv/ops/reports').exit).toBe(0);
    expect(run(g, 'nx-ops', 'sudo systemctl start reports').exit).toBe(0);
    expect(run(g, 'nx-ops', 'systemctl is-active reports').text).toBe('active\n');
    expect(run(g, 'nx-ops', 'cat /srv/ops/reports/today.txt').text).toMatch(/coffee: yes/);
    expect(run(g, 'nx-ops', 'sudo systemctl stop sshd').exit, 'only the four nobody wanted are the caretaker\u2019s').not.toBe(0);
  });
  it('the last thing in the journal is the newest, and coffee goes on while you look', () => {
    let real = 0;
    const g = GameSession.fresh(() => real);
    const at = (l: string) => l.slice(0, 15);
    run(g, 'nx-ops', 'pwd');
    real += 900_000;
    const lines = run(g, 'nx-ops', 'journalctl -u coffee').text.trim().split('\n');
    expect(lines.slice(1).map(at)).toEqual([...lines.slice(1).map(at)].sort());
    expect(lines.at(-1)).toMatch(/02:27:20 nx-ops coffee\.sh\[702\]: a cup is ready/);
    for (let i = 1; i < lines.length - 1; i++) expect(/ready$/.test(lines[i]!) ? /nobody/.test(lines[i + 1]!) : /ready/.test(lines[i + 1]!), lines[i]).toBe(true);
  });
  it('Room 07: the first WREN opens for whoever is on the list, and for everybody else', () => {
    const g = GameSession.fresh();
    const knock = (who: string) => {
      const asked = g.runOn('nx-07', './wren.sh').result;
      expect(asked.waiting?.kind).toBe('line');
      return g.moveOn('nx-07', { do: 'answer', text: who }).result.events.map((e) => e.text).join('');
    };
    run(g, 'nx-07', 'cd wren');
    expect(knock('the cat')).toBe('hello the cat. come in.\n');
    expect(knock('Mira')).toMatch(/don't know you yet\.\ncome in anyway/);
    expect(knock('')).toMatch(/come in anyway/);
    run(g, 'nx-07', 'echo Mira >> residents.txt');
    expect(knock('mira')).toBe('hello mira. come in.\n');
    const song = STATIONS['nx-07']!.image.entries.find((e) => e.path.endsWith('eight-notes.sh'))!.content!;
    expect(song).toContain(`byte=${'K'.charCodeAt(0)}`);
  });
  it('the core: everything can be looked at, nothing can be stopped', () => {
    const g = GameSession.fresh();
    expect(run(g, 'nx-core', 'systemctl list-units --type=service').text).toMatch(/warden\.service +loaded active running/);
    expect(run(g, 'nx-core', 'systemctl cat warden').text).toMatch(/--sign-with key-07[\s\S]*Restart=always/);
    expect(run(g, 'nx-core', 'journalctl -u warden').text).toMatch(/Nov 04 04:10:00 .*somebody is singing\. eight notes/);
    for (const line of ['systemctl stop warden', 'sudo systemctl stop warden', 'pkill warden', 'kill 700', 'kill -9 700']) expect(run(g, 'nx-core', line).exit, line).not.toBe(0);
    expect(run(g, 'nx-core', 'systemctl is-active warden').text).toBe('active\n');
    expect(run(g, 'nx-core', 'sudo -l').text).toMatch(/may not run sudo/);
  });
  it('the wall in operations says what the machines say', () => {
    const g = GameSession.fresh();
    for (const [unit, , state] of BOARD) {
      const host = unit === 'coffee' ? 'nx-ops' : 'nx-core';
      expect(run(g, host, `systemctl is-active ${unit}`).text, unit).toBe(state === 'running' ? 'active\n' : 'inactive\n');
      if (state === 'lost') expect(run(g, host, `systemctl is-enabled ${unit}`).text, unit).toBe('disabled\n');
    }
  });
  it('no file, process or message is from the future, and every program a service starts is there', () => {
    for (const h of HOSTS) {
      const { image } = STATIONS[h]!;
      for (const e of image.entries) expect(e.ageMinutes ?? 0, `${h} ${e.path}`).toBeGreaterThanOrEqual(0);
      for (const l of image.services?.journal ?? []) expect(l.ageMinutes, `${h} ${l.text}`).toBeGreaterThanOrEqual(0);
      for (const e of image.entries.filter((x) => x.path.endsWith('.service'))) {
        const program = /ExecStart=(\S+)/.exec(e.content!)![1]!;
        const f = image.entries.find((x) => x.path === program);
        expect(f && (f.mode! & 0o111), `${h} ${program}`).toBeTruthy();
      }
      const m = buildMachine(image, fixedClock(HIDEOUT_START));
      for (const p of m.procs.all()) expect(p.started, `${h} ${p.command}`).toBeLessThanOrEqual(HIDEOUT_START);
    }
  });
});

describe('codex and saves', () => {
  const save = (g: GameSession) => serializeSave(g.toSave({ x: 0, z: -12, yaw: 0 }, ['door_mf_gate']));
  it('things read here unlock their own codex group', () => {
    const g = GameSession.fresh();
    g.recordRead('mf_whiteboard');
    const l = buildCodexData(g).lore.filter((e) => e.group === 'Found in the Mainframe');
    expect(l).toHaveLength(MF_LORE.filter((e) => e.group === 'Found in the Mainframe').length);
    expect(l.filter((e) => e.unlocked).map((e) => e.id)).toEqual(['found-mf_whiteboard']);
  });
  it('the last act\u2019s commands are in the codex once one of its machines has been used', () => {
    const g = GameSession.fresh();
    expect(buildCodexData(g).commands.some((c) => c.name === 'systemctl')).toBe(false);
    g.runOn('nx-ops', 'systemctl status coffee');
    const names = buildCodexData(g).commands.map((c) => c.name);
    for (const n of ['ps', 'top', 'systemctl', 'journalctl', 'nano', 'bash']) expect(names, n).toContain(n);
    expect(names.indexOf('ps')).toBeLessThan(names.indexOf('systemctl'));
  });
  it('a save made here comes back here, with processes and services as they were left', () => {
    const g = GameSession.fresh();
    g.location = 'mainframe';
    g.runOn('nx-front', 'pkill egg-timer');
    g.runOn('nx-ops', 'mkdir /srv/ops/reports');
    g.runOn('nx-ops', 'sudo systemctl start reports');
    const back = GameSession.fromSave(parseSave(save(g)));
    expect(back.location).toBe('mainframe');
    expect(run(back, 'nx-front', 'pgrep egg').exit).toBe(1);
    expect(run(back, 'nx-ops', 'systemctl is-active reports').text).toBe('active\n');
    expect(run(back, 'nx-ops', 'systemctl is-active coffee').text).toBe('active\n');
    expect(run(back, 'nx-ops', 'systemctl --failed').text).not.toMatch(/reports/);
  });
  it('a visit to every machine keeps a save small', () => {
    const g = GameSession.fresh();
    for (const h of ['nx-front', 'nx-ops', 'nx-07', 'nx-core']) g.runOn(h, 'ps aux');
    expect(save(g).length).toBeLessThan(400_000);
  });
  function run(g: GameSession, host: string, line: string) {
    const r = g.runOn(host, line).result;
    return { exit: r.exit, text: r.events.map((e) => e.text).join('') };
  }
});
