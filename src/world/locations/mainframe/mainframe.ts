/**
 * The NEXUS Mainframe, modelled and baked by tools/blender/mainframe.py: the tower gate, the lobby, operations,
 * the staff kitchen, Room 07, the machine hall, and WARDEN's core behind glass.
 *
 * Budget, as elsewhere: all light is baked, everything that glows in a room is one draw call (its colours are in the
 * vertices), and rooms that can't be seen are not drawn. The black floor mirrors the lamps (floor.ts), a light runs along
 * the gold lines towards the core, and the core turns and breathes (core.ts). With reduced motion all of that stands
 * still. Low has everything the others have, except some of the steam over the coffee.
 *
 * The act's reactions: the eye over the hall's door closes, the coffee machine stops, row 7 lights up, the first machine
 * wakes, a wire is plugged in; then WARDEN stops and the building goes dim, and in the end every room has a second bake,
 * morning (reactions.ts).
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
import { surfaceTexture } from '../../kit/surface-textures';
import { crossed } from '../hideout/reactions';
import type { LocationWorld } from '../location';
import { zoneAt, type LocationMeta } from '../meta';
import { Core } from './core';
import { InlayLight, mirrored, polish } from './floor';
import { inlayPieces } from './lights';
import { hush, HUSH_SECONDS, MORNING_EVENTS, morningState, quietRoom } from './reactions';
import { mainframeSign } from './signs';
import { MF_ZONES, visibleZones } from './visibility';

const SCREEN_KINDS: ScreenKind[] = ['login', 'nexus'];
/** Lamp colours by name, as in mainframe.py. */
const LAMP: Readonly<Record<string, string>> = { warm: '#ffb866', amber: '#ffb020', magenta: '#ff2e88' };
/** What the floor shows of walls and furniture (linear, already lit). */
const REFLECTED: Readonly<Record<string, [number, number, number]>> = { wall: [0.3, 0.28, 0.24], white: [0.42, 0.39, 0.33], gold: [0.4, 0.27, 0.1], dark: [0.012, 0.012, 0.014], ceil: [0.022, 0.02, 0.018], rose: [0.18, 0.05, 0.1] };
/** Glowing parts that can go out by themselves: name in the scene → group. */
const GROUPS: readonly (readonly [prefix: string, group: string])[] = [['emit_magenta_emblem', 'emblem'], ['emit_magenta_core', 'magenta'], ['emit_amber_coffee', 'coffee']];
/** Parts the story adds: name in the scene → the flag they wait for, and their colour. */
const LATE: readonly (readonly [prefix: string, flag: string, color: string, strength: number])[] = [
  ['late_wire', 'wire-in', '#14161a', 1], ['late_led', 'wire-in', '#22e3ff', 1.6], ['late_row7', 'row-seven', '#8feaff', 1.5],
  ['late_umbrella', 'tower-morning', '#1f3d63', 1], ['late_leaf', 'tower-morning', '#6f9a4e', 1],
];
/** The room whose light falls on a door. The gate's and Room 07's own light never changes. */
const DOOR_ROOM: Readonly<Record<string, string>> = { mf_ops: 'mf_lobby', mf_hall: 'mf_lobby', mf_core: 'mf_hall', mf_07: 'mf_kitchen', mf_gate: 'mf_lobby' };
/** Signs that say something else later: sign → by flag, the last one that is true wins. */
const SIGN_LATER: Readonly<Record<string, readonly (readonly [flag: string, variant: string])[]>> = {
  board: [['tree-watered', 'water'], ['warden-quiet', 'quiet'], ['tower-morning', 'morning']],
  night: [['tower-morning', 'morning']], order: [['tower-morning', 'morning']], welcome: [['tower-morning', 'morning']],
  directory: [['tower-morning', 'morning']], corelabel: [['warden-quiet', 'quiet'], ['tower-morning', 'morning']], plaque: [['first-machine', 'awake']],
  wrenplan: [['tower-morning', 'morning']], drawnwindow: [['tower-morning', 'morning']],
};

const tint = new THREE.Color();

export class Mainframe implements LocationWorld {
  readonly scene = new THREE.Scene();
  meta!: LocationMeta;
  readonly styleFrame = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), fov: 60 };
  readonly markers = new Map<string, THREE.Vector3>();
  readonly stats = { screens: 0, animatedScreens: 0, sprites: 0, dust: 0 };
  /** White walls are bright by themselves: only lamps may spill over. */
  readonly glow = { strength: 0.32, from: 1 };
  /** Rooms being drawn now. */
  drawn: ReadonlySet<string> = new Set(MF_ZONES);
  private disposables: { dispose(): void }[] = [];
  private textures: THREE.Texture[] = [];
  private doors = new Map<string, (amount: number) => void>();
  private open = new Map<string, number>();
  private screens: { screen: LiveScreen; zone: string }[] = [];
  private groups = new Map<string, THREE.Object3D[]>();
  private solid: Ordered[] = [];
  private here: string | null = null;
  private inlay: InlayLight | null = null;
  private core: Core | null = null;
  private coreHalo: HaloBatch | null = null;
  private halos: { batch: HaloBatch; names: string[] }[] = [];
  private flags = new Set<string>();
  /** Each room's baked surfaces, both lights of it, and the materials of what glows in it. */
  private rooms = new Map<string, { mats: THREE.MeshLambertMaterial[]; maps: Map<string, THREE.Texture>; glow: THREE.MeshBasicMaterial[]; doors: THREE.MeshLambertMaterial[]; variant: string }>();
  private groupMats = new Map<string, THREE.MeshBasicMaterial>();
  private late: { flag: string; mesh: THREE.Mesh }[] = [];
  private signs = new Map<string, { mat: THREE.MeshBasicMaterial; mesh: THREE.Mesh }>();
  private row7: THREE.MeshLambertMaterial | null = null;
  private hushRun: { mode: 'off' | 'run' | 'done'; t0: number } = { mode: 'off', t0: 0 };
  private morning: { mode: 'off' | 'run' | 'done'; t0: number; prev: number } = { mode: 'off', t0: 0, prev: 0 };
  /** Steps of the finale (sounds, notes). */
  onEvent: ((name: string) => void) | null = null;
  /** The halo of the coffee machine's lamp. */
  private readonly coffeeGlow = 'fx_glow_amber_2';
  private steam: { points: THREE.Points; base: Float32Array; low: number } | null = null;

  constructor(private readonly preset: QualityPreset, private readonly reducedMotion = false) {}

  async load(baseUrl: string, onProgress?: (fraction: number) => void): Promise<void> {
    const { meta, gltf, lightmaps, variants } = await loadBakedLocation(baseUrl, { scene: 'mainframe.glb', meta: 'mainframe-meta.json' }, this.preset, onProgress);
    this.meta = meta;
    for (const vs of variants.values()) for (const t of vs.values()) this.textures.push(this.track(t));
    for (const zone of MF_ZONES) this.rooms.set(zone, { mats: [], maps: variants.get(`Static_${zone}`) ?? new Map(), glow: [], doors: [], variant: 'base' });
    this.scene.background = new THREE.Color('#12100d');
    this.scene.fog = new THREE.FogExp2('#1c1813', 0.008);

    const root = gltf.scene;
    root.updateMatrixWorld(true);
    const surfaces = new Map<string, THREE.Material>();
    const lit = new Map<string, THREE.BufferGeometry[]>();
    const panes = new Map<string, THREE.BufferGeometry[]>();
    const below = new Map<string, THREE.BufferGeometry[]>();
    const polishedRooms = new Set<string>();
    const gone: THREE.Mesh[] = [];
    let animatedLeft = this.preset.maxAnimatedScreens;
    const owner = (o: THREE.Object3D): string | null => {
      for (let p: THREE.Object3D | null = o; p; p = p.parent) if (lightmaps.has(p.name)) return p.name;
      return null;
    };
    const dark = new THREE.Color('#0d0c0b');
    const pane = new THREE.Color('#0c0d11');
    const glass = this.track(new THREE.MeshBasicMaterial({ color: '#e6ecf2', transparent: true, opacity: 0.045, depthWrite: false, side: THREE.DoubleSide }));
    let doorGlass: THREE.Mesh | null = null;
    const put = (map: Map<string, THREE.BufferGeometry[]>, zone: string, g: THREE.BufferGeometry) => (map.get(zone) ?? map.set(zone, []).get(zone)!).push(g);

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
          const map = (mat as THREE.MeshLambertMaterial).map;
          if (map) this.textures.push(map);
          if (src === 'marble_floor') polish(mat as THREE.MeshLambertMaterial);
          if (src === 'mf_cabinet_off') this.row7 = mat as THREE.MeshLambertMaterial;
          if (baked.startsWith('Static_')) this.rooms.get(baked.slice(7))?.mats.push(mat as THREE.MeshLambertMaterial);
          else this.rooms.get(DOOR_ROOM[baked.slice(5)] ?? '')?.doors.push(mat as THREE.MeshLambertMaterial);
        }
        obj.material = mat;
        this.track(obj.geometry);
        const zone = baked.startsWith('Static_') ? baked.slice(7) : undefined; // doors are always drawn
        if (zone) {
          this.inZone(zone, obj);
          if (src === 'marble_floor') {
            polishedRooms.add(zone);
            obj.renderOrder = -20; // the first of what is see-through
          } else this.solid.push({ mesh: obj, zone, surface: src });
        }
        return;
      }
      const at = new THREE.Box3().setFromObject(obj).getCenter(new THREE.Vector3());
      const zone = zoneAt(this.meta.zones, at.x, at.z)?.id ?? (at.x < 0 ? 'mf_lobby' : 'mf_hall');
      if (name === 'glass_doorcore') {
        obj.material = glass;
        obj.renderOrder = 5;
        this.track(obj.geometry);
        doorGlass = obj;
        this.inZone('mf_hall', obj);
      } else if (/^(unlit_|emit_|glass_|screen_dead_|mirror_|late_)/.test(name)) {
        const g = obj.geometry.clone().applyMatrix4(obj.matrixWorld);
        for (const a of Object.keys(g.attributes)) if (a !== 'position') g.deleteAttribute(a);
        const flat = g.index ? g.toNonIndexed() : g;
        if (name.startsWith('glass_')) put(panes, zone, flat);
        else {
          const m = /^mirror_([a-z]+)/.exec(name);
          const later = LATE.find(([p]) => name.startsWith(p));
          const group = later ? `${later[0]}` : (GROUPS.find(([p]) => name.startsWith(p))?.[1] ?? (m?.[1] === 'rose' ? 'rose' : ''));
          const c = later ? new THREE.Color(later[2]).multiplyScalar(later[3]).toArray() : m ? REFLECTED[m[1]!]! : (name.startsWith('unlit_') ? dark : name.startsWith('screen_') ? pane : emissiveMaterial(src).color).toArray();
          const n = flat.getAttribute('position').count;
          const col = new Float32Array(n * 3);
          for (let i = 0; i < n; i++) col.set(c, i * 3);
          // in the stone, what stands further up is fainter: a wall fades into the dark of the ceiling
          if (m && m[1] !== 'ceil') {
            const p = flat.getAttribute('position');
            for (let i = 0; i < n; i++) if (p.getY(i) > 0.3) for (let k = 0; k < 3; k++) col[i * 3 + k] = REFLECTED.ceil![k]! + (c[k]! - REFLECTED.ceil![k]!) * 0.12;
          }
          flat.setAttribute('color', new THREE.BufferAttribute(col, 3));
          const key = `${zone}|${group}`;
          if (m) put(below, key, flat);
          else {
            put(lit, key, flat);
            if (name.startsWith('emit_') || later) put(below, key, flat.clone());
          }
        }
        gone.push(obj);
      } else if (name.startsWith('sign_')) {
        const s = mainframeSign(name.slice(5));
        this.textures.push(this.track(s.texture));
        const mat = this.track(new THREE.MeshBasicMaterial({ map: s.texture, color: new THREE.Color(s.level, s.level, s.level), transparent: s.transparent }));
        obj.material = mat;
        this.track(obj.geometry);
        this.signs.set(name.slice(5), { mat, mesh: obj });
        if (name === 'sign_first') this.late.push({ flag: 'first-machine', mesh: obj });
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
    /** One material a room, so that its lamps can be turned down; one for each part that goes its own way. */
    const shine = (zone: string, group: string): THREE.MeshBasicMaterial => {
      const key = group || zone;
      let mat = this.groupMats.get(key);
      if (!mat) {
        mat = this.track(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
        this.groupMats.set(key, mat);
        if (!group) this.rooms.get(zone)?.glow.push(mat);
      }
      return mat;
    };
    for (const [list, kind] of [[lit, 'glow'], [panes, 'glass'], [below, 'below']] as const) {
      for (const [key, geos] of list) {
        const [zone, group] = [key.split('|')[0]!, key.split('|')[1] ?? ''];
        const wanted = kind !== 'below' || polishedRooms.has(zone);
        const g = wanted ? mergeGeometries(geos) : null;
        geos.forEach((x) => x.dispose());
        if (!g) continue;
        const mesh = new THREE.Mesh(this.track(kind === 'below' ? mirrored(g) : g), kind === 'glass' ? glass : shine(zone, group));
        mesh.name = `merged_${kind}|${key}`;
        if (kind === 'glass') mesh.renderOrder = 5;
        this.scene.add(mesh);
        const later = LATE.find(([p]) => p === group);
        if (later) this.late.push({ flag: later[1], mesh });
        this.inZone(zone, mesh);
      }
    }
    this.scene.add(root);

    for (const d of meta.doors) {
      const obj = root.getObjectByName(d.mesh);
      if (!obj) throw new Error(`mainframe.glb has no door ${d.mesh}`);
      const home = obj.position.clone();
      const slide = new THREE.Vector3(...d.slide);
      const withIt = d.id === 'door_mf_core' ? (doorGlass as THREE.Mesh | null) : null;
      const at = withIt?.position.clone();
      this.doors.set(d.id, (a) => {
        obj.position.copy(home).addScaledVector(slide, a);
        if (withIt && at) withIt.position.copy(at).addScaledVector(slide, a);
      });
    }
    const cam = gltf.cameras.find((c) => c.name === 'Cam_StyleFrame') as THREE.PerspectiveCamera | undefined;
    if (cam) {
      cam.updateMatrixWorld(true);
      cam.getWorldPosition(this.styleFrame.position);
      cam.getWorldQuaternion(this.styleFrame.quaternion);
      this.styleFrame.fov = cam.fov;
    }
    this.inlay = this.track(new InlayLight(inlayPieces(this.markers), this.reducedMotion));
    this.scene.add(this.inlay.mesh);
    const heart = this.markers.get('fx_core');
    if (heart) {
      this.core = this.track(new Core(heart, this.reducedMotion));
      this.scene.add(this.core.group);
      this.inZone('mf_core', this.core.group);
    }
    // the wall behind the eye was baked in its light: this hides that while the eye is shut (the morning's bake hasn't got it)
    const wall = new THREE.CircleGeometry(0.8, 6);
    wall.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: wall.getAttribute('position').count }, (_, i) => (i ? [0.5, 0.41, 0.265] : [0.42, 0.34, 0.215])).flat(), 3));
    const patch = new THREE.Mesh(this.track(wall), shine('mf_lobby', ''));
    patch.name = 'eye_wall';
    patch.position.set(0, 4.75, -19.37);
    this.scene.add(patch);
    this.late.push({ flag: 'eye-closed', mesh: patch });
    this.inZone('mf_lobby', patch);
    this.addHalos();
    this.addSteam();
    this.refresh();
  }

  warm(renderer: THREE.WebGLRenderer): void {
    for (const t of new Set(this.textures)) renderer.initTexture(t);
  }

  setDoor(id: string, amount: number): void {
    this.open.set(id, amount);
    this.doors.get(id)?.(amount);
  }

  /**
   * Shows a world flag's effect. `animate`: it happens now, in front of the player; else it is simply how the place is
   * (a save loading). Unknown flags belong to other locations.
   */
  react(flag: string, animate: boolean): void {
    if (this.flags.has(flag)) return;
    this.flags.add(flag);
    if (flag === 'row-seven' && this.row7) {
      const tex = surfaceTexture('mf_cabinet_wren', (this.row7.map!.image as HTMLCanvasElement).width);
      tex.repeat.copy(this.row7.map!.repeat);
      this.textures.push(tex);
      this.row7.map = tex;
    }
    if (flag === 'warden-quiet') this.hushRun = { mode: animate ? 'run' : 'done', t0: -1 };
    if (flag === 'came-in' || flag === 'tower-morning') {
      if (this.morning.mode === 'off') this.morning = animate ? { mode: 'run', t0: -1, prev: -1 } : { mode: 'done', t0: 0, prev: 0 };
    }
    // the last flag comes together with "came-in": its signs and things wait for the light (see update)
    if (!(flag === 'tower-morning' && this.morning.mode === 'run')) this.refresh();
    if (this.morning.mode === 'done') this.applyLight(Infinity, 1);
    else if (this.hushRun.mode === 'done') this.applyLight(-1, 1);
  }

  /** What is showing (tests). */
  get reactions(): { eye: boolean; coffee: boolean; row7: boolean; first: boolean; wire: boolean; hush: string; morning: string; bake: string } {
    const has = (f: string) => this.flags.has(f);
    return { eye: !has('eye-closed'), coffee: !has('tree-watered'), row7: has('row-seven'), first: has('first-machine'), wire: has('wire-in'), hush: this.hushRun.mode, morning: this.morning.mode, bake: this.rooms.get('mf_lobby')?.variant ?? '' };
  }

  /** Signs, lamps and things as the flags have them now. */
  private refresh(): void {
    const has = (f: string) => this.flags.has(f) && !(f === 'tower-morning' && this.morning.mode === 'run');
    for (const l of this.late) l.mesh.visible = has(l.flag) && this.drawnWith(l.mesh) && !this.past(l.mesh);
    for (const [id, states] of Object.entries(SIGN_LATER)) {
      const sign = this.signs.get(id);
      const now = states.filter(([f]) => has(f)).at(-1)?.[1];
      if (!sign || !now || sign.mesh.userData.variant === now) continue;
      const s = mainframeSign(`${id}:${now}`);
      this.textures.push(this.track(s.texture));
      sign.mat.map = s.texture;
      sign.mat.color.setScalar(s.level);
      sign.mesh.userData.variant = now;
    }
    this.groupMats.get('emblem')?.color.setScalar(has('eye-closed') ? 0.03 : 1);
    this.groupMats.get('coffee')?.color.setScalar(has('tree-watered') ? 0.03 : 1);
    for (const h of this.halos) h.names.forEach((n, i) => h.batch.set(i, (n.includes('magenta') && has('eye-closed')) || (n === this.coffeeGlow && has('tree-watered')) ? 0 : 1));
    if (has('tower-morning')) for (const s of this.screens) if (s.screen.kind === 'nexus') {
      s.screen.ours = true;
      s.screen.oursText = 'come in';
    }
  }

  /** The patch behind the eye is for the first of the lobby's two lights. */
  private past(mesh: THREE.Object3D): boolean {
    return mesh.name === 'eye_wall' && this.rooms.get('mf_lobby')?.variant === 'morning';
  }

  private drawnWith(mesh: THREE.Object3D): boolean {
    for (const [zone, list] of this.groups) if (list.includes(mesh)) return this.drawn.has(zone);
    return true;
  }

  /** The light of the whole building: how far the hush has come, and then the morning (e seconds into the finale; -1: not yet). */
  private applyLight(e: number, quiet: number): void {
    const s = e < 0 ? null : morningState(e);
    for (const [zone, room] of this.rooms) {
      if (zone === 'mf_gate' || zone === 'mf_room07') continue;
      const { level, morning, cold } = s?.rooms[zone] ?? quietRoom(zone, quiet);
      const want = morning && room.maps.has('morning') ? 'morning' : 'base';
      for (const m of [...room.mats, ...room.doors]) {
        m.userData.tint ??= m.color.clone();
        m.color.copy(m.userData.tint as THREE.Color).multiply(tint.setRGB(1 - 0.38 * cold, 1 - 0.14 * cold, 1 + 0.12 * cold));
        m.lightMapIntensity = LIGHTMAP_INTENSITY * level;
      }
      if (want !== room.variant) for (const m of room.mats) m.lightMap = room.maps.get(want)!;
      room.variant = want;
      for (const g of room.glow) g.color.setRGB(1 - 0.38 * cold, 1 - 0.14 * cold, 1 + 0.12 * cold).multiplyScalar(level * (s ? 1 - 0.3 * level : 1));
    }
    const dawn = s ? 1 - s.rooms.mf_core!.cold : 0;
    this.groupMats.get('magenta')?.color.setScalar(1 - quiet);
    this.groupMats.get('rose')?.color.setRGB(1 - quiet + dawn * 1.7, 1 - quiet + dawn * 4.6, 1 - quiet + dawn * 1.5);
    if (this.inlay) this.inlay.power = 1 - quiet + dawn;
    for (const l of this.late) if (this.past(l.mesh)) l.mesh.visible = false;
    this.core?.setMood(quiet, s?.eye ?? 0);
  }

  /** How bright the core is now, 0..1 (the sound follows it). */
  get coreLevel(): number {
    return this.core?.level ?? 0;
  }

  update(t: number, eye?: { x: number; z: number }): void {
    if (eye) {
      const here = zoneAt(this.meta.zones, eye.x, eye.z)?.id ?? null;
      if (here !== this.here) applyDrawOrder(this.solid, (this.here = here));
      this.show(visibleZones(here, (id) => (this.open.get(id) ?? 0) > 0.001));
    }
    if (this.morning.mode === 'run') {
      // the clock starts with the first frame the player sees: world time stands still behind a terminal
      if (this.morning.t0 < 0) this.morning.t0 = t;
      const e = t - this.morning.t0;
      for (const n of crossed(MORNING_EVENTS, this.morning.prev, e)) {
        this.onEvent?.(n);
        if (n !== 'light:mf_lobby') continue;
        this.morning.mode = 'done'; // signs and things of the morning appear with the lobby's light …
        this.refresh();
        this.morning.mode = 'run';
      }
      this.morning.prev = e;
      if (e >= MORNING_EVENTS.at(-1)![1]) this.morning.mode = 'done';
      this.applyLight(this.morning.mode === 'done' ? Infinity : e, 1);
    } else if (this.hushRun.mode === 'run') {
      if (this.hushRun.t0 < 0) this.hushRun.t0 = t;
      const e = t - this.hushRun.t0;
      if (e >= HUSH_SECONDS) this.hushRun.mode = 'done';
      this.applyLight(-1, hush(e));
    }
    for (const s of this.screens) if (this.drawn.has(s.zone)) s.screen.update(t);
    if (this.inlay) {
      this.inlay.mesh.visible = this.drawn.has('mf_lobby') || this.drawn.has('mf_hall') || this.drawn.has('mf_gate');
      this.inlay.update(t);
    }
    if (this.core && this.drawn.has('mf_core')) {
      this.core.update(t);
      this.coreHalo?.set(0, (0.35 + 0.65 * this.core.level) * (1 - this.core.quiet));
      this.coreHalo?.set(1, this.core.wren * (0.5 + 0.5 * this.core.level));
    }
    if (this.steam) this.steam.points.visible = this.drawn.has('mf_kitchen') && !this.flags.has('tree-watered');
    if (this.steam?.points.visible && !this.reducedMotion) {
      const p = this.steam.points.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = p.array as Float32Array;
      const { base: b, low } = this.steam;
      for (let i = 0; i < arr.length; i += 3) {
        const up = (b[i + 1]! + t * 0.16) % 0.55;
        arr[i] = b[i]! + Math.sin(t * 0.8 + i) * 0.05 * up;
        arr[i + 1] = low + up;
        arr[i + 2] = b[i + 2]! + Math.cos(t * 0.6 + i) * 0.05 * up;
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
    for (const l of this.late) if (!this.flags.has(l.flag) || this.past(l.mesh) || (l.flag === 'tower-morning' && this.morning.mode === 'run' && this.morning.prev < 7.2)) l.mesh.visible = false;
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
    screen.user = zone === 'mf_room07' ? 'kestrel' : 'caretaker';
    this.screens.push({ screen, zone });
    this.textures.push(this.track(screen.texture));
    obj.material = this.track(new THREE.MeshBasicMaterial({ map: screen.texture, color: new THREE.Color(1.3, 1.3, 1.3) }));
    this.track(obj.geometry);
    this.stats.screens++;
    if (animated) this.stats.animatedScreens++;
    return animated;
  }

  /** Halos round the few lamps that are small and coloured (one batch a room), and the core's. The air is too clean for more. */
  private addHalos(): void {
    const halo = this.track(haloTexture(64));
    const glow = this.preset.bloom ? 0.3 : 0.55;
    const spots = new Map<string, (HaloSpot & { name: string })[]>();
    for (const [name, at] of this.markers) {
      const m = /^fx_glow_([a-z]+)_/.exec(name);
      if (!m) continue;
      const zone = zoneAt(this.meta.zones, at.x, at.z)?.id ?? 'mf_lobby';
      (spots.get(zone) ?? spots.set(zone, []).get(zone)!).push({ name, at, size: m[1] === 'warm' ? [1.5, 1.3] : [0.9, 0.8], opacity: glow * 0.6, tint: new THREE.Color(LAMP[m[1]!] ?? '#ffffff') });
    }
    for (const [zone, list] of spots) {
      const batch = this.track(new HaloBatch(halo, '#ffffff', list));
      this.scene.add(batch.mesh);
      this.inZone(zone, batch.mesh);
      this.halos.push({ batch, names: list.map((l) => l.name) });
      this.stats.sprites += list.length;
    }
    const heart = this.markers.get('fx_core');
    if (!heart) return;
    this.coreHalo = this.track(new HaloBatch(halo, '#ffffff', [{ at: heart, size: [5.6, 5.6], opacity: glow, tint: new THREE.Color(LAMP.magenta) }, { at: heart, size: [6.4, 6.4], opacity: glow * 0.8, tint: new THREE.Color('#ffd9a0') }]));
    this.scene.add(this.coreHalo.mesh);
    this.inZone('mf_core', this.coreHalo.mesh);
    this.stats.sprites++;
  }

  /** Steam over the cup that is being filled. */
  private addSteam(): void {
    const c = this.markers.get('fx_steam');
    if (!c) return;
    const n = this.preset.id === 'low' ? 7 : 12;
    const base = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) base.set([c.x + Math.sin(i * 2.4) * 0.03, (i * 0.55) / n, c.z + Math.cos(i * 2.4) * 0.03], i * 3);
    const at = base.slice();
    for (let i = 1; i < at.length; i += 3) at[i] = c.y + at[i]!;
    const geo = this.track(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(at, 3));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(c.x, c.y + 0.3, c.z), 0.6);
    const mat = this.track(new THREE.PointsMaterial({ map: this.track(haloTexture(32)), size: 0.2, color: '#ffe9c8', transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false }));
    const points = new THREE.Points(geo, mat);
    this.scene.add(points);
    this.inZone('mf_kitchen', points);
    this.steam = { points, base, low: c.y };
    this.stats.dust += n;
  }

  private track<T extends { dispose(): void }>(obj: T): T {
    this.disposables.push(obj);
    return obj;
  }
}
