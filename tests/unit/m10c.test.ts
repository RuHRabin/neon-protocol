/** M10c: the map, the way through the acts, offline play's list of files, and the security policy. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GameSession } from '../../src/app/game-session';
import { journey, placeOf, terminalOf } from '../../src/app/journey';
import { LOCATIONS } from '../../src/app/locations';
import { ACTS, ALL_MISSIONS } from '../../src/content/acts';
import { fileUrl, filesFor } from '../../src/engine/offline';
import { parseSave, serializeSave } from '../../src/game/save';
import { fit } from '../../src/ui/map-view';
import { modelFiles, policy } from '../../tools/build/plugins';

const meta = (id: string) => JSON.parse(readFileSync(`public/models/${id}/${id}-meta.json`, 'utf8'));

describe('the way through the acts', () => {
  it('begins at the ops console', () => {
    const j = journey(GameSession.fresh());
    expect(j.stops.map((s) => [s.done, s.total, s.here, s.next])).toEqual([[0, 5, true, true], ...Array(4).fill([0, 5, false, false])]);
    expect(j.goal).toEqual({ place: 'hideout', terminal: 'ops_terminal' });
    expect(j.line).toMatch(/^Next: Cold Boot .*ops console/);
  });
  it('points at the next place when an act is done, and at what to do in an operation', () => {
    const g = GameSession.fresh();
    g.finishAct(0);
    expect(journey(g)).toMatchObject({ goal: { place: 'datacenter' } });
    expect(journey(g).stops[1]).toMatchObject({ next: true, here: false });
    g.start(ACTS[1]!.missions[0]!.id);
    expect(journey(g).line).toContain(`To do: ${ACTS[1]!.missions[0]!.objectives[0]!.text}`);
  });
  it('ends', () => {
    const g = GameSession.fresh();
    ACTS.forEach((_, i) => g.finishAct(i));
    expect(journey(g)).toMatchObject({ goal: null, line: 'Every operation is done. Everything stays open.' });
  });
  it('knows the terminal of every operation, in the place of its act', () => {
    for (const a of ACTS) {
      for (const m of a.missions) {
        const t = terminalOf(m.machine);
        expect(placeOf(t), m.id).toBe(a.id);
        const kit = LOCATIONS[a.id];
        expect([...meta(a.id).interactables, ...kit.interactables].some((i: { id: string; kind: string }) => i.id === t && i.kind === 'terminal'), `${m.id} ${t}`).toBe(true);
      }
    }
    expect(ALL_MISSIONS).toHaveLength(25);
  });
});

describe('the plan', () => {
  const room = (id: string, min: [number, number], max: [number, number]) => ({ id, label: id, min, max, seen: true, open: true });
  it('fits every place on the canvas, in proportion', () => {
    for (const id of Object.keys(LOCATIONS)) {
      const rooms = (meta(id).zones as { id: string; min: [number, number]; max: [number, number] }[]).map((z) => room(z.id, z.min, z.max));
      const t = fit(rooms, 500, 400, 26);
      for (const r of rooms) {
        expect(t.x(r.min[0])).toBeGreaterThanOrEqual(25.9);
        expect(t.x(r.max[0])).toBeLessThanOrEqual(474.1);
        expect(t.z(r.min[1])).toBeGreaterThanOrEqual(25.9);
        expect(t.z(r.max[1])).toBeLessThanOrEqual(374.1);
        expect(t.x(r.max[0]) - t.x(r.min[0])).toBeCloseTo((r.max[0] - r.min[0]) * t.scale);
      }
    }
  });
  it('one small room isn’t blown up', () => expect(fit([room('a', [0, 0], [1, 1])], 900, 900, 20).scale).toBe(34));
});

describe('saves', () => {
  it('keep the rooms one has been in; older ones have none, odd names are dropped', () => {
    const g = GameSession.fresh();
    g.rooms.add('ops').add('mf_room07');
    const s = JSON.parse(serializeSave(g.toSave({ x: 0, z: 0, yaw: 0 }, []))) as Record<string, unknown>;
    expect([...GameSession.fromSave(parseSave(JSON.stringify(s))).rooms]).toEqual(['ops', 'mf_room07']);
    expect(parseSave(JSON.stringify({ ...s, rooms: undefined })).rooms).toEqual([]);
    expect(parseSave(JSON.stringify({ ...s, rooms: ['ops', 3, '<b>', 'A B'] })).rooms).toEqual(['ops']);
  });
});

describe('offline play', () => {
  const files = modelFiles();
  it('lists every file the places load, and not the reports of the bake', () => {
    expect(Object.keys(files).some((f) => f.includes('report'))).toBe(false);
    for (const low of [true, false]) {
      for (const id of Object.keys(LOCATIONS)) {
        const m = meta(id);
        const maps = [...Object.values(m.lightmaps), ...Object.values(m.lightmapVariants).flatMap((v) => Object.values(v as object))] as { high: string; low: string }[];
        const wanted = [`${id}.glb`, `${id}-meta.json`, 'manifest.json', ...maps.map((f) => (low ? f.low : f.high))].map((f) => `./models/${id}/${f}`);
        expect(filesFor(low, `${id}/`, files).map((f) => f.url.split('?')[0]).sort()).toEqual([...new Set(wanted)].sort());
      }
    }
    expect(filesFor(true, '', files).reduce((a, f) => a + f.bytes, 0)).toBeLessThan(25e6);
  });
  it('an address says which version of a file it is, and only where offline play works', () => {
    const models = { 'models/a/a.glb': ['123', 5] as [string, number] };
    expect(fileUrl('./models/a/a.glb', true, models)).toBe('./models/a/a.glb?v=123');
    expect(fileUrl('./models/a/a.glb', false, models)).toBe('./models/a/a.glb');
    expect(fileUrl('./models/a/other.json', true, models)).toBe('./models/a/other.json');
  });
});

describe('the security policy', () => {
  const html = readFileSync('index.html', 'utf8');
  it('allows the page’s own lines by their hash, and nothing unsafe', () => {
    const p = policy(html);
    const script = /<script>([\s\S]*?)<\/script>/.exec(html)![1]!;
    expect(p).toContain(createHash('sha256').update(script).digest('base64'));
    expect(p).not.toMatch(/unsafe|https?:|\*/);
    expect(p).toContain("default-src 'none'");
    expect(p.match(/sha256-/g)).toHaveLength(2); // one script, one style: the description for search engines isn't run
  });
  it('the page has no style attributes or event attributes, which the policy would block', () => {
    for (const f of ['index.html', 'public/about/index.html']) expect(readFileSync(f, 'utf8')).not.toMatch(/\sstyle="|\son\w+="/);
  });
});
