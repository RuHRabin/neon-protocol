/**
 * M8b: the Network District (real metadata), the lift up to it, its machines and the wires between them,
 * rain and neon, rooms drawn, sound data and saves.
 */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseLocationMeta, zoneAt } from '../../src/world/locations/meta';
import { LOCATION_IDS } from '../../src/world/locations/location';
import { ND_ZONES, visibleZones } from '../../src/world/locations/network/visibility';
import { FAULTY, lampReaches, mirrorPoint, neonLevel, OUTDOORS, rainAt } from '../../src/world/locations/network/lights';
import { ND_INTERACTABLES, ND_ZONE_LABELS, describeNetwork } from '../../src/content/network/interactables';
import { ND_BINARIES, ND_ECHO, ND_IMAGES, ND_NET, ND_TERMINALS } from '../../src/content/network/machines';
import { ND_ROOM_TONE, ndSurfaceAt } from '../../src/content/network/soundscape';
import { ND_LORE } from '../../src/content/network/lore';
import { describeSecurity } from '../../src/content/security/interactables';
import { STATIONS, STATION_TERMINALS } from '../../src/content/stations';
import { NULL_OPS } from '../../src/content/hideout/null-ops';
import { CollisionWorld } from '../../src/game/collision';
import { PLAYER } from '../../src/game/player';
import { parseSave, SaveError, serializeSave } from '../../src/game/save';
import { GameSession } from '../../src/app/game-session';
import { buildCodexData } from '../../src/app/codex-data';
import { LOCATIONS, PASSAGES } from '../../src/app/locations';
import { drawOrder } from '../../src/world/kit/draw-order';
import { nextChord, seeded, STREET_CHORDS, STREET_NEXT } from '../../src/engine/audio-logic';

const DIR = 'public/models/network/';
const load = (dir: string) => parseLocationMeta(JSON.parse(readFileSync(`public/models/${dir}/${dir}-meta.json`, 'utf8')), `${dir}-meta.json`);
const meta = load('network');
const report = JSON.parse(readFileSync(`${DIR}network-report.json`, 'utf8'));

/** Every 0.2 m standing spot reachable from the lift with the given doors open. */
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
      if (seen.has(k) || Math.abs(nx) > 50 || Math.abs(nz) > 50) continue;
      seen.add(k);
      if (!world.overlaps(nx, nz, PLAYER.radius)) spots.push([nx, nz]);
    }
  }
  return { spots, zones };
}
/** The doors a player can open. Door 8 is the story's (M8c). */
const DOORS = meta.doors.map((d) => d.id).filter((d) => d !== 'door_nd_den');
const WALKABLE = ND_ZONES.filter((z) => z !== 'nd_den');

describe('Network District metadata (real file)', () => {
  it('has its six zones, each with a name and a room tone', () => {
    expect(meta.zones.map((z) => z.id).sort()).toEqual([...ND_ZONES].sort());
    for (const z of ND_ZONES) expect(ND_ZONE_LABELS[z] && ND_ROOM_TONE[z], z).toBeTruthy();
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
  it('lets the player walk everywhere except behind the bars', () => {
    expect([...flood(DOORS).zones].sort()).toEqual([...WALKABLE].sort());
    expect(flood([...DOORS, 'door_nd_den']).zones.has('nd_den')).toBe(true); // and the story can open that one
  });
  it('every shut door seals its room; street and junction are one', () => {
    expect([...flood([]).zones]).toEqual(['nd_lift']);
    expect([...flood(['door_nd_lift']).zones].sort()).toEqual(['nd_junction', 'nd_lift', 'nd_street']);
    for (const [door, room] of [['door_nd_shop', 'nd_shop'], ['door_nd_exchange', 'nd_exchange']] as const)
      expect(flood(['door_nd_lift', door]).zones.has(room), door).toBe(true);
  });
  it('nobody walks out of the district', () => {
    for (const [x, z] of flood([...DOORS, 'door_nd_den']).spots) {
      const inside = meta.zones.some((r) => x > r.min[0] - 0.5 && x < r.max[0] + 0.5 && z > r.min[1] - 0.5 && z < r.max[1] + 0.5);
      expect(inside, `${x},${z}`).toBe(true);
    }
  });
  it('every interactable has a text and can be reached on foot, except the two behind the bars', () => {
    const { spots } = flood(DOORS);
    for (const i of meta.interactables) {
      expect(ND_INTERACTABLES[i.id], i.id).toBeTruthy();
      const near = Math.min(...spots.map(([x, z]) => Math.hypot(x - i.pos[0], z - i.pos[2]))) - i.radius;
      if (!['nd_den_terminal', 'nd_swan'].includes(i.id)) expect(near, i.id).toBeLessThan(1.6);
    }
    for (const id of Object.keys(ND_INTERACTABLES)) expect(meta.interactables.some((i) => i.id === id), `${id} is not in the scene`).toBe(true);
  });
  it('the benchmark route visits every walkable zone', () => {
    const seen = new Set(meta.bench.positions.map((p) => zoneAt(meta.zones, p[0], p[2])?.id));
    for (const z of WALKABLE) expect(seen.has(z), z).toBe(true);
  });
});

describe('the lift', () => {
  const view = (flags: string[]) => ({ flags: new Set(flags), active: null, overrideWritten: true });
  it('goes up only once the ring is ours, and always back down', () => {
    expect(describeSecurity('sf_lift', view([]))?.kind).not.toBe('action');
    expect(describeSecurity('sf_lift', view(['ring-ours']))?.kind).toBe('action');
    expect(describeNetwork('nd_exit', view([]))?.kind).toBe('action');
    expect(PASSAGES.sf_lift).toBe('network');
    expect(PASSAGES.nd_exit).toBe('security');
    expect(Object.keys(LOCATIONS).sort()).toEqual([...LOCATION_IDS].sort());
  });
  it('the player arrives on free floor by the door just used', () => {
    for (const [m, a, door] of [
      [meta, LOCATIONS.network.arrival, 'nd_exit'],
      [load('security'), LOCATIONS.security.arrivalFrom!.network!, 'sf_lift'],
    ] as const) {
      expect(new CollisionWorld([...m.colliders], m.ramps).overlaps(a.x, a.z, PLAYER.radius), door).toBe(false);
      const d = m.interactables.find((i) => i.id === door)!;
      expect(Math.hypot(d.pos[0] - a.x, d.pos[2] - a.z), door).toBeLessThan(2.2);
    }
  });
  it('door ids never clash between locations', () => {
    for (const other of ['hideout', 'datacenter', 'security']) for (const d of load(other).doors) expect(meta.doors.some((x) => x.id === d.id), d.id).toBe(false);
  });
});

describe('rooms drawn', () => {
  const shut = () => false;
  const open = () => true;
  it('solid doors hide what is behind them; windows do not', () => {
    expect([...visibleZones('nd_lift', shut)]).toEqual(['nd_lift']);
    expect([...visibleZones('nd_exchange', shut)]).toEqual(['nd_exchange']);
    expect([...visibleZones('nd_street', shut)].sort()).toEqual(['nd_den', 'nd_junction', 'nd_shop', 'nd_street']);
  });
  it('never hides the player\u2019s own room, and shows everything from a doorway', () => {
    for (const z of ND_ZONES) for (const o of [shut, open]) expect(visibleZones(z, o).has(z), z).toBe(true);
    expect(visibleZones(null, shut).size).toBe(ND_ZONES.length);
  });
  it('walls and road are drawn after the things standing in front of them', () => {
    const at = (surface: string) => drawOrder({ zone: 'nd_street', surface, front: false }, 'nd_street');
    for (const shell of ['brick', 'asphalt']) expect(at(shell)).toBeGreaterThan(at('steel'));
  });
});

describe('neon and rain', () => {
  it('a bad tube never flashes: at most two dips in any second, and never dark', () => {
    for (const [seed, fault] of [[1, FAULTY.radio!], [2, FAULTY.hotel!], [3, FAULTY.exchange!], [9, 1]] as const) {
      const v = Array.from({ length: 60 * 120 }, (_, i) => neonLevel(i / 60, seed, fault));
      expect(Math.min(...v)).toBeGreaterThanOrEqual(0.29);
      expect(Math.max(...v)).toBeLessThanOrEqual(1);
      const dips = v.flatMap((x, i) => (i > 0 && x < 0.98 && v[i - 1]! >= 0.98 ? [i / 60] : []));
      for (const t of dips) expect(dips.filter((u) => u >= t && u < t + 1).length).toBeLessThanOrEqual(2);
      expect(dips.length).toBeGreaterThan(0);
    }
    expect(neonLevel(3.21, 5, 0)).toBe(1);
  });
  it('it rains in the open and nowhere else', () => {
    expect(rainAt(0, -12)).toBe(true);
    expect(rainAt(0, -27)).toBe(true);
    for (const [x, z, where] of [[0, -1, 'lift'], [8, -10, 'exchange'], [-8, -16, 'shop'], [-3.5, -7.5, 'awning'], [0, -23.2, 'arch'], [0, -38, 'den']] as const) expect(rainAt(x, z), where).toBe(false);
    for (const [x0, x1, z0, z1] of OUTDOORS) expect(x1 > x0 && z1 > z0).toBe(true);
    expect(ndSurfaceAt(0, -12)).toBe('wet');
    expect(ndSurfaceAt(-8, -16)).toBe('rug');
  });
  it('a reflection lies on the line from eye to lamp, nearer the eye for a high lamp', () => {
    const eye = { x: 0, y: 1.6, z: 0 };
    expect(mirrorPoint(eye, { x: 0, y: 1.6, z: -10 }).z).toBeCloseTo(-5);
    expect(mirrorPoint(eye, { x: 0, y: 6.4, z: -10 }).z).toBeCloseTo(-2);
  });
  it('lamps behind the arch reach the road only through the opening', () => {
    expect(lampReaches({ x: 0, z: -20 }, { x: 0, z: -29 })).toBe(true);
    expect(lampReaches({ x: 4, z: -22 }, { x: 6.5, z: -26 })).toBe(false);
    expect(lampReaches({ x: 0, z: -10 }, { x: 4, z: -12 })).toBe(true);
  });
  it('the score always finds its way home', () => {
    const r = seeded(8);
    let c = 0;
    let home = 0;
    for (let i = 0; i < 400; i++) {
      c = nextChord(c, r, STREET_NEXT);
      expect(STREET_CHORDS[c]).toBeTruthy();
      if (c === 0) home++;
    }
    expect(home).toBeGreaterThan(40);
  });
});

describe('its machines', () => {
  const HOSTS = ['s9-kiosk', 's9-radio', 's9-exchange'];
  const run = (g: GameSession, host: string, line: string) => {
    const r = g.runOn(host, line).result;
    return { exit: r.exit, text: r.events.map((e) => e.text).join('') };
  };
  it('three terminals in the scene, a note from ECHO for each, a network card for all six', () => {
    expect(Object.values(ND_TERMINALS).map((t) => t.image.hostname).sort()).toEqual([...HOSTS].sort());
    for (const id of Object.keys(ND_TERMINALS)) {
      expect(meta.interactables.find((i) => i.id === id)?.kind).toBe('terminal');
      expect(STATION_TERMINALS[id]).toBeTruthy();
    }
    for (const h of HOSTS) expect(ND_ECHO[h]!.length).toBeGreaterThan(1);
    for (const i of ND_IMAGES) expect(ND_NET[i.hostname] && STATIONS[i.hostname]?.net, i.hostname).toBeTruthy();
  });
  it('have Act 4\u2019s commands; the ops terminal still does not', () => {
    for (const c of ['hostname', 'ip', 'ping', 'scp', 'ssh', 'ssh-keygen']) {
      expect(ND_BINARIES).toContain(c);
      expect(NULL_OPS.commands).not.toContain(c);
    }
  });
  it('everything the kiosk\u2019s welcome suggests really works', () => {
    const g = GameSession.fresh();
    expect(run(g, 's9-kiosk', 'hostname').text).toBe('s9-kiosk\n');
    expect(run(g, 's9-kiosk', 'ip -br addr').text).toMatch(/eth0 +UP +10\.20\.1\.10\/24/);
    expect(run(g, 's9-kiosk', 'ping -c 2 radio').text).toMatch(/2 received, 0% packet loss/);
    expect(run(g, 's9-kiosk', 'scp WELCOME.txt radio:').exit).toBe(0);
    expect(run(g, 's9-radio', 'cat WELCOME.txt').text).toMatch(/CABLE STREET/);
    expect(run(g, 's9-kiosk', 'ssh radio hostname').text).toMatch(/s9-radio\n$/);
  });
  it('the three open to each other\u2019s keys, and junction-8 to nobody', () => {
    const g = GameSession.fresh();
    for (const a of HOSTS) {
      for (const b of HOSTS) if (a !== b) expect(run(g, a, `ssh ${b} hostname`), `${a} ${b}`).toMatchObject({ exit: 0 });
      expect(run(g, a, 'ping -c 1 junction-8').exit, a).toBe(0);
      const no = run(g, a, 'ssh junction-8 hostname');
      expect(no.exit, a).toBe(255);
      expect(no.text, a).toMatch(/Permission denied/);
      expect(run(g, a, 'ping -c 1 lamps').exit, a).not.toBe(0);
    }
    expect(run(g, 's9-kiosk', 'ping -c 1 noodles').exit).toBe(0);
    expect(run(g, 's9-kiosk', 'ssh noodles').text).toMatch(/Connection refused/);
  });
  it('the bench puzzle works as Juno wrote it down', () => {
    const g = GameSession.fresh();
    expect(run(g, 's9-radio', 'ip -br addr').text).toMatch(/eth1 +DOWN/);
    expect(run(g, 's9-radio', 'ping -c 1 old-set').exit).not.toBe(0);
    expect(run(g, 's9-radio', 'ip link set eth1 up').exit).not.toBe(0);
    expect(run(g, 's9-radio', 'sudo ip link set eth1 up').exit).toBe(0);
    expect(run(g, 's9-radio', 'ping -c 1 old-set').exit).toBe(0);
    expect(run(g, 's9-radio', 'ssh old-set cat tonight.txt').text).toMatch(/i think it is a name/);
  });
  it('the map on the wall agrees with the wires', () => {
    const hosts = STATIONS['s9-kiosk']!.image.entries.find((e) => e.path === '/etc/hosts')!.content!;
    for (const [h, n] of Object.entries(ND_NET)) if (h !== 'old-set') expect(n.interfaces.some((i) => hosts.includes(`${i.addr!.split('/')[0]} `)), h).toBe(true);
  });
  it('no file is from the future', () => {
    for (const i of ND_IMAGES) for (const e of i.entries) expect(e.ageMinutes ?? 0, `${i.hostname} ${e.path}`).toBeGreaterThanOrEqual(0);
  });
});

describe('codex and saves', () => {
  const save = (g: GameSession) => serializeSave(g.toSave({ x: 0, z: -12, yaw: 0 }, ['door_nd_lift']));
  it('things read here unlock their own codex group', () => {
    const g = GameSession.fresh();
    g.recordRead('nd_map');
    const l = buildCodexData(g).lore.filter((e) => e.group === 'Found in the Network District');
    expect(l).toHaveLength(ND_LORE.filter((e) => 'read' in e.unlock).length);
    expect(l.filter((e) => e.unlocked).map((e) => e.id)).toEqual(['found-nd_map']);
  });
  it('a save made here comes back here, with the network as it was left', () => {
    const g = GameSession.fresh();
    g.location = 'network';
    g.runOn('s9-radio', 'sudo ip link set eth1 up');
    const back = GameSession.fromSave(parseSave(save(g)));
    expect(back.location).toBe('network');
    expect(back.runOn('s9-radio', 'ping -c 1 old-set').result.exit).toBe(0);
    expect(back.runOn('s9-kiosk', 'ssh exchange hostname').result.exit).toBe(0);
  });
  it('machines nobody touched are not in the save, and are there again after loading', () => {
    const g = GameSession.fresh();
    g.runOn('s9-kiosk', 'pwd');
    const s = JSON.parse(save(g)) as { machines: Record<string, unknown> };
    expect(Object.keys(s.machines).sort()).toEqual(['null-ops', 's9-kiosk']);
    expect(GameSession.fromSave(parseSave(save(g))).runOn('s9-kiosk', 'ping -c 1 noodles').result.exit).toBe(0);
  });
  it('a file sent to another machine is saved with that machine', () => {
    const g = GameSession.fresh();
    g.runOn('s9-kiosk', 'scp WELCOME.txt radio:hello.txt');
    const back = GameSession.fromSave(parseSave(save(g)));
    expect(back.runOn('s9-radio', 'cat hello.txt').result.exit).toBe(0);
  });
  it('a damaged network is refused with a clear message', () => {
    const g = GameSession.fresh();
    g.runOn('s9-kiosk', 'pwd');
    const s = JSON.parse(save(g)) as { machines: Record<string, { net?: unknown }> };
    s.machines['s9-kiosk']!.net = { interfaces: 'no' };
    expect(() => GameSession.fromSave(parseSave(JSON.stringify(s)))).toThrow(SaveError);
  });
});
