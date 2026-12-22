/**
 * M6b: the Data Center location (real metadata), its machines, lights, rooms drawn, sound data,
 * travel between locations, and saves that hold two locations and several machines.
 */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseLocationMeta, zoneAt } from '../../src/world/locations/meta';
import { visibleZones, DC_ZONES } from '../../src/world/locations/datacenter/visibility';
import { ledColumn, stripFlicker, wardenPulse } from '../../src/world/locations/datacenter/lights';
import { DC_INTERACTABLES, DC_ZONE_LABELS, describeDataCenter } from '../../src/content/datacenter/interactables';
import { DC_BINARIES, DC_ECHO, DC_MACHINES, DC_TERMINALS } from '../../src/content/datacenter/machines';
import { DC_DRIPS, DC_ROOM_TONE, dcSurfaceAt } from '../../src/content/datacenter/soundscape';
import { DC_LORE } from '../../src/content/datacenter/lore';
import { describeInteractable } from '../../src/content/hideout/interaction-states';
import { NULL_OPS } from '../../src/content/hideout/null-ops';
import { CollisionWorld } from '../../src/game/collision';
import { PLAYER } from '../../src/game/player';
import { reactiveTip } from '../../src/game/tutorial';
import { parseSave, serializeSave, SAVE_BUDGET_BYTES } from '../../src/game/save';
import { GameSession } from '../../src/app/game-session';
import { buildCodexData } from '../../src/app/codex-data';
import { LOCATIONS, PASSAGES } from '../../src/app/locations';
import { drawOrder } from '../../src/world/kit/draw-order';
import { keepOtherDoors } from '../../src/app/app';
import { COLD_CHORDS, COLD_NEXT, nextChord, seeded } from '../../src/engine/audio-logic';

/** Text without colour codes (ESC [ … letter). */
const stripAnsi = (s: string) => s.split(String.fromCharCode(27)).map((p, i) => (i ? p.replace(/^\[[0-9;]*[A-Za-z]/, '') : p)).join('');

const DIR = 'public/models/datacenter/';
const meta = parseLocationMeta(JSON.parse(readFileSync(`${DIR}datacenter-meta.json`, 'utf8')), 'datacenter-meta.json');
const hideoutMeta = parseLocationMeta(JSON.parse(readFileSync('public/models/hideout/hideout-meta.json', 'utf8')));

/** Every 0.2 m standing spot reachable from a start with the given doors open. */
function flood(m: typeof meta, extra: ConstructorParameters<typeof CollisionWorld>[0], start: [number, number], open: string[]) {
  const world = new CollisionWorld([...m.colliders, ...extra], m.ramps);
  for (const d of open) world.openDoors.add(d);
  const step = 0.2;
  const key = (x: number, z: number) => `${Math.round(x / step)},${Math.round(z / step)}`;
  const seen = new Set([key(...start)]);
  const spots: [number, number][] = [start];
  const zones = new Set<string>();
  for (let i = 0; i < spots.length; i++) {
    const [x, z] = spots[i]!;
    const zn = zoneAt(m.zones, x, z);
    if (zn) zones.add(zn.id);
    for (const [dx, dz] of [[step, 0], [-step, 0], [0, step], [0, -step]] as const) {
      const [nx, nz] = [x + dx, z + dz];
      const k = key(nx, nz);
      if (seen.has(k) || Math.abs(nx) > 40 || Math.abs(nz) > 40) continue;
      seen.add(k);
      if (!world.overlaps(nx, nz, PLAYER.radius)) spots.push([nx, nz]);
    }
  }
  return { spots, zones, world };
}
const START: [number, number] = [meta.spawn.pos[0], meta.spawn.pos[2]];
const ALL_DOORS = meta.doors.map((d) => d.id);

describe('Data Center metadata (real file)', () => {
  it('has its six zones, each with a name and a room tone', () => {
    expect(meta.zones.map((z) => z.id).sort()).toEqual([...DC_ZONES].sort());
    for (const z of meta.zones) {
      expect(DC_ZONE_LABELS[z.id], z.id).toBeTruthy();
      expect(DC_ROOM_TONE[z.id], z.id).toBeTruthy();
    }
  });
  it('names lightmaps that exist, in both sizes, and the manifest names files that exist', () => {
    for (const f of Object.values(meta.lightmaps)) for (const n of [f.high, f.low]) expect(existsSync(DIR + n), n).toBe(true);
    const man = JSON.parse(readFileSync(`${DIR}manifest.json`, 'utf8'));
    expect(existsSync(DIR + man.scene) && existsSync(DIR + man.meta)).toBe(true);
  });
  it('was baked at full quality, not left over from a quick test', () => {
    const r = JSON.parse(readFileSync(`${DIR}datacenter-report.json`, 'utf8'));
    expect(r.scale).toBe(1);
    expect(r.samples).toBeGreaterThanOrEqual(384);
    for (const l of Object.values(r.lightmaps) as { denoised: boolean }[]) expect(l.denoised).toBe(true);
  });
  it('stays light enough for integrated graphics: fewer than 40,000 triangles, no lightmap over 1024 px', () => {
    const r = JSON.parse(readFileSync(`${DIR}datacenter-report.json`, 'utf8'));
    expect(r.triangles.static + r.triangles.doors + r.triangles.dynamic).toBeLessThan(40000);
    for (const l of Object.values(r.lightmaps) as { res: number }[]) expect(l.res).toBeLessThanOrEqual(1024);
  });
  it('rejects a damaged rack list and says which file is bad', () => {
    const raw = JSON.parse(readFileSync(`${DIR}datacenter-meta.json`, 'utf8'));
    expect(() => parseLocationMeta({ ...raw, racks: [{ pos: [0, 0, 0], facing: 2, state: 'live' }] }, 'x-meta.json')).toThrow(/x-meta\.json: bad rack facing/);
  });
  it('lets the player walk into every room except the vault, with the doors open', () => {
    const { zones } = flood(meta, [], START, ALL_DOORS);
    expect([...zones].sort()).toEqual(['dc_cool', 'dc_entry', 'dc_hall', 'dc_noc', 'dc_tape']);
  });
  it('shut doors seal the entrance, the operations room and the cooling plant; the archive is an arch', () => {
    expect([...flood(meta, [], START, []).zones]).toEqual(['dc_entry']);
    expect([...flood(meta, [], START, ['door_dc_entry']).zones].sort()).toEqual(['dc_entry', 'dc_hall', 'dc_tape']);
  });
  it('nothing leaks outside the building', () => {
    for (const [x, z] of flood(meta, [], START, ALL_DOORS).spots) {
      const inside = meta.zones.some((r) => x > r.min[0] - 0.5 && x < r.max[0] + 0.5 && z > r.min[1] - 0.5 && z < r.max[1] + 0.5);
      expect(inside, `${x},${z}`).toBe(true);
    }
  });
  it('every interactable has a text and can be reached on foot', () => {
    const { spots } = flood(meta, [], START, ALL_DOORS);
    for (const i of meta.interactables) {
      expect(DC_INTERACTABLES[i.id], i.id).toBeTruthy();
      const near = Math.min(...spots.map(([x, z]) => Math.hypot(x - i.pos[0], z - i.pos[2]))) - i.radius;
      expect(near, i.id).toBeLessThan(1.6);
    }
    for (const id of Object.keys(DC_INTERACTABLES)) expect(meta.interactables.some((i) => i.id === id), `${id} is not in the scene`).toBe(true);
  });
  it('the middle aisle stays wide enough to walk its whole length', () => {
    const { spots } = flood(meta, [], START, ALL_DOORS);
    for (let z = -8; z > -25; z -= 0.6) expect(spots.some(([x, sz]) => Math.abs(x) < 1.3 && Math.abs(sz - z) < 0.25), `z ${z.toFixed(1)}`).toBe(true);
  });
  it('the benchmark route visits every walkable room', () => {
    const seen = new Set(meta.bench.positions.map((p) => zoneAt(meta.zones, p[0], p[2])?.id));
    for (const z of ['dc_entry', 'dc_hall', 'dc_noc', 'dc_cool', 'dc_tape']) expect(seen.has(z), z).toBe(true);
  });
});

describe('travel between locations', () => {
  it('the service corridor is open to its end, once the hatch is', () => {
    const extra = LOCATIONS.hideout.colliders;
    const from: [number, number] = [-5.9, -7.0];
    expect(flood(hideoutMeta, extra, from, []).zones.has('beyond')).toBe(false);
    const open = flood(hideoutMeta, extra, from, ['door_hatch']);
    expect(open.spots.some(([x, z]) => Math.abs(x + 5.9) < 0.3 && z < -13)).toBe(true);
  });
  it('both ways are actions, and the texts say where they lead', () => {
    const v = describeInteractable('way_out', { flags: new Set(['hatch-open']), active: null, overrideWritten: true });
    expect(v?.kind).toBe('action');
    expect(v?.verb).toMatch(/Data Center/);
    expect(describeDataCenter('dc_exit', { flags: new Set(), active: null, overrideWritten: false })?.kind).toBe('action');
    expect(PASSAGES).toMatchObject({ way_out: 'datacenter', dc_exit: 'hideout' });
  });
  it('the player arrives on free floor on both sides, within reach of the door back', () => {
    for (const [loc, m, door] of [[LOCATIONS.datacenter, meta, 'dc_exit'], [LOCATIONS.hideout, hideoutMeta, 'way_out']] as const) {
      const w = new CollisionWorld([...m.colliders, ...loc.colliders], m.ramps);
      const a = loc.arrival;
      expect(w.overlaps(a.x, a.z, PLAYER.radius), loc.id).toBe(false);
      const d = m.interactables.find((i) => i.id === door)!;
      expect(Math.hypot(d.pos[0] - a.x, d.pos[2] - a.z)).toBeLessThan(2);
      // facing away from the door just used
      const ahead = [-Math.sin(a.yaw), -Math.cos(a.yaw)];
      expect(ahead[0]! * (d.pos[0] - a.x) + ahead[1]! * (d.pos[2] - a.z), loc.id).toBeLessThan(0);
    }
  });
  it('remembers the doors of the location left behind', () => {
    expect(keepOtherDoors(['door_gen', 'door_dc_noc'], ALL_DOORS, ['door_dc_entry'])).toEqual(['door_gen', 'door_dc_entry']);
    expect(keepOtherDoors(['door_gen'], ['door_gen'], [])).toEqual([]);
  });
  it('door ids never clash between locations', () => {
    for (const d of ALL_DOORS) expect(hideoutMeta.doors.some((h) => h.id === d)).toBe(false);
  });
});

describe('rooms drawn', () => {
  const shut = () => false;
  const open = () => true;
  it('draws only the entrance behind its shut door, and only the plant behind its own', () => {
    expect([...visibleZones('dc_entry', shut)]).toEqual(['dc_entry']);
    expect([...visibleZones('dc_cool', shut)]).toEqual(['dc_cool']);
  });
  it('always shows what is behind glass or an arch from the hall', () => {
    const v = visibleZones('dc_hall', shut);
    for (const z of ['dc_hall', 'dc_noc', 'dc_vault', 'dc_tape']) expect(v.has(z), z).toBe(true);
    expect(v.has('dc_cool')).toBe(false);
    expect(visibleZones('dc_hall', (d) => d === 'door_dc_cool').has('dc_cool')).toBe(true);
  });
  it('never hides the room the player is in, and shows everything from a doorway', () => {
    for (const z of DC_ZONES) for (const o of [shut, open]) expect(visibleZones(z, o).has(z), z).toBe(true);
    expect(visibleZones(null, shut).size).toBe(DC_ZONES.length);
  });
});

describe('draw order', () => {
  it('draws the player\u2019s room before the others, racks before props before walls', () => {
    const at = (zone: string, surface: string, front = false) => drawOrder({ zone, surface, front }, 'dc_hall');
    const order = [at('dc_hall', 'rack_front', true), at('dc_hall', 'steel'), at('dc_hall', 'floor_tile'), at('dc_noc', 'steel'), at('dc_noc', 'panel_wall')];
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(new Set(order).size).toBe(5);
    // always before anything see-through or unsorted (render order 0 and up)
    for (const o of order) expect(o).toBeLessThan(0);
  });
});

describe('Data Center lights', () => {
  it('the failing strip is on most of the time and never strobes (at most 3 changes in any second)', () => {
    let on = 0;
    let prev = true;
    const flips: number[] = [];
    const n = 120 * 60;
    for (let i = 0; i < n; i++) {
      const t = i / 60;
      const v = stripFlicker(t);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      const lit = v > 0.5;
      if (lit) on++;
      if (lit !== prev) flips.push(t);
      prev = lit;
    }
    expect(on / n).toBeGreaterThan(0.8);
    expect(on / n).toBeLessThan(0.99);
    for (const t of flips) expect(flips.filter((f) => f >= t && f < t + 1).length / 2).toBeLessThanOrEqual(3);
  });
  it('WARDEN pulses slowly, between 45 % and full', () => {
    const v = Array.from({ length: 600 }, (_, i) => wardenPulse(i / 60));
    expect(Math.min(...v)).toBeGreaterThanOrEqual(0.45);
    expect(Math.max(...v)).toBeLessThanOrEqual(1);
    expect(Math.max(...v)).toBeGreaterThan(0.95);
  });
  it('running racks show a column of lights, battery ones a single amber, always the same', () => {
    expect(ledColumn(3, 'battery').map((l) => l.colour)).toEqual(['amber']);
    const a = ledColumn(3, 'live');
    expect(a.length).toBeGreaterThan(10);
    expect(a.every((l) => l.y > 0.1 && l.y < 2.0 && l.colour !== 'amber')).toBe(true);
    expect(ledColumn(3, 'live')).toEqual(a);
  });
  it('nine racks are up, as the map in the operations room says', () => {
    expect(meta.racks.filter((r) => r.state === 'live')).toHaveLength(9);
  });
});

describe('Data Center sound data', () => {
  it('steps ring on raised floor in the hall, concrete at the entrance, water in the puddle', () => {
    expect(dcSurfaceAt(0, -15)).toBe('tile');
    expect(dcSurfaceAt(11, -12)).toBe('tile');
    expect(dcSurfaceAt(0, -2)).toBe('concrete');
    expect(dcSurfaceAt(-9.2, -12)).toBe('concrete');
    expect(dcSurfaceAt(-11.2, -12.3)).toBe('water');
    for (const [x, , z] of DC_DRIPS) expect(dcSurfaceAt(x, z)).toBe('water');
  });
  it('its score always finds the way home', () => {
    const r = seeded(4);
    let c = 0;
    let home = 0;
    for (let i = 0; i < 400; i++) {
      c = nextChord(c, r, COLD_NEXT);
      expect(COLD_CHORDS[c]).toBeTruthy();
      if (c === 0) home++;
    }
    expect(home).toBeGreaterThan(40);
  });
});

describe("the Data Center's machines", () => {
  const visit = () => GameSession.fresh();
  const text = (g: GameSession, host: string, line: string) => g.runOn(host, line).result.events.map((e) => e.text).join('');
  it('two terminals, two machines, and a note from ECHO for each', () => {
    expect(Object.values(DC_TERMINALS).map((t) => t.image.hostname).sort()).toEqual(['s9-noc-01', 's9-store-03']);
    for (const h of Object.keys(DC_MACHINES)) expect(DC_ECHO[h]?.length).toBeGreaterThan(1);
    for (const id of Object.keys(DC_TERMINALS)) expect(meta.interactables.find((i) => i.id === id)?.kind).toBe('terminal');
  });
  it('have cp, mv, rm, find and grep; the ops terminal still does not', () => {
    const g = visit();
    for (const h of Object.keys(DC_MACHINES)) for (const c of ['cp', 'mv', 'rm', 'find', 'grep']) expect(g.station(h).shell.commandNames(), `${h} ${c}`).toContain(c);
    for (const c of ['cp', 'mv', 'rm', 'find', 'grep']) {
      expect(NULL_OPS.commands).not.toContain(c);
      expect(g.run(`${c} --help`).result.exit, c).toBe(127);
    }
    expect(DC_MACHINES['s9-store-03']!.commands).toEqual(DC_BINARIES);
  });
  it('the examples ECHO and Oren give really work', () => {
    const g = visit();
    expect(text(g, 's9-store-03', 'cat README.txt')).toMatch(/crash cart/);
    expect(text(g, 's9-store-03', 'find /srv/inbox -name "*.tmp"').trim().split('\n')).toHaveLength(3);
    const hits = stripAnsi(text(g, 's9-noc-01', 'grep vault /var/log/site/*.log'));
    expect(hits).toMatch(/access\.log:.*relay vault/);
    expect(hits).toMatch(/power\.log:.*own line/);
  });
  it('tech can tidy the archive and inbox, but not touch the logs or read NEXUS\u2019s folder', () => {
    const g = visit();
    const run = (l: string) => g.runOn('s9-store-03', l).result.exit;
    expect(run('mv "/srv/inbox/census (copy).txt" /srv/archive/2088/census-copy.txt')).toBe(0);
    expect(run('rm /srv/inbox/*.tmp')).toBe(0);
    expect(run('cp -r /srv/archive/2089 ~/backup')).toBe(0);
    expect(g.station('s9-store-03').machine.vfs.exists('/home/tech/backup/relay-map.txt')).toBe(true);
    expect(run('rm /var/log/storage.log')).not.toBe(0);
    expect(run('ls /var/lib/nexus')).not.toBe(0);
    expect(g.station('s9-store-03').machine.vfs.exists('/var/log/storage.log')).toBe(true);
  });
  it('are separate from each other and from the Hideout', () => {
    const g = visit();
    g.runOn('s9-store-03', 'touch only-here');
    expect(g.station('s9-noc-01').machine.vfs.exists('/home/tech/only-here')).toBe(false);
    expect(g.machine.vfs.exists('/home/tech')).toBe(false);
  });
  it('their clocks agree with the ops terminal, and no file is from the future', () => {
    const g = visit();
    for (const h of Object.keys(DC_MACHINES)) {
      const st = g.station(h);
      expect(Math.abs(st.machine.clock.now() - g.machine.clock.now())).toBeLessThan(5000);
      expect(text(g, h, 'ls -lR /home/tech /srv /var/log')).not.toMatch(/209\d|2089-1[2]/);
      for (const e of DC_MACHINES[h]!.entries) expect(e.ageMinutes ?? 0, e.path).toBeGreaterThanOrEqual(0);
    }
  });
  it('ECHO explains the new commands\u2019 commonest mistakes', () => {
    const g = visit();
    const tip = (line: string) => {
      const r = g.runOn('s9-store-03', line).result;
      return reactiveTip({ line, exit: r.exit, stderr: r.events.filter((e) => e.stream === 'err').map((e) => e.text).join('') });
    };
    expect(tip('rm /srv/archive/2086')).toMatch(/rm -r/);
    expect(tip('cp /srv/archive/2086 .')).toMatch(/cp -r/);
  });
});

describe('codex and saves across locations', () => {
  it('lists the new commands once a Data Center machine has been used, and counts their uses', () => {
    const g = GameSession.fresh();
    expect(buildCodexData(g).commands.map((c) => c.name)).not.toContain('grep');
    g.runOn('s9-noc-01', 'grep vault /var/log/site/power.log');
    const c = buildCodexData(g).commands.find((x) => x.name === 'grep');
    expect(c?.met).toBe(true);
    expect(c?.uses).toBe(1);
  });
  it('things read in the Data Center unlock their own codex group', () => {
    const g = GameSession.fresh();
    g.recordRead('dc_shiftlog');
    const l = buildCodexData(g).lore.filter((e) => e.group === 'Found in the Data Center');
    expect(l).toHaveLength(DC_LORE.filter((e) => 'read' in e.unlock).length);
    expect(l.filter((e) => e.unlocked).map((e) => e.id)).toEqual(['found-dc_shiftlog']);
  });
  it('a save keeps the location and every machine used, exactly', () => {
    const g = GameSession.fresh();
    g.location = 'datacenter';
    g.runOn('s9-store-03', 'cd /srv/archive && mv 2089 latest');
    g.runOn('s9-noc-01', 'echo hello > note.txt');
    const back = GameSession.fromSave(parseSave(serializeSave(g.toSave({ x: 0, z: -9, yaw: 1 }, ['door_dc_entry']))));
    expect(back.location).toBe('datacenter');
    expect(back.stations.size).toBe(2);
    expect(back.station('s9-store-03').session.cwd).toBe('/srv/archive');
    expect(back.station('s9-store-03').machine.vfs.exists('/srv/archive/latest/census.txt')).toBe(true);
    expect(back.station('s9-noc-01').machine.vfs.readFile('/home/tech/note.txt')).toBe('hello\n');
    expect(back.runOn('s9-store-03', 'rm census.txt').result.exit).not.toBe(0); // still in /srv/archive, where there is none
  });
  it('stays inside the save budget with all three machines used', () => {
    const g = GameSession.fresh();
    for (const h of Object.keys(DC_MACHINES)) for (let i = 0; i < 100; i++) g.runOn(h, `grep -r relay /srv /var/log # ${i}`);
    expect(Buffer.byteLength(serializeSave(g.toSave({ x: 0, z: 0, yaw: 0 }, [])))).toBeLessThan(SAVE_BUDGET_BYTES);
  });
  it('saves from before M6b load in the Hideout; an unknown location does too; a damaged machine is refused', () => {
    const s = JSON.parse(serializeSave(GameSession.fresh().toSave({ x: 0, z: 0, yaw: 0 }, [])));
    delete s.location;
    expect(GameSession.fromSave(parseSave(JSON.stringify(s))).location).toBe('hideout');
    expect(parseSave(JSON.stringify({ ...s, location: 'moon' })).location).toBe('hideout');
    const bad = { ...s, machines: { ...s.machines, 's9-store-03': { simNow: 1, vfs: { broken: true }, session: {} } } };
    expect(() => GameSession.fromSave(parseSave(JSON.stringify(bad)))).toThrow(/s9-store-03/);
  });
});
