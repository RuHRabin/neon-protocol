/**
 * <location>-meta.json: the gameplay data that goes with a location's .glb (colliders, stair ramps,
 * interactables, zones, doors, spawn, benchmark route, lightmap files; the Data Center adds its
 * running racks). Written by tools/blender/*.py in three.js coordinates. Validated here, because
 * a file from the network is never trusted to have the right shape.
 *
 * Shared by every location (it was the Hideout's own file before).
 */
import type { Obb, Ramp } from '../../game/collision';
import type { DoorMode } from '../../game/doors';

export type Vec3 = [number, number, number];

export interface ZoneMeta {
  id: string;
  label: string;
  min: [number, number];
  max: [number, number];
  height: number;
}

export interface InteractableMeta {
  id: string;
  /** "action": runs a world action on E (a breaker, the hatch); never in the bake. */
  kind: 'terminal' | 'door' | 'locked' | 'info' | 'read' | 'action';
  pos: Vec3;
  radius: number;
  zone: string;
}

export interface DoorMeta {
  id: string;
  /** glTF node name of the door leaf. */
  mesh: string;
  /** Offset of the fully open leaf. */
  slide: Vec3;
  mode: DoorMode;
}

/** A server rack: bottom centre of its front, facing +x or -x (Data Center). */
export interface RackMeta {
  pos: Vec3;
  facing: 1 | -1;
  state: 'live' | 'battery' | 'dead';
}

export interface LocationMeta {
  spawn: { pos: Vec3; yaw: number };
  zones: ZoneMeta[];
  colliders: Obb[];
  ramps: Ramp[];
  interactables: InteractableMeta[];
  doors: DoorMeta[];
  lightmaps: Record<string, { high: string; low: string }>;
  /** Alternative bakes of a mesh's lighting, by mesh then variant name (e.g. Static_gen → powered). */
  lightmapVariants: Record<string, Record<string, { high: string; low: string }>>;
  bench: { positions: Vec3[]; targets: Vec3[] };
  /** Every rack with servers in it (Data Center only; empty elsewhere). */
  racks: RackMeta[];
}

const SAFE_FILE = /^[\w.-]+$/;
const KINDS = new Set(['terminal', 'door', 'locked', 'info', 'read']);

/** The file being read, for error messages. */
let current = 'location meta';

function fail(what: string): never {
  throw new Error(`${current}: bad ${what}`);
}
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length < 80;
function vec(v: unknown, n: 2, what: string): [number, number];
function vec(v: unknown, n: 3, what: string): Vec3;
function vec(v: unknown, n: number, what: string): number[] {
  if (!Array.isArray(v) || v.length !== n || !v.every(isNum)) fail(what);
  return v as number[];
}
function list(v: unknown, what: string): Record<string, unknown>[] {
  if (!Array.isArray(v)) fail(what);
  return v.map((x) => (x && typeof x === 'object' ? (x as Record<string, unknown>) : fail(what)));
}

export function parseLocationMeta(raw: unknown, file = 'location meta'): LocationMeta {
  current = file;
  if (!raw || typeof raw !== 'object') fail('file');
  const o = raw as Record<string, unknown>;
  const spawn = (o.spawn ?? fail('spawn')) as Record<string, unknown>;
  const lightmaps: LocationMeta['lightmaps'] = {};
  for (const [k, v] of Object.entries((o.lightmaps ?? fail('lightmaps')) as Record<string, unknown>)) {
    const e = (v ?? {}) as Record<string, unknown>;
    if (!isStr(k) || !isStr(e.high) || !isStr(e.low) || !SAFE_FILE.test(e.high) || !SAFE_FILE.test(e.low)) fail(`lightmap ${k}`);
    lightmaps[k] = { high: e.high, low: e.low };
  }
  const lightmapVariants: LocationMeta['lightmapVariants'] = {};
  for (const [mesh, vs] of Object.entries((o.lightmapVariants ?? {}) as Record<string, unknown>)) {
    if (!isStr(mesh) || !lightmaps[mesh] || !vs || typeof vs !== 'object') fail(`lightmap variant ${mesh}`);
    lightmapVariants[mesh] = {};
    for (const [name, v] of Object.entries(vs as Record<string, unknown>)) {
      const e = (v ?? {}) as Record<string, unknown>;
      if (!isStr(name) || !isStr(e.high) || !isStr(e.low) || !SAFE_FILE.test(e.high) || !SAFE_FILE.test(e.low)) fail(`lightmap variant ${mesh}/${name}`);
      lightmapVariants[mesh][name] = { high: e.high, low: e.low };
    }
  }
  const bench = (o.bench ?? fail('bench')) as Record<string, unknown>;
  const meta: LocationMeta = {
    spawn: { pos: vec(spawn.pos, 3, 'spawn'), yaw: isNum(spawn.yaw) ? spawn.yaw : 0 },
    zones: list(o.zones, 'zones').map((z) => ({
      id: isStr(z.id) ? z.id : fail('zone id'),
      label: isStr(z.label) ? z.label : fail('zone label'),
      min: vec(z.min, 2, 'zone'),
      max: vec(z.max, 2, 'zone'),
      height: isNum(z.height) ? z.height : fail('zone height'),
    })),
    colliders: list(o.colliders, 'colliders').map((c) => ({
      c: vec(c.c, 2, 'collider'),
      h: vec(c.h, 2, 'collider'),
      a: isNum(c.a) ? c.a : 0,
      ...(isStr(c.door) ? { door: c.door } : {}),
    })),
    ramps: list(o.ramps ?? [], 'ramps').map((r) => ({
      min: vec(r.min, 2, 'ramp'),
      max: vec(r.max, 2, 'ramp'),
      axis: r.axis === 'x' ? 'x' : 'z',
      from: isNum(r.from) ? r.from : fail('ramp'),
      to: isNum(r.to) ? r.to : fail('ramp'),
      h0: isNum(r.h0) ? r.h0 : fail('ramp'),
      h1: isNum(r.h1) ? r.h1 : fail('ramp'),
    })),
    interactables: list(o.interactables, 'interactables').map((i) => ({
      id: isStr(i.id) ? i.id : fail('interactable id'),
      kind: typeof i.kind === 'string' && KINDS.has(i.kind) ? (i.kind as InteractableMeta['kind']) : fail(`interactable kind ${String(i.kind)}`),
      pos: vec(i.pos, 3, 'interactable'),
      radius: isNum(i.radius) ? i.radius : fail('interactable radius'),
      zone: isStr(i.zone) ? i.zone : fail('interactable zone'),
    })),
    doors: list(o.doors ?? [], 'doors').map((d) => ({
      id: isStr(d.id) ? d.id : fail('door id'),
      mesh: isStr(d.mesh) ? d.mesh : fail('door mesh'),
      slide: vec(d.slide, 3, 'door slide'),
      mode: d.mode === 'hold' ? 'hold' : 'press',
    })),
    lightmaps,
    lightmapVariants,
    bench: { positions: list(bench.positions, 'bench').map((p) => vec(p, 3, 'bench')), targets: list(bench.targets, 'bench').map((p) => vec(p, 3, 'bench')) },
    racks: list(o.racks ?? [], 'racks').map((r) => ({
      pos: vec(r.pos, 3, 'rack'),
      facing: r.facing === 1 ? 1 : r.facing === -1 ? -1 : fail('rack facing'),
      state: r.state === 'live' || r.state === 'battery' || r.state === 'dead' ? r.state : fail('rack state'),
    })),
  };
  if (meta.bench.positions.length < 2 || meta.bench.positions.length !== meta.bench.targets.length) fail('bench route');
  return meta;
}

/** Which zone contains the point (x, z), or null (in a doorway between zones). */
export function zoneAt(zones: readonly ZoneMeta[], x: number, z: number): ZoneMeta | null {
  for (const zn of zones) if (x >= zn.min[0] && x <= zn.max[0] && z >= zn.min[1] && z <= zn.max[1]) return zn;
  return null;
}

/** Only plain file names from the manifest are used (no paths, no other hosts). */
export function pickFiles(m: unknown): Partial<{ scene: string; meta: string }> {
  const ok = (v: unknown): v is string => typeof v === 'string' && SAFE_FILE.test(v);
  const o = (m ?? {}) as Record<string, unknown>;
  return { ...(ok(o.scene) ? { scene: o.scene } : {}), ...(ok(o.meta) ? { meta: o.meta } : {}) };
}
