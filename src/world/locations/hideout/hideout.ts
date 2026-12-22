/**
 * The Underground Hideout: six rooms and the service corridor beyond the hatch,
 * baked in Blender by tools/blender/hideout.py.
 *
 * Loads hideout.glb + hideout-meta.json and adds what can't be baked: live screens, ECHO's
 * breathing core, the holo-table hologram, halos, the flickering stairwell bulb, red
 * emergency beacons, the NEXUS seal, dust and fog. Static surfaces use only their lightmaps,
 * so the lit look is identical on every preset (Low loads half-size lightmaps).
 *
 * Doors are separate meshes with their own lightmaps; slide() moves them.
 *
 * World reactions: rooms dim on battery and come back room by room when the generator runs
 * (Mission 2), with the bay switching to its "powered" bake; the workshop shutter rolls up; the
 * crew board shows a live note (Mission 3); the relay mast rises and the city map lights up
 * (Mission 4); the NEXUS seal dies and the hatch room switches to its "hatch open" bake
 * (Mission 5). Timelines live in reactions.ts.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { QualityPreset } from '../../../engine/quality';
import { emissiveMaterial, LIGHTMAP_INTENSITY, staticMaterial } from '../../kit/materials';
import { hologramMaterial, standbyCityHologram, tickHologram } from '../../kit/hologram';
import { LiveScreen, type ScreenKind } from '../../kit/screens';
import { haloTexture } from '../../kit/procedural-textures';
import { PALETTE } from '../../kit/palette';
import { applyDrawOrder, type Ordered } from '../../kit/draw-order';
import { loadBakedLocation } from '../../kit/baked-location';
import { zoneAt, type HideoutMeta } from './meta';
import { crossed, hatchState, HATCH_EVENTS, powerState, POWER_EVENTS } from './reactions';

import { BREAKERS, MAST, OPS_BOARD, PASSAGE, SHUTTER } from './layout';

const SCREEN_KINDS: ScreenKind[] = ['code', 'diag', 'nexus', 'echo', 'dead'];
/** Emissive parts that animate keep their own material; everything else is merged per zone. */
const ANIMATED_EMISSIVE = /^emit_(core_ring|bulb_stair|bulb_genlamp|beacon|seal)/;

export type LightKind = 'flicker' | 'beacon' | 'seal' | 'genlamp';

export interface HideoutStats {
  screens: number;
  animatedScreens: number;
  sprites: number;
  dust: number;
  mergedEmissive: number;
}

interface Flicker {
  mat: THREE.MeshBasicMaterial;
  base: THREE.Color;
  sprite: THREE.SpriteMaterial | null;
  spriteBase: number;
  kind: LightKind;
  phase: number;
  name: string;
  zone: string;
}

/** A world reaction in progress: world time it started (-1: starts next frame), or done/not yet. */
type Anim = { mode: 'off' } | { mode: 'run'; t0: number; prev: number } | { mode: 'done' };

export class Hideout {
  readonly scene = new THREE.Scene();
  /** The reference composition from Blender (position + orientation + fov). */
  readonly styleFrame = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), fov: 60 };
  meta!: HideoutMeta;
  readonly stats: HideoutStats = { screens: 0, animatedScreens: 0, sprites: 0, dust: 0, mergedEmissive: 0 };

  /** Effect markers from the glTF (fx_* empties), world positions. */
  readonly markers = new Map<string, THREE.Vector3>();
  private doors = new Map<string, (amount: number) => void>();
  /** Lightmapped materials by baked object (Static_<zone> / Door_<id>), the room each lights, and its bakes. */
  private baked = new Map<string, { zone: string; mats: THREE.MeshLambertMaterial[]; maps: Map<string, THREE.Texture>; variant: string }>();
  /** Steady glows (merged bulbs, halos) by room, dimmed with the room's light. */
  private zoneGlows = new Map<string, { mat: THREE.MeshBasicMaterial; base: THREE.Color }[]>();
  private zoneSprites = new Map<string, { mat: THREE.SpriteMaterial; base: number }[]>();
  private power: Anim = { mode: 'off' };
  private hatch: Anim = { mode: 'off' };
  private crew: Anim = { mode: 'off' };
  private relay: Anim = { mode: 'off' };
  private crewNote: { mat: THREE.MeshBasicMaterial; sprite: THREE.SpriteMaterial } | null = null;
  private mast: { tube: THREE.Object3D[]; tip: THREE.MeshBasicMaterial; tipSprite: THREE.SpriteMaterial | null } | null = null;
  private traffic: { points: THREE.Points; mat: THREE.PointsMaterial; base: Float32Array } | null = null;
  private breakerLever: THREE.Object3D | null = null;
  private opsBoard: { canvas: HTMLCanvasElement; tex: THREE.CanvasTexture } | null = null;
  private breakerLeds: THREE.MeshBasicMaterial[] = [];
  /** Timeline events of the reactions (sounds, the shutter, the hatch door), for the controller. */
  onEvent: ((reaction: 'power' | 'hatch', name: string) => void) | null = null;
  /** Baked surfaces, drawn nearest room first. */
  private solid: Ordered[] = [];
  private here: string | null | undefined = undefined;
  private screens: LiveScreen[] = [];
  private coreRings: THREE.MeshBasicMaterial[] = [];
  private coreBase = new THREE.Color();
  private flickers: Flicker[] = [];
  private holoMat = hologramMaterial(PALETTE.cyan, 0.32);
  private holo: THREE.Group | null = null;
  private dust: { points: THREE.Points; base: Float32Array; box: THREE.Box3 }[] = [];
  /** ECHO awake (Mission 1's world reaction): 0 → 1 as it powers up. */
  private echoWake = 0;
  private echoTarget = 0;
  private echoHolo: THREE.Group | null = null;
  private echoHoloMat = hologramMaterial(PALETTE.cyan, 0.5);
  private wakeStart = -1;
  private disposables: { dispose(): void }[] = [];

  constructor(private readonly preset: QualityPreset, private readonly reducedMotion = false) {}

  async load(baseUrl: string, onProgress?: (fraction: number) => void): Promise<void> {
    const { meta, gltf, lightmaps, variants } = await loadBakedLocation(baseUrl, { scene: 'hideout.glb', meta: 'hideout-meta.json' }, this.preset, onProgress);
    this.meta = meta;
    for (const vs of variants.values()) for (const t of vs.values()) this.disposables.push(t);
    // which room each baked object lights (doors: the room of their interactable, else where they stand)
    const bakedZone = (name: string): string => {
      if (name.startsWith('Static_')) return name.slice(7);
      const door = this.meta.doors.find((d) => d.mesh === name);
      const it = door && this.meta.interactables.find((i) => i.id === door.id);
      return it?.zone ?? 'none';
    };
    for (const [mesh, vs] of variants) this.baked.set(mesh, { zone: bakedZone(mesh), mats: [], maps: vs, variant: 'base' });

    this.scene.background = new THREE.Color('#05070b');
    this.scene.fog = new THREE.FogExp2('#0b0f17', 0.05);

    const root = gltf.scene;
    root.updateMatrixWorld(true);
    const staticMats = new Map<string, THREE.Material>();
    const emissive = new Map<string, THREE.MeshBasicMaterial>();
    const fx = new Map<string, THREE.Vector3>();
    const toMerge = new Map<string, THREE.BufferGeometry[]>();
    const removeLater: THREE.Object3D[] = [];
    let animatedLeft = this.preset.maxAnimatedScreens;
    let screenIndex = 0;

    /** The baked object (Static_<zone> or Door_<id>) a mesh belongs to. */
    const owner = (o: THREE.Object3D): string | null => {
      for (let p: THREE.Object3D | null = o; p; p = p.parent) if (lightmaps.has(p.name)) return p.name;
      return null;
    };
    const emissiveFor = (name: string) => {
      let m = emissive.get(name);
      if (!m) {
        m = this.track(emissiveMaterial(name));
        emissive.set(name, m);
      }
      return m;
    };

    root.traverse((obj) => {
      if (obj.name.startsWith('fx_') || obj.name === 'spawn') fx.set(obj.name, obj.getWorldPosition(new THREE.Vector3()));
      if (!(obj instanceof THREE.Mesh)) return;
      const srcName = (obj.material as THREE.Material).name || '';
      const baked = owner(obj);
      if (baked) {
        const key = `${baked}|${srcName}`;
        let mat = staticMats.get(key);
        if (!mat) {
          mat = this.track(staticMaterial(srcName, lightmaps.get(baked)!, this.preset));
          staticMats.set(key, mat);
          this.baked.get(baked)?.mats.push(mat as THREE.MeshLambertMaterial);
        }
        obj.material = mat;
        this.disposables.push(obj.geometry);
        if (baked.startsWith('Static_')) this.solid.push({ mesh: obj, zone: baked.slice(7), surface: srcName });
      } else if (obj.name.startsWith('unlit_')) {
        // Thin dark cables: not lightmapped (they wasted lightmap space and are near-black anyway).
        // Merged per zone and colour into one draw call each.
        this.queueMerge(toMerge, obj, `unlit:${srcName}`);
        removeLater.push(obj);
      } else if (srcName.startsWith('screen_')) {
        this.makeScreen(obj, srcName, animatedLeft > 0, screenIndex++);
        if (this.screens.at(-1)?.animated) animatedLeft--;
      } else if (obj.name.startsWith('emit_') || srcName.startsWith('emit_')) {
        if (ANIMATED_EMISSIVE.test(obj.name)) {
          const mat = this.track(emissiveFor(srcName).clone());
          obj.material = mat;
          this.disposables.push(obj.geometry);
          if (obj.name.startsWith('emit_core_ring')) this.coreRings.push(mat);
          else {
            const n = obj.name;
            const kind: LightKind = n.startsWith('emit_bulb_stair') ? 'flicker' : n.startsWith('emit_beacon') ? 'beacon' : n.startsWith('emit_bulb_genlamp') ? 'genlamp' : 'seal';
            const at = obj.getWorldPosition(new THREE.Vector3());
            const zone = zoneAt(this.meta.zones, at.x, at.z)?.id ?? 'none';
            this.flickers.push({ mat, base: mat.color.clone(), sprite: null, spriteBase: 0, kind, phase: this.flickers.length * 1.7, name: n, zone });
          }
        } else {
          // Static glow: merge with the rest of its colour in the same zone (one draw call each).
          this.queueMerge(toMerge, obj, srcName);
          removeLater.push(obj);
        }
      } else {
        // Anything else (should not happen): give it a plain lightmap-free surface so it's visible.
        obj.material = this.track(new THREE.MeshLambertMaterial({ color: '#555b66' }));
      }
    });
    for (const o of removeLater) o.removeFromParent();
    for (const [key, geos] of toMerge) {
      const merged = mergeGeometries(geos.map((g) => (g.index ? g.toNonIndexed() : g)));
      geos.forEach((g) => g.dispose());
      if (!merged) continue;
      const [matName, zone] = key.split('|') as [string, string];
      let mat: THREE.MeshBasicMaterial;
      if (matName.startsWith('unlit:')) mat = this.track(unlitMaterial(matName.slice(6)));
      else {
        // one material per room, so a room's glows dim with its light (same draw calls as before)
        mat = this.track(emissiveFor(matName).clone());
        (this.zoneGlows.get(zone) ?? this.zoneGlows.set(zone, []).get(zone)!).push({ mat, base: mat.color.clone() });
      }
      const mesh = new THREE.Mesh(this.track(merged), mat);
      mesh.name = `merged_${key}`;
      this.scene.add(mesh);
      this.stats.mergedEmissive++;
    }
    if (this.coreRings[0]) this.coreBase.copy(this.coreRings[0].color);
    this.scene.add(root);

    // ---- doors
    for (const d of this.meta.doors) {
      const obj = root.getObjectByName(d.mesh);
      if (!obj) throw new Error(`hideout.glb has no door ${d.mesh}`);
      const home = obj.position.clone();
      const slide = new THREE.Vector3(...d.slide);
      this.doors.set(d.id, (a) => obj.position.copy(home).addScaledVector(slide, a));
    }
    // the NEXUS seal is mounted on the hatch: it rides with it
    const hatchLeaf = root.getObjectByName('Door_hatch');
    if (hatchLeaf) for (const f of this.flickers) if (f.kind === 'seal') hatchLeaf.attach(root.getObjectByName(f.name)!);
    this.addShutter();
    this.addBreakerLevers();
    this.addMast();
    this.addOpsBoard();
    this.addPassageDoor();

    // ---- reference camera
    const cam = gltf.cameras.find((c) => c.name === 'Cam_StyleFrame') as THREE.PerspectiveCamera | undefined;
    if (cam) {
      cam.updateMatrixWorld(true);
      cam.getWorldPosition(this.styleFrame.position);
      cam.getWorldQuaternion(this.styleFrame.quaternion);
      this.styleFrame.fov = cam.fov;
    }

    for (const [k, v] of fx) this.markers.set(k, v.clone());
    this.addGlows(fx, hatchLeaf ?? null);
    this.addHologram(fx);
    this.addDust(fx);
    this.applyReactions(-1, Infinity);
  }

  /** Animated lights by glTF object name, with the timing phase the visuals use (for sound sync). */
  get animatedLights(): { name: string; kind: LightKind; phase: number }[] {
    return this.flickers.map((f) => ({ name: f.name, kind: f.kind, phase: f.phase }));
  }

  /**
   * ECHO wakes (Mission 1). With `animate`, it powers up over about three seconds: the core
   * flickers then steadies brighter, its screen switches to ACTIVE, and its hologram sigil
   * fades in above the console. Without, it is simply awake (loading a save).
   */
  setEchoAwake(on: boolean, animate = true): void {
    this.echoTarget = on ? 1 : 0;
    if (!animate) this.echoWake = this.echoTarget;
    this.wakeStart = -1;
    for (const sc of this.screens) {
      if (sc.kind === 'echo') {
        sc.awake = on;
        sc.refresh(0);
      }
    }
    if (on && !this.echoHolo) {
      const at = this.markers.get('fx_echo_holo');
      if (at) {
        const g = new THREE.Group();
        const core = new THREE.Mesh(this.track(new THREE.IcosahedronGeometry(0.13, 1)), this.echoHoloMat);
        const ring1 = new THREE.Mesh(this.track(new THREE.TorusGeometry(0.24, 0.006, 6, 48)), this.echoHoloMat);
        const ring2 = new THREE.Mesh(this.track(new THREE.TorusGeometry(0.3, 0.004, 6, 48)), this.echoHoloMat);
        ring1.rotation.x = Math.PI / 2.4;
        ring2.rotation.x = -Math.PI / 3;
        core.name = 'echoCore';
        ring1.name = 'echoRing1';
        ring2.name = 'echoRing2';
        g.add(core, ring1, ring2);
        g.position.copy(at).add(new THREE.Vector3(0, 0.38, 0));
        g.userData.baseY = g.position.y;
        g.scale.setScalar(animate ? 0.001 : 1);
        this.echoHolo = g;
        this.scene.add(g);
        this.disposables.push(this.echoHoloMat);
      }
    }
  }

  get echoAwake(): boolean {
    return this.echoTarget === 1;
  }

  /** Moves a door leaf (or rolls the shutter): 0 shut … 1 open (eased by the caller). */
  setDoor(id: string, amount: number): void {
    this.doors.get(id)?.(amount);
  }

  /** Mission 2: the generator runs. Animated: the timeline in reactions.ts plays from now. */
  setPowered(animate: boolean): void {
    if (this.power.mode !== 'off') return;
    this.power = animate ? { mode: 'run', t0: -1, prev: -1 } : { mode: 'done' };
  }

  get powered(): boolean {
    return this.power.mode !== 'off';
  }

  /** Mission 5: the seal dies and the hatch room's light changes (the door itself is the controller's). */
  setHatchOpen(animate: boolean): void {
    if (this.hatch.mode !== 'off') return;
    this.hatch = animate ? { mode: 'run', t0: -1, prev: -1 } : { mode: 'done' };
  }

  /** Mission 3: Kestrel's live note glows on the crew board. */
  setCrewLive(animate: boolean): void {
    if (this.crew.mode !== 'off') return;
    this.addCrewNote();
    this.crew = animate ? { mode: 'run', t0: -1, prev: -1 } : { mode: 'done' };
  }

  /** Mission 4: the relay mast rises and the holo-table's city lights up with traffic. */
  setRelayOnline(animate: boolean): void {
    if (this.relay.mode !== 'off') return;
    this.addMast();
    this.addTraffic();
    this.relay = animate ? { mode: 'run', t0: -1, prev: -1 } : { mode: 'done' };
  }

  /** Which reactions are showing (for tests and the debug hooks). */
  get reactions(): { power: string; hatch: string; crew: string; relay: string } {
    return { power: this.power.mode, hatch: this.hatch.mode, crew: this.crew.mode, relay: this.relay.mode };
  }

  /** Seconds into a running reaction; Infinity once done; -1 before it starts. Fires its events. */
  private elapsedOf(a: Anim, t: number, events: readonly (readonly [string, number])[], name: 'power' | 'hatch' | null, total: number): [number, Anim] {
    if (a.mode === 'off') return [-1, a];
    if (a.mode === 'done') return [Infinity, a];
    const t0 = a.t0 < 0 ? t : a.t0;
    const e = t - t0;
    if (name) for (const ev of crossed(events, a.prev, e)) this.onEvent?.(name, ev);
    if (e >= total) {
      if (name) for (const ev of crossed(events, e, Infinity)) this.onEvent?.(name, ev);
      return [Infinity, { mode: 'done' }];
    }
    return [e, { mode: 'run', t0, prev: e }];
  }

  /** Light levels of every room, glows and bakes, from the reactions' timelines. */
  private applyReactions(pe: number, he: number): void {
    const ps = powerState(pe, this.reducedMotion);
    const hs = hatchState(this.hatch.mode === 'off' ? -1 : he, this.reducedMotion);
    const level = (zone: string) => (ps.zones[zone] ?? 1) * (zone === 'gen' ? ps.gen : 1) * (zone === 'hatch' ? hs.room : 1);
    for (const [name, b] of this.baked) {
      const want = name === 'Static_gen' && ps.genPowered ? 'powered' : (name === 'Static_hatch' || name === 'Door_hatch') && hs.open ? 'open' : 'base';
      const map = b.maps.get(want);
      if (want !== b.variant && map) {
        for (const m of b.mats) m.lightMap = map;
        b.variant = want;
      }
      const l = LIGHTMAP_INTENSITY * level(b.zone);
      for (const m of b.mats) m.lightMapIntensity = l;
    }
    for (const [zone, list] of this.zoneGlows) {
      const l = level(zone);
      for (const g of list) g.mat.color.copy(g.base).multiplyScalar(l);
    }
    for (const [zone, list] of this.zoneSprites) {
      const l = level(zone);
      for (const g of list) g.mat.opacity = g.base * l;
    }
    this.lightLevels = { level, genLamp: ps.genLamp, beacons: ps.beacons, seal: hs.seal };
    // breaker C: red (tripped) until thrown, then green like the others; the lever flips up
    const on = this.power.mode !== 'off';
    this.breakerLeds.forEach((m, i) => m.color.set(i === BREAKERS.tripped && !on ? '#ff3a2a' : '#3dff8a').multiplyScalar(i === BREAKERS.tripped && !on ? 1.6 : 0.9));
    if (this.breakerLever) this.breakerLever.rotation.z = on ? -0.55 : 0.55; // up = closed
  }

  private lightLevels: { level: (zone: string) => number; genLamp: number; beacons: number; seal: number } = {
    level: () => 1, genLamp: 0, beacons: 1, seal: 1,
  };

  update(t: number, eye?: { x: number; z: number }): void {
    if (eye) {
      const here = zoneAt(this.meta.zones, eye.x, eye.z)?.id ?? null;
      if (here !== this.here) applyDrawOrder(this.solid, (this.here = here));
    }
    for (const s of this.screens) s.update(t);
    let pe: number;
    let he: number;
    let ce: number;
    let re: number;
    [pe, this.power] = this.elapsedOf(this.power, t, POWER_EVENTS, 'power', 5.2);
    [he, this.hatch] = this.elapsedOf(this.hatch, t, HATCH_EVENTS, 'hatch', 3.6);
    [ce, this.crew] = this.elapsedOf(this.crew, t, [], null, 2);
    [re, this.relay] = this.elapsedOf(this.relay, t, [], null, 3);
    this.applyReactions(pe, he);
    this.updateCrewNote(t, ce);
    this.updateRelay(t, re);
    // ECHO waking: the level climbs over ~3 s, with a few hard flickers on the way (no strobe)
    if (this.echoWake !== this.echoTarget) {
      if (this.wakeStart < 0) this.wakeStart = t;
      const e = Math.min(1, (t - this.wakeStart) / 3);
      this.echoWake = this.echoTarget === 1 ? e : 1 - e;
      if (e >= 1) this.echoWake = this.echoTarget;
    }
    const wake = this.echoWake;
    const stutter = wake > 0 && wake < 1 && !this.reducedMotion && Math.sin(t * 23) > 0.6 ? 0.4 : 1;
    // ECHO's core "breathes": dormant (slow, dim) or awake (quicker, brighter)
    const rate = 1.4 + wake * 1.2;
    const k = this.reducedMotion ? 1 : 0.75 + 0.25 * Math.sin(t * rate);
    const level = (1 + wake * 0.9) * stutter;
    this.coreRings.forEach((m, i) => m.color.copy(this.coreBase).multiplyScalar(level * k * (0.85 + 0.15 * Math.sin(t * 2 * (1 + wake) + i))));
    if (this.echoHolo) {
      const s = this.reducedMotion ? wake : wake * wake * (3 - 2 * wake);
      this.echoHolo.scale.setScalar(Math.max(0.001, s));
      tickHologram(this.echoHoloMat, t, this.reducedMotion);
      if (!this.reducedMotion) {
        this.echoHolo.rotation.y = t * 0.5;
        const c = this.echoHolo.getObjectByName('echoCore');
        if (c) c.rotation.x = t * 0.7;
        const r1 = this.echoHolo.getObjectByName('echoRing1');
        if (r1) r1.rotation.z = t * 0.9;
        this.echoHolo.position.y = (this.echoHolo.userData.baseY as number) + Math.sin(t * 1.3) * 0.02;
      }
    }
    for (const f of this.flickers) {
      let v: number;
      const L = this.lightLevels;
      if (f.kind === 'genlamp') v = L.genLamp;
      else if (this.reducedMotion) v = f.kind === 'flicker' ? 0.85 : 1;
      else if (f.kind === 'flicker') v = bulbFlicker(t, f.phase);
      else if (f.kind === 'beacon') v = beaconLevel(t, f.phase);
      else v = 0.75 + 0.25 * Math.sin(t * 0.9);
      if (f.kind === 'flicker') v *= L.level(f.zone);
      else if (f.kind === 'beacon') v *= L.beacons;
      else if (f.kind === 'seal') v *= L.seal;
      f.mat.color.copy(f.base).multiplyScalar(v);
      if (f.sprite) f.sprite.opacity = f.spriteBase * v;
    }
    tickHologram(this.holoMat, t, this.reducedMotion);
    if (this.holo && !this.reducedMotion) {
      this.holo.rotation.y = t * 0.08;
      const ring = this.holo.getObjectByName('scanRing');
      if (ring) ring.position.y = 0.04 + (Math.sin(t * 0.6) * 0.5 + 0.5) * 0.45;
    }
    if (!this.reducedMotion) {
      for (const d of this.dust) {
        const p = d.points.geometry.getAttribute('position') as THREE.BufferAttribute;
        const arr = p.array as Float32Array;
        const minY = d.box.min.y;
        const h = d.box.max.y - minY;
        for (let i = 0; i < arr.length; i += 3) {
          arr[i] = d.base[i]! + Math.sin(t * 0.21 + i) * 0.12;
          arr[i + 1] = minY + ((((d.base[i + 1]! - minY + t * 0.04 + Math.sin(t * 0.3 + i * 0.7) * 0.06) % h) + h) % h);
          arr[i + 2] = d.base[i + 2]! + Math.cos(t * 0.17 + i) * 0.12;
        }
        p.needsUpdate = true;
      }
    }
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
    this.scene.clear();
  }

  // ---------------------------------------------------------------- pieces

  private makeScreen(obj: THREE.Mesh, srcName: string, canAnimate: boolean, index: number): void {
    if (srcName === 'screen_exit') {
      if (obj.name.startsWith('screen_dc')) {
        // In the shipped bake this sign stands 1 cm inside its case and faces the wall, so it never
        // showed. hideout.py is fixed; until the next bake, it is put right here.
        obj.position.z = Math.max(obj.position.z, -13.95);
        const n = new THREE.Vector3().fromBufferAttribute(obj.geometry.getAttribute('normal') as THREE.BufferAttribute, 0).transformDirection(obj.matrixWorld);
        if (n.z < 0) obj.rotateOnWorldAxis(new THREE.Vector3(0, 1, 0), Math.PI);
      }
      const tex = this.track(obj.name.startsWith('screen_dc') ? dataCenterSignTexture() : exitSignTexture());
      obj.material = this.track(new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.6, 1.6, 1.6) }));
      return;
    }
    const kind = SCREEN_KINDS.find((k) => srcName === `screen_${k}`) ?? 'dead';
    // ECHO, NEXUS and code screens get live content first; diagnostics only when budget is left.
    const animated = kind !== 'dead' && canAnimate && !this.reducedMotion;
    const box = new THREE.Box3().setFromObject(obj);
    const size = box.getSize(new THREE.Vector3());
    const width = Math.max(size.x, size.z);
    const aspect = Math.max(0.5, Math.min(2.5, width / Math.max(0.05, size.y)));
    const screen = new LiveScreen(kind, 256, aspect, index, animated);
    this.screens.push(screen);
    obj.material = this.track(new THREE.MeshBasicMaterial({ map: this.track(screen.texture), color: new THREE.Color(1.35, 1.35, 1.35) }));
    this.disposables.push(obj.geometry);
    this.stats.screens++;
    if (animated) this.stats.animatedScreens++;
  }

  private addGlows(fx: Map<string, THREE.Vector3>, hatchLeaf: THREE.Object3D | null): void {
    const halo = this.track(haloTexture(64));
    // Without bloom (Low, Medium) the halos carry all the glow, so they are stronger and wider.
    const glow = this.preset.bloom ? 0.6 : 2.0;
    const reach = this.preset.bloom ? 1 : 1.45;
    const sprites: { pos: THREE.Vector3; color: string; scale: number; opacity: number; flicker?: string }[] = [];
    for (const [name, pos] of fx) {
      if (name.startsWith('fx_halo_')) {
        const small = name.includes('desklamp') || name.includes('magnifier');
        const flicker = name === 'fx_halo_stair' ? 'flicker' : name.startsWith('fx_halo_genlamp') ? 'genlamp' : undefined;
        sprites.push({ pos, color: '#ffc070', scale: (small ? 0.6 : 1.3) * reach, opacity: 0.5 * glow, ...(flicker ? { flicker } : {}) });
      } else if (name.startsWith('fx_beacon_')) {
        sprites.push({ pos, color: '#ff3a2a', scale: 1.1 * reach, opacity: 0.45 * glow, flicker: 'beacon' });
      }
    }
    const opt = (k: string) => fx.get(k);
    const add = (k: string, color: string, scale: number, opacity: number, flicker?: string) => {
      const p = opt(k);
      if (p) sprites.push({ pos: p, color, scale, opacity, ...(flicker ? { flicker } : {}) });
    };
    add('fx_nexus_glow', PALETTE.magenta, 2.6, 0.26 * glow);
    add('fx_echo_core', PALETTE.cyan, 1.6, 0.3 * glow);
    add('fx_seal', PALETTE.magenta, 2.2, 0.32 * glow, 'seal');
    // Halos are sorted so the most important survive a tight sprite budget.
    const beaconIdx = { flicker: 0, beacon: 0, seal: 0, genlamp: 0 } as Record<string, number>;
    for (const s of sprites.slice(0, this.preset.maxSprites)) {
      const mat = this.track(new THREE.SpriteMaterial({ map: halo, color: s.color, transparent: true, opacity: s.opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      const sp = new THREE.Sprite(mat);
      sp.position.copy(s.pos);
      sp.scale.set(s.scale, s.scale, 1);
      this.scene.add(sp);
      this.stats.sprites++;
      if (s.flicker) {
        // pair the sprite with its glowing part, in the order both were found
        const matches = this.flickers.filter((f) => f.kind === s.flicker);
        const f = matches[beaconIdx[s.flicker]!++];
        if (f) {
          f.sprite = mat;
          f.spriteBase = s.opacity;
        }
        if (s.flicker === 'seal' && hatchLeaf) hatchLeaf.attach(sp);
      } else {
        const zone = zoneAt(this.meta.zones, s.pos.x, s.pos.z)?.id ?? 'none';
        (this.zoneSprites.get(zone) ?? this.zoneSprites.set(zone, []).get(zone)!).push({ mat, base: s.opacity });
      }
    }
  }

  /** The workshop's roller shutter: a slatted curtain under a drum housing. Rolls up (scale) on power. */
  private addShutter(): void {
    const { x, z0, z1, height: H } = SHUTTER;
    const W = z1 - z0;
    const tex = this.track(shutterTexture());
    const curtainGeo = this.track(new THREE.BoxGeometry(0.04, H, W));
    curtainGeo.translate(0, -H / 2, 0); // hangs from the drum
    const curtainMat = this.track(new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(0.48, 0.5, 0.54) }));
    const curtain = new THREE.Mesh(curtainGeo, curtainMat);
    curtain.name = 'shutter_curtain';
    curtain.position.set(x, H, (z0 + z1) / 2);
    const drum = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.34, 0.3, W + 0.2)), this.track(new THREE.MeshBasicMaterial({ color: '#1b1e24' })));
    drum.position.set(x, H + 0.15, (z0 + z1) / 2);
    this.scene.add(curtain, drum);
    this.doors.set('shutter_work', (a) => {
      const k = Math.max(0.02, 1 - a);
      curtain.scale.y = k;
      tex.repeat.set(1, k); // the bottom of the curtain stays the bottom (its hazard stripe)
    });
  }

  /** The service door at the corridor's end, towards the Data Center. Unlit, tuned to the sign's light. */
  private addPassageDoor(): void {
    const { x, z, w, h } = PASSAGE;
    const tex = this.track(passageDoorTexture());
    const leaf = new THREE.Mesh(this.track(new THREE.BoxGeometry(w, h, 0.05)), this.track(new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(0.5, 0.56, 0.62) })));
    leaf.position.set(x, h / 2, z);
    leaf.name = 'passage_door';
    this.scene.add(leaf);
  }

  /** Breaker levers and status lights on the bay's four cabinets (C tripped until Mission 2). */
  private addBreakerLevers(): void {
    const leverGeo = this.track(new THREE.BoxGeometry(0.22, 0.045, 0.06));
    leverGeo.translate(-0.11, 0, 0); // pivots at the cabinet face
    const leverMat = this.track(new THREE.MeshBasicMaterial({ color: '#7a2a1c' }));
    const ledGeo = this.track(new THREE.BoxGeometry(0.012, 0.05, 0.05));
    BREAKERS.z.forEach((z, i) => {
      const lever = new THREE.Mesh(leverGeo, leverMat);
      lever.position.set(BREAKERS.x, 1.35, z);
      lever.rotation.z = -0.55;
      lever.name = `breaker_lever_${'ABCD'[i]}`;
      const ledMat = this.track(new THREE.MeshBasicMaterial({ color: '#3dff8a' }));
      const led = new THREE.Mesh(ledGeo, ledMat);
      led.position.set(BREAKERS.x - 0.005, 1.85, z - 0.35);
      this.scene.add(lever, led);
      this.breakerLeds.push(ledMat);
      if (i === BREAKERS.tripped) this.breakerLever = lever;
    });
  }

  /** The operations board: a wall screen listing the act's operations. */
  private addOpsBoard(): void {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 320;
    const tex = this.track(new THREE.CanvasTexture(canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = this.track(new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.2, 1.2, 1.2) }));
    const screen = new THREE.Mesh(this.track(new THREE.PlaneGeometry(OPS_BOARD.w, OPS_BOARD.h)), mat);
    screen.position.set(OPS_BOARD.x, OPS_BOARD.y, OPS_BOARD.z);
    screen.rotation.y = Math.PI / 2; // faces the room (+x)
    screen.name = 'ops_board';
    const frame = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.05, OPS_BOARD.h + 0.08, OPS_BOARD.w + 0.08)), this.track(new THREE.MeshBasicMaterial({ color: '#111419' })));
    frame.position.set(OPS_BOARD.x - 0.03, OPS_BOARD.y, OPS_BOARD.z);
    this.scene.add(frame, screen);
    this.opsBoard = { canvas, tex };
    this.setOpsBoard([], '', 0);
  }

  /** Redraws the operations board. */
  setOpsBoard(ops: { title: string; status: 'locked' | 'available' | 'active' | 'complete' }[], rank: string, xp: number, act = 'The Hideout'): void {
    const b = this.opsBoard;
    if (!b) return;
    const ctx = b.canvas.getContext('2d')!;
    ctx.fillStyle = '#04090d';
    ctx.fillRect(0, 0, 512, 320);
    ctx.strokeStyle = 'rgba(34, 227, 255, 0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(6, 6, 500, 308);
    ctx.fillStyle = PALETTE.cyan;
    ctx.font = '700 30px "Chakra Petch", sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText('OPERATIONS', 24, 38);
    ctx.font = '500 18px "JetBrains Mono", monospace';
    ctx.fillStyle = 'rgba(215, 227, 240, 0.6)';
    ctx.textAlign = 'right';
    ctx.fillText(act.toUpperCase(), 488, 40);
    ctx.textAlign = 'left';
    const done = ops.filter((o) => o.status === 'complete').length;
    ops.forEach((o, i) => {
      const y = 92 + i * 40;
      const color = o.status === 'complete' ? '#4dffa6' : o.status === 'active' ? PALETTE.amber : o.status === 'available' ? PALETTE.cyan : 'rgba(125, 138, 156, 0.6)';
      ctx.fillStyle = color;
      ctx.font = '500 20px "JetBrains Mono", monospace';
      ctx.fillText(o.status === 'complete' ? '[x]' : o.status === 'active' ? '[>]' : o.status === 'available' ? '[ ]' : '[-]', 24, y);
      ctx.font = '600 24px "Chakra Petch", sans-serif';
      ctx.fillText(`${i + 1}  ${o.status === 'locked' ? '— — —' : o.title.toUpperCase()}`, 80, y);
    });
    ctx.fillStyle = 'rgba(215, 227, 240, 0.75)';
    ctx.font = '500 17px "JetBrains Mono", monospace';
    ctx.fillText(ops.length ? `${done}/${ops.length} complete · ${rank} · ${xp} XP` : 'NO OPERATOR', 24, 296);
    b.tex.needsUpdate = true;
  }

  /** Kestrel's live note pinned to the crew board (Mission 3). */
  private addCrewNote(): void {
    const it = this.meta.interactables.find((i) => i.id === 'crew_board');
    if (!it || this.crewNote) return;
    const mat = this.track(new THREE.MeshBasicMaterial({ map: this.track(crewNoteTexture()), color: new THREE.Color(0, 0, 0), transparent: true }));
    const note = new THREE.Mesh(this.track(new THREE.PlaneGeometry(0.42, 0.3)), mat);
    note.position.set(it.pos[0] + 0.06, it.pos[1] + 0.22, it.pos[2] - 0.5);
    note.rotation.y = -Math.PI / 2; // faces the room (−x)
    const sprite = this.track(new THREE.SpriteMaterial({ map: this.track(haloTexture(32)), color: PALETTE.cyan, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    const sp = new THREE.Sprite(sprite);
    sp.position.copy(note.position).add(new THREE.Vector3(-0.04, 0, 0));
    sp.scale.set(0.8, 0.8, 1);
    this.scene.add(note, sp);
    this.crewNote = { mat, sprite };
  }

  private updateCrewNote(t: number, e: number): void {
    if (!this.crewNote || e < 0) return;
    // switches on with two blinks, then a slow "live" pulse
    const blink = !this.reducedMotion && e < 0.8 && Math.sin(e * 24) < 0 ? 0.2 : 1;
    const on = Math.min(1, e / 1.2) * blink;
    const pulse = this.reducedMotion ? 1 : 0.85 + 0.15 * Math.sin(t * 2.4);
    this.crewNote.mat.color.setScalar(1.5 * on * pulse);
    this.crewNote.sprite.opacity = 0.35 * on * pulse * (this.preset.bloom ? 0.6 : 1);
  }

  /** The relay mast: a floor housing on the ops floor, telescoping up to a ceiling port (Mission 4). */
  private addMast(): void {
    if (this.mast) return;
    const { x, z, radius, height } = MAST;
    const steel = this.track(new THREE.MeshBasicMaterial({ map: this.track(tubeTexture()), color: new THREE.Color(0.42, 0.44, 0.48) }));
    const dark = this.track(new THREE.MeshBasicMaterial({ color: '#16191e' }));
    const housing = new THREE.Mesh(this.track(new THREE.CylinderGeometry(radius, radius * 1.1, 0.34, 20)), dark);
    housing.position.set(x, 0.17, z);
    const band = new THREE.Mesh(this.track(new THREE.CylinderGeometry(radius * 1.02, radius * 1.02, 0.06, 20, 1, true)), this.track(new THREE.MeshBasicMaterial({ color: new THREE.Color(PALETTE.amber).multiplyScalar(0.55) })));
    band.position.set(x, 0.28, z);
    const port = new THREE.Mesh(this.track(new THREE.TorusGeometry(0.16, 0.04, 6, 20)), dark);
    port.rotation.x = Math.PI / 2;
    port.position.set(x, height + 0.17, z);
    this.scene.add(housing, band, port);
    const tube: THREE.Object3D[] = [];
    [0.085, 0.065, 0.045].forEach((r, i) => {
      const g = this.track(new THREE.CylinderGeometry(r, r, 1, 12, 1));
      g.translate(0, 0.5, 0); // base at 0
      const m = new THREE.Mesh(g, steel);
      m.position.set(x, 0.3, z);
      m.scale.y = 0.001;
      m.name = `mast_${i}`;
      this.scene.add(m);
      tube.push(m);
    });
    const tip = this.track(new THREE.MeshBasicMaterial({ color: new THREE.Color(PALETTE.cyan).multiplyScalar(2) }));
    const tipMesh = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.05, 10, 8)), tip);
    tipMesh.name = 'mast_tip';
    tipMesh.visible = false;
    this.scene.add(tipMesh);
    tube.push(tipMesh);
    this.mast = { tube, tip, tipSprite: null };
  }

  /** Moving lights over the holo-table city: traffic and signals once the relay is online. */
  private addTraffic(): void {
    const at = this.markers.get('fx_holo_table');
    if (!at || this.traffic) return;
    const n = Math.min(90, Math.max(30, Math.round(this.preset.maxParticles / 20)));
    const base = new Float32Array(n * 3); // radius, height, phase
    const colors = new Float32Array(n * 3);
    let seed = 11;
    const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const palette = [new THREE.Color(PALETTE.cyan), new THREE.Color(PALETTE.magenta), new THREE.Color(PALETTE.amber)];
    for (let i = 0; i < n; i++) {
      base[i * 3] = 0.12 + r() * 0.6;
      base[i * 3 + 1] = 0.02 + r() * 0.14;
      base[i * 3 + 2] = r() * Math.PI * 2;
      const c = palette[i % 3]!;
      colors.set([c.r, c.g, c.b], i * 3);
    }
    const geo = this.track(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.boundingSphere = new THREE.Sphere(at.clone(), 1.2);
    const mat = this.track(new THREE.PointsMaterial({ map: this.track(haloTexture(32)), size: 0.05, vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    const points = new THREE.Points(geo, mat);
    points.name = 'holo_traffic';
    this.scene.add(points);
    this.traffic = { points, mat, base };
  }

  private updateRelay(t: number, e: number): void {
    if (e < 0) return;
    const smooth = (v: number) => (v <= 0 ? 0 : v >= 1 ? 1 : v * v * (3 - 2 * v));
    if (this.mast) {
      const lens = [1.55, 1.5, 1.5];
      let y = 0.3;
      for (let i = 0; i < 3; i++) {
        const ext = smooth((e - i * 0.55) / 1.3);
        const m = this.mast.tube[i]!;
        m.position.y = y;
        m.scale.y = Math.max(0.001, lens[i]! * ext);
        y += lens[i]! * ext - 0.05 * ext;
      }
      const tip = this.mast.tube[3]!;
      tip.visible = e >= 2.5;
      tip.position.set(MAST.x, y + 0.04, MAST.z);
      const blink = this.reducedMotion ? 1 : Math.sin(t * 3.1) > 0.2 ? 1 : 0.25;
      this.mast.tip.color.set(PALETTE.cyan).multiplyScalar(2 * blink);
    }
    if (this.traffic) {
      const k = smooth((e - 1.2) / 1.8);
      this.traffic.mat.opacity = 0.9 * k;
      this.holoMat.uniforms.uOpacity!.value = 0.32 + 0.2 * k;
      const at = this.markers.get('fx_holo_table')!;
      const p = this.traffic.points.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = p.array as Float32Array;
      const b = this.traffic.base;
      const time = this.reducedMotion ? 0 : t;
      for (let i = 0; i < arr.length; i += 3) {
        const a = b[i + 2]! + time * (0.25 + (i % 7) * 0.05) * (i % 2 ? 1 : -1);
        arr[i] = at.x + Math.cos(a) * b[i]!;
        arr[i + 1] = at.y + 0.03 + b[i + 1]!;
        arr[i + 2] = at.z + Math.sin(a) * b[i]!;
      }
      p.needsUpdate = true;
    }
  }

  private addHologram(fx: Map<string, THREE.Vector3>): void {
    const at = fx.get('fx_holo_table');
    if (!at) return;
    this.holo = standbyCityHologram(0.9, this.holoMat);
    this.holo.position.copy(at).add(new THREE.Vector3(0, 0.03, 0));
    this.scene.add(this.holo);
    this.disposables.push(this.holoMat);
  }

  private addDust(fx: Map<string, THREE.Vector3>): void {
    const halo = this.track(haloTexture(32));
    const volumes: [string, THREE.Vector3][] = [
      ['fx_dust_ops', new THREE.Vector3(11, 4.2, 9)],
      ['fx_dust_gen', new THREE.Vector3(4.5, 4.5, 5.8)],
      ['fx_dust_work', new THREE.Vector3(5.4, 3.2, 4.2)],
      ['fx_dust_bunk', new THREE.Vector3(5.4, 2.8, 5.6)],
    ];
    const total = Math.min(this.preset.maxParticles, 900);
    const shares = [0.5, 0.2, 0.15, 0.15];
    let seed = 99;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    volumes.forEach(([name, size], vi) => {
      const centre = fx.get(name);
      if (!centre) return;
      const count = Math.round(total * shares[vi]!);
      const box = new THREE.Box3().setFromCenterAndSize(centre, size);
      const base = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        base[i * 3] = box.min.x + rand() * size.x;
        base[i * 3 + 1] = box.min.y + rand() * size.y;
        base[i * 3 + 2] = box.min.z + rand() * size.z;
      }
      const geo = this.track(new THREE.BufferGeometry());
      geo.setAttribute('position', new THREE.BufferAttribute(base.slice(), 3));
      geo.boundingSphere = new THREE.Sphere(centre.clone(), size.length() / 2 + 0.3);
      const points = new THREE.Points(geo, this.track(new THREE.PointsMaterial({
        map: halo, size: 0.035, color: name === 'fx_dust_gen' ? '#b08a80' : '#c8b89a', transparent: true, opacity: 0.5,
        blending: THREE.AdditiveBlending, depthWrite: false,
      })));
      this.scene.add(points);
      this.dust.push({ points, base, box });
      this.stats.dust += count;
    });
  }

  /** Bakes an object's world transform into a copy of its geometry and queues it for merging per zone. */
  private queueMerge(toMerge: Map<string, THREE.BufferGeometry[]>, obj: THREE.Mesh, group: string): void {
    const p = obj.getWorldPosition(new THREE.Vector3());
    const zone = zoneAt(this.meta.zones, p.x, p.z)?.id ?? 'none';
    const g = obj.geometry.clone().applyMatrix4(obj.matrixWorld);
    for (const name of Object.keys(g.attributes)) if (name !== 'position') g.deleteAttribute(name);
    const key = `${group}|${zone}`;
    (toMerge.get(key) ?? toMerge.set(key, []).get(key)!).push(g);
  }

  private track<T extends { dispose(): void }>(obj: T): T {
    this.disposables.push(obj);
    return obj;
  }
}

/** The failing stairwell bulb: mostly on, short irregular dips, never a strobe. Shared with its buzz. */
export function bulbFlicker(t: number, phase = 0): number {
  const n = Math.sin(t * 13.1 + phase) * Math.sin(t * 7.3) * Math.sin(t * 2.9 + 1);
  return n > 0.55 ? 0.35 : 0.9 + 0.1 * Math.sin(t * 31);
}

/** Red emergency beacon pulse (≈ every 2.9 s). Shared with its relay click. */
export function beaconLevel(t: number, phase = 0): number {
  return 0.35 + 0.65 * Math.max(0, Math.sin(t * 2.2 + phase)) ** 2;
}

/** Near-black cables and cords (not lightmapped). */
function unlitMaterial(name: string): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ name, color: name === 'steel_dark' ? '#0e1013' : '#08090b' });
}

/** Steel slats with an amber-and-black hazard band at the bottom (the workshop shutter). */
function shutterTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  for (let y = 0; y < 512; y += 16) {
    const g = ctx.createLinearGradient(0, y, 0, y + 16);
    g.addColorStop(0, '#5e6672');
    g.addColorStop(0.55, '#454c57');
    g.addColorStop(0.9, '#2a2f37');
    g.addColorStop(1, '#14171c');
    ctx.fillStyle = g;
    ctx.fillRect(0, y, 64, 16);
  }
  // hazard band (canvas y grows downward; the texture's bottom is v = 0)
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 482, 64, 30);
  ctx.clip();
  ctx.fillStyle = '#111';
  ctx.fillRect(0, 482, 64, 30);
  ctx.fillStyle = '#b8821e';
  for (let x = -40; x < 80; x += 20) {
    ctx.beginPath();
    ctx.moveTo(x, 512);
    ctx.lineTo(x + 10, 512);
    ctx.lineTo(x + 40, 482);
    ctx.lineTo(x + 30, 482);
    ctx.fill();
  }
  ctx.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.repeat.set(1, 1);
  return t;
}

/** A steel service door, lit from above by the sign: frame, push bar, stencil, worn lower edge. */
function passageDoorTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 480;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, 480);
  g.addColorStop(0, '#9ab4c0');
  g.addColorStop(0.35, '#5c7380');
  g.addColorStop(1, '#25313a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 480);
  ctx.strokeStyle = '#10161b';
  ctx.lineWidth = 12;
  ctx.strokeRect(6, 6, 244, 468);
  ctx.lineWidth = 3;
  ctx.strokeRect(30, 34, 196, 176);
  ctx.strokeRect(30, 262, 196, 184);
  ctx.fillStyle = '#141b21'; // push bar
  ctx.fillRect(34, 224, 188, 22);
  ctx.fillStyle = '#a9c4cf';
  ctx.fillRect(34, 224, 188, 5);
  ctx.fillStyle = 'rgba(225,240,248,0.78)';
  ctx.textAlign = 'center';
  ctx.font = '700 40px "Chakra Petch", sans-serif';
  ctx.fillText('S9-DC', 128, 112);
  ctx.font = '500 17px "JetBrains Mono", monospace';
  ctx.fillText('SERVICE ENTRANCE', 128, 146);
  ctx.fillStyle = 'rgba(12,16,20,0.4)';
  for (let i = 0; i < 46; i++) ctx.fillRect(14 + ((i * 53) % 226), 300 + ((i * 97) % 166), 3 + (i % 9) * 3, 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A fake-lit metal tube: brighter down one side (no lights touch these runtime parts). */
function tubeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 4;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 64, 0);
  g.addColorStop(0, '#2c3038');
  g.addColorStop(0.3, '#8c96a4');
  g.addColorStop(0.45, '#c9d2dc');
  g.addColorStop(0.7, '#4a515c');
  g.addColorStop(1, '#2c3038');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 4);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Kestrel's live note on the crew board (Mission 3). */
function crewNoteTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 184;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(4, 20, 26, 0.92)';
  ctx.fillRect(0, 0, 256, 184);
  ctx.strokeStyle = PALETTE.cyan;
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 248, 176);
  ctx.fillStyle = PALETTE.cyan;
  ctx.beginPath();
  ctx.arc(26, 34, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = '700 30px "Chakra Petch", sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText('LIVE', 44, 35);
  ctx.font = '500 22px "JetBrains Mono", monospace';
  ctx.fillText('KESTREL // RELAY', 20, 82);
  ctx.fillText('channel: open', 20, 116);
  ctx.fillText('> use the console', 20, 150);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The cyan sign at the end of the service corridor (seen once the hatch is open). */
function dataCenterSignTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#021418';
  ctx.fillRect(0, 0, 256, 96);
  ctx.fillStyle = PALETTE.cyan;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 30px "Chakra Petch", sans-serif';
  ctx.fillText('SECTOR 9', 128, 32);
  ctx.font = '600 22px "Chakra Petch", sans-serif';
  ctx.fillText('DATA CENTER  →', 128, 66);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = false; // glTF UVs (see screens.ts)
  return t;
}

/** The amber EXIT sign over the blocked street stairs. */
function exitSignTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#1a0e02';
  ctx.fillRect(0, 0, 256, 96);
  ctx.fillStyle = PALETTE.amber;
  ctx.font = '700 58px "Chakra Petch", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('EXIT', 112, 50);
  ctx.beginPath(); // arrow pointing up the stairs
  ctx.moveTo(206, 22);
  ctx.lineTo(228, 50);
  ctx.lineTo(214, 50);
  ctx.lineTo(214, 76);
  ctx.lineTo(198, 76);
  ctx.lineTo(198, 50);
  ctx.lineTo(184, 50);
  ctx.closePath();
  ctx.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = false; // glTF UVs (see screens.ts)
  return t;
}
