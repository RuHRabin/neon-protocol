/**
 * The NEXUS Mainframe, modelled and baked by tools/blender/mainframe.py: the tower gate, the lobby, operations,
 * the staff kitchen, Room 07, the machine hall, and WARDEN's core behind glass.
 *
 * Budget, as elsewhere: all light is baked, everything that glows in a room is one draw call (its colours are in the
 * vertices), and rooms that can't be seen are not drawn. The black floor mirrors the lamps (floor.ts), a light runs along
 * the gold lines towards the core, and the core turns and breathes (core.ts). With reduced motion all of that stands
 * still. Low has everything the others have, except some of the steam over the coffee.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { QualityPreset } from '../../../engine/quality';
import { loadBakedLocation } from '../../kit/baked-location';
import { applyDrawOrder, type Ordered } from '../../kit/draw-order';
import { HaloBatch, type HaloSpot } from '../../kit/halo-batch';
import { emissiveMaterial, staticMaterial } from '../../kit/materials';
import { haloTexture } from '../../kit/procedural-textures';
import { LiveScreen, type ScreenKind } from '../../kit/screens';
import type { LocationWorld } from '../location';
import { zoneAt, type LocationMeta } from '../meta';
import { Core } from './core';
import { InlayLight, mirrored, polish } from './floor';
import { inlayPieces } from './lights';
import { mainframeSign } from './signs';
import { MF_ZONES, visibleZones } from './visibility';

const SCREEN_KINDS: ScreenKind[] = ['login', 'nexus'];
/** Lamp colours by name, as in mainframe.py. */
const LAMP: Readonly<Record<string, string>> = { warm: '#ffb866', amber: '#ffb020', magenta: '#ff2e88' };
/** What the floor shows of walls and furniture (linear, already lit). */
const REFLECTED: Readonly<Record<string, [number, number, number]>> = { wall: [0.3, 0.28, 0.24], white: [0.42, 0.39, 0.33], gold: [0.4, 0.27, 0.1], dark: [0.012, 0.012, 0.014], ceil: [0.022, 0.02, 0.018], rose: [0.18, 0.05, 0.1] };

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
  private steam: { points: THREE.Points; base: Float32Array; low: number } | null = null;

  constructor(private readonly preset: QualityPreset, private readonly reducedMotion = false) {}

  async load(baseUrl: string, onProgress?: (fraction: number) => void): Promise<void> {
    const { meta, gltf, lightmaps, variants } = await loadBakedLocation(baseUrl, { scene: 'mainframe.glb', meta: 'mainframe-meta.json' }, this.preset, onProgress);
    this.meta = meta;
    for (const vs of variants.values()) for (const t of vs.values()) this.textures.push(this.track(t));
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
      } else if (/^(unlit_|emit_|glass_|screen_dead_|mirror_)/.test(name)) {
        const g = obj.geometry.clone().applyMatrix4(obj.matrixWorld);
        for (const a of Object.keys(g.attributes)) if (a !== 'position') g.deleteAttribute(a);
        const flat = g.index ? g.toNonIndexed() : g;
        if (name.startsWith('glass_')) put(panes, zone, flat);
        else {
          const m = /^mirror_([a-z]+)/.exec(name);
          const c = m ? REFLECTED[m[1]!]! : (name.startsWith('unlit_') ? dark : name.startsWith('screen_') ? pane : emissiveMaterial(src).color).toArray();
          const n = flat.getAttribute('position').count;
          const col = new Float32Array(n * 3);
          for (let i = 0; i < n; i++) col.set(c, i * 3);
          // in the stone, what stands further up is fainter: a wall fades into the dark of the ceiling
          if (m && m[1] !== 'ceil') {
            const p = flat.getAttribute('position');
            for (let i = 0; i < n; i++) if (p.getY(i) > 0.3) for (let k = 0; k < 3; k++) col[i * 3 + k] = REFLECTED.ceil![k]! + (c[k]! - REFLECTED.ceil![k]!) * 0.12;
          }
          flat.setAttribute('color', new THREE.BufferAttribute(col, 3));
          if (m) put(below, zone, flat);
          else {
            put(lit, zone, flat);
            if (name.startsWith('emit_')) put(below, zone, flat.clone());
          }
        }
        gone.push(obj);
      } else if (name.startsWith('sign_')) {
        const s = mainframeSign(name.slice(5));
        this.textures.push(this.track(s.texture));
        obj.material = this.track(new THREE.MeshBasicMaterial({ map: s.texture, color: new THREE.Color(s.level, s.level, s.level), transparent: s.transparent }));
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
    const glow = this.track(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    for (const [list, mat, kind] of [[lit, glow, 'glow'], [panes, glass, 'glass'], [below, glow, 'below']] as const) {
      for (const [zone, geos] of list) {
        const wanted = kind !== 'below' || polishedRooms.has(zone);
        const g = wanted ? mergeGeometries(geos) : null;
        geos.forEach((x) => x.dispose());
        if (!g) continue;
        const mesh = new THREE.Mesh(this.track(kind === 'below' ? mirrored(g) : g), mat);
        mesh.name = `merged_${kind}|${zone}`;
        if (kind === 'glass') mesh.renderOrder = 5;
        this.scene.add(mesh);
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
    this.addHalos();
    this.addSteam();
  }

  warm(renderer: THREE.WebGLRenderer): void {
    for (const t of new Set(this.textures)) renderer.initTexture(t);
  }

  setDoor(id: string, amount: number): void {
    this.open.set(id, amount);
    this.doors.get(id)?.(amount);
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
    for (const s of this.screens) if (this.drawn.has(s.zone)) s.screen.update(t);
    if (this.inlay) {
      this.inlay.mesh.visible = this.drawn.has('mf_lobby') || this.drawn.has('mf_hall') || this.drawn.has('mf_gate');
      this.inlay.update(t);
    }
    if (this.core && this.drawn.has('mf_core')) {
      this.core.update(t);
      this.coreHalo?.set(0, 0.35 + 0.65 * this.core.level);
    }
    if (this.steam && !this.reducedMotion && this.drawn.has('mf_kitchen')) {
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
    const spots = new Map<string, HaloSpot[]>();
    for (const [name, at] of this.markers) {
      const m = /^fx_glow_([a-z]+)_/.exec(name);
      if (!m) continue;
      const zone = zoneAt(this.meta.zones, at.x, at.z)?.id ?? 'mf_lobby';
      (spots.get(zone) ?? spots.set(zone, []).get(zone)!).push({ at, size: m[1] === 'warm' ? [1.5, 1.3] : [0.9, 0.8], opacity: glow * 0.6, tint: new THREE.Color(LAMP[m[1]!] ?? '#ffffff') });
    }
    for (const [zone, list] of spots) {
      const batch = this.track(new HaloBatch(halo, '#ffffff', list));
      this.scene.add(batch.mesh);
      this.inZone(zone, batch.mesh);
      this.stats.sprites += list.length;
    }
    const heart = this.markers.get('fx_core');
    if (!heart) return;
    this.coreHalo = this.track(new HaloBatch(halo, '#ffffff', [{ at: heart, size: [5.6, 5.6], opacity: glow, tint: new THREE.Color(LAMP.magenta) }]));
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
