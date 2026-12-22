/**
 * The Hideout's sound, all synthesized with Web Audio:
 *
 * - Room tone per zone: filtered air noise, mains hum where there is power, reverb size.
 * - Positional sources: ECHO's dormant core hum (breathing with its light), the monitor wall's
 *   faint whine, the holo-table shimmer, the flickering stairwell bulb's buzz (gated by the same
 *   flicker as the light), relay clicks on the red beacons (on each pulse), the NEXUS seal's drone,
 *   the noodle cooker's simmer, water dripping into the stairwell puddle.
 * - Footsteps on concrete, water and the rug (landing on each head-bob dip), doors, items.
 * - Generative ambient music on the music bus (slow chords in D dorian, sparse echoing notes).
 *
 * - The street above: rain through the collapsed stairwell entrance, and now and then a
 *   train passing far overhead (a slow rumble, louder near the stairwell).
 * - World reactions: breaker, generator spin-up and its running drone, relays as each room
 *   comes back, mains hum everywhere once powered, the workshop shutter, the crew board's live
 *   ping, the relay mast's servo, the seal dying and the blast hatch.
 *
 * What every location shares (room tone, steps, doors, items, the music player) is in
 * src/world/kit/soundscape-base.ts. Data (room tones, surfaces, drip points) lives in src/content/hideout/soundscape.ts.
 */
import type { AudioEngine, Vec3 } from '../../../engine/audio';
import { CHORDS, NEXT } from '../../../engine/audio-logic';
import { DRIPS, ROOM_TONE, surfaceAt } from '../../../content/hideout/soundscape';
import { LocationSoundscape } from '../../kit/soundscape-base';
import { beaconLevel, bulbFlicker, type LightKind } from './hideout';

export interface SoundscapeSources {
  markers: Map<string, { x: number; y: number; z: number }>;
  lights: { name: string; kind: LightKind; phase: number }[];
  interactables: { id: string; pos: [number, number, number] }[];
}

const v = (p: { x: number; y: number; z: number }): Vec3 => ({ x: p.x, y: p.y, z: p.z });
const vp = (p: [number, number, number]): Vec3 => ({ x: p[0], y: p[1], z: p[2] });

export class HideoutSoundscape extends LocationSoundscape {
  private bulb: GainNode | null = null;
  private core: GainNode | null = null;
  private beacons: { pos: Vec3; phase: number; wasHigh: boolean }[] = [];
  private bulbPhase = 0;
  private nextDrip = 0;
  private nextBubble = 0;
  private noodles: Vec3 | null = null;
  private sealGain: GainNode | null = null;
  private nextTrain = 0;
  private street: Vec3 | null = null;
  private genGain: GainNode | null = null;
  /** Mains power is on (Mission 2): beacons stop, every room hums. */
  powered = false;

  constructor(audio: AudioEngine, private readonly src: SoundscapeSources, private readonly reducedMotion: boolean) {
    super(audio, { rooms: ROOM_TONE, surfaceAt, chords: CHORDS, next: NEXT, seed: 2089 });
  }

  /** With mains power every room carries some hum (the corridor beyond the hatch stays quiet). */
  protected override humFor(zone: string, base: number): number {
    return this.powered && zone !== 'beyond' ? Math.max(base, zone === 'gen' ? 0.06 : 0.07) : base;
  }

  protected build(): void {
    const a = this.audio;
    const ctx = a.ctx!;
    const m = this.src.markers;
    // ---- ECHO's core: two soft tones a fifth apart, breathing with the light
    const corePos = m.get('fx_echo_core');
    if (corePos) {
      this.core = ctx.createGain();
      this.core.gain.value = 0.12;
      a.route(this.core, this.duckGain!, v(corePos), 0.25);
      for (const [f, type, g] of [[110, 'sine', 0.6], [165.4, 'sine', 0.3], [220.7, 'triangle', 0.12]] as const) {
        const o = this.osc();
        o.type = type;
        o.frequency.value = f;
        const og = ctx.createGain();
        og.gain.value = g;
        o.connect(og).connect(this.core);
        o.start();
      }
      this.hooks.loops++;
    }
    // ---- monitor wall: a faint high whine (old screens)
    const wall = m.get('fx_nexus_glow');
    if (wall) this.loopNoise(v(wall), 'bandpass', 5200, 8, 0.05, 0.05);
    // ---- holo-table: a quiet glassy shimmer
    const holo = m.get('fx_holo_table');
    if (holo) {
      const g = ctx.createGain();
      g.gain.value = 0.025;
      a.route(g, this.duckGain!, v(holo), 0.3);
      for (const f of [1318.5, 1975.5, 2637]) {
        const o = this.osc();
        o.frequency.value = f;
        const lfo = this.osc();
        lfo.frequency.value = 0.13 + f / 40000;
        const lg = ctx.createGain();
        lg.gain.value = 0.5;
        const og = ctx.createGain();
        og.gain.value = 0.5;
        lfo.connect(lg).connect(og.gain);
        o.connect(og).connect(g);
        o.start();
        lfo.start();
      }
      this.hooks.loops++;
    }
    // ---- the failing stairwell bulb: 100 Hz buzz, gated by the same flicker as the light
    const bulbPos = m.get('fx_flicker_stair');
    if (bulbPos) {
      this.bulbPhase = this.src.lights.find((l) => l.kind === 'flicker')?.phase ?? 0;
      this.bulb = ctx.createGain();
      this.bulb.gain.value = 0.05;
      const o = this.osc();
      o.type = 'sawtooth';
      o.frequency.value = 100;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 400;
      f.Q.value = 2;
      o.connect(f).connect(this.bulb);
      a.route(this.bulb, this.duckGain!, v(bulbPos), 0.4);
      o.start();
      this.hooks.loops++;
    }
    // ---- the NEXUS seal: two detuned low saws, slowly beating
    const seal = m.get('fx_seal');
    if (seal) {
      const g = ctx.createGain();
      g.gain.value = this.sealOpen ? 0 : 0.16;
      this.sealGain = g;
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 320;
      f.connect(g);
      a.route(g, this.duckGain!, v(seal), 0.5);
      for (const fr of [55, 55.35, 82.6]) {
        const o = this.osc();
        o.type = 'sawtooth';
        o.frequency.value = fr;
        o.connect(f);
        o.start();
      }
      this.hooks.loops++;
    }
    // ---- red beacons (battery): a relay click on each pulse
    for (const l of this.src.lights.filter((x) => x.kind === 'beacon')) {
      const idx = Number(/(\d+)$/.exec(l.name)?.[1] ?? NaN);
      const p = m.get(`fx_beacon_${idx}`);
      if (p) this.beacons.push({ pos: v(p), phase: l.phase, wasHigh: false });
    }
    // ---- the street above: rain hissing through the rubble of the old entrance
    const rubble = this.src.interactables.find((i) => i.id === 'street_rubble');
    if (rubble) {
      this.street = vp(rubble.pos);
      this.loopNoise(this.street, 'lowpass', 2600, 0.5, 0.06, 0.6);
      this.loopNoise(this.street, 'bandpass', 5200, 0.8, 0.018, 0.4); // the fine patter on top
    }
    // ---- the noodle cooker simmers
    const n = this.src.interactables.find((i) => i.id === 'noodles');
    if (n) {
      this.noodles = vp(n.pos);
      this.loopNoise(this.noodles, 'bandpass', 900, 1.5, 0.05, 0.1);
    }

    this.nextTrain = ctx.currentTime + 25 + this.rand() * 30;
    this.nextDrip = ctx.currentTime + 2;
    this.nextBubble = ctx.currentTime + 1;
    if (this.powered) this.startGenerator(false);
  }

  /** True once the hatch has been opened (the seal's drone is gone). */
  private sealOpen = false;

  /** The generator's running sound: a low 25 Hz-family drone with a slow throb, and air. */
  private startGenerator(spinUp: boolean): void {
    const a = this.audio;
    const ctx = a.ctx;
    const pos = this.src.interactables.find((i) => i.id === 'transformer');
    if (!ctx || !this.duckGain || !pos || this.genGain) return;
    const g = ctx.createGain();
    g.gain.value = 0;
    a.route(g, this.duckGain, vp(pos.pos), 0.6);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 380;
    f.connect(g);
    for (const [fr, type, lvl] of [[50, 'sawtooth', 0.35], [75, 'triangle', 0.25], [100, 'sawtooth', 0.12]] as const) {
      const o = this.osc();
      o.type = type;
      o.frequency.value = spinUp ? fr * 0.3 : fr;
      if (spinUp) o.frequency.setTargetAtTime(fr, ctx.currentTime + 0.3, 0.7);
      const og = ctx.createGain();
      og.gain.value = lvl;
      // a slow throb, as the engine labours
      const lfo = this.osc();
      lfo.frequency.value = 0.7 + fr / 500;
      const lg = ctx.createGain();
      lg.gain.value = lvl * 0.3;
      lfo.connect(lg).connect(og.gain);
      lfo.start();
      o.connect(og).connect(f);
      o.start();
    }
    const air = this.noise('brown');
    if (air) {
      const af = ctx.createBiquadFilter();
      af.type = 'bandpass';
      af.frequency.value = 180;
      const ag = ctx.createGain();
      ag.gain.value = 0.25;
      air.connect(af).connect(ag).connect(g);
    }
    g.gain.setTargetAtTime(0.32, ctx.currentTime + (spinUp ? 0.3 : 0), spinUp ? 0.9 : 0.01);
    this.genGain = g;
    this.hooks.loops++;
  }

  /** ECHO's core hums fuller once it is awake (Mission 1). */
  echoAwake = false;

  /** The moment ECHO wakes: a rising shimmer from its core. */
  echoWakes(pos: Vec3): void {
    this.echoAwake = true;
    const a = this.audio;
    a.burst({ bus: 'sfx', filter: 'bandpass', freq: 300, sweepTo: 2400, q: 2, duration: 2.6, gain: 0.25, attack: 1.2, pos, reverb: 0.7, priority: 4 });
    [220, 330, 440, 660].forEach((f, i) => a.tone({ bus: 'sfx', freq: f, duration: 2.4, gain: 0.05, type: 'triangle', lowpass: 2200, attack: 0.3, delay: 0.6 + i * 0.25, pos, reverb: 0.7, priority: 4 }));
  }

  /** Per frame (also while paused, so music keeps flowing). t = world time in seconds. */
  update(t: number): void {
    const ctx = this.audio.ctx;
    if (!ctx || !this.hooks.started) return;
    const now = ctx.currentTime;
    if (this.bulb) this.bulb.gain.setTargetAtTime(0.05 * (this.reducedMotion ? 0.85 : bulbFlicker(t, this.bulbPhase)) ** 2, now, 0.01);
    if (this.core) {
      const rate = this.echoAwake ? 2.6 : 1.4;
      this.core.gain.setTargetAtTime((this.echoAwake ? 0.2 : 0.12) * (this.reducedMotion ? 1 : 0.75 + 0.25 * Math.sin(t * rate)), now, 0.05);
    }
    for (const b of this.powered ? [] : this.beacons) {
      const high = beaconLevel(t, b.phase) > 0.8;
      if (high && !b.wasHigh) this.beaconClick(b.pos);
      b.wasHigh = high;
    }
    if (now >= this.nextDrip) {
      this.nextDrip = now + 1.2 + this.rand() * 3.8;
      const d = DRIPS[Math.floor(this.rand() * DRIPS.length)]!;
      const f = 1500 + this.rand() * 900;
      this.audio.tone({ bus: 'ambience', freq: f, to: f * 0.62, duration: 0.09, gain: 0.18, pos: vp(d), reverb: 0.9, priority: 0.2 });
    }
    if (now >= this.nextTrain) {
      this.nextTrain = now + 55 + this.rand() * 65;
      this.train();
    }
    if (this.noodles && now >= this.nextBubble) {
      this.nextBubble = now + 0.15 + this.rand() * 0.6;
      const f = 300 + this.rand() * 500;
      this.audio.tone({ bus: 'ambience', freq: f, to: f * 1.6, duration: 0.05, gain: 0.04, pos: this.noodles, priority: 0.1 });
    }
    this.scheduleMusic(now);
  }

  /** The battery relay on a red beacon, once per pulse. */
  beaconClick(pos: Vec3): void {
    // A small relay closing: two soft muted clicks 22 ms apart with a little body.
    // (was a 3 kHz high-passed tick, measured 41 % high-frequency energy; now under 10 %.)
    const a = this.audio;
    for (const d of [0, 0.022]) a.burst({ bus: 'ambience', filter: 'bandpass', freq: 1400, q: 1.5, duration: 0.012, gain: 0.24, attack: 0.0015, delay: d, pos, reverb: 0.35, priority: 0.3 });
    a.tone({ bus: 'ambience', freq: 420, to: 360, duration: 0.03, gain: 0.08, attack: 0.002, pos, priority: 0.3 });
  }

  // ---------------------------------------------------------------- world reactions
  /** Restore what a save already earned, with no one-shots. */
  restore(state: { powered?: boolean; hatchOpen?: boolean }): void {
    if (state.powered && !this.powered) {
      this.powered = true;
      if (this.hooks.started) this.startGenerator(false);
    }
    if (state.hatchOpen) {
      this.sealOpen = true;
      this.sealGain?.gain.setTargetAtTime(0, this.audio.ctx?.currentTime ?? 0, 0.05);
    }
    if (this.hooks.zone) this.setZone(this.hooks.zone, true);
  }

  /** Throwing a breaker: a heavy lever, the contacts closing with a short arc. */
  breaker(pos: Vec3): void {
    const a = this.audio;
    a.tone({ bus: 'sfx', freq: 180, to: 70, duration: 0.22, gain: 0.5, type: 'triangle', lowpass: 900, attack: 0.004, pos, reverb: 0.6, priority: 4 });
    a.burst({ bus: 'sfx', filter: 'lowpass', freq: 1600, duration: 0.05, gain: 0.35, attack: 0.002, pos, reverb: 0.5, priority: 4 });
    // the arc: a brief crackle, kept low so it isn't harsh
    for (let i = 0; i < 4; i++) a.burst({ bus: 'sfx', filter: 'bandpass', freq: 2400 - i * 300, q: 2, duration: 0.025, gain: 0.12, attack: 0.002, delay: 0.06 + i * 0.03 + this.rand() * 0.02, pos, priority: 3 });
  }

  /** A breaker that is already closed: a stiff lever that won't move. */
  breakerStuck(pos: Vec3): void {
    this.audio.tone({ bus: 'sfx', freq: 240, to: 200, duration: 0.09, gain: 0.25, type: 'triangle', lowpass: 1000, attack: 0.003, pos, reverb: 0.4, priority: 2 });
  }

  /** Mission 2's timeline, step by step (names from reactions.ts POWER_EVENTS). */
  powerEvent(name: string, pos: Vec3): void {
    const a = this.audio;
    if (name === 'gen-spin') {
      this.powered = true;
      this.startGenerator(true);
      a.burst({ bus: 'sfx', filter: 'lowpass', freq: 200, sweepTo: 700, duration: 2.2, gain: 0.45, attack: 0.6, pos, reverb: 0.8, priority: 4, brown: true });
    } else if (name === 'gen-lit') {
      a.tone({ bus: 'sfx', freq: 110, to: 70, duration: 0.3, gain: 0.35, type: 'triangle', lowpass: 600, pos, reverb: 0.7, priority: 3 });
    } else if (name.startsWith('zone:')) {
      // a contactor closing somewhere in the walls, and the lights coming up
      a.tone({ bus: 'sfx', freq: 130, to: 80, duration: 0.16, gain: 0.22, type: 'triangle', lowpass: 700, pos, reverb: 0.9, priority: 2 });
      a.tone({ bus: 'sfx', freq: 100, duration: 0.5, gain: 0.04, type: 'sawtooth', lowpass: 400, attack: 0.05, delay: 0.05, reverb: 0.5, priority: 1 });
      if (this.hooks.zone) this.setZone(this.hooks.zone);
    }
  }

  /** The workshop's roller shutter rolling up (about 1.6 s). */
  shutterRoll(pos: Vec3): void {
    const a = this.audio;
    a.tone({ bus: 'sfx', freq: 160, to: 120, duration: 0.12, gain: 0.3, type: 'triangle', lowpass: 800, pos, reverb: 0.4, priority: 3 });
    // slats rattling over the drum: a run of soft knocks speeding up then slowing
    for (let i = 0; i < 22; i++) {
      const at = 0.1 + 1.5 * Math.sin((i / 22) * (Math.PI / 2));
      a.burst({ bus: 'sfx', filter: 'bandpass', freq: 700 + this.rand() * 300, q: 2.5, duration: 0.03, gain: 0.14, attack: 0.002, delay: at, pos, reverb: 0.35, priority: 2 });
    }
    a.tone({ bus: 'sfx', freq: 90, to: 140, duration: 1.6, gain: 0.05, type: 'sawtooth', lowpass: 500, attack: 0.1, delay: 0.1, pos, priority: 2 });
    a.tone({ bus: 'sfx', freq: 110, to: 60, duration: 0.2, gain: 0.35, delay: 1.7, pos, reverb: 0.5, priority: 3 });
  }

  /** Mission 3: a live channel opens on the crew board. */
  crewPing(pos: Vec3): void {
    const a = this.audio;
    [880, 1318.5].forEach((f, i) => a.tone({ bus: 'sfx', freq: f, duration: 0.5, gain: 0.13, type: 'sine', attack: 0.01, delay: i * 0.14, pos, reverb: 0.6, priority: 3 }));
  }

  /** Mission 4: the relay mast telescoping up to the ceiling port (about 2.6 s), then the uplink. */
  mastRise(pos: Vec3, holo: Vec3 | null): void {
    const a = this.audio;
    for (let i = 0; i < 3; i++) {
      a.tone({ bus: 'sfx', freq: 220 + i * 40, to: 300 + i * 40, duration: 1.3, gain: 0.05, type: 'triangle', lowpass: 1200, attack: 0.1, delay: i * 0.55, pos, priority: 3 });
      a.tone({ bus: 'sfx', freq: 140, to: 90, duration: 0.12, gain: 0.25, type: 'triangle', lowpass: 700, delay: i * 0.55 + 1.3, pos, reverb: 0.5, priority: 3 });
    }
    if (holo) [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => a.tone({ bus: 'sfx', freq: f, duration: 1.2, gain: 0.045, type: 'sine', attack: 0.05, delay: 1.4 + i * 0.12, pos: holo, reverb: 0.8, priority: 3 }));
  }

  /** Mission 5's timeline: the seal dies, then the blast hatch grinds aside. */
  hatchEvent(name: string, pos: Vec3): void {
    const a = this.audio;
    const ctx = a.ctx;
    if (name === 'seal-break') {
      this.sealOpen = true;
      if (ctx) this.sealGain?.gain.setTargetAtTime(0, ctx.currentTime, 0.12);
      // the drone falls away in pitch, with a release of pressure
      a.tone({ bus: 'sfx', freq: 110, to: 30, duration: 1.0, gain: 0.3, type: 'sawtooth', lowpass: 400, pos, reverb: 0.7, priority: 4 });
      a.burst({ bus: 'sfx', filter: 'bandpass', freq: 1200, sweepTo: 400, q: 0.8, duration: 1.1, gain: 0.25, attack: 0.02, pos, reverb: 0.6, priority: 4 });
    } else if (name === 'door') {
      a.tone({ bus: 'sfx', freq: 200, to: 60, duration: 0.4, gain: 0.5, type: 'triangle', lowpass: 700, attack: 0.005, pos, reverb: 0.8, priority: 4 });
      a.burst({ bus: 'sfx', filter: 'lowpass', freq: 260, duration: 1.7, gain: 0.8, attack: 0.15, delay: 0.1, pos, reverb: 0.8, priority: 4, brown: true });
      a.tone({ bus: 'sfx', freq: 80, to: 40, duration: 0.5, gain: 0.6, delay: 1.75, pos, reverb: 0.9, priority: 4 });
    }
  }

  /** A train passing far overhead: about 7 s of rumble swelling and fading, a few rail joints. */
  train(): void {
    const a = this.audio;
    const pos = this.street ?? undefined;
    // the rumble everywhere (felt through the ground), louder near the stairwell
    a.burst({ bus: 'ambience', filter: 'lowpass', freq: 90, sweepTo: 140, duration: 7, gain: 0.5, attack: 3, priority: 1, brown: true });
    if (pos) a.burst({ bus: 'ambience', filter: 'lowpass', freq: 220, sweepTo: 160, duration: 6, gain: 0.25, attack: 2.5, pos, reverb: 0.8, priority: 1, brown: true });
    for (let i = 0; i < 6; i++) {
      const d = 2.2 + i * 0.42 + (i % 2) * 0.12;
      a.burst({ bus: 'ambience', filter: 'lowpass', freq: 320, duration: 0.09, gain: 0.08, attack: 0.01, delay: d, ...(pos ? { pos } : {}), reverb: 0.7, priority: 0.5 });
    }
  }
}
