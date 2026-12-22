/**
 * The Abandoned Data Center: six zones baked in Blender by tools/blender/datacenter.py.
 *
 * Loads datacenter.glb + datacenter-meta.json and adds what can't be baked: the indicator lights of
 * the racks still running, one failing ceiling strip, WARDEN's pulsing core behind its glass, live
 * screens, printed signs, a fan that still turns, cold mist, dust and fog. Like the Hideout, static
 * surfaces use only their lightmaps, so Low looks lit the same way (half-size lightmaps).
 *
 * World reactions: racks wake as the storage server recovers, a cartridge waits in the tape
 * drive, the video wall comes back, WARDEN's core fails when its valve is shut, and when the relay
 * is taken the hall gets its light back (its second bake) and the core returns in cyan.
 *
 * Rooms nobody can see from where the player stands are not drawn (visibility.ts).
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
import { zoneAt, type LocationMeta } from '../meta';
import { ledColumn, stripFlicker, wardenPulse } from './lights';
import { crossed } from '../hideout/reactions';
import { failingPulse, RACK_STEP, RACKS_UP, RELAY_EVENTS, relayState, wakeOrder, type RelayState } from './reactions';
import { signTexture, type Sign } from './signs';
import { DC_ZONES, visibleZones } from './visibility';

const SCREEN_KINDS: ScreenKind[] = ['login', 'rackmap', 'nexus', 'dead'];
/** Light cones under strips, most important first (ART_BIBLE: 2 on Low, 4 above). */
const CONES = ['fx_strip_flick', 'fx_strip_aisle_a', 'fx_strip_west_c', 'fx_strip_aisle_e'];

export class DataCenter implements LocationWorld {
  readonly scene = new THREE.Scene();
  readonly styleFrame = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), fov: 60 };
  meta!: LocationMeta;
  readonly stats = { screens: 0, animatedScreens: 0, sprites: 0, dust: 0, leds: 0 };
  readonly markers = new Map<string, THREE.Vector3>();
  private disposables: { dispose(): void }[] = [];
  /** Zones drawn in the last frame (tests, debug). */
  drawn: ReadonlySet<string> = new Set(DC_ZONES);
  private doors = new Map<string, { move: (a: number) => void; open: number }>();
  /** Everything that belongs to one room, switched together. */
  private groups = new Map<string, THREE.Object3D[]>();
  /** Baked surfaces, drawn nearest room first. */
  private solid: Ordered[] = [];
  private here: string | null | undefined = undefined;
  private screens: { screen: LiveScreen; zone: string; wall: boolean }[] = [];
  /** Parts that follow the failing strip, and parts that follow WARDEN's pulse. */
  private pulsing: { kind: 'strip' | 'core' | 'mono'; apply: (level: number) => void }[] = [];
  /** Colours of the core's parts: magenta while it is WARDEN's, cyan once it is ours. */
  private coreColours: { color: THREE.Color; magenta: THREE.Color; cyan: THREE.Color }[] = [];
  /** Lightmapped materials by baked object, with every bake of it. */
  private baked = new Map<string, { mats: THREE.MeshLambertMaterial[]; maps: Map<string, THREE.Texture>; variant: string }>();
  /** The strips that come back: lit tube and halo per name. */
  private restored = new Map<string, { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; base: THREE.Color; halo: ((level: number) => void) | null }>();
  /** Which rack each light belongs to; `amber`: a battery light, out once its rack is running. */
  private leds: { mesh: THREE.InstancedMesh; base: THREE.Color[]; phase: number[]; rack: number[]; amber: boolean[]; bar: boolean[] } | null = null;
  /** When each rack wakes (world seconds): -Infinity = running, Infinity = dark. */
  private wakeAt: number[] = [];
  private order: number[] = [];
  /** Racks to wake from the next frame on (time stands still while a terminal is open). */
  private waking: { up: number; delay: number; step: number }[] = [];
  private asleep: number[] = [];
  private flags = new Set<string>();
  private relay: { mode: 'off' | 'run' | 'done'; t0: number; prev: number } = { mode: 'off', t0: -1, prev: -1 };
  private now = 0;
  private cartridge: THREE.Group | null = null;
  /** Steps of the relay's timeline and racks waking (sounds, notes), for the controller. */
  onEvent: ((name: string) => void) | null = null;
  private nextLeds = 0;
  private fan: THREE.Group | null = null;
  private fanMat = this.track(new THREE.MeshBasicMaterial({ color: '#343c47' }));
  private signs = new Map<string, Sign>();
  private mist: THREE.Texture[] = [];
  private dust: { points: THREE.Points; base: Float32Array; min: number; height: number; zone: string }[] = [];
  private textures: THREE.Texture[] = [];

  constructor(private readonly preset: QualityPreset, private readonly reducedMotion = false) {}

  async load(baseUrl: string, onProgress?: (fraction: number) => void): Promise<void> {
    const { meta, gltf, lightmaps, variants } = await loadBakedLocation(baseUrl, { scene: 'datacenter.glb', meta: 'datacenter-meta.json' }, this.preset, onProgress);
    this.meta = meta;
    for (const vs of variants.values()) for (const t of vs.values()) this.textures.push(this.track(t));
    this.scene.background = new THREE.Color('#070b11');
    this.scene.fog = new THREE.FogExp2('#0e1620', 0.042);

    const root = gltf.scene;
    root.updateMatrixWorld(true);
    const surfaces = new Map<string, THREE.Material>();
    const merge = new Map<string, THREE.BufferGeometry[]>();
    const merged: THREE.Object3D[] = [];
    const blades: THREE.Mesh[] = [];
    const letters = new Map<string, THREE.BufferGeometry[]>();
    const lit: [THREE.Group, THREE.Mesh][] = [];
    const glass = this.track(new THREE.MeshBasicMaterial({ color: '#9fc2e6', transparent: true, opacity: 0.075, depthWrite: false, side: THREE.DoubleSide }));
    const dark = this.track(new THREE.MeshBasicMaterial({ color: '#0b0d11' }));
    let animatedLeft = this.preset.maxAnimatedScreens;
    for (const [mesh, maps] of variants) this.baked.set(mesh, { mats: [], maps, variant: 'base' });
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
        // Static_dc_hall, Static_dc_hall_racks → dc_hall; doors are always drawn
        const zone = baked.startsWith('Static_') ? DC_ZONES.find((z) => baked.slice(7).startsWith(z)) : undefined;
        if (zone) {
          this.inZone(zone, obj);
          this.solid.push({ mesh: obj, zone, surface: src, front: baked.endsWith('_racks') });
        }
        return;
      }
      const at = new THREE.Box3().setFromObject(obj).getCenter(new THREE.Vector3());
      const zone = this.zoneOf(at);
      if (name.startsWith('emit_strip_on_')) {
        // a dead tube's lit twin: shown when the hall gets its power back
        const mat = this.track(emissiveMaterial(src).clone());
        obj.material = mat;
        obj.visible = false;
        this.track(obj.geometry);
        const holder = new THREE.Group(); // the room switches the holder, the power switches the tube
        this.scene.add(holder);
        lit.push([holder, obj]);
        this.inZone(zone, holder);
        this.restored.set(name.slice('emit_strip_on_'.length), { mesh: obj, mat, base: mat.color.clone(), halo: null });
        return;
      }
      if (name.startsWith('unlit_') || (name.startsWith('emit_') && !/^emit_(strip_flick|core_)/.test(name))) {
        const g = obj.geometry.clone().applyMatrix4(obj.matrixWorld);
        for (const a of Object.keys(g.attributes)) if (a !== 'position') g.deleteAttribute(a);
        const key = `${name.startsWith('unlit_') ? 'unlit' : src}|${zone}`;
        (merge.get(key) ?? merge.set(key, []).get(key)!).push(g);
        merged.push(obj);
      } else if (name.startsWith('emit_')) {
        const mat = this.track(emissiveMaterial(src).clone());
        const base = mat.color.clone();
        obj.material = mat;
        this.track(obj.geometry);
        this.inZone(zone, obj);
        const core = name.startsWith('emit_core_');
        if (core) this.coreColours.push({ color: base, magenta: base.clone(), cyan: new THREE.Color(PALETTE.cyan).multiplyScalar(1.5) });
        this.pulsing.push({ kind: core ? 'core' : 'strip', apply: (l) => mat.color.copy(base).multiplyScalar(l) });
      } else if (name.startsWith('spin_')) {
        obj.material = this.fanMat;
        this.track(obj.geometry);
        blades.push(obj);
      } else if (name.startsWith('glass_')) {
        obj.material = glass;
        obj.renderOrder = 5;
        this.track(obj.geometry);
        this.inZone('dc_hall', obj);
      } else if (name.startsWith('sign_')) {
        // row letters: sign_row_a_0s and so on share one texture per letter
        const id = /^row_[a-d]/.exec(name.slice(5))?.[0] ?? name.slice(5);
        let s = this.signs.get(id);
        if (!s) {
          s = signTexture(id);
          this.signs.set(id, s);
          this.textures.push(this.track(s.texture));
        }
        if (s.transparent) {
          // sixteen row letters: one draw call per letter instead of one each
          const g = obj.geometry.clone().applyMatrix4(obj.matrixWorld);
          for (const a of Object.keys(g.attributes)) if (a !== 'position' && a !== 'uv') g.deleteAttribute(a);
          (letters.get(id) ?? letters.set(id, []).get(id)!).push(g);
          merged.push(obj);
          return;
        }
        obj.material = this.track(new THREE.MeshBasicMaterial({ map: s.texture, color: new THREE.Color(s.level, s.level, s.level) }));
        this.track(obj.geometry);
        this.inZone(zone, obj);
      } else if (src.startsWith('screen_')) {
        if (this.addScreen(obj, src, zone, animatedLeft > 0)) animatedLeft--;
        this.inZone(zone, obj);
      } else {
        // Anything else (should not happen): a plain surface, so it's visible.
        obj.material = this.track(new THREE.MeshLambertMaterial({ color: '#555b66' }));
      }
    });
    for (const o of merged) {
      (o as THREE.Mesh).geometry.dispose();
      o.removeFromParent();
    }
    for (const [key, geos] of merge) {
      const g = mergeGeometries(geos.map((x) => (x.index ? x.toNonIndexed() : x)));
      geos.forEach((x) => x.dispose());
      if (!g) continue;
      const [matName, zone] = key.split('|') as [string, string];
      const own = matName === 'emit_magenta' ? this.track(emissiveMaterial(matName).clone()) : null;
      if (own) {
        // steady magenta (the vault's monoliths, the scanners) follows whoever owns the relay
        const base = own.color.clone();
        this.coreColours.push({ color: base, magenta: base.clone(), cyan: new THREE.Color(PALETTE.cyan).multiplyScalar(1.5) });
        this.pulsing.push({ kind: 'mono', apply: (l) => own.color.copy(base).multiplyScalar(l) });
      }
      const mesh = new THREE.Mesh(this.track(g), own ?? (matName === 'unlit' ? dark : this.track(emissiveMaterial(matName))));
      mesh.name = `merged_${key}`;
      this.scene.add(mesh);
      this.inZone(zone, mesh);
    }
    for (const [id, geos] of letters) {
      const g = mergeGeometries(geos);
      geos.forEach((x) => x.dispose());
      const s = this.signs.get(id)!;
      if (!g) continue;
      const mesh = new THREE.Mesh(this.track(g), this.track(new THREE.MeshBasicMaterial({ map: s.texture, color: new THREE.Color(s.level, s.level, s.level), transparent: true })));
      mesh.name = `letters_${id}`;
      this.scene.add(mesh);
      this.inZone('dc_hall', mesh);
    }
    this.scene.add(root);
    for (const [holder, tube] of lit) holder.attach(tube);

    for (const d of meta.doors) {
      const obj = root.getObjectByName(d.mesh);
      if (!obj) throw new Error(`datacenter.glb has no door ${d.mesh}`);
      const home = obj.position.clone();
      const slide = new THREE.Vector3(...d.slide);
      this.doors.set(d.id, { move: (a) => obj.position.copy(home).addScaledVector(slide, a), open: 0 });
    }
    const cam = gltf.cameras.find((c) => c.name === 'Cam_StyleFrame') as THREE.PerspectiveCamera | undefined;
    if (cam) {
      cam.updateMatrixWorld(true);
      cam.getWorldPosition(this.styleFrame.position);
      cam.getWorldQuaternion(this.styleFrame.quaternion);
      this.styleFrame.fov = cam.fov;
    }
    this.addFan(blades);
    this.addRackLights();
    this.addGlows();
    this.addCones();
    this.addMist();
    this.addDust();
    this.applyRelay(-1);
  }

  /** Uploads every texture now, so opening a door for the first time doesn't stutter. */
  warm(renderer: THREE.WebGLRenderer): void {
    for (const t of new Set(this.textures)) renderer.initTexture(t);
  }

  setDoor(id: string, amount: number): void {
    const d = this.doors.get(id);
    if (!d) return;
    d.open = amount;
    d.move(amount);
  }

  /**
   * Shows a world flag's effect. `animate`: it happens now, in front of the player; else it
   * is simply how the place is (a save loading). Unknown flags belong to the other location.
   */
  react(flag: string, animate: boolean): void {
    if (this.flags.has(flag)) return;
    this.flags.add(flag);
    const up = RACKS_UP[flag];
    if (up !== undefined) {
      if (animate) this.waking.push({ up, delay: flag === 'relay-ours' ? 3 : 0.4, step: RACK_STEP[flag]! });
      else this.wakeRacks(up, -Infinity, 0);
    }
    if (flag === 'tape-ready' || flag === 'tape-taken') this.showCartridge(this.flags.has('tape-ready') && !this.flags.has('tape-taken'));
    if (flag === 'wall-live') this.wallOn();
    if (flag === 'relay-ours') this.relay = animate ? { mode: 'run', t0: -1, prev: -1 } : { mode: 'done', t0: 0, prev: 0 };
  }

  /** What is showing (tests). */
  get reactions(): { racks: number; relay: string; wall: boolean; cartridge: boolean } {
    return {
      racks: this.wakeAt.filter((w) => w <= this.now).length,
      relay: this.relay.mode,
      wall: this.flags.has('wall-live'),
      cartridge: this.cartridge?.visible ?? false,
    };
  }

  private wakeRacks(count: number, from: number, step: number): void {
    let k = 0;
    for (const i of this.order.slice(0, count)) {
      if (this.wakeAt[i] === -Infinity) continue;
      const at = Math.min(this.wakeAt[i]!, from + k++ * step);
      this.wakeAt[i] = at;
      if (at > 0 && !this.asleep.includes(i)) this.asleep.push(i);
    }
    for (const { screen } of this.screens) {
      if (screen.kind !== 'rackmap') continue;
      screen.racksUp = Math.max(screen.racksUp, count);
      screen.refresh(this.now);
    }
  }

  /** The cartridge, half out of the drive's slot, with a cyan edge: something to take. */
  private showCartridge(on: boolean): void {
    const at = this.meta.interactables.find((i) => i.id === 'dc_drive');
    if (!this.cartridge && on && at) {
      const g = new THREE.Group();
      const shell = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.1, 0.024, 0.11)), this.track(new THREE.MeshBasicMaterial({ color: '#2b3440' })));
      const edge = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.006, 0.026, 0.112)), this.track(new THREE.MeshBasicMaterial({ color: new THREE.Color(PALETTE.cyan).multiplyScalar(1.8) })));
      edge.position.x = -0.052;
      const glow = new THREE.Sprite(this.track(new THREE.SpriteMaterial({ map: this.track(haloTexture(32)), color: PALETTE.cyan, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })));
      glow.scale.set(0.5, 0.4, 1);
      glow.position.x = -0.07;
      g.add(shell, edge, glow);
      g.position.set(-9.14, 0.9, -18.75); // the slot of the drive on the desk (datacenter.py, tape_drive)
      const holder = new THREE.Group();
      holder.add(g);
      this.scene.add(holder);
      this.inZone('dc_tape', holder);
      holder.visible = this.drawn.has('dc_tape');
      this.cartridge = g;
    }
    if (this.cartridge) this.cartridge.visible = on;
  }

  private wallOn(): void {
    for (const { screen } of this.screens) {
      if (screen.kind !== 'doors') continue;
      screen.awake = true;
      screen.refresh(this.now);
    }
  }

  /** Light, bakes and colours of the relay's timeline. */
  private relayNow: RelayState = relayState(-1);
  private applyRelay(e: number): void {
    const s = (this.relayNow = relayState(e, this.reducedMotion));
    for (const [name, b] of this.baked) {
      const hall = name.startsWith('Static_dc_hall');
      const vault = name === 'Static_dc_vault';
      if (!hall && !vault) continue;
      const want = (hall ? s.hallRestored : s.vaultRestored) && b.maps.has('restored') ? 'restored' : 'base';
      if (want !== b.variant) {
        for (const m of b.mats) m.lightMap = b.maps.get(want)!;
        b.variant = want;
      }
      for (const m of b.mats) m.lightMapIntensity = LIGHTMAP_INTENSITY * (hall ? s.hall : s.vault);
    }
    for (const c of this.coreColours) c.color.copy(s.ours > 0 ? c.cyan : c.magenta);
    for (const [name, r] of this.restored) {
      const l = s.strips[name] ?? 0;
      r.mesh.visible = l > 0.01;
      r.mat.color.copy(r.base).multiplyScalar(l);
      r.halo?.(l);
    }
    if (s.ours > 0) {
      for (const { screen, wall } of this.screens) {
        if (!wall || screen.kind !== 'nexus' || screen.ours) continue;
        screen.ours = true;
        screen.refresh(this.now);
      }
    }
  }

  update(t: number, eye?: { x: number; z: number }): void {
    this.now = t;
    for (const w of this.waking.splice(0)) this.wakeRacks(w.up, t + w.delay, w.step);
    if (this.asleep.length) {
      this.asleep = this.asleep.filter((i) => {
        if (t < this.wakeAt[i]!) return true;
        this.onEvent?.(`rack:${i}`);
        return false;
      });
    }
    if (this.relay.mode === 'run') {
      if (this.relay.t0 < 0) this.relay.t0 = t;
      const e = t - this.relay.t0;
      for (const n of crossed(RELAY_EVENTS, this.relay.prev, e)) this.onEvent?.(n);
      this.relay.prev = e;
      if (e > 6.2) this.relay.mode = 'done';
      this.applyRelay(e);
    } else if (this.relay.mode === 'done' && this.relayNow.ours < 1) this.applyRelay(Infinity);
    if (eye) {
      const here = zoneAt(this.meta.zones, eye.x, eye.z)?.id ?? null;
      if (here !== this.here) applyDrawOrder(this.solid, (this.here = here));
      this.show(visibleZones(here, (id) => (this.doors.get(id)?.open ?? 0) > 0.001));
    }
    for (const s of this.screens) if (this.drawn.has(s.zone)) s.screen.update(t);
    const strip = this.reducedMotion ? 0.9 : stripFlicker(t);
    const failing = this.flags.has('valve-closed') && this.relay.mode === 'off';
    const beat = this.reducedMotion ? 0.9 : failing ? failingPulse(t) : wardenPulse(t);
    const core = this.relayNow.ours > 0 ? this.relayNow.ours * (0.85 + 0.15 * beat) : this.relayNow.warden * (this.relay.mode === 'off' ? beat : 1);
    const steady = this.relayNow.hallRestored; // the failing strip gets clean power again
    for (const p of this.pulsing) p.apply(p.kind === 'strip' ? (steady ? 1 : strip) : p.kind === 'core' ? core : Math.max(this.relayNow.warden, this.relayNow.ours));
    if (this.fan && !this.reducedMotion) this.fan.rotation.x = t * 0.7; // (loop C has its own pump: this one never knew)
    this.updateLeds(t);
    if (this.reducedMotion) return;
    for (const [i, m] of this.mist.entries()) m.offset.set(t * 0.006 * (i ? -1 : 1), t * 0.011);
    for (const d of this.dust) {
      if (!this.drawn.has(d.zone)) continue;
      const p = d.points.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = p.array as Float32Array;
      for (let i = 0; i < arr.length; i += 3) {
        arr[i] = d.base[i]! + Math.sin(t * 0.17 + i) * 0.14;
        // cold air sinks: the Hideout's dust rises, this falls
        arr[i + 1] = d.min + ((((d.base[i + 1]! - d.min - t * 0.03 + Math.sin(t * 0.26 + i * 0.7) * 0.05) % d.height) + d.height) % d.height);
        arr[i + 2] = d.base[i + 2]! + Math.cos(t * 0.13 + i) * 0.14;
      }
      p.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
    this.textures = [];
    this.leds?.mesh.dispose();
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

  /** The room a loose part belongs to (parts in a wall or doorway belong to the hall). */
  private zoneOf(p: THREE.Vector3): string {
    return zoneAt(this.meta.zones, p.x, p.z)?.id ?? 'dc_hall';
  }

  private addScreen(obj: THREE.Mesh, src: string, zone: string, canAnimate: boolean): boolean {
    const wall = obj.name.includes('_vw');
    const kind = wall && src === 'screen_dead' ? 'doors' : (SCREEN_KINDS.find((k) => src === `screen_${k}`) ?? 'dead');
    const animated = kind !== 'dead' && kind !== 'doors' && canAnimate && !this.reducedMotion;
    const size = new THREE.Box3().setFromObject(obj).getSize(new THREE.Vector3());
    const aspect = Math.max(0.5, Math.min(4, Math.max(size.x, size.z) / Math.max(0.05, size.y)));
    const screen = new LiveScreen(kind, 256, aspect, this.screens.length, animated);
    this.screens.push({ screen, zone, wall });
    this.textures.push(this.track(screen.texture));
    obj.material = this.track(new THREE.MeshBasicMaterial({ map: screen.texture, color: new THREE.Color(1.3, 1.3, 1.3) }));
    this.track(obj.geometry);
    this.stats.screens++;
    if (animated) this.stats.animatedScreens++;
    return animated;
  }

  /** The third cooling unit's fan, still turning on whatever power is left. */
  private addFan(blades: THREE.Mesh[]): void {
    const at = this.markers.get('fx_fan');
    if (!at || !blades.length) return;
    this.fan = new THREE.Group();
    this.fan.position.copy(at);
    this.scene.add(this.fan);
    this.fan.updateMatrixWorld(true);
    for (const b of blades) this.fan.attach(b);
    this.inZone('dc_cool', this.fan);
  }

  /** Indicator lights: a column of blue and white on running racks, one amber on battery ones. */
  private addRackLights(): void {
    this.order = wakeOrder(this.meta.racks);
    this.wakeAt = this.meta.racks.map((r) => (r.state === 'live' ? -Infinity : Infinity));
    const all = this.meta.racks.flatMap((r, i) => [...ledColumn(i, 'live'), ...(r.state === 'battery' ? ledColumn(i, 'battery') : [])].map((l) => ({ ...l, rack: r, i, bar: false })));
    // a running rack also has a thin blue line down one edge: it can be told from a dead one along the whole aisle
    this.meta.racks.forEach((rack, i) => all.push({ y: 1.1, side: -0.272, colour: 'line', phase: 0, rack, i, bar: true }));
    if (!all.length) return;
    const geo = this.track(new THREE.PlaneGeometry(0.026, 0.012));
    const mesh = new THREE.InstancedMesh(geo, this.track(new THREE.MeshBasicMaterial({ color: '#ffffff' })), all.length);
    mesh.name = 'rack_leds';
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    const tall = new THREE.Vector3(0.7, 125, 1); // the same small quad: 18 mm wide, 1.5 m tall
    const colours = { blue: new THREE.Color('#6ea2ff').multiplyScalar(2.6), white: new THREE.Color('#dbe9ff').multiplyScalar(2.2), line: new THREE.Color('#2f74ff').multiplyScalar(1.5), amber: new THREE.Color(PALETTE.amber).multiplyScalar(2.6) };
    const base: THREE.Color[] = [];
    all.forEach((l, i) => {
      const f = l.rack.facing;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (f * Math.PI) / 2);
      m.compose(new THREE.Vector3(l.rack.pos[0] + f * 0.006, l.y, l.rack.pos[2] + l.side), q, l.bar ? tall : one);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, colours[l.colour]);
      base.push(colours[l.colour]);
    });
    mesh.computeBoundingSphere();
    this.scene.add(mesh);
    this.inZone('dc_hall', mesh);
    this.leds = { mesh, base, phase: all.map((l) => l.phase), rack: all.map((l) => l.i), amber: all.map((l) => l.colour === 'amber'), bar: all.map((l) => l.bar) };
    this.updateLeds(0, true);
    this.stats.leds = all.length;
  }

  private updateLeds(t: number, force = false): void {
    if (!this.leds || (!force && t < this.nextLeds) || (!force && !this.drawn.has('dc_hall'))) return;
    this.nextLeds = t + 0.16; // about six updates a second: activity, not a strobe
    const c = new THREE.Color();
    const { mesh, base, phase, rack, amber, bar } = this.leds;
    for (let i = 0; i < base.length; i++) {
      const p = phase[i]!;
      const since = t - this.wakeAt[rack[i]!]!;
      const running = since >= 0;
      let on = 0;
      if (amber[i]) on = running ? 0 : this.reducedMotion ? 0.7 : 0.3 + 0.7 * Math.max(0, Math.sin(t * 1.4 + p * 9));
      else if (bar[i]) on = running ? (since < 0.4 && !this.reducedMotion ? 2 : 1) : 0;
      else if (running && since < 0.5 && !this.reducedMotion) on = 1; // all at once as it starts, then its own rhythm
      else if (running) on = this.reducedMotion ? 0.85 : 0.35 + 0.65 * (Math.sin(t * (1.1 + p * 2.3) + p * 40) > -0.2 ? 1 : 0);
      mesh.setColorAt(i, c.copy(base[i]!).multiplyScalar(on));
    }
    mesh.instanceColor!.needsUpdate = true;
  }

  private addGlows(): void {
    const halo = this.track(haloTexture(64));
    const glow = this.preset.bloom ? 0.55 : 1;
    const reach = this.preset.bloom ? 1 : 1.3;
    const list: { at: string; color: string; size: [number, number]; opacity: number; follow?: 'strip' | 'core' }[] = [
      { at: 'fx_core', color: PALETTE.magenta, size: [3.6, 3.6], opacity: 0.62, follow: 'core' },
      { at: 'fx_vault_glow', color: PALETTE.magenta, size: [7, 4], opacity: 0.16, follow: 'core' },
      { at: 'fx_strip_flick', color: '#cfe3ff', size: [1.7, 1.1], opacity: 0.55, follow: 'strip' },
      { at: 'fx_cart', color: PALETTE.cyan, size: [1.5, 1.2], opacity: 0.34 },
      { at: 'fx_noc_screen', color: PALETTE.cyan, size: [1.1, 0.9], opacity: 0.3 },
      { at: 'fx_amber_cool', color: PALETTE.amber, size: [1.1, 1.1], opacity: 0.6 },
    ];
    for (const g of list.slice(0, this.preset.maxSprites)) {
      const pos = this.markers.get(g.at);
      if (!pos) continue;
      const opacity = g.opacity * glow;
      const mat = this.track(new THREE.SpriteMaterial({ map: halo, color: g.color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      const sp = new THREE.Sprite(mat);
      sp.position.copy(pos);
      sp.scale.set(g.size[0] * reach, g.size[1] * reach, 1);
      this.scene.add(sp);
      this.inZone(this.zoneOf(pos), sp);
      this.stats.sprites++;
      if (g.follow) this.pulsing.push({ kind: g.follow, apply: (l) => (mat.opacity = opacity * l) });
      if (g.follow === 'core') this.coreColours.push({ color: mat.color, magenta: mat.color.clone(), cyan: new THREE.Color(PALETTE.cyan) });
    }
    // every steady ceiling strip has the same halo: one draw call per room for all of them
    const strips = new Map<string, (HaloSpot & { restored?: string })[]>();
    for (const [name, at] of this.markers) {
      const back = name.startsWith('fx_on_') ? name.slice(6) : undefined;
      if (back === undefined && (!name.startsWith('fx_strip_') || name === 'fx_strip_flick')) continue;
      const zone = back === undefined ? this.zoneOf(at) : 'dc_hall';
      (strips.get(zone) ?? strips.set(zone, []).get(zone)!).push({ at, size: [1.7 * reach, 1.1 * reach], opacity: 0.5 * glow, restored: back });
    }
    for (const [zone, spots] of strips) {
      const batch = this.track(new HaloBatch(halo, '#cfe3ff', spots));
      this.scene.add(batch.mesh);
      this.inZone(zone, batch.mesh);
      this.stats.sprites += spots.length;
      spots.forEach((s, i) => {
        const r = s.restored === undefined ? undefined : this.restored.get(s.restored);
        if (r) r.halo = (l) => batch.set(i, l);
      });
    }
    // the ceiling strip mirrored in the coolant puddle: a long soft streak, not a real reflection
    const puddle = this.markers.get('fx_puddle');
    if (puddle) {
      const mat = this.track(new THREE.MeshBasicMaterial({ map: halo, color: '#b9d2f6', transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false }));
      const streak = new THREE.Mesh(this.track(new THREE.PlaneGeometry(1.7, 0.55)), mat);
      streak.rotation.x = -Math.PI / 2;
      streak.position.set(puddle.x + 0.25, puddle.y, puddle.z);
      this.scene.add(streak);
      this.inZone('dc_cool', streak);
    }
    // the failing strip's light on the floor: the bake holds it steady, this pool blinks with it
    const strip = this.markers.get('fx_strip_flick');
    if (strip) {
      const mat = this.track(new THREE.MeshBasicMaterial({ map: halo, color: '#a9c6ee', transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false }));
      const pool = new THREE.Mesh(this.track(new THREE.PlaneGeometry(3.4, 5)), mat);
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(strip.x, 0.012, strip.z);
      this.scene.add(pool);
      this.inZone('dc_hall', pool);
      this.pulsing.push({ kind: 'strip', apply: (l) => (mat.opacity = 0.2 * l) });
    }
  }

  /** Faint shafts of light in the haze under a few strips (ART_BIBLE section 3, "faked light"). */
  private addCones(): void {
    const tex = this.track(coneTexture());
    const low = this.preset.id === 'low';
    const n = low ? 2 : 4;
    const strength = low ? 0.17 : 0.11; // Low draws only the far sides: half the see-through pixels
    for (const name of CONES.slice(0, n)) {
      const at = this.markers.get(name);
      if (!at) continue;
      const mat = this.track(new THREE.MeshBasicMaterial({ map: tex, color: '#bcd6ff', transparent: true, opacity: strength, blending: THREE.AdditiveBlending, depthWrite: false, side: low ? THREE.BackSide : THREE.DoubleSide }));
      const cone = new THREE.Mesh(this.track(shaftGeometry(0.1, 0.75, 1.1, 1.7, 3.1)), mat);
      cone.position.copy(at);
      cone.name = `cone_${name}`;
      this.scene.add(cone);
      this.inZone('dc_hall', cone);
      if (name === 'fx_strip_flick') this.pulsing.push({ kind: 'strip', apply: (l) => (mat.opacity = strength * l) });
    }
  }

  /** Cold air lying on the floor. Medium and High only: it covers a lot of pixels for a mood. */
  private addMist(): void {
    if (this.preset.id === 'low') return;
    for (const [name, w, d, zone] of [['fx_mist_hall', 3, 15, 'dc_hall'], ['fx_mist_cool', 5.4, 6.4, 'dc_cool']] as const) {
      const at = this.markers.get(name);
      if (!at) continue;
      const tex = this.track(mistTexture());
      tex.repeat.set(w / 5, d / 5);
      this.mist.push(tex);
      const mat = this.track(new THREE.MeshBasicMaterial({ map: tex, color: '#9db9dc', transparent: true, opacity: 0.16, depthWrite: false }));
      const plane = new THREE.Mesh(this.track(new THREE.PlaneGeometry(w, d)), mat);
      plane.rotation.x = -Math.PI / 2;
      plane.position.set(at.x, 0.22, at.z);
      plane.renderOrder = 3;
      this.scene.add(plane);
      this.inZone(zone, plane);
    }
  }

  private addDust(): void {
    const halo = this.track(haloTexture(32));
    const total = Math.min(this.preset.maxParticles, 800);
    const volumes: [string, string, [number, number, number], number][] = [
      ['fx_dust_hall', 'dc_hall', [14, 3.8, 17], 0.62], ['fx_dust_noc', 'dc_noc', [5.4, 2.6, 6.4], 0.12],
      ['fx_dust_cool', 'dc_cool', [5.4, 3.6, 6.4], 0.13], ['fx_dust_tape', 'dc_tape', [5.4, 2.8, 5.6], 0.13],
    ];
    let seed = 41;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (const [name, zone, size, share] of volumes) {
      const c = this.markers.get(name);
      if (!c) continue;
      const n = Math.round(total * share);
      const base = new Float32Array(n * 3);
      const min = c.y - size[1] / 2;
      for (let i = 0; i < n; i++) base.set([c.x + (rand() - 0.5) * size[0], min + rand() * size[1], c.z + (rand() - 0.5) * size[2]], i * 3);
      const geo = this.track(new THREE.BufferGeometry());
      geo.setAttribute('position', new THREE.BufferAttribute(base.slice(), 3));
      geo.boundingSphere = new THREE.Sphere(c.clone(), Math.hypot(...size) / 2 + 0.3);
      const mat = this.track(new THREE.PointsMaterial({ map: halo, size: 0.032, color: '#a9c2e4', transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false }));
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

/** Four slanted sides from a strip (half sizes x0 × z0) down to a wider base, uv v = 0 at the top. */
function shaftGeometry(x0: number, z0: number, x1: number, z1: number, height: number): THREE.BufferGeometry {
  const top = [[-x0, -z0], [x0, -z0], [x0, z0], [-x0, z0]] as const;
  const low = [[-x1, -z1], [x1, -z1], [x1, z1], [-x1, z1]] as const;
  const pos: number[] = [];
  const uv: number[] = [];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const p = [[...top[i]!, 0], [...low[i]!, 1], [...low[j]!, 1], [...top[i]!, 0], [...low[j]!, 1], [...top[j]!, 0]] as const;
    const u = [0, 0, 1, 0, 1, 1];
    p.forEach(([x, z, down], k) => {
      pos.push(x!, -down! * height, z!);
      uv.push(u[k]!, 1 - down!);
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

function canvas2d(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

/** Bright at the strip, gone before the floor, soft at both sides so no edge shows. */
function coneTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas2d(32, 64);
  const img = ctx.createImageData(32, 64);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 32; x++) {
      const v = (1 - y / 63) ** 1.7 * Math.sin((Math.PI * (x + 0.5)) / 32);
      img.data.set([255 * v, 255 * v, 255 * v, 255], (y * 32 + x) * 4);
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Tileable soft wisps with alpha (sums of sines on a torus: seamless by construction). */
function mistTexture(): THREE.CanvasTexture {
  const n = 128;
  const [c, ctx] = canvas2d(n, n);
  const img = ctx.createImageData(n, n);
  const T = (Math.PI * 2) / n;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const v = Math.sin(x * T + 1.7 * Math.sin(y * T)) * 0.5 + Math.sin(y * T * 2 + 1.3 * Math.sin(x * T * 2 + 1)) * 0.35 + Math.sin((x + y) * T * 3 + 2) * 0.15;
      const a = Math.max(0, Math.min(1, 0.45 + 0.6 * v)) ** 1.6;
      img.data.set([235, 243, 255, 255 * a], (y * n + x) * 4);
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
