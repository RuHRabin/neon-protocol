/**
 * First-person exploration of a location: the Underground Hideout or the Data Center.
 *
 * Ties the world (LocationWorld), the pure game logic (player, collision, doors, interaction) and the
 * HUD together. The App owns the state machine; this controller asks it to pause or to open the
 * terminal through `handlers`, and the App switches it on and off with setActive(). What differs
 * between locations (world, sound, texts, extra colliders) comes from a LocationKit (locations.ts);
 * a world reaction is shown by the location it belongs to and ignored by the other.
 */
import * as THREE from 'three';
import { Hideout } from '../world/locations/hideout/hideout';
import { zoneAt, type InteractableMeta } from '../world/locations/meta';
import type { LocationId, LocationWorld } from '../world/locations/location';
import { DataCenter } from '../world/locations/datacenter/datacenter';
import type { LocationSoundscape, SoundscapeHooks } from '../world/kit/soundscape-base';
import type { LocationKit } from './locations';
import { createFrameOutput, type FrameOutput } from '../engine/post';
import { Benchmark } from '../engine/benchmark';
import { effectivePixelRatio, type QualityPreset } from '../engine/quality';
import type { GpuInfo } from '../engine/gpu';
import { Input } from '../engine/input';
import { wantsReducedMotion, type Settings } from '../engine/settings';
import type { UiSound } from '../engine/ui-sound';
import type { AudioEngine } from '../engine/audio';
import { HideoutSoundscape } from '../world/locations/hideout/soundscape';
import { DataCenterSoundscape } from '../world/locations/datacenter/soundscape';
import { SecurityFacility } from '../world/locations/security/security';
import { SecuritySoundscape } from '../world/locations/security/soundscape';
import { NetworkDistrict } from '../world/locations/network/network';
import { Mainframe } from '../world/locations/mainframe/mainframe';
import { MainframeSoundscape } from '../world/locations/mainframe/soundscape';
import { NetworkSoundscape } from '../world/locations/network/soundscape';
import { CollisionWorld } from '../game/collision';
import { PlayerController, PLAYER } from '../game/player';
import { Door } from '../game/doors';
import { pickTarget } from '../game/interact';
import { standFor, walkable, type Spot, type Stand } from '../game/reach';
import type { Place } from '../ui/goto';
import type { Plan } from '../ui/map-view';
import { Hud } from '../ui/hud';
import { h } from '../ui/dom';
import type { InteractableText } from '../content/hideout/interactables';
import type { InteractionView } from '../content/hideout/interaction-states';
import { MAST, SHUTTER } from '../world/locations/hideout/layout';
import { formatBenchmarkReport } from './bench-report';

/** Flashlight brightness (candela): tuned on Low and Medium screenshots of the stairwell. */
const FLASHLIGHT_CANDELA = 6;

export interface ExploreHandlers {
  /** The player used a terminal (its interactable id). */
  onTerminal(id: string): void;
  /** The player pressed Esc, or the mouse was released. */
  onPause(): void;
  /** What an interactable says and does now (texts change with the world). Null: nothing to do. */
  describe?(id: string): InteractionView | null;
  /** E on an "action" interactable (a breaker, the hatch). */
  onAction?(id: string): void;
  /** Something was read (unlocks its codex entry). */
  onRead?(id: string): void;
  /** Something was only looked at. */
  onLook?(id: string): void;
  /** The player has come into a room. */
  onRoom?(id: string): void;
}

/** Where the player stands, saved across a quality reload. */
export interface ResumePoint {
  x: number;
  z: number;
  yaw: number;
  doors: string[];
}

export function parseResume(raw: unknown): ResumePoint | null {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  if (!o) return null;
  const n = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 100;
  if (!n(o.x) || !n(o.z) || !n(o.yaw)) return null;
  const doors = Array.isArray(o.doors) ? o.doors.filter((d): d is string => typeof d === 'string' && /^[\w-]{1,32}$/.test(d)) : [];
  return { x: o.x as number, z: o.z as number, yaw: o.yaw as number, doors };
}

export interface ExploreHooks {
  /** Which location this is, and which of its rooms were drawn last frame (Data Center). */
  location: LocationId;
  drawn: string[];
  zone: string | null;
  pos: [number, number, number];
  yaw: number;
  pitch: number;
  target: string | null;
  prompt: string | null;
  doors: Record<string, number>;
  readerOpen: boolean;
  lookMode: string;
  benchmark: boolean;
  /** Title view and the flashlight. */
  titleView: boolean;
  flashlight: boolean;
  /** World reactions shown: ECHO awake. */
  echoAwake: boolean;
  /** World reactions, as the world shows them: off, run or done. */
  reactions: { power: string; hatch: string; crew: string; relay: string };
  /** What the Data Center shows of Act 2, or undefined elsewhere. */
  dc?: DataCenter['reactions'];
  /** What the Security Facility shows of Act 3, or undefined elsewhere. */
  sf?: SecurityFacility['reactions'];
  /** What the Network District shows of Act 4, or undefined elsewhere. */
  nd?: NetworkDistrict['reactions'];
  /** What the Mainframe shows of Act 5, or undefined elsewhere. */
  mf?: Mainframe['reactions'];
  audio?: SoundscapeHooks & { context: string; played: number; skipped: number; buses: Record<string, number> };
}

export class ExploreController {
  readonly world: LocationWorld;
  /** The world as the Hideout, for its reactions; null in other locations. */
  private readonly hideout: Hideout | null;
  readonly camera: THREE.PerspectiveCamera;
  private out: FrameOutput | null = null;
  private input: Input;
  private hud: Hud;
  private player: PlayerController;
  private collision!: CollisionWorld;
  private doors = new Map<string, Door>();
  private interactables: InteractableMeta[] = [];
  private zone: string | null = null;
  private target: string | null = null;
  private active = false;
  private reduced: boolean;
  private bench: Benchmark | null = null;
  private benchPeak = { calls: 0, triangles: 0 };
  private benchPanel: HTMLElement | null = null;
  private benchDone: ((report: string) => void) | null = null;
  private lastReport = '';
  private controlsUntil = Infinity;
  private movedFrom: [number, number] | null = null;
  private elapsed = 0;
  private hintUntil = 0;
  private soundscape: LocationSoundscape | null = null;
  private lastSteps = 0;
  private straining = false;
  /** Heavy doors want E held; otherwise one press is enough, and `pulling` is the door it was for. */
  private holdDoors = true;
  private pulling: string | null = null;
  /** The heavy door shudders while E is held (0..1). */
  private shudder = 0;
  private wasMoving = false;
  /** Title screen: the camera shows the Hideout from the style-frame view, slowly drifting. */
  private titleView = false;
  private playerFov: number;
  /** Flashlight: a spot light held by the camera. Always in the scene (intensity 0 when off),
   * so switching it never recompiles shaders. */
  private flashlight: THREE.SpotLight | null = null;
  private flashOn = false;
  private flashLevel = 0;
  private flashSince = 0;
  ready = false;
  readonly hooks: ExploreHooks = {
    location: 'hideout', drawn: [], zone: null, pos: [0, 0, 0], yaw: 0, pitch: 0, target: null, prompt: null, doors: {}, readerOpen: false, lookMode: 'none', benchmark: false, echoAwake: false,
    reactions: { power: 'off', hatch: 'off', crew: 'off', relay: 'off' },
    titleView: false,
    flashlight: false,
  };

  constructor(
    private readonly kit: LocationKit,
    private readonly host: HTMLElement,
    private readonly renderer: THREE.WebGLRenderer,
    private readonly preset: QualityPreset,
    private readonly gpu: GpuInfo | null,
    settings: Settings,
    systemReduced: boolean,
    private readonly sound: UiSound,
    private readonly audio: AudioEngine,
    private readonly handlers: ExploreHandlers,
  ) {
    this.reduced = wantsReducedMotion(settings, systemReduced);
    this.world = kit.world(preset, this.reduced);
    this.hideout = this.world instanceof Hideout ? this.world : null;
    this.hooks.location = kit.id;
    this.camera = new THREE.PerspectiveCamera(settings.fov, 16 / 9, 0.05, 60);
    this.camera.rotation.order = 'YXZ';
    this.player = new PlayerController({ sensitivity: settings.sensitivity, invertY: settings.invertY, headBob: settings.headBob });
    this.playerFov = settings.fov;
    this.input = new Input(renderer.domElement);
    this.input.arrowsLook = settings.arrows === 'look';
    this.holdDoors = settings.holdDoors;
    this.input.onLockLost = () => {
      if (this.active && !this.bench) this.handlers.onPause();
    };
    this.hud = new Hud(host, kit.name);
    this.hud.setVisible(false);
    // Browsers only allow sound after a click or key press: any of them unlocks it.
    window.addEventListener('pointerdown', this.unlockAudio);
    window.addEventListener('keydown', this.unlockAudio);
  }

  private unlockAudio = (): void => {
    this.audio.unlock();
  };

  /** The Hideout's own sounds (its reactions), or null elsewhere. */
  private get hideoutSound(): HideoutSoundscape | null {
    return this.soundscape instanceof HideoutSoundscape ? this.soundscape : null;
  }

  private get dc(): DataCenter | null {
    return this.world instanceof DataCenter ? this.world : null;
  }

  private get sf(): SecurityFacility | null {
    return this.world instanceof SecurityFacility ? this.world : null;
  }

  private get sfSound(): SecuritySoundscape | null {
    return this.soundscape instanceof SecuritySoundscape ? this.soundscape : null;
  }

  private get nd(): NetworkDistrict | null {
    return this.world instanceof NetworkDistrict ? this.world : null;
  }

  private get ndSound(): NetworkSoundscape | null {
    return this.soundscape instanceof NetworkSoundscape ? this.soundscape : null;
  }

  private get mf(): Mainframe | null {
    return this.world instanceof Mainframe ? this.world : null;
  }

  private get mfSound(): MainframeSoundscape | null {
    return this.soundscape instanceof MainframeSoundscape ? this.soundscape : null;
  }

  private get dcSound(): DataCenterSoundscape | null {
    return this.soundscape instanceof DataCenterSoundscape ? this.soundscape : null;
  }

  async load(resume: ResumePoint | null, onProgress?: (f: number) => void): Promise<void> {
    await this.world.load(this.kit.baseUrl, onProgress);
    const meta = this.world.meta;
    // runtime parts that aren't in the bake (the Hideout's shutter and mast)
    this.collision = new CollisionWorld([...meta.colliders, ...this.kit.colliders], meta.ramps);
    for (const d of meta.doors) this.doors.set(d.id, new Door(d.id, d.mode));
    for (const id of this.kit.doors) this.doors.set(id, new Door(id, 'hold'));
    this.interactables = [...meta.interactables, ...this.kit.interactables];
    if (this.hideout) this.hideout.onEvent = (reaction, name) => this.onWorldEvent(reaction, name);
    if (this.dc) this.dc.onEvent = (name) => this.onDataCenterEvent(name);
    if (this.sf) this.sf.onEvent = (name) => this.onSecurityEvent(name);
    if (this.nd) this.nd.onEvent = (name) => this.onNetworkEvent(name);
    if (this.mf) this.mf.onEvent = (name) => this.onMainframeEvent(name);

    const start = resume ?? { x: meta.spawn.pos[0], z: meta.spawn.pos[2], yaw: meta.spawn.yaw, doors: [] };
    // an old save may stand in the workshop, which is now shuttered until the power is on
    const inWork = zoneAt(meta.zones, start.x, start.z)?.id === 'work';
    if (inWork && !start.doors.includes('shutter_work')) Object.assign(start, { x: SHUTTER.x + 0.9, z: (SHUTTER.z0 + SHUTTER.z1) / 2, yaw: -Math.PI / 2 });
    for (const id of start.doors) {
      const d = this.doors.get(id);
      if (d) {
        d.target = 1;
        d.open = 1;
      }
    }
    this.syncDoors();
    const [x, z] = this.collision.resolve(start.x, start.z, PLAYER.radius);
    this.player.place(x, z, start.yaw, this.collision.groundHeight(x, z));
    this.applyCamera();

    this.soundscape = this.kit.sound(this.audio, this.world, this.reduced);
    this.soundscape.start();
    // the flashlight rides with the camera, a little low and to the right, like a hand-held torch
    this.world.scene.add(this.camera);
    const spot = new THREE.SpotLight('#fff0dc', 0, 16, 0.42, 0.6, 2);
    spot.position.set(0.14, -0.16, 0.05);
    spot.target.position.set(0.02, -0.06, -1);
    this.camera.add(spot, spot.target);
    this.flashlight = spot;
    this.out = createFrameOutput(this.renderer, this.world.scene, this.camera, this.preset, this.world.glow);
    this.resize();
    this.renderer.compile(this.world.scene, this.camera);
    this.world.warm?.(this.renderer);
    this.ready = true;
    if (new URLSearchParams(location.search).has('debug')) {
      (window as unknown as { __NEON_DEBUG__: unknown }).__NEON_DEBUG__ = {
        scene: this.world.scene,
        camera: this.camera,
        /** Review scripts: stand somewhere and look somewhere. */
        teleport: (tx: number, tz: number, yaw = 0, pitch = 0) => {
          this.standAt(tx, tz, yaw, pitch);
        },
        /** Review scripts: show a world reaction (no game state changes; a reload undoes it). */
        react: (flag: string, animate = false) => this.react(flag, animate),
        /** Review scripts: open (or shut) every door at once. */
        setDoors: (open: boolean) => {
          for (const d of this.doors.values()) {
            d.target = open ? 1 : 0;
            d.open = d.target;
          }
          this.syncDoors();
        },
      };
    }
  }

  private watched = false;

  /** The world goes on, seen and heard, while a screen is open over it (the ending). Otherwise it stands still behind one. */
  watch(on: boolean): void {
    this.watched = on;
    if (on) this.soundscape?.duck(false);
  }

  /** Where the player stands and looks, as `standAt` takes it. */
  get stand(): [x: number, z: number, yaw: number, pitch: number] {
    return [this.player.x, this.player.z, this.player.yaw, this.player.pitch];
  }

  /** Puts the player somewhere, looking somewhere: between two screens, never while walking. */
  standAt(x: number, z: number, yaw: number, pitch: number): void {
    this.player.place(x, z, yaw, this.collision.groundHeight(x, z));
    this.player.pitch = pitch;
    this.applyCamera();
  }

  /** What can be picked with the crosshair from a place in `zone`: the things of that room, and doors from both sides. */
  private usable(zone: string | null): InteractableMeta[] {
    return this.interactables.filter((i) => {
      // Only things in the room the player is in (walls aren't ray-tested).
      if (i.kind !== 'door') return i.zone === zone && this.view(i.id) !== null;
      const d = this.doors.get(i.id);
      return !(d && d.mode === 'hold' && d.target === 1); // a forced door stays open: nothing to do
    });
  }

  private stands = new Map<string, Stand>();

  /** What can be walked to from here, for the map and its list. Remembers where to stand for each. `seen`: rooms the player has been in; `goal`: the terminal to mark. */
  places(seen: (room: string) => boolean, goal: string | null): { room: string; here: Place[]; doors: Place[]; rooms: Place[]; plan: Plan } {
    const zones = this.world.meta.zones;
    const at = (s: { x: number; z: number }) => zoneAt(zones, s.x, s.z)?.id ?? null;
    const name = (id: string | null) => (id ? (this.kit.zoneLabels[id] ?? zones.find((z) => z.id === id)?.label ?? id) : this.kit.name);
    const zone = at(this.player);
    const spots = walkable(this.collision, this.player.x, this.player.z);
    const zoneOf = new Map(spots.map((s) => [s, at(s)]));
    const pickable = new Map<string | null, InteractableMeta[]>();
    const others = (s: Spot) => {
      const z = zoneOf.get(s) ?? null;
      if (!pickable.has(z)) pickable.set(z, this.usable(z));
      return pickable.get(z)!;
    };
    this.stands.clear();
    const here: Place[] = [];
    const doors: Place[] = [];
    const inRoom = spots.filter((s) => zoneOf.get(s) === zone);
    const mine = zones.find((z) => z.id === zone);
    for (const i of this.usable(zone)) {
      // a door of another room, which the crosshair would only reach through the wall
      if (i.kind === 'door' && mine && !(i.pos[0] > mine.min[0] - 0.7 && i.pos[0] < mine.max[0] + 0.7 && i.pos[2] > mine.min[1] - 0.7 && i.pos[2] < mine.max[1] + 0.7)) continue;
      const text = this.view(i.id);
      const stand = text && standFor(i, inRoom, this.collision, others);
      if (!stand) continue;
      this.stands.set(i.id, stand);
      const d = i.kind === 'door' ? this.doors.get(i.id) : undefined;
      const note = d ? (d.target === 1 ? 'open' : 'shut') : text.verb;
      (i.kind === 'door' ? doors : here).push({ id: i.id, label: text.label, note });
    }
    const rooms: Place[] = [];
    for (const z of zones) {
      if (z.id === zone) continue;
      const cx = (z.min[0] + z.max[0]) / 2;
      const cz = (z.min[1] + z.max[1]) / 2;
      let best: Spot | null = null;
      for (const s of spots) if (zoneOf.get(s) === z.id && (!best || Math.hypot(s.x - cx, s.z - cz) < Math.hypot(best.x - cx, best.z - cz))) best = s;
      if (!best) continue;
      const id = `room:${z.id}`;
      // look the way one would have come in: away from where the player is now
      this.stands.set(id, { x: best.x, z: best.z, yaw: Math.atan2(-(best.x - this.player.x), -(best.z - this.player.z)), pitch: 0, far: best.far });
      rooms.push({ id, label: name(z.id), note: `${Math.max(1, Math.round(best.far))} m` });
    }
    // rooms nobody has told the player about aren't on the plan (one of them is not on any)
    const open = new Set(rooms.map((r) => r.id.slice(5)));
    const known = zones.filter((z) => z.id === zone || open.has(z.id) || seen(z.id));
    const beside = (x: number, z: number) => known.some((k) => x > k.min[0] - 0.7 && x < k.max[0] + 0.7 && z > k.min[1] - 0.7 && z < k.max[1] + 0.7);
    const target = goal ? this.interactables.find((i) => i.id === goal && known.some((k) => k.id === i.zone)) : undefined;
    const plan: Plan = {
      rooms: known.map((z) => ({ id: z.id, label: name(z.id), min: z.min, max: z.max, seen: z.id === zone || seen(z.id), open: open.has(z.id) })),
      doors: [...this.world.meta.colliders, ...this.kit.colliders].filter((c) => c.door && beside(c.c[0], c.c[1])).map((c) => {
        const turned = Math.abs(Math.sin(c.a)) > 0.7;
        return { x: c.c[0], z: c.c[1], hx: c.h[turned ? 1 : 0], hz: c.h[turned ? 0 : 1], open: this.doors.get(c.door!)?.target === 1 };
      }),
      things: here.map((p) => this.interactables.find((i) => i.id === p.id)!).map((i) => ({ id: i.id, x: i.pos[0], z: i.pos[2] })),
      goal: target ? { x: target.pos[0], z: target.pos[2] } : null,
      you: { x: this.player.x, z: this.player.z, yaw: this.player.yaw },
    };
    return { room: name(zone), here, doors, rooms, plan };
  }

  /** Puts the player where the list said. */
  goTo(id: string): void {
    const s = this.stands.get(id);
    if (!s) return;
    this.standAt(s.x, s.z, s.yaw, s.pitch);
    this.controlsUntil = Math.min(this.controlsUntil, this.elapsed + 5);
  }

  /** On while the player is walking around; off while paused or in the terminal. */
  setActive(on: boolean): void {
    this.active = on;
    this.input.enabled = on && !this.bench;
    if (!on) {
      this.input.clear();
      this.input.releaseLock();
    }
    this.hud.setVisible(on && !this.bench);
    this.soundscape?.duck(!on);
    if (!on) this.soundscape?.doorStrain({ x: 0, y: 1, z: 0 }, 0);
    if (on) {
      if (this.zone === null) this.enterZone(true);
      if (this.controlsUntil === Infinity) this.hud.setControlsVisible(true);
      this.hintUntil = this.elapsed + 10;
    }
  }

  /** Call from a click or key handler (pointer lock needs a user gesture). */
  requestLook(): void {
    if (this.active) this.input.requestLock();
  }

  /** Esc while walking. Returns true if it closed something (so the game should not pause). */
  handleEscape(): boolean {
    if (this.hud.readerOpen) {
      this.hud.closeReader();
      return true;
    }
    if (this.benchPanel) {
      this.closeBenchPanel();
      return true;
    }
    return false;
  }

  applySettings(s: Settings): void {
    this.player.options = { sensitivity: s.sensitivity, invertY: s.invertY, headBob: s.headBob };
    this.input.arrowsLook = s.arrows === 'look';
    this.holdDoors = s.holdDoors;
    this.playerFov = s.fov;
    if (!this.titleView) {
      this.camera.fov = s.fov;
      this.camera.updateProjectionMatrix();
    }
    // The world's drifting dust and screen motion are set at load; they follow on the next load.
  }

  /** Title screen view on/off. On: the player is inactive and the camera shows the style-frame view. */
  setTitleView(on: boolean): void {
    this.titleView = on;
    if (on) {
      this.setActive(false);
      this.soundscape?.duck(false); // the title keeps the Hideout's sound at full: it is the backdrop
    } else {
      this.camera.fov = this.playerFov;
      this.camera.updateProjectionMatrix();
      this.applyCamera();
    }
  }

  /** The door between locations: heard as the view wipes away. */
  playPassage(): void {
    this.soundscape?.passage();
  }

  /** Flashlight on/off. `animate`: the switch-on flickers for a moment, and it clicks. */
  setFlashlight(on: boolean, animate = true): void {
    if (on === this.flashOn) return;
    this.flashOn = on;
    this.flashSince = this.elapsed;
    if (!animate) this.flashLevel = on ? 1 : 0;
    else this.soundscape?.flashlight(on);
    this.hooks.flashlight = on;
  }

  get flashlightOn(): boolean {
    return this.flashOn;
  }

  /** Redraws the operations board on the ops floor. */
  setOpsBoard(ops: { title: string; status: 'locked' | 'available' | 'active' | 'complete' }[], rank: string, xp: number, act: string): void {
    this.hideout?.setOpsBoard(ops, rank, xp, act);
  }

  /** The active mission's objective in the HUD (null hides it). */
  setObjective(o: { title: string; text: string; index: number; total: number } | null): void {
    this.hud.setObjective(o);
  }

  toast(text: string, kind: 'good' | 'info' = 'info'): void {
    this.hud.toast(text, kind);
  }

  /** A world reaction earned by a mission. Animated when it happens now; instant when loading. */
  react(flag: string, animate: boolean): void {
    const sc = this.hideoutSound;
    const world = this.hideout;
    if (this.dc) return this.reactDataCenter(flag, animate);
    if (this.sf) return this.reactSecurity(flag, animate);
    if (this.nd) return this.reactNetwork(flag, animate);
    if (this.mf) return this.reactMainframe(flag, animate);
    if (!world) return;
    if (flag === 'echo-awake') {
      world.setEchoAwake(true, animate);
      if (sc) {
        sc.echoAwake = true;
        const c = this.world.markers.get('fx_echo_core');
        if (animate && c) sc.echoWakes({ x: c.x, y: c.y, z: c.z });
      }
      if (animate) this.hud.showNote('ECHO’s core is waking up.', 4);
    } else if (flag === 'power-on') {
      world.setPowered(animate);
      if (!animate) {
        sc?.restore({ powered: true });
        this.openDoorNow('shutter_work');
      } else this.hud.showNote('The generator turns over…', 3);
    } else if (flag === 'crew-live') {
      world.setCrewLive(animate);
      if (animate) {
        sc?.crewPing(this.itemPosById('crew_board'));
        this.hud.showNote('A live note lit up on the crew board.', 4);
      }
    } else if (flag === 'relay-online') {
      world.setRelayOnline(animate);
      if (animate) {
        const holo = this.world.markers.get('fx_holo_table');
        sc?.mastRise({ x: MAST.x, y: 1.5, z: MAST.z }, holo ? { x: holo.x, y: holo.y, z: holo.z } : null);
        this.hud.showNote('The relay mast is rising. The holo-table wakes up.', 4);
      }
    } else if (flag === 'hatch-open') {
      world.setHatchOpen(animate);
      if (!animate) {
        sc?.restore({ hatchOpen: true });
        this.openDoorNow('door_hatch');
      }
    }
  }

  /** The relay's, the ring's, the street lamps' or the tower's timeline is running (it owns the picture for some seconds). */
  get reacting(): boolean {
    return this.dc?.reactions.relay === 'run' || this.sf?.reactions.ring === 'run' || this.nd?.reactions.lamps === 'run' || this.mf?.reactions.morning === 'run';
  }

  /** Act 2: what a flag does to the Data Center. */
  private reactDataCenter(flag: string, animate: boolean): void {
    const sc = this.dcSound;
    this.dc!.react(flag, animate);
    if (!animate) return sc?.restore(flag);
    const drive = this.itemPosById('dc_drive');
    const pump = this.itemPosById('dc_pump');
    switch (flag) {
      case 'index-online':
        this.hud.showNote('A few more racks wake up around the storage server.', 4);
        break;
      case 'disks-online':
        this.hud.showNote('Row by row, half the hall comes back.', 4);
        break;
      case 'tape-ready':
        sc?.tapeOut(drive);
        this.hud.showNote('Something clicks in the tape archive.', 4);
        break;
      case 'tape-taken':
        sc?.tapeTaken(drive);
        break;
      case 'wall-live':
        sc?.wallOn(this.itemPosById('dc_videowall'));
        this.hud.showNote('The dead panels on the video wall light up, one after another.', 4);
        break;
      case 'valve-unlocked':
        sc?.valveUnlocks(pump);
        this.hud.showNote('A knock in the pipes, from the cooling plant.', 4);
        break;
      case 'valve-closed':
        sc?.valveTurns(pump);
        this.hud.showNote('The wheel gives. Loop C falls to zero, and the light in the vault starts to stutter.', 5);
        break;
      case 'relay-ours':
        sc?.relayEvent('taken', this.itemPosById('dc_vault'));
    }
  }

  private onDataCenterEvent(name: string): void {
    const sc = this.dcSound;
    if (name.startsWith('rack:')) {
      const r = this.world.meta.racks[Number(name.slice(5))];
      if (r) sc?.rackWakes({ x: r.pos[0], y: 1.2, z: r.pos[2] });
      return;
    }
    const strip = name.startsWith('strip:') ? this.world.markers.get(`fx_on_${name.slice(6)}`) : undefined;
    sc?.relayEvent(name, strip ?? this.world.markers.get('fx_core') ?? this.itemPosById('dc_vault'));
    if (name === 'done') this.hud.showNote('The power it was hoarding runs back into the hall. Relay 14 is yours.', 5);
  }

  /** Act 3: what a flag does to the Security Facility. */
  private reactSecurity(flag: string, animate: boolean): void {
    const sc = this.sfSound;
    this.sf!.react(flag, animate);
    if (!animate) {
      if (flag === 'key-room-open') this.openDoorNow('door_sf_key');
      return sc?.restore(flag);
    }
    switch (flag) {
      case 'badge-valid':
        sc?.badgeAccepted(this.itemPosById('sf_turnstile'));
        this.hud.showNote('The lamps on the turnstiles turn blue.', 4);
        break;
      case 'cameras-down':
        sc?.camerasTip([...this.world.markers].filter(([k]) => k.startsWith('fx_cam_')).map(([, p]) => p));
        this.hud.showNote('Every camera in the room tips forward and looks at the floor.', 4);
        break;
      case 'wall-replay':
        sc?.wallPlays(this.itemPosById('sf_monitors'));
        this.hud.showNote('The camera wall starts to play a recording.', 4);
        break;
      case 'cells-open':
        sc?.cellsRelease();
        this.hud.showNote('Locks let go in the cell block, one after another.', 4);
        break;
      case 'key-room-open': {
        const d = this.doors.get('door_sf_key');
        if (d) d.target = 1;
        sc?.keyDoor(this.itemPosById('sf_keydoor'));
        this.hud.showNote('Something heavy slides away at the end of the cell block.', 5);
        break;
      }
      case 'ring-ours':
        sc?.ringEvent('taken', this.itemPosById('sf_auth_console'));
    }
  }

  private onSecurityEvent(name: string): void {
    this.sfSound?.ringEvent(name, this.world.markers.get('fx_keys') ?? this.itemPosById('sf_auth_console'));
    if (name === 'done') this.hud.showNote('The alarm has stopped. The ring is yours.', 5);
  }

  /** Act 4: what a flag does to the Network District. */
  private reactNetwork(flag: string, animate: boolean): void {
    const sc = this.ndSound;
    this.nd!.react(flag, animate);
    if (!animate) {
      if (flag === 'street-lit') this.openDoorNow('door_nd_den');
      return sc?.restore(flag);
    }
    switch (flag) {
      case 'street-answers':
        sc?.signMends({ x: 4, y: 4.2, z: -7.9 });
        this.hud.showNote('The sign over the exchange stops flickering.', 4);
        break;
      case 'phone-rings':
        sc?.phoneRings(this.itemPosById('nd_booth'));
        this.hud.showNote('Somewhere past the arch, a telephone starts to ring.', 5);
        break;
      case 'radios-wake':
        sc?.radiosWake(this.itemPosById('nd_radios'));
        this.hud.showNote('Every radio on the shelf lights up, and they all sing the same eight notes.', 5);
        break;
      case 'junction-open':
        sc?.junctionOpens(this.itemPosById('nd_junction'));
        this.hud.showNote('At the junction, three amber lamps turn blue.', 4);
        break;
      case 'good-morning':
        sc?.goodMorning(this.itemPosById('nd_junction'));
        this.hud.showNote('Behind the barrier at the junction, a shutter rolls up by itself.', 6);
    }
  }

  private onNetworkEvent(name: string): void {
    const lamp = name.startsWith('lamp:') ? this.world.markers.get(`fx_late_${name.slice(5)}`) : undefined;
    this.ndSound?.lampEvent(name, lamp ?? this.itemPosById('nd_lamp'));
    if (name !== 'done') return;
    const d = this.doors.get('door_nd_den');
    if (d) d.target = 1;
    this.ndSound?.doorEight(this.itemPosById('nd_door8'));
    this.hud.showNote('The street lamps are on. Past the arch, a door slides open.', 5);
  }

  /** Act 5: what a flag does to the tower. */
  private reactMainframe(flag: string, animate: boolean): void {
    const sc = this.mfSound;
    this.mf!.react(flag, animate);
    if (!animate) {
      if (flag === 'core-open') this.openDoorNow('door_mf_core');
      return sc?.restore(flag);
    }
    switch (flag) {
      case 'eye-closed':
        sc?.eyeShuts({ x: 0, y: 4.7, z: -19 });
        this.hud.showNote('Over the door to the machine hall, the eye goes dark.', 5);
        break;
      case 'tree-watered':
        sc?.waterRuns(this.itemPosById('mf_coffee'), this.itemPosById('mf_tree'));
        this.hud.showNote('The coffee machine lets out its last steam. In the lobby, water starts to run.', 5);
        break;
      case 'row-seven':
        sc?.rowWakes(this.itemPosById('mf_row7'));
        this.hud.showNote('In the machine hall, a dark row lights up, cabinet after cabinet: row 7.', 5);
        break;
      case 'first-machine':
        sc?.firstWakes(this.itemPosById('mf_vitrine'));
        this.hud.showNote('Out in the lobby, under glass, something very old switches itself on.', 5);
        break;
      case 'wire-in':
        sc?.plugIn(this.itemPosById('mf_boxes'));
        this.hud.showNote('The plug goes in. Over the socket, a small lamp lights up.', 4);
        break;
      case 'warden-quiet':
        sc?.hush();
        this.hud.showNote('The hum stops. You had taken it for the ventilation.', 6);
        break;
      case 'core-open': {
        const d = this.doors.get('door_mf_core');
        if (d) d.target = 1;
        sc?.coreDoor(this.itemPosById('mf_coredoor'));
        this.hud.showNote('At the far end of the machine hall, the last door slides open.', 6);
      }
    }
  }

  private onMainframeEvent(name: string): void {
    this.mfSound?.morningEvent(name, this.world.markers.get('fx_core'));
    if (name === 'song') this.hud.showNote('“hello.”', 4);
    if (name === 'done') this.hud.showNote('Room by room, the lights have come back on. Behind you, somebody shakes out an umbrella.', 6);
  }

  /** A door opened by the story, not by the player (saves, reactions). */
  private openDoorNow(id: string): void {
    const d = this.doors.get(id);
    if (!d) return;
    d.target = 1;
    d.open = 1;
    this.syncDoors();
  }

  /** Steps of the world's reaction timelines: sounds, and the doors the story opens. */
  private onWorldEvent(reaction: 'power' | 'hatch', name: string): void {
    const sc = this.hideoutSound;
    if (reaction === 'power') {
      sc?.powerEvent(name, name.startsWith('zone:') ? this.zoneCentre(name.slice(5)) : this.itemPosById('transformer'));
      if (name === 'shutter') {
        const d = this.doors.get('shutter_work');
        if (d) d.target = 1;
        sc?.shutterRoll({ x: SHUTTER.x, y: SHUTTER.height, z: (SHUTTER.z0 + SHUTTER.z1) / 2 });
      }
      if (name === 'done') this.hud.showNote('Mains power. Every room is lit, and the workshop is open.', 4);
    } else {
      sc?.hatchEvent(name, this.itemPosById('hatch'));
      if (name === 'door') {
        const d = this.doors.get('door_hatch');
        if (d) d.target = 1;
      }
      if (name === 'done') this.hud.showNote('The blast hatch is open. The corridor leads on towards the Data Center.', 5);
    }
  }

  private itemPosById(id: string) {
    const i = this.interactables.find((x) => x.id === id);
    return i ? this.itemPos(i) : { x: 0, y: 1, z: 0 };
  }

  private zoneCentre(id: string) {
    const z = this.world.meta.zones.find((x) => x.id === id);
    return z ? { x: (z.min[0] + z.max[0]) / 2, y: 2, z: (z.min[1] + z.max[1]) / 2 } : { x: 0, y: 2, z: 0 };
  }

  /** The text and kind of an interactable now (the App's rules, else the static text). */
  private view(id: string): (InteractableText & { kind?: InteractionView['kind'] }) | null {
    if (this.handlers.describe) return this.handlers.describe(id);
    return this.kit.text(id);
  }

  /** Arriving from another location: the player knows the keys by now. */
  skipControls(): void {
    this.controlsUntil = 0;
    this.hud.setControlsVisible(false);
  }

  /** Every door of this location. */
  get doorIds(): string[] {
    return [...this.doors.keys()];
  }

  resumePoint(): ResumePoint {
    return { x: this.player.x, z: this.player.z, yaw: this.player.yaw, doors: [...this.doors.values()].filter((d) => d.target === 1).map((d) => d.id) };
  }

  get stats() {
    const s = this.world.stats;
    return { screens: s.screens, animatedScreens: s.animatedScreens, sprites: s.sprites, dust: s.dust, bloom: this.out?.bloom ?? false };
  }

  resize(): void {
    const w = window.innerWidth;
    const hgt = window.innerHeight;
    this.camera.aspect = w / Math.max(1, hgt);
    this.camera.updateProjectionMatrix();
    this.out?.resize(w, hgt);
  }

  frame(now: number, t: number, dt: number): void {
    if (!this.ready || !this.out) return;
    // Sound runs even while paused, so the music and room tone don't stop dead.
    if (this.soundscape instanceof NetworkSoundscape) this.soundscape.ears = this.eye();
    this.soundscape?.update(t);
    this.writeAudioHooks();
    this.updateFlashlight(dt);
    if (this.titleView && !this.bench) {
      this.elapsed += dt;
      this.applyTitleCamera(t);
      const f = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
      this.audio.setListener(this.camera.position, { x: f.x, y: f.y, z: f.z });
      this.world.update(t, this.eye());
      this.out.render();
      this.hooks.titleView = true;
      return;
    }
    this.hooks.titleView = false;
    if (this.bench) {
      const running = this.bench.step(now, this.camera);
      this.world.update(t, this.eye());
      this.out.render();
      const r = this.renderer.info.render;
      this.benchPeak.calls = Math.max(this.benchPeak.calls, r.calls);
      this.benchPeak.triangles = Math.max(this.benchPeak.triangles, r.triangles);
      if (!running) this.finishBenchmark();
      return;
    }
    if (!this.active) {
      if (!this.watched) return;
      this.updateSound(true);
      this.world.update(t, this.eye());
      this.out.render();
      return;
    }
    this.elapsed += dt;

    const readerOpen = this.hud.readerOpen;
    if (!readerOpen && this.input.pressed('KeyF')) this.setFlashlight(!this.flashOn);
    if (!readerOpen) {
      this.player.look(this.input.takeLook());
      const keys = this.input.keyLook();
      if (keys.right || keys.down) this.player.turn(dt, keys.right, keys.down);
      this.player.step(dt, this.input.move(), this.collision);
    } else {
      this.input.takeLook();
      this.player.step(dt, { forward: 0, right: 0, sprint: false, crouch: false }, this.collision);
    }
    this.applyCamera();
    this.updateSound(readerOpen);
    this.updateInteraction(dt, readerOpen);
    for (const d of this.doors.values()) d.update(dt);
    this.syncDoors();
    this.updateZone();
    this.updateHints();

    this.world.update(t, this.eye());
    this.out.render();
    this.writeHooks();
  }

  startBenchmark(seconds: number, onDone?: (report: string) => void): void {
    if (!this.ready || this.bench) return;
    this.closeBenchPanel();
    const b = this.world.meta.bench;
    this.bench = new Benchmark({ positions: b.positions.map((p) => new THREE.Vector3(...p)), targets: b.targets.map((p) => new THREE.Vector3(...p)) }, seconds);
    this.benchPeak = { calls: 0, triangles: 0 };
    this.benchDone = onDone ?? null;
    // Every door open, so the route can pass through.
    for (const d of this.doors.values()) d.open = 1;
    this.syncDoors();
    this.input.enabled = false;
    this.input.releaseLock();
    this.hud.setVisible(false);
    this.hooks.benchmark = true;
  }

  dispose(): void {
    window.removeEventListener('pointerdown', this.unlockAudio);
    window.removeEventListener('keydown', this.unlockAudio);
    this.input.dispose();
    this.hud.dispose();
    this.benchPanel?.remove();
    this.soundscape?.dispose();
    this.flashlight?.dispose();
    this.out?.dispose();
    this.world.dispose();
  }

  // ---------------------------------------------------------------- internals

  /** Where the camera is on the floor plan (the Data Center draws only the rooms seen from there). */
  private eye(): { x: number; z: number } {
    return { x: this.camera.position.x, z: this.camera.position.z };
  }

  /** The title view: the location's style frame, breathing a little (still with reduced motion). */
  private applyTitleCamera(t: number): void {
    const sf = this.world.styleFrame;
    const sway = this.reduced ? 0 : 1;
    this.camera.position.copy(sf.position).add(new THREE.Vector3(Math.sin(t * 0.11) * 0.25 * sway, Math.sin(t * 0.17) * 0.04 * sway, 0));
    this.camera.quaternion.copy(sf.quaternion);
    this.camera.rotateY(Math.sin(t * 0.07) * 0.035 * sway);
    if (this.camera.fov !== sf.fov) {
      this.camera.fov = sf.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  /** Flashlight level: eases on (with a couple of flickers when it is switched on) and off. */
  private updateFlashlight(dt: number): void {
    const spot = this.flashlight;
    if (!spot) return;
    const target = this.flashOn ? 1 : 0;
    this.flashLevel += (target - this.flashLevel) * Math.min(1, dt * 14);
    const since = this.elapsed - this.flashSince;
    const flicker = this.flashOn && !this.reduced && since < 0.35 && Math.sin(since * 90) > 0.2 ? 0.35 : 1;
    // a gentle hand-held sway
    if (!this.reduced) spot.target.position.set(0.02 + Math.sin(this.elapsed * 1.3) * 0.015, -0.06 + Math.sin(this.elapsed * 0.9) * 0.012, -1);
    spot.intensity = FLASHLIGHT_CANDELA * this.flashLevel * flicker;
  }

  private applyCamera(): void {
    const [x, y, z] = this.player.eye(this.reduced);
    this.camera.position.set(x, y, z);
    this.camera.rotation.set(this.player.pitch, this.player.yaw, 0);
  }

  private updateInteraction(dt: number, readerOpen: boolean): void {
    const ePressed = this.input.pressed('KeyE');
    if (readerOpen) {
      if (ePressed) this.hud.closeReader();
      this.hud.setPrompt(null);
      return;
    }
    const [ex, ey, ez] = this.player.eye(this.reduced);
    this.target = pickTarget([ex, ey, ez], this.player.forward(), this.usable(this.zone));
    const item = this.target ? this.interactables.find((i) => i.id === this.target) : undefined;
    const text = this.target ? (this.view(this.target) ?? undefined) : undefined;
    if (this.pulling && this.pulling !== this.target) this.pulling = null; // walked or looked away
    if (!item || !text) {
      this.hud.setPrompt(null);
      for (const d of this.doors.values()) d.holdStep(dt, false);
      if (this.straining) {
        this.straining = false;
        this.shudder = 0;
        this.soundscape?.doorStrain({ x: 0, y: 1, z: 0 }, 0);
      }
      return;
    }

    if (item.kind === 'door') {
      const door = this.doors.get(item.id);
      if (!door) return;
      if (door.mode === 'hold') {
        if (ePressed && !this.holdDoors) this.pulling = door.id;
        const holding = this.input.isDown('KeyE') || this.pulling === door.id;
        const gaveWay = door.holdStep(dt, holding);
        if (gaveWay) {
          this.straining = false;
          this.shudder = 0;
          this.hud.pulse();
          this.soundscape?.doorGiveWay(this.doorPos(door.id));
          this.hud.showNote('The door grinds open on its rails.', 3);
        } else if (holding && door.hold > 0) {
          this.straining = true;
          this.shudder = door.hold;
          this.soundscape?.doorStrain(this.doorPos(door.id), door.hold);
        } else if (this.straining) {
          this.straining = false;
          this.shudder = 0;
          this.soundscape?.doorStrain(this.doorPos(door.id), 0);
        }
        this.hud.setPrompt({ verb: text.verb, label: text.label, hold: door.hold });
      } else {
        this.hud.setPrompt({ verb: door.target === 1 ? 'Close' : 'Open', label: text.label });
        if (ePressed) {
          const clear = !this.collision.overlaps(this.player.x, this.player.z, PLAYER.radius + 0.05, door.id);
          if (door.press(clear)) {
            this.hud.pulse();
            this.soundscape?.doorSlide(this.doorPos(door.id), door.target === 1);
          }
          else {
            this.sound.error();
            this.hud.showNote('Step out of the doorway first.', 2.5);
          }
        }
      }
      return;
    }

    this.hud.setPrompt({ verb: text.verb, label: text.label });
    if (!ePressed) return;
    this.hud.pulse();
    switch (text.kind ?? item.kind) {
      case 'action':
        if (item.id.startsWith('breaker_')) this.hideoutSound?.breaker(this.itemPos(item));
        this.handlers.onAction?.(item.id);
        break;
      case 'terminal':
        this.sound.connect();
        this.handlers.onTerminal(item.id);
        break;
      case 'read':
        this.soundscape?.item('read', this.itemPos(item));
        this.hud.openReader(text.title ?? text.label.toUpperCase(), text.text ?? '');
        this.handlers.onRead?.(item.id);
        break;
      case 'locked':
        this.soundscape?.item('locked', this.itemPos(item));
        this.hud.showNote(text.text ?? 'Locked.');
        break;
      default:
        if (item.id.startsWith('breaker_')) this.hideoutSound?.breakerStuck(this.itemPos(item));
        else this.sound.tick();
        this.hud.showNote(text.text ?? text.label);
        this.handlers.onLook?.(item.id);
    }
  }

  private doorPos(id: string) {
    const i = this.interactables.find((x) => x.id === id);
    return i ? this.itemPos(i) : { x: 0, y: 1, z: 0 };
  }

  private itemPos(i: InteractableMeta) {
    return { x: i.pos[0], y: i.pos[1], z: i.pos[2] };
  }

  /** Listener follows the camera; footsteps; room tone follows the zone. */
  private updateSound(readerOpen: boolean): void {
    const sc = this.soundscape;
    if (!sc) return;
    const f = this.player.forward();
    this.audio.setListener(this.camera.position, { x: f[0], y: f[1], z: f[2] });
    if (this.zone && sc.hooks.zone !== this.zone) sc.setZone(this.zone);
    if (this.player.steps !== this.lastSteps) {
      this.lastSteps = this.player.steps;
      if (!readerOpen) {
        const m = this.input.move();
        const kind = m.crouch ? 'crouch' : m.sprint && m.forward > 0 ? 'sprint' : 'walk';
        sc.footstep(this.player.x, this.player.z, kind, this.player.floor > 0.05);
      }
    }
    // a scuff when stopping
    const moving = this.player.speed > 0.6;
    if (this.wasMoving && !moving && !readerOpen) sc.footstep(this.player.x, this.player.z, 'crouch', this.player.floor > 0.05);
    this.wasMoving = moving;
  }

  private writeAudioHooks(): void {
    if (!this.soundscape) return;
    this.hooks.audio = {
      ...this.soundscape.hooks,
      context: this.audio.ctx?.state ?? 'none',
      played: this.audio.counters.played,
      skipped: this.audio.counters.skipped,
      buses: { ...this.audio.busGains },
    };
  }

  private syncDoors(): void {
    for (const d of this.doors.values()) {
      const wobble = d.mode === 'hold' && this.shudder > 0 && !this.reduced ? Math.sin(this.elapsed * 57) * 0.006 * this.shudder : 0;
      this.world.setDoor(d.id, d.eased + wobble);
      if (d.target === 1 && d.passable) this.collision.openDoors.add(d.id);
      else if (d.target === 0) this.collision.openDoors.delete(d.id);
    }
  }

  private updateZone(): void {
    const z = zoneAt(this.world.meta.zones, this.player.x, this.player.z);
    if (z && z.id !== this.zone) {
      this.zone = z.id;
      this.handlers.onRoom?.(z.id);
      this.hud.showZone(this.kit.zoneLabels[z.id] ?? z.label);
    }
  }

  private enterZone(force: boolean): void {
    const z = zoneAt(this.world.meta.zones, this.player.x, this.player.z);
    if (z && (force || z.id !== this.zone)) {
      this.zone = z.id;
      this.handlers.onRoom?.(z.id);
      this.hud.showZone(this.kit.zoneLabels[z.id] ?? z.label);
    }
  }

  private updateHints(): void {
    // Controls card: until the player has walked a few metres, then 5 more seconds.
    if (this.controlsUntil === Infinity) {
      if (!this.movedFrom) this.movedFrom = [this.player.x, this.player.z];
      if (Math.hypot(this.player.x - this.movedFrom[0], this.player.z - this.movedFrom[1]) > 3) this.controlsUntil = this.elapsed + 5;
    } else if (this.elapsed > this.controlsUntil) {
      this.hud.setControlsVisible(false);
    }
    const mode = this.input.mode;
    let hint = '';
    if (mode === 'none') hint = 'Click the view to look around with the mouse, or use I J K L';
    else if (mode === 'drag' && this.elapsed < this.hintUntil) hint = 'Mouse capture is blocked here — hold the left button and drag to look';
    this.hud.setHint(hint);
  }

  private writeHooks(): void {
    const hk = this.hooks;
    hk.zone = this.zone;
    hk.pos = [this.camera.position.x, this.camera.position.y, this.camera.position.z];
    hk.yaw = this.player.yaw;
    hk.pitch = this.player.pitch;
    hk.target = this.target;
    hk.prompt = this.target ? (this.view(this.target)?.label ?? null) : null;
    for (const d of this.doors.values()) hk.doors[d.id] = d.open;
    hk.readerOpen = this.hud.readerOpen;
    hk.lookMode = this.input.mode;
    if (this.world.drawn) hk.drawn = [...this.world.drawn];
    if (this.dc) hk.dc = this.dc.reactions;
    if (this.sf) hk.sf = this.sf.reactions;
    if (this.nd) hk.nd = this.nd.reactions;
    if (this.mf) hk.mf = this.mf.reactions;
    if (!this.hideout) return;
    hk.echoAwake = this.hideout.echoAwake;
    hk.reactions = this.hideout.reactions;
  }

  private finishBenchmark(): void {
    if (!this.bench) return;
    const r = this.bench.result();
    this.bench = null;
    this.hooks.benchmark = false;
    const mem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
    const size = this.renderer.getSize(new THREE.Vector2());
    this.lastReport = formatBenchmarkReport({
      preset: this.preset,
      gpu: this.gpu,
      ...r,
      drawCalls: this.benchPeak.calls,
      triangles: this.benchPeak.triangles,
      textures: this.renderer.info.memory.textures,
      heapMb: mem ? mem.usedJSHeapSize / 1048576 : null,
      pixelRatio: effectivePixelRatio(this.preset, window.devicePixelRatio),
      canvas: `${size.x}x${size.y}`,
      bloom: this.out?.bloom ?? false,
      userAgent: navigator.userAgent,
      scene: `${this.kit.name}, full route (draw calls and triangles are the peak frame) · flashlight ${this.flashOn ? 'on' : 'off'}${this.hideout ? ` · world: power ${this.hideout.powered ? 'on' : 'battery'}, relay ${this.hideout.reactions.relay === 'off' ? 'down' : 'up'}, hatch ${this.hideout.reactions.hatch === 'off' ? 'shut' : 'open'}` : ''}${this.dc ? ` · world: ${this.dc.reactions.racks} racks up, relay ${this.dc.reactions.relay === 'off' ? 'WARDEN’s' : 'ours'}` : ''}${this.sf ? ` · world: ring ${this.sf.reactions.ring === 'off' ? 'WARDEN’s' : 'ours'}` : ''}${this.nd ? ` · world: street lamps ${this.nd.reactions.lamps === 'off' ? 'dead' : 'on'}` : ''}`,
    });
    // Put the world back as the player left it.
    for (const d of this.doors.values()) d.open = d.target;
    this.syncDoors();
    this.applyCamera();
    this.showBenchPanel();
    window.dispatchEvent(new CustomEvent('neon:benchmark', { detail: { ...r, report: this.lastReport, peakCalls: this.benchPeak.calls, peakTriangles: this.benchPeak.triangles } }));
    this.benchDone?.(this.lastReport);
  }

  private showBenchPanel(): void {
    const pre = h('pre', { class: 'bench-panel__report' }, this.lastReport);
    const status = h('p', { class: 'pm-note' });
    const copy = h('button', { class: 'np-btn np-btn--primary', type: 'button' }, 'Copy report');
    copy.addEventListener('click', () => {
      void navigator.clipboard.writeText(this.lastReport).then(
        () => (status.textContent = 'Report copied.'),
        () => (status.textContent = 'Copy was blocked here. Select the text above and copy it by hand.'),
      );
    });
    const close = h('button', { class: 'np-btn', type: 'button' }, 'Close');
    close.addEventListener('click', () => this.closeBenchPanel());
    this.benchPanel = h(
      'section',
      { class: 'bench-panel np-panel', role: 'dialog', 'aria-label': 'Benchmark result' },
      h('h2', { class: 'pm-title' }, 'Benchmark result'),
      pre,
      h('div', { class: 'bench-panel__actions' }, copy, close),
      status,
    );
    this.host.append(this.benchPanel);
    copy.focus();
  }

  private closeBenchPanel(): void {
    if (!this.benchPanel) return;
    this.benchPanel.remove();
    this.benchPanel = null;
    this.input.enabled = this.active;
    this.hud.setVisible(this.active);
  }
}
