/**
 * The NEXUS Security Facility, modelled and baked by tools/blender/security.py: staff gate,
 * checkpoint, watch room, records room, holding cells, and the key room past its door.
 *
 * Budget, as elsewhere: room light is baked, glowing parts of one kind and room are one draw call,
 * and rooms behind shut doors are not drawn. The alarm lamps swell slowly and the red wash breathes
 * with them; three cameras turn after the player; NEXUS's ring of keys glows. All of it stands still
 * with reduced motion.
 *
 * World reactions (react()): the gate believes the badge, the cameras look at the floor, the camera
 * wall plays a recording, the cell locks let go, and in the end the alarm stops: the whole building changes
 * to its second, calm bake.
 *
 * Low has everything the others have except the finest dust.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { QualityPreset } from '../../../engine/quality';
import { loadBakedLocation } from '../../kit/baked-location';
import { applyDrawOrder, type Ordered } from '../../kit/draw-order';
import { HaloBatch, type HaloSpot } from '../../kit/halo-batch';
import { emissiveMaterial, LIGHTMAP_INTENSITY, staticMaterial } from '../../kit/materials';
import { PALETTE } from '../../kit/palette';
import { haloTexture } from '../../kit/procedural-textures';
import { LiveScreen, type ScreenKind } from '../../kit/screens';
import type { LocationWorld } from '../location';
import { crossed } from '../hideout/reactions';
import { zoneAt, type LocationMeta } from '../meta';
import { alarmPulse, cameraTurn, keyGlow, washLevel } from './lights';
import { RING_EVENTS, ringState, type RingState } from './reactions';
import { securitySign } from './signs';
import { SF_ZONES, visibleZones } from './visibility';

const SCREEN_KINDS: ScreenKind[] = ['login', 'nexus', 'cctv'];
const SIGNS_AFTER: Readonly<Record<string, string>> = { sign_lift: 'lift_open', sign_facility: 'facility_free' };
/** Rooms whose light is mostly the alarm's. */
const RED_ROOMS = /^Static_sf_(gate|check|cells)/;
const RED = '#ff3a2a';
/** The coves after the act (security.py, CALM). */
const CALM = '#7fdcff';
/** Lamps that change on their own: their name in the scene → the flag that turns them blue. */
const LAMPS: readonly (readonly [prefix: string, flag: string])[] = [['emit_red_turn_', 'badge-valid'], ['emit_red_cell_', 'cells-open']];

/** How far a camera's head tips when it is told to look at the floor (radians). */
const CAMERA_DOWN = 0.95;

interface Watcher {
  head: THREE.Group;
  zone: string;
  eye: THREE.Mesh;
  rest: number;
  angle: number;
}

export class SecurityFacility implements LocationWorld {
  readonly scene = new THREE.Scene();
  meta!: LocationMeta;
  readonly styleFrame = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), fov: 60 };
  readonly markers = new Map<string, THREE.Vector3>();
  readonly stats = { screens: 0, animatedScreens: 0, sprites: 0, dust: 0 };
  /** Rooms being drawn now. */
  drawn: ReadonlySet<string> = new Set(SF_ZONES);
  private disposables: { dispose(): void }[] = [];
  private textures: THREE.Texture[] = [];
  private doors = new Map<string, (amount: number) => void>();
  private open = new Map<string, number>();
  private screens: { screen: LiveScreen; zone: string }[] = [];
  private groups = new Map<string, THREE.Object3D[]>();
  private solid: Ordered[] = [];
  private here: string | null = null;
  /** Colours that follow the alarm, the ring of keys and the flags; each sets its own every frame. */
  private glows: ((s: RingState, alarm: number, keys: number) => void)[] = [];
  /** Each room's baked surfaces and its light in both states. */
  private baked = new Map<string, { mats: THREE.MeshLambertMaterial[]; maps: Map<string, THREE.Texture>; variant: string; red: boolean }>();
  private flags = new Set<string>();
  private ring: { mode: 'off' | 'run' | 'done'; t0: number; prev: number } = { mode: 'off', t0: 0, prev: 0 };
  private ringNow: RingState = ringState(-1);
  /** Signs that say something else afterwards. */
  private changing: { mat: THREE.MeshBasicMaterial; to: string }[] = [];
  /** Middles of the shut cells' lamps, into the corridor. */
  private cellLamps: THREE.Vector3[] = [];
  /** Steps of the last reaction (sounds, notes). */
  onEvent: ((name: string) => void) | null = null;
  private cameras: Watcher[] = [];
  private dust: { points: THREE.Points; base: Float32Array; min: number; height: number; zone: string }[] = [];
  private last = 0;

  constructor(private readonly preset: QualityPreset, private readonly reducedMotion = false) {}

  async load(baseUrl: string, onProgress?: (fraction: number) => void): Promise<void> {
    const { meta, gltf, lightmaps, variants } = await loadBakedLocation(baseUrl, { scene: 'security.glb', meta: 'security-meta.json' }, this.preset, onProgress);
    this.meta = meta;
    for (const vs of variants.values()) for (const t of vs.values()) this.textures.push(this.track(t));
    this.scene.background = new THREE.Color('#0a0709');
    this.scene.fog = new THREE.FogExp2('#170d10', 0.026);
    for (const [mesh, maps] of variants) this.baked.set(mesh, { mats: [], maps, variant: 'base', red: RED_ROOMS.test(mesh) });

    const root = gltf.scene;
    root.updateMatrixWorld(true);
    const surfaces = new Map<string, THREE.Material>();
    const merge = new Map<string, THREE.BufferGeometry[]>();
    const gone: THREE.Mesh[] = [];
    const glass = this.track(new THREE.MeshBasicMaterial({ color: '#c8d6ea', transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide }));
    const dark = this.track(new THREE.MeshBasicMaterial({ color: '#0b0d11' }));
    let animatedLeft = this.preset.maxAnimatedScreens;
    const owner = (o: THREE.Object3D): string | null => {
      for (let p: THREE.Object3D | null = o; p; p = p.parent) if (lightmaps.has(p.name)) return p.name;
      return null;
    };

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
          this.baked.get(baked)?.mats.push(mat as THREE.MeshLambertMaterial);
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
      const zone = zoneAt(this.meta.zones, at.x, at.z)?.id ?? 'sf_check';
      if (name.startsWith('unlit_') || name.startsWith('emit_') || name.startsWith('glass_')) {
        // one draw call per kind and room
        const g = obj.geometry.clone().applyMatrix4(obj.matrixWorld);
        for (const a of Object.keys(g.attributes)) if (a !== 'position') g.deleteAttribute(a);
        const kind = name.startsWith('unlit_') ? 'unlit' : name.startsWith('glass_') ? 'glass' : (LAMPS.find(([p]) => name.startsWith(p))?.[0] ?? src);
        if (kind === 'emit_red_cell_') this.cellLamps.push(at.clone().setX(at.x - Math.sign(at.x) * 0.03));
        const key = `${kind}|${name.startsWith('glass_key') ? 'sf_cells' : zone}`;
        (merge.get(key) ?? merge.set(key, []).get(key)!).push(g);
        gone.push(obj);
      } else if (name.startsWith('sign_')) {
        const s = securitySign(name.slice(5));
        this.textures.push(this.track(s.texture));
        const mat = this.track(new THREE.MeshBasicMaterial({ map: s.texture, color: new THREE.Color(s.level, s.level, s.level), transparent: s.transparent }));
        obj.material = mat;
        const to = SIGNS_AFTER[name];
        if (to) this.changing.push({ mat, to });
        this.track(obj.geometry);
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
    for (const [key, geos] of merge) {
      const g = mergeGeometries(geos.map((x) => (x.index ? x.toNonIndexed() : x)));
      geos.forEach((x) => x.dispose());
      if (!g) continue;
      const [kind, zone] = key.split('|') as [string, string];
      let mat: THREE.Material = kind === 'unlit' ? dark : glass;
      if (kind.startsWith('emit_')) {
        const lamp = LAMPS.find(([p]) => p === kind);
        const m = this.track(emissiveMaterial(lamp ? 'emit_red' : kind).clone());
        this.glows.push(this.glowOf(m.color, lamp ? 'emit_red' : kind, zone, lamp?.[1]));
        mat = m;
      }
      const mesh = new THREE.Mesh(this.track(g), mat);
      mesh.name = `merged_${key}`;
      if (kind === 'glass') mesh.renderOrder = 5;
      this.scene.add(mesh);
      this.inZone(zone, mesh);
    }
    this.scene.add(root);

    for (const d of meta.doors) {
      const obj = root.getObjectByName(d.mesh);
      if (!obj) throw new Error(`security.glb has no door ${d.mesh}`);
      const home = obj.position.clone();
      const slide = new THREE.Vector3(...d.slide);
      this.doors.set(d.id, (a) => obj.position.copy(home).addScaledVector(slide, a));
    }
    const cam = gltf.cameras.find((c) => c.name === 'Cam_StyleFrame') as THREE.PerspectiveCamera | undefined;
    if (cam) {
      cam.updateMatrixWorld(true);
      cam.getWorldPosition(this.styleFrame.position);
      cam.getWorldQuaternion(this.styleFrame.quaternion);
      this.styleFrame.fov = cam.fov;
    }
    this.addGlows();
    this.addCameras();
    this.addDust();
  }

  warm(renderer: THREE.WebGLRenderer): void {
    for (const t of new Set(this.textures)) renderer.initTexture(t);
  }

  /**
   * How a glowing colour follows the alarm, the ring and the flags. After the act nothing is red or
   * magenta: coves, gate and ring turn cyan, the emblem over the desk goes out.
   */
  private glowOf(color: THREE.Color, kind: string, zone: string, flag?: string): (s: RingState, alarm: number, keys: number) => void {
    const base = color.clone();
    const cyan = new THREE.Color(kind === 'emit_red' && !flag ? CALM : PALETTE.cyan).multiplyScalar(kind === 'emit_red' && !flag ? 1.1 : 1.8);
    if (kind === 'emit_red') {
      return (s, alarm) => {
        if (flag && this.flags.has(flag)) color.copy(cyan);
        else if (s.calm) color.copy(cyan).multiplyScalar(s.cove);
        else color.copy(base).multiplyScalar(alarm * s.alarm);
      };
    }
    if (kind === 'emit_magenta') {
      const ring = zone === 'sf_auth';
      return (s, _alarm, keys) => {
        const pulse = ring ? keys : 1;
        if (s.ours > 0 && zone !== 'sf_check') color.copy(cyan).multiplyScalar(s.ours * pulse);
        else color.copy(base).multiplyScalar(Math.max(0.004, s.warden * pulse));
      };
    }
    return () => {};
  }

  /**
   * Shows a world flag's effect. `animate`: it happens now, in front of the player; else it is simply
   * how the place is (a save loading). Unknown flags belong to other locations.
   */
  react(flag: string, animate: boolean): void {
    if (this.flags.has(flag)) return;
    this.flags.add(flag);
    if (flag === 'wall-replay')
      for (const { screen } of this.screens) {
        if (screen.kind !== 'cctv') continue;
        screen.replay = true;
        screen.refresh(this.last);
      }
    if (flag === 'cameras-down' && !animate) for (const c of this.cameras) c.head.rotation.x = CAMERA_DOWN;
    if (flag === 'ring-ours') this.ring = animate ? { mode: 'run', t0: -1, prev: -1 } : { mode: 'done', t0: 0, prev: 0 };
  }

  /** What is showing (tests). */
  get reactions(): { badge: boolean; cameras: 'follow' | 'down'; wall: boolean; cells: boolean; ring: string } {
    return { badge: this.flags.has('badge-valid'), cameras: this.flags.has('cameras-down') ? 'down' : 'follow', wall: this.flags.has('wall-replay'), cells: this.flags.has('cells-open'), ring: this.ring.mode };
  }

  /** The ring's timeline: which bakes are in use, their light, and what belongs to NEXUS. */
  private applyRing(e: number): void {
    const s = (this.ringNow = ringState(e));
    for (const b of this.baked.values()) {
      const want = s.calm && b.maps.has('calm') ? 'calm' : 'base';
      if (want === b.variant) continue;
      for (const m of b.mats) m.lightMap = b.maps.get(want)!;
      b.variant = want;
    }
    (this.scene.fog as THREE.FogExp2).color.set(s.calm ? '#0b1218' : '#170d10');
    if (s.ours <= 0) return;
    for (const { screen } of this.screens) {
      if (screen.kind !== 'nexus' || screen.ours) continue;
      screen.oursText = 'the ring: ours';
      screen.ours = true;
      screen.refresh(this.last);
    }
    for (const { mat, to } of this.changing.splice(0)) {
      const sign = securitySign(to);
      this.textures.push(this.track(sign.texture));
      mat.map = sign.texture;
    }
  }

  setDoor(id: string, amount: number): void {
    this.open.set(id, amount);
    this.doors.get(id)?.(amount);
  }

  update(t: number, eye?: { x: number; z: number }): void {
    const dt = Math.min(0.1, Math.max(0, t - this.last));
    this.last = t;
    if (eye) {
      const here = zoneAt(this.meta.zones, eye.x, eye.z)?.id ?? null;
      if (here !== this.here) applyDrawOrder(this.solid, (this.here = here));
      this.show(visibleZones(here, (id) => (this.open.get(id) ?? 0) > 0.001));
    }
    for (const s of this.screens) if (this.drawn.has(s.zone)) s.screen.update(t);
    const alarm = this.reducedMotion ? 0.8 : alarmPulse(t);
    const keys = this.reducedMotion ? 0.85 : keyGlow(t);
    if (this.ring.mode === 'run') {
      // the clock starts with the first frame the player sees: world time stands still behind a terminal
      if (this.ring.t0 < 0) this.ring.t0 = t;
      const e = t - this.ring.t0;
      for (const n of crossed(RING_EVENTS, this.ring.prev, e)) this.onEvent?.(n);
      this.ring.prev = e;
      if (e >= RING_EVENTS.at(-1)![1]) this.ring.mode = 'done';
      this.applyRing(this.ring.mode === 'done' ? Infinity : e);
    } else if (this.ring.mode === 'done' && !this.ringNow.calm) this.applyRing(Infinity);
    const ring = this.ringNow;
    for (const g of this.glows) g(ring, alarm, keys);
    const wash = this.reducedMotion || ring.calm ? 1 : washLevel(t);
    for (const b of this.baked.values()) for (const m of b.mats) m.lightMapIntensity = LIGHTMAP_INTENSITY * ring.rooms * (b.red ? wash : 1);
    const down = this.flags.has('cameras-down');
    for (const c of this.cameras) {
      const head = c.head;
      if (down && head.rotation.x < CAMERA_DOWN) head.rotation.x = this.reducedMotion ? CAMERA_DOWN : Math.min(CAMERA_DOWN, head.rotation.x + dt * 0.7);
      c.eye.visible = !down;
    }
    if (this.reducedMotion) return;
    for (const c of this.cameras) {
      if (down || !this.drawn.has(c.zone)) continue;
      // it follows whoever is in its room, and sweeps when nobody is
      const seen = eye && c.zone === this.here;
      const wanted = seen ? Math.atan2(eye.x - c.head.position.x, eye.z - c.head.position.z) : c.rest + 0.7 * Math.sin(t * 0.35);
      c.angle = cameraTurn(c.angle, wanted, dt);
      c.head.rotation.y = c.angle;
    }
    for (const d of this.dust) {
      if (!this.drawn.has(d.zone)) continue;
      const p = d.points.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = p.array as Float32Array;
      for (let i = 0; i < arr.length; i += 3) {
        arr[i] = d.base[i]! + Math.sin(t * 0.13 + i) * 0.12;
        arr[i + 1] = d.min + ((((d.base[i + 1]! - d.min - t * 0.02) % d.height) + d.height) % d.height);
        arr[i + 2] = d.base[i + 2]! + Math.cos(t * 0.11 + i) * 0.12;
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

  private show(zones: ReadonlySet<string>): void {
    if (zones.size === this.drawn.size && [...zones].every((z) => this.drawn.has(z))) return;
    this.drawn = zones;
    for (const [zone, objects] of this.groups) for (const o of objects) o.visible = zones.has(zone);
  }

  private inZone(zone: string, o: THREE.Object3D): void {
    (this.groups.get(zone) ?? this.groups.set(zone, []).get(zone)!).push(o);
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

  /** Halos: every strip of a room in one batch, every alarm lamp in another, and three single ones. */
  private addGlows(): void {
    const halo = this.track(haloTexture(64));
    const glow = this.preset.bloom ? 0.55 : 1;
    const reach = this.preset.bloom ? 1 : 1.3;
    const zoneOf = (p: THREE.Vector3) => zoneAt(this.meta.zones, p.x, p.z)?.id ?? 'sf_check';
    const batches: { prefix: string; color: string; size: [number, number]; opacity: number; alarm: boolean }[] = [
      { prefix: 'fx_strip_', color: '#dfe9ff', size: [1.6, 0.9], opacity: 0.34, alarm: false },
      { prefix: 'fx_beacon_', color: RED, size: [1.5, 1.5], opacity: 0.75, alarm: true },
    ];
    for (const b of batches) {
      const rooms = new Map<string, HaloSpot[]>();
      for (const [name, at] of this.markers) {
        if (!name.startsWith(b.prefix)) continue;
        const z = zoneOf(at);
        (rooms.get(z) ?? rooms.set(z, []).get(z)!).push({ at, size: [b.size[0] * reach, b.size[1] * reach], opacity: b.opacity * glow });
      }
      for (const [zone, spots] of rooms) {
        const batch = this.track(new HaloBatch(halo, b.color, spots));
        this.scene.add(batch.mesh);
        this.inZone(zone, batch.mesh);
        this.stats.sprites += spots.length;
        if (b.alarm) this.glows.push((s, l) => spots.forEach((_, i) => batch.set(i, l * s.alarm))); // the beacons simply go out
      }
    }
    if (this.cellLamps.length) {
      // their old red is baked into the wall around them: a cyan halo covers it until the calm bake does
      const batch = this.track(new HaloBatch(halo, PALETTE.cyan, this.cellLamps.map((at) => ({ at, size: [0.85, 0.6], opacity: 0.8 }))));
      this.scene.add(batch.mesh);
      this.inZone('sf_cells', batch.mesh);
      this.glows.push((s) => this.cellLamps.forEach((_, i) => batch.set(i, this.flags.has('cells-open') ? (s.calm ? 0.35 : 1) : 0)));
    }
    const single: [marker: string, color: string, size: number, opacity: number, keys: boolean][] = [
      ['fx_emblem', PALETTE.magenta, 4.4, 0.4, false],
      ['fx_keys', PALETTE.magenta, 4.2, 0.42, true],
      ['fx_desk', PALETTE.cyan, 1.1, 0.3, false],
      ['fx_watch_screen', PALETTE.cyan, 1.1, 0.3, false],
    ];
    for (const [marker, color, size, opacity, keys] of single) {
      const at = this.markers.get(marker);
      if (!at) continue;
      const mat = this.track(new THREE.SpriteMaterial({ map: halo, color, transparent: true, opacity: opacity * glow, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      const sp = new THREE.Sprite(mat);
      sp.position.copy(at);
      sp.scale.set(size, size, 1);
      this.scene.add(sp);
      this.inZone(zoneOf(at), sp);
      this.stats.sprites++;
      if (color !== PALETTE.magenta) continue;
      const cyan = new THREE.Color(PALETTE.cyan);
      this.glows.push((s, _alarm, l) => {
        if (keys && s.ours > 0) mat.color.copy(cyan);
        mat.opacity = opacity * glow * (keys ? l * (s.ours > 0 ? s.ours : s.warden) : s.warden);
      });
    }
  }

  /** Three wall cameras. Their heads turn; the arms are in the bake. */
  private addCameras(): void {
    const body = this.track(new THREE.BoxGeometry(0.1, 0.1, 0.26));
    const lens = this.track(new THREE.CircleGeometry(0.03, 14));
    const shell = this.track(new THREE.MeshBasicMaterial({ color: '#79818f' }));
    const eye = this.track(new THREE.MeshBasicMaterial({ color: new THREE.Color(RED).multiplyScalar(2.4) }));
    for (const [name, at] of this.markers) {
      if (!name.startsWith('fx_cam_')) continue;
      const head = new THREE.Group();
      const b = new THREE.Mesh(body, shell);
      const l = new THREE.Mesh(lens, eye);
      b.rotation.x = l.rotation.x = 0.35; // looking down a little
      l.position.set(0, -0.05, 0.128);
      head.add(b, l);
      head.position.copy(at);
      const zone = zoneAt(this.meta.zones, at.x, at.z);
      // at rest it faces the middle of its room
      const rest = zone ? Math.atan2((zone.min[0] + zone.max[0]) / 2 - at.x, (zone.min[1] + zone.max[1]) / 2 - at.z) : 0;
      head.rotation.order = 'YXZ'; // turn first, then tip
      head.rotation.y = rest;
      this.scene.add(head);
      this.inZone(zone?.id ?? 'sf_check', head);
      this.cameras.push({ head, eye: l, zone: zone?.id ?? 'sf_check', rest, angle: rest });
    }
  }

  private addDust(): void {
    const halo = this.track(haloTexture(32));
    const total = Math.min(this.preset.maxParticles, 600);
    let seed = 77;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (const [name, zone, size, share] of [
      ['fx_dust_check', 'sf_check', [11, 3.4, 9], 0.5], ['fx_dust_rec', 'sf_records', [5, 2.6, 6], 0.16],
      ['fx_dust_watch', 'sf_watch', [5, 2.6, 6], 0.12], ['fx_dust_cells', 'sf_cells', [2.6, 2.6, 8.4], 0.12], ['fx_dust_auth', 'sf_auth', [6, 3.4, 5], 0.1],
    ] as [string, string, [number, number, number], number][]) {
      const c = this.markers.get(name);
      if (!c) continue;
      const n = Math.round(total * share);
      const base = new Float32Array(n * 3);
      const min = c.y - size[1] / 2;
      for (let i = 0; i < n; i++) base.set([c.x + (rand() - 0.5) * size[0], min + rand() * size[1], c.z + (rand() - 0.5) * size[2]], i * 3);
      const geo = this.track(new THREE.BufferGeometry());
      geo.setAttribute('position', new THREE.BufferAttribute(base.slice(), 3));
      geo.boundingSphere = new THREE.Sphere(c.clone(), Math.hypot(...size) / 2 + 0.3);
      const mat = this.track(new THREE.PointsMaterial({ map: halo, size: 0.028, color: '#e6c2c0', transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false }));
      const points = new THREE.Points(geo, mat);
      this.scene.add(points);
      this.inZone(zone, points);
      this.dust.push({ points, base, min, height: size[1], zone });
      this.stats.dust += n;
    }
  }

  private track<T extends { dispose(): void }>(obj: T): T {
    this.disposables.push(obj);
    return obj;
  }
}
