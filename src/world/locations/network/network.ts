/**
 * The Network District, modelled and baked by tools/blender/network.py: the lift, Cable Street, the
 * telephone exchange, a radio repair shop, junction 8, and somebody's room behind bars.
 *
 * Budget, as elsewhere: all light is baked, everything that glows in a room is one draw call (its colours
 * are in the vertices), and rooms that can't be seen are not drawn. Rain, splashes and the signs'
 * reflections on the wet road are one draw call each and move in the vertex shader (weather.ts). Three
 * neon signs have bad tubes. With reduced motion the rain is still there in the wet road and the haze, but nothing falls
 * and nothing flickers.
 *
 * World reactions (react()): the exchange's sign is mended, the shelf of radios wakes up, the shut lines of the
 * junction open, and at the end the street lamps come on: street and junction change to their second bake, and the
 * billboard stops speaking for NEXUS.
 *
 * Low has everything the others have, with fewer raindrops.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { QualityPreset } from '../../../engine/quality';
import { loadBakedLocation } from '../../kit/baked-location';
import { applyDrawOrder, type Ordered } from '../../kit/draw-order';
import { HaloBatch, type HaloSpot } from '../../kit/halo-batch';
import { emissiveMaterial, LIGHTMAP_INTENSITY, staticMaterial } from '../../kit/materials';
import { haloTexture } from '../../kit/procedural-textures';
import { LiveScreen, type ScreenKind } from '../../kit/screens';
import type { LocationWorld } from '../location';
import { crossed } from '../hideout/reactions';
import { zoneAt, type LocationMeta } from '../meta';
import { FAULTY, inRect, lampReaches, neonLevel, OUTDOORS } from './lights';
import { LAMP_EVENTS, lampState, LATE_LAMPS, type LampState } from './reactions';
import { networkSign } from './signs';
import { ND_ZONES, visibleZones } from './visibility';
import { Weather, WetStreaks, type WetLamp } from './weather';

const SCREEN_KINDS: ScreenKind[] = ['login', 'code'];
/** Lamp colours by name, as in network.py. */
const LAMP: Readonly<Record<string, string>> = {
  warm: '#ffc070', amber: '#ffb020', orange: '#ff7a2a', green: '#46ffa0', blue: '#4f8dff', cyan: '#22e3ff', cold: '#dfe9ff', magenta: '#ff2e88', red: '#ff3a2a',
};
/** Glowing parts that change with the story: their name in the scene → the flag, and the colour before (null: dark) and after. */
const LATE: readonly (readonly [prefix: string, flag: string, before: string | null, after: string])[] = [
  ['emit_warm_late_lamp_', 'street-lit', null, 'emit_warm'],
  ['emit_amber_late_dial_', 'radios-wake', null, 'emit_amber'],
  ['emit_amber_port_', 'junction-open', 'emit_amber', 'emit_cyan'],
];
/** Street and junction: the zones with a second bake. */
const OPEN_AIR = ['Static_nd_street', 'Static_nd_junction'];
/** The billboard's light afterwards. */
const AD_AFTER = '#bfe6ff';
/** Raindrops for each preset's particle budget: 160 on Low, 440 on Medium, 900 on High. */
const dropsFor = (maxParticles: number) => Math.min(900, Math.round(maxParticles * 0.73) + 14);
interface Lamp {
  at: THREE.Vector3;
  zone: string;
  color: THREE.Color;
  /** What sets its strength: a faulty sign, or something the story switches. */
  sign: string | null;
}

export class NetworkDistrict implements LocationWorld {
  readonly scene = new THREE.Scene();
  meta!: LocationMeta;
  readonly styleFrame = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), fov: 60 };
  readonly markers = new Map<string, THREE.Vector3>();
  readonly stats = { screens: 0, animatedScreens: 0, sprites: 0, dust: 0 };
  /** Rooms being drawn now. */
  drawn: ReadonlySet<string> = new Set(ND_ZONES);
  private disposables: { dispose(): void }[] = [];
  private textures: THREE.Texture[] = [];
  private doors = new Map<string, (amount: number) => void>();
  private open = new Map<string, number>();
  private screens: { screen: LiveScreen; zone: string }[] = [];
  private groups = new Map<string, THREE.Object3D[]>();
  private solid: Ordered[] = [];
  private here: string | null = null;
  private lamps: Lamp[] = [];
  private wetLamps: Lamp[] = [];
  private halos: { batch: HaloBatch; lamps: Lamp[] }[] = [];
  private faulty: { id: string; mats: { mat: THREE.MeshBasicMaterial; level: number }[]; at: THREE.Vector3 }[] = [];
  private weather: Weather | null = null;
  private streaks: WetStreaks | null = null;
  private steam: { points: THREE.Points; base: Float32Array } | null = null;
  private flags = new Set<string>();
  private late: { flag: string; color: THREE.Color; before: THREE.Color; after: THREE.Color }[] = [];
  /** The baked surfaces in the open air, and their light in both states. */
  private openAir: { mats: THREE.MeshLambertMaterial[]; maps: Map<string, THREE.Texture>; variant: string }[] = [];
  private ad: { mat: THREE.MeshBasicMaterial; level: number; ours: boolean } | null = null;
  private lampRun: { mode: 'off' | 'run' | 'done'; t0: number; prev: number } = { mode: 'off', t0: 0, prev: 0 };
  private lampNow: LampState = lampState(-1);
  /** Steps of the last reaction (sounds, notes). */
  onEvent: ((name: string) => void) | null = null;

  constructor(private readonly preset: QualityPreset, private readonly reducedMotion = false) {}

  async load(baseUrl: string, onProgress?: (fraction: number) => void): Promise<void> {
    const { meta, gltf, lightmaps, variants } = await loadBakedLocation(baseUrl, { scene: 'network.glb', meta: 'network-meta.json' }, this.preset, onProgress);
    this.meta = meta;
    for (const vs of variants.values()) for (const t of vs.values()) this.textures.push(this.track(t));
    const second = new Map(OPEN_AIR.map((mesh) => [mesh, { mats: [] as THREE.MeshLambertMaterial[], maps: variants.get(mesh)!, variant: 'base' }]));
    this.openAir = [...second.values()];
    this.scene.background = new THREE.Color('#0b111c');
    this.scene.fog = new THREE.FogExp2('#0d1523', 0.03);

    const root = gltf.scene;
    root.updateMatrixWorld(true);
    const surfaces = new Map<string, THREE.Material>();
    const lit = new Map<string, THREE.BufferGeometry[]>();
    const panes = new Map<string, THREE.BufferGeometry[]>();
    const waiting = new Map<string, THREE.BufferGeometry[]>();
    const gone: THREE.Mesh[] = [];
    let animatedLeft = this.preset.maxAnimatedScreens;
    const owner = (o: THREE.Object3D): string | null => {
      for (let p: THREE.Object3D | null = o; p; p = p.parent) if (lightmaps.has(p.name)) return p.name;
      return null;
    };
    const dark = new THREE.Color('#080a0e');
    const pane = new THREE.Color('#0d1520');

    root.traverse((obj) => {
      if (obj.name.startsWith('fx_') || obj.name === 'spawn') this.markers.set(obj.name, obj.getWorldPosition(new THREE.Vector3()));
      if (!(obj instanceof THREE.Mesh)) return;
      const src = (obj.material as THREE.Material).name || '';
      const name = obj.name;
      const baked = owner(obj);
      if (baked) {
        const key = `${baked}|${src}`;
        let mat = surfaces.get(key);
        if (!mat) {
          mat = this.track(staticMaterial(src, lightmaps.get(baked)!, this.preset));
          surfaces.set(key, mat);
          second.get(baked)?.mats.push(mat as THREE.MeshLambertMaterial);
          const map = (mat as THREE.MeshLambertMaterial).map;
          if (map) this.textures.push(map);
        }
        obj.material = mat;
        this.track(obj.geometry);
        const zone = baked.startsWith('Static_') ? baked.slice(7) : undefined; // doors are always drawn
        if (zone) {
          this.inZone(zone, obj);
          this.solid.push({ mesh: obj, zone, surface: src });
        }
        return;
      }
      const at = new THREE.Box3().setFromObject(obj).getCenter(new THREE.Vector3());
      const zone = zoneAt(this.meta.zones, at.x, at.z)?.id ?? 'nd_junction';
      const late = LATE.find(([p]) => name.startsWith(p));
      if (/^(unlit_|emit_|glass_|screen_dead_win_)/.test(name)) {
        const g = obj.geometry.clone().applyMatrix4(obj.matrixWorld);
        for (const a of Object.keys(g.attributes)) if (a !== 'position') g.deleteAttribute(a);
        const glass = name.startsWith('glass_');
        if (!glass && !late) {
          const c = name.startsWith('unlit_') ? dark : name.startsWith('screen_') ? pane : emissiveMaterial(src).color;
          const n = g.getAttribute('position').count;
          const col = new Float32Array(n * 3);
          for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
          g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        }
        const into = glass ? panes : late ? waiting : lit;
        const where = late ? `${late[0]}|${zone}` : zone;
        (into.get(where) ?? into.set(where, []).get(where)!).push(g);
        gone.push(obj);
      } else if (name.startsWith('sign_')) {
        this.addSign(obj, name.slice(5), at);
        this.inZone(zone, obj);
      } else if (src.startsWith('screen_')) {
        if (this.addScreen(obj, src, zone, animatedLeft > 0)) animatedLeft--;
        this.inZone(zone, obj);
      } else {
        obj.material = this.track(new THREE.MeshLambertMaterial({ color: '#555b66' })); // should not happen: visible, not lost
      }
    });
    for (const o of gone) {
      o.geometry.dispose();
      o.removeFromParent();
    }
    const glow = this.track(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    const glass = this.track(new THREE.MeshBasicMaterial({ color: '#6d7f96', transparent: true, opacity: 0.035, depthWrite: false, side: THREE.DoubleSide }));
    for (const [list, mat, kind] of [[lit, glow, 'glow'], [panes, glass, 'glass']] as const) {
      for (const [zone, geos] of list) {
        const g = mergeGeometries(geos.map((x) => (x.index ? x.toNonIndexed() : x)));
        geos.forEach((x) => x.dispose());
        if (!g) continue;
        const mesh = new THREE.Mesh(this.track(g), mat);
        mesh.name = `merged_${kind}|${zone}`;
        if (kind === 'glass') mesh.renderOrder = 5;
        this.scene.add(mesh);
        this.inZone(zone, mesh);
      }
    }
    for (const [key, geos] of waiting) {
      const [prefix, zone] = key.split('|') as [string, string];
      const [, flag, before, after] = LATE.find(([p]) => p === prefix)!;
      const g = mergeGeometries(geos.map((x) => (x.index ? x.toNonIndexed() : x)));
      geos.forEach((x) => x.dispose());
      if (!g) continue;
      const mat = this.track(new THREE.MeshBasicMaterial({ color: before ? emissiveMaterial(before).color : dark, side: THREE.DoubleSide }));
      this.late.push({ flag, color: mat.color, before: mat.color.clone(), after: emissiveMaterial(after).color.clone() });
      const mesh = new THREE.Mesh(this.track(g), mat);
      mesh.name = `merged_${key}`;
      this.scene.add(mesh);
      this.inZone(zone, mesh);
    }
    this.scene.add(root);

    for (const d of meta.doors) {
      const obj = root.getObjectByName(d.mesh);
      if (!obj) throw new Error(`network.glb has no door ${d.mesh}`);
      const home = obj.position.clone();
      const slide = new THREE.Vector3(...d.slide);
      // the bird is chalk on Door 8: it goes where the door goes
      const drawing = d.id === 'door_nd_den' ? root.getObjectByName('sign_mark') : undefined;
      const at = drawing?.position.clone();
      this.doors.set(d.id, (a) => {
        obj.position.copy(home).addScaledVector(slide, a);
        if (drawing && at) drawing.position.copy(at).addScaledVector(slide, a);
      });
    }
    const cam = gltf.cameras.find((c) => c.name === 'Cam_StyleFrame') as THREE.PerspectiveCamera | undefined;
    if (cam) {
      cam.updateMatrixWorld(true);
      cam.getWorldPosition(this.styleFrame.position);
      cam.getWorldQuaternion(this.styleFrame.quaternion);
      this.styleFrame.fov = cam.fov;
    }
    this.addLamps();
    this.addSteam();
  }

  warm(renderer: THREE.WebGLRenderer): void {
    for (const t of new Set(this.textures)) renderer.initTexture(t);
  }

  setDoor(id: string, amount: number): void {
    this.open.set(id, amount);
    this.doors.get(id)?.(amount);
  }

  /**
   * Shows a world flag's effect. `animate`: it happens now, in front of the player; else it is simply
   * how the place is (a save loading). Unknown flags belong to other locations.
   */
  react(flag: string, animate: boolean): void {
    if (this.flags.has(flag)) return;
    this.flags.add(flag);
    if (flag === 'street-lit') this.lampRun = animate ? { mode: 'run', t0: -1, prev: -1 } : { mode: 'done', t0: 0, prev: 0 };
    else for (const l of this.late) if (l.flag === flag) l.color.copy(l.after);
    if (flag === 'good-morning') this.openLane();
  }

  /** What is showing (tests). */
  get reactions(): { sign: boolean; radios: boolean; junction: boolean; lamps: string; bake: string } {
    const has = (f: string) => this.flags.has(f);
    return { sign: has('street-answers'), radios: has('radios-wake'), junction: has('junction-open'), lamps: this.lampRun.mode, bake: this.openAir[0]?.variant ?? '' };
  }

  /** The street lamps' timeline: which bakes are in use and their light, the lamps, and the billboard. */
  private applyLamps(e: number): void {
    const s = (this.lampNow = lampState(e));
    for (const b of this.openAir) {
      const want = s.lit && b.maps.has('lit') ? 'lit' : 'base';
      for (const m of b.mats) {
        if (want !== b.variant) m.lightMap = b.maps.get(want)!;
        m.lightMapIntensity = LIGHTMAP_INTENSITY * s.outdoors;
      }
      b.variant = want;
    }
    const heads = s.lamps.reduce((a, b) => a + b, 0) / s.lamps.length;
    for (const l of this.late) if (l.flag === 'street-lit') l.color.lerpColors(l.before, l.after, heads);
    if (!this.ad) return;
    if (s.lit && !this.ad.ours) {
      const sign = networkSign('ad_after');
      this.textures.push(this.track(sign.texture));
      this.ad.mat.map = sign.texture;
      this.ad.level = sign.level;
      this.ad.ours = true;
    }
    this.ad.mat.color.setScalar(this.ad.level * (this.ad.ours ? s.adOurs : s.ad));
  }

  /** How bright each faulty sign is now (the sound follows it). The exchange's gets mended. */
  signLevel(id: string, t: number): number {
    if (id === 'exchange' && this.flags.has('street-answers')) return 1;
    return this.reducedMotion ? 1 : neonLevel(t, id.length * 3 + id.charCodeAt(0), FAULTY[id] ?? 0);
  }

  update(t: number, eye?: { x: number; z: number }): void {
    if (eye) {
      const here = zoneAt(this.meta.zones, eye.x, eye.z)?.id ?? null;
      if (here !== this.here) applyDrawOrder(this.solid, (this.here = here));
      this.show(visibleZones(here, (id) => (this.open.get(id) ?? 0) > 0.001));
    }
    for (const s of this.screens) if (this.drawn.has(s.zone)) s.screen.update(t);
    if (this.lampRun.mode === 'run') {
      // the clock starts with the first frame the player sees: world time stands still behind a terminal
      if (this.lampRun.t0 < 0) this.lampRun.t0 = t;
      const e = t - this.lampRun.t0;
      for (const n of crossed(LAMP_EVENTS, this.lampRun.prev, e)) this.onEvent?.(n);
      this.lampRun.prev = e;
      if (e >= LAMP_EVENTS.at(-1)![1]) this.lampRun.mode = 'done';
      this.applyLamps(this.lampRun.mode === 'done' ? Infinity : e);
    } else if (this.lampRun.mode === 'done' && !this.lampNow.lit) this.applyLamps(Infinity);
    const level = new Map<string, number>([['ad', this.lampNow.ad], ['ad_after', this.lampNow.adOurs], ...LATE_LAMPS.map((n, i) => [`late_${n}`, this.lampNow.lamps[i]!] as const)]);
    for (const f of this.faulty) {
      const l = this.signLevel(f.id, t);
      level.set(f.id, l);
      for (const m of f.mats) m.mat.color.setScalar(m.level * l);
    }
    for (const h of this.halos) h.lamps.forEach((l, i) => l.sign && h.batch.set(i, level.get(l.sign) ?? 1));
    const outside = this.drawn.has('nd_street') || this.drawn.has('nd_junction');
    if (this.weather) {
      this.weather.group.visible = outside && !this.reducedMotion;
      if (eye && outside) this.weather.update(t, eye);
    }
    if (this.streaks) {
      this.streaks.mesh.visible = outside;
      if (!this.reducedMotion) this.streaks.update(t);
      if (eye && outside) this.wetLamps.forEach((l, i) => this.streaks!.set(i, lampReaches(eye, l.at) ? (l.sign ? (level.get(l.sign) ?? 1) : 1) : 0));
    }
    if (this.steam && !this.reducedMotion && this.drawn.has('nd_street')) {
      const p = this.steam.points.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = p.array as Float32Array;
      const b = this.steam.base;
      for (let i = 0; i < arr.length; i += 3) {
        const up = (b[i + 1]! + t * 0.28) % 1.1;
        arr[i] = b[i]! + Math.sin(t * 0.7 + i) * 0.1 * up;
        arr[i + 1] = 1.3 + up;
        arr[i + 2] = b[i + 2]! + Math.cos(t * 0.5 + i) * 0.1 * up;
      }
      p.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
    this.textures = [];
    this.scene.clear();
  }

  // ---------------------------------------------------------------- pieces

  /** The shutter in the east lane is up, and behind it the way climbs to the towers: one picture in front of the shut one. */
  private openLane(): void {
    const s = networkSign('lane');
    s.texture.flipY = true; // a plane made here, not one from the glTF
    this.textures.push(this.track(s.texture));
    const mesh = new THREE.Mesh(this.track(new THREE.PlaneGeometry(2.6, 2.9)), this.track(new THREE.MeshBasicMaterial({ map: s.texture, color: new THREE.Color(s.level, s.level, s.level) })));
    mesh.name = 'lane';
    mesh.position.set(6.962, 1.45, -32.1);
    mesh.rotation.y = -Math.PI / 2;
    mesh.visible = this.drawn.has('nd_junction');
    this.scene.add(mesh);
    this.inZone('nd_junction', mesh);
  }

  private show(zones: ReadonlySet<string>): void {
    if (zones.size === this.drawn.size && [...zones].every((z) => this.drawn.has(z))) return;
    this.drawn = zones;
    for (const [zone, objects] of this.groups) for (const o of objects) o.visible = zones.has(zone);
  }

  private inZone(zone: string, o: THREE.Object3D): void {
    (this.groups.get(zone) ?? this.groups.set(zone, []).get(zone)!).push(o);
  }

  private addSign(obj: THREE.Mesh, name: string, at: THREE.Vector3): void {
    const s = networkSign(name);
    this.textures.push(this.track(s.texture));
    const mat = this.track(new THREE.MeshBasicMaterial({ map: s.texture, color: new THREE.Color(s.level, s.level, s.level), transparent: s.transparent, fog: name !== 'skyline' }));
    obj.material = mat;
    this.track(obj.geometry);
    if (name === 'skyline') obj.renderOrder = -1; // behind everything, after the solid rooms
    if (name === 'ad') this.ad = { mat, level: s.level, ours: false };
    const id = name.replace(/_b$/, '');
    if (!FAULTY[id]) return;
    const f = this.faulty.find((x) => x.id === id);
    if (f) f.mats.push({ mat, level: s.level });
    else this.faulty.push({ id, mats: [{ mat, level: s.level }], at: at.clone() });
  }

  private addScreen(obj: THREE.Mesh, src: string, zone: string, canAnimate: boolean): boolean {
    const kind = SCREEN_KINDS.find((k) => src === `screen_${k}`) ?? 'dead';
    const animated = kind !== 'dead' && canAnimate && !this.reducedMotion;
    const size = new THREE.Box3().setFromObject(obj).getSize(new THREE.Vector3());
    const aspect = Math.max(0.5, Math.min(4, Math.max(size.x, size.z) / Math.max(0.05, size.y)));
    const screen = new LiveScreen(kind, 256, aspect, this.screens.length, animated);
    this.screens.push({ screen, zone });
    this.textures.push(this.track(screen.texture));
    obj.material = this.track(new THREE.MeshBasicMaterial({ map: screen.texture, color: new THREE.Color(1.3, 1.3, 1.3) }));
    this.track(obj.geometry);
    this.stats.screens++;
    if (animated) this.stats.animatedScreens++;
    return animated;
  }

  /** Halos round the lamps (one batch a room), their streaks on the wet road, and the rain. */
  private addLamps(): void {
    const halo = this.track(haloTexture(64));
    const glow = this.preset.bloom ? 0.5 : 0.9;
    for (const [name, at] of this.markers) {
      const m = /^fx_(?:glow_([a-z]+)|strip)_/.exec(name);
      if (!m) continue;
      const sign = m[1] === 'magenta' ? 'ad' : (this.faulty.find((f) => f.at.distanceTo(at) < 0.5)?.id ?? null);
      this.lamps.push({ at, zone: zoneAt(this.meta.zones, at.x, at.z)?.id ?? 'nd_street', color: new THREE.Color(LAMP[m[1] ?? 'cold'] ?? LAMP.cold), sign });
      if (sign === 'ad') this.lamps.push({ at, zone: 'nd_junction', color: new THREE.Color(AD_AFTER), sign: 'ad_after' });
    }
    for (const n of LATE_LAMPS) {
      const at = this.markers.get(`fx_late_${n}`);
      if (at) this.lamps.push({ at, zone: zoneAt(this.meta.zones, at.x, at.z)?.id ?? 'nd_street', color: new THREE.Color(LAMP.warm), sign: `late_${n}` });
    }
    for (const zone of ND_ZONES) {
      const lamps = this.lamps.filter((l) => l.zone === zone);
      if (!lamps.length) continue;
      const spots: HaloSpot[] = lamps.map((l) => {
        const big = l.at.y > 2.4 && OUTDOORS.some((r) => inRect(l.at.x, l.at.z, r));
        const ad = l.sign === 'ad' || l.sign === 'ad_after';
        return { at: l.at, size: ad ? [9, 6] : big ? [3.2, 2.4] : [1.3, 1.1], opacity: glow * (ad ? 0.3 : big ? 0.42 : 0.4), tint: l.color };
      });
      const batch = this.track(new HaloBatch(halo, '#ffffff', spots));
      this.scene.add(batch.mesh);
      this.inZone(zone, batch.mesh);
      this.halos.push({ batch, lamps });
      this.stats.sprites += spots.length;
    }
    this.wetLamps = this.lamps.filter((l) => OUTDOORS.some((r) => inRect(l.at.x, l.at.z, r)));
    const wet: WetLamp[] = this.wetLamps.map((l) => ({ at: l.at, color: l.color, strength: l.at.y > 2.4 ? 0.62 : 0.4 }));
    this.streaks = this.track(new WetStreaks(halo, wet));
    this.scene.add(this.streaks.mesh);
    const drops = dropsFor(this.preset.maxParticles);
    this.weather = this.track(new Weather(drops, halo));
    this.scene.add(this.weather.group);
    this.stats.dust += drops;
  }

  /** Steam over the noodle pot. */
  private addSteam(): void {
    const c = this.markers.get('fx_steam');
    if (!c) return;
    const n = 14;
    const base = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) base.set([c.x + Math.sin(i * 2.4) * 0.12, (i * 1.1) / n, c.z + Math.cos(i * 2.4) * 0.12], i * 3);
    const at = base.slice();
    for (let i = 1; i < at.length; i += 3) at[i] = 1.3 + at[i]!;
    const geo = this.track(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(at, 3));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(c.x, 1.8, c.z), 1.2);
    const mat = this.track(new THREE.PointsMaterial({ map: this.track(haloTexture(32)), size: 0.55, color: '#ffd9ae', transparent: true, opacity: 0.075, blending: THREE.AdditiveBlending, depthWrite: false }));
    const points = new THREE.Points(geo, mat);
    this.scene.add(points);
    this.inZone('nd_street', points);
    this.steam = { points, base };
    this.stats.dust += n;
  }

  private track<T extends { dispose(): void }>(obj: T): T {
    this.disposables.push(obj);
    return obj;
  }
}
