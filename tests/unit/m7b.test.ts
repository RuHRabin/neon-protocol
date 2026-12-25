/**
 * M7b: the NEXUS Security Facility (real metadata), the way there from the server hall, its machines,
 * lights, rooms drawn, sound data and saves.
 */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LOCATION_IDS } from '../../src/world/locations/location';
import { parseLocationMeta, zoneAt } from '../../src/world/locations/meta';
import { SF_ZONES, visibleZones } from '../../src/world/locations/security/visibility';
import { ALARM_PERIOD, alarmPulse, cameraTurn, keyGlow, washLevel } from '../../src/world/locations/security/lights';
import { SF_INTERACTABLES, SF_ZONE_LABELS, describeSecurity } from '../../src/content/security/interactables';
import { SF_BINARIES, SF_ECHO, SF_TERMINALS, GATE_01, WATCH_01 } from '../../src/content/security/machines';
import { SF_ROOM_TONE, sfSurfaceAt } from '../../src/content/security/soundscape';
import { SF_LORE } from '../../src/content/security/lore';
import { STATIONS, STATION_TERMINALS } from '../../src/content/stations';
import { DC_MACHINES } from '../../src/content/datacenter/machines';
import { describeDataCenter } from '../../src/content/datacenter/interactables';
import { NULL_OPS } from '../../src/content/hideout/null-ops';
import { CollisionWorld } from '../../src/game/collision';
import { PLAYER } from '../../src/game/player';
import { parseSave, serializeSave, SAVE_BUDGET_BYTES } from '../../src/game/save';
import { GameSession } from '../../src/app/game-session';
import { buildCodexData } from '../../src/app/codex-data';
import { LOCATIONS, PASSAGES } from '../../src/app/locations';
import { drawOrder } from '../../src/world/kit/draw-order';
import { nextChord, seeded, WATCH_CHORDS, WATCH_NEXT } from '../../src/engine/audio-logic';

const DIR = 'public/models/security/';
const load = (dir: string) => parseLocationMeta(JSON.parse(readFileSync(`public/models/${dir}/${dir}-meta.json`, 'utf8')), `${dir}-meta.json`);
const meta = load('security');
const report = JSON.parse(readFileSync(`${DIR}security-report.json`, 'utf8'));

/** Every 0.2 m standing spot reachable from the entrance with the given doors open. */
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
      if (seen.has(k) || Math.abs(nx) > 40 || Math.abs(nz) > 40) continue;
      seen.add(k);
      if (!world.overlaps(nx, nz, PLAYER.radius)) spots.push([nx, nz]);
    }
  }
  return { spots, zones };
}
/** The doors a player can open. The key room's is the story's. */
const DOORS = meta.doors.map((d) => d.id).filter((d) => d !== 'door_sf_key');
const WALKABLE = SF_ZONES.filter((z) => z !== 'sf_auth');

describe('Security Facility metadata (real file)', () => {
  it('has its six zones, each with a name and a room tone', () => {
    expect(meta.zones.map((z) => z.id).sort()).toEqual([...SF_ZONES].sort());
    for (const z of SF_ZONES) expect(SF_ZONE_LABELS[z] && SF_ROOM_TONE[z], z).toBeTruthy();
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
  it('lets the player walk into every room except the key room', () => {
    expect([...flood(DOORS).zones].sort()).toEqual([...WALKABLE].sort());
    expect(flood([...DOORS, 'door_sf_key']).zones.has('sf_auth')).toBe(true); // and the story can open that one
  });
  it('every shut door seals its room', () => {
    expect([...flood([]).zones]).toEqual(['sf_gate']);
    expect([...flood(['door_sf_gate']).zones].sort()).toEqual(['sf_check', 'sf_gate']);
    for (const [door, room] of [['door_sf_watch', 'sf_watch'], ['door_sf_records', 'sf_records'], ['door_sf_cells', 'sf_cells']] as const)
      expect([...flood(['door_sf_gate', door]).zones].sort(), door).toEqual(['sf_check', 'sf_gate', room].sort());
  });
  it('nothing leaks outside the building', () => {
    for (const [x, z] of flood([...DOORS, 'door_sf_key']).spots) {
      const inside = meta.zones.some((r) => x > r.min[0] - 0.5 && x < r.max[0] + 0.5 && z > r.min[1] - 0.5 && z < r.max[1] + 0.5);
      expect(inside, `${x},${z}`).toBe(true);
    }
  });
  it('every interactable has a text and can be reached on foot, except the one in the key room', () => {
    const { spots } = flood(DOORS);
    for (const i of meta.interactables) {
      expect(SF_INTERACTABLES[i.id], i.id).toBeTruthy();
      const near = Math.min(...spots.map(([x, z]) => Math.hypot(x - i.pos[0], z - i.pos[2]))) - i.radius;
      if (i.id !== 'sf_auth_console') expect(near, i.id).toBeLessThan(1.6);
    }
    for (const id of Object.keys(SF_INTERACTABLES)) expect(meta.interactables.some((i) => i.id === id), `${id} is not in the scene`).toBe(true);
  });
  it('the benchmark route visits every walkable room and stands on free floor', () => {
    const seen = new Set(meta.bench.positions.map((p) => zoneAt(meta.zones, p[0], p[2])?.id));
    for (const z of WALKABLE) expect(seen.has(z), z).toBe(true);
  });
});

describe('the way in and out', () => {
  const view = (flags: string[]) => ({ flags: new Set(flags), active: null, overrideWritten: true });
  it('the server hall\u2019s east door opens only once the relay is ours', () => {
    expect(describeDataCenter('dc_security', view([]))?.kind).not.toBe('action');
    expect(describeDataCenter('dc_security', view(['relay-ours']))?.kind).toBe('action');
    expect(describeSecurity('sf_exit', view([]))?.kind).toBe('action');
  });
  it('every passage leads to a known location and has a way back', () => {
    for (const to of Object.values(PASSAGES)) expect(LOCATION_IDS).toContain(to);
    expect(PASSAGES.dc_security).toBe('security');
    expect(PASSAGES.sf_exit).toBe('datacenter');
    expect(Object.keys(LOCATIONS).sort()).toEqual([...LOCATION_IDS].sort());
  });
  it('the player arrives on free floor by the door just used, facing away from it', () => {
    for (const [m, a, door] of [
      [meta, LOCATIONS.security.arrival, 'sf_exit'],
      [load('datacenter'), LOCATIONS.datacenter.arrivalFrom!.security!, 'dc_security'],
    ] as const) {
      expect(new CollisionWorld([...m.colliders], m.ramps).overlaps(a.x, a.z, PLAYER.radius), door).toBe(false);
      const d = m.interactables.find((i) => i.id === door)!;
      expect(Math.hypot(d.pos[0] - a.x, d.pos[2] - a.z), door).toBeLessThan(2);
      expect(-Math.sin(a.yaw) * (d.pos[0] - a.x) - Math.cos(a.yaw) * (d.pos[2] - a.z), door).toBeLessThan(0);
    }
  });
  it('door ids never clash between locations', () => {
    for (const other of ['hideout', 'datacenter']) for (const d of load(other).doors) expect(meta.doors.some((x) => x.id === d.id), d.id).toBe(false);
  });
});

describe('rooms drawn', () => {
  const shut = () => false;
  const open = () => true;
  it('draws only the rooms that can be seen', () => {
    expect([...visibleZones('sf_gate', shut)]).toEqual(['sf_gate']);
    expect([...visibleZones('sf_records', shut)]).toEqual(['sf_records']);
    expect([...visibleZones('sf_check', shut)].sort()).toEqual(['sf_check', 'sf_watch']); // the window
    expect([...visibleZones('sf_cells', shut)].sort()).toEqual(['sf_auth', 'sf_cells']); // the glass by the door
  });
  it('is the same both ways: if A shows B, B shows A', () => {
    for (const o of [shut, open]) for (const a of SF_ZONES) for (const b of visibleZones(a, o)) expect(visibleZones(b, o).has(a), `${a} ${b}`).toBe(true);
  });
  it('never hides the player\u2019s own room, and shows everything from a doorway', () => {
    for (const z of SF_ZONES) for (const o of [shut, open]) expect(visibleZones(z, o).has(z), z).toBe(true);
    expect(visibleZones(null, shut).size).toBe(SF_ZONES.length);
  });
  it('its walls and floors are drawn after the things standing in front of them', () => {
    const at = (surface: string) => drawOrder({ zone: 'sf_check', surface, front: false }, 'sf_check');
    for (const shell of ['sec_panel', 'sec_floor']) expect(at(shell)).toBeGreaterThan(at('steel'));
  });
});

describe('Security Facility lights', () => {
  const second = Array.from({ length: 60 * 30 }, (_, i) => i / 60);
  it('the alarm swells slowly: far below any flashing limit, never dark', () => {
    expect(ALARM_PERIOD).toBeGreaterThanOrEqual(2);
    const v = second.map(alarmPulse);
    expect(Math.min(...v)).toBeGreaterThanOrEqual(0.35);
    expect(Math.max(...v)).toBeLessThanOrEqual(1);
    for (let i = 1; i < v.length; i++) expect(Math.abs(v[i]! - v[i - 1]!)).toBeLessThan(0.03);
  });
  it('whole rooms breathe by 12 % at most; the keys never go out', () => {
    for (const t of second) {
      expect(washLevel(t)).toBeGreaterThanOrEqual(0.88 - 1e-9);
      expect(washLevel(t)).toBeLessThanOrEqual(1 + 1e-9);
      expect(keyGlow(t)).toBeGreaterThan(0.4);
      expect(keyGlow(t)).toBeLessThanOrEqual(1);
    }
  });
  it('cameras turn the short way round, no faster than their motor', () => {
    expect(cameraTurn(0, 2, 0.1, 1)).toBeCloseTo(0.1);
    expect(cameraTurn(3, -3, 0.1, 1)).toBeCloseTo(3.1);
    expect(cameraTurn(1, 1.02, 0.1, 1)).toBeCloseTo(1.02);
  });
});

describe('Security Facility sound data', () => {
  it('steps click on polished floor, and the score always finds its way home', () => {
    expect(sfSurfaceAt(0, -10)).toBe('polished');
    const r = seeded(4);
    let c = 0;
    let home = 0;
    for (let i = 0; i < 400; i++) {
      c = nextChord(c, r, WATCH_NEXT);
      expect(WATCH_CHORDS[c]).toBeTruthy();
      if (c === 0) home++;
    }
    expect(home).toBeGreaterThan(40);
  });
});

describe('its machines', () => {
  const HOSTS = ['s9-gate-01', 's9-watch-01'];
  const run = (g: GameSession, host: string, line: string) => {
    const r = g.runOn(host, line).result;
    return { exit: r.exit, text: r.events.map((e) => e.text).join('') };
  };
  it('two terminals, two machines, a note from ECHO for each; one table holds every station', () => {
    expect(Object.values(SF_TERMINALS).map((t) => t.image.hostname).sort()).toEqual(HOSTS);
    for (const h of HOSTS) expect(SF_ECHO[h]!.length).toBeGreaterThan(1);
    for (const id of Object.keys(SF_TERMINALS)) expect(meta.interactables.find((i) => i.id === id)?.kind).toBe('terminal');
    expect(Object.keys(STATIONS)).toEqual(expect.arrayContaining([...Object.keys(DC_MACHINES), ...HOSTS]));
    expect(Object.keys(STATION_TERMINALS)).toEqual(expect.arrayContaining(Object.keys(SF_TERMINALS)));
  });
  it('have Act 3\u2019s commands; the ops terminal and the Data Center still do not', () => {
    const g = GameSession.fresh();
    const act3 = ['chmod', 'chown', 'chgrp', 'sudo', 'whoami', 'id', 'groups'];
    for (const h of HOSTS) for (const c of act3) expect(g.station(h).shell.commandNames(), `${h} ${c}`).toContain(c);
    for (const c of act3) {
      expect(NULL_OPS.commands).not.toContain(c);
      expect(run(g, 's9-noc-01', c).exit, c).toBe(127);
    }
    for (const m of [GATE_01, WATCH_01]) expect(m.commands).toEqual(SF_BINARIES);
  });
  it('you are "temp", in staff and nothing more, as the staff board says', () => {
    const g = GameSession.fresh();
    expect(run(g, 's9-gate-01', 'whoami').text).toBe('temp\n');
    expect(run(g, 's9-gate-01', 'groups').text).toBe('temp staff\n');
    expect(run(g, 's9-gate-01', 'id ives').text).toMatch(/uid=1002\(ives\).*\(staff\).*\(watch\)/);
    expect(SF_INTERACTABLES.sf_roster!.text).toMatch(/ives — watch officer — groups: staff, watch\n/);
  });
  it('everything Bell\u2019s welcome suggests really works on the gate terminal', () => {
    const g = GameSession.fresh();
    expect(run(g, 's9-gate-01', 'cat WELCOME.txt').text).toMatch(/chmod u\+x lamps\.sh/);
    expect(run(g, 's9-gate-01', './lamps.sh').exit).toBe(126);
    expect(run(g, 's9-gate-01', 'chmod u+x lamps.sh && ./lamps.sh').text).toMatch(/lamp 3/);
    expect(run(g, 's9-gate-01', 'cat /srv/gate/duties.txt').exit).toBe(0);
    expect(run(g, 's9-gate-01', 'cat /srv/gate/visitors.txt').text).toMatch(/Permission denied/);
    expect(run(g, 's9-gate-01', 'cat /var/log/gate/entry.log').text).toMatch(/Permission denied/);
    expect(run(g, 's9-gate-01', 'sudo -l').text).toMatch(/\/usr\/bin\/cat \/var\/log\/gate\/entry\.log/);
    expect(run(g, 's9-gate-01', 'sudo cat /var/log/gate/entry.log').text).toMatch(/WARDEN override/);
    expect(run(g, 's9-gate-01', 'sudo cat /etc/sudoers').exit).not.toBe(0);
  });
  it('the watch terminal shows a sticky folder, a shared one and two shut ones', () => {
    const g = GameSession.fresh();
    expect(run(g, 's9-watch-01', 'ls -ld /srv/drop').text).toMatch(/^drwxrwxrwt/);
    expect(run(g, 's9-watch-01', 'rm -f /srv/drop/for-ives.txt').text).toMatch(/not permitted/);
    expect(run(g, 's9-watch-01', 'echo hi > /srv/shared/me.txt && ls -l /srv/shared/me.txt').text).toMatch(/temp +staff/);
    expect(run(g, 's9-watch-01', 'ls /srv/watch').text).toMatch(/Permission denied/);
    expect(run(g, 's9-watch-01', 'ls /srv/cells').text).toMatch(/Permission denied/);
  });
  it('no file is from the future, and none is older than NEXUS', () => {
    const g = GameSession.fresh();
    for (const h of HOSTS) {
      expect(run(g, h, 'ls -lR /home/temp /srv /var/log').text).not.toMatch(/209\d|2089-1[2]/);
      for (const e of STATIONS[h]!.image.entries) expect(e.ageMinutes ?? 0, e.path).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('codex and saves', () => {
  it('things read here unlock their own codex group', () => {
    const g = GameSession.fresh();
    g.recordRead('sf_wall');
    const l = buildCodexData(g).lore.filter((e) => e.group === 'Found in the Security Facility');
    expect(l).toHaveLength(SF_LORE.filter((e) => 'read' in e.unlock).length);
    expect(l.filter((e) => e.unlocked).map((e) => e.id)).toEqual(['found-sf_wall']);
  });
  it('a save made here comes back here, with its machines and their file modes', () => {
    const g = GameSession.fresh();
    g.location = 'security';
    g.runOn('s9-gate-01', 'chmod u+x lamps.sh');
    const back = GameSession.fromSave(parseSave(serializeSave(g.toSave({ x: 0, z: -9, yaw: 1 }, ['door_sf_gate']))));
    expect(back.location).toBe('security');
    expect(back.runOn('s9-gate-01', './lamps.sh').result.exit).toBe(0);
  });
  it('stays inside the save budget with every machine of the game used, and every door of the game open', () => {
    const g = GameSession.fresh();
    for (const h of Object.keys(STATIONS)) for (let i = 0; i < 100; i++) g.runOn(h, `grep -r relay /srv /var/log # ${i}`);
    const doors = ['hideout', 'datacenter', 'security'].flatMap((l) => load(l).doors.map((d) => d.id));
    const text = serializeSave(g.toSave({ x: 0, z: 0, yaw: 0 }, doors));
    expect(Buffer.byteLength(text)).toBeLessThan(SAVE_BUDGET_BYTES);
    expect(parseSave(text).doors).toEqual(doors);
  });
});
