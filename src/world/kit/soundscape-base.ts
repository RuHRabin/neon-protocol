/**
 * What every location's sound shares (first written for the Hideout):
 * room tone per zone, mains hum, reverb size, ducking, footsteps, doors, items, the flashlight and
 * the generative music player. A location extends this with its own continuous sounds and events.
 *
 * dispose() fades everything out and stops every continuous source, so travelling between
 * locations leaves nothing running.
 */
import type { AudioEngine, Vec3 } from '../../engine/audio';
import { midiToHz, nextChord, seeded } from '../../engine/audio-logic';

export interface RoomTone {
  /** Low-pass cutoff of the room's air (Hz): lower = heavier, more enclosed. */
  air: number;
  /** Level of the air noise, 0..1. */
  airGain: number;
  /** Mains hum from powered electronics, 0..1 (0 where the power is out). */
  hum: number;
  /** Reverb send, 0..1: bare concrete stairwell and bay ring the most. */
  reverb: number;
}

/** tile = a data center's raised floor: hollow underneath. polished = hard stone, a clean heel (Security Facility).
 * wet = a street in the rain: a sole on stone with a thin splash. water = a real puddle. */
export type Surface = 'concrete' | 'water' | 'wet' | 'rug' | 'tile' | 'polished';

/** The tables one location plays from. */
export interface SoundData {
  rooms: Readonly<Record<string, RoomTone>>;
  surfaceAt(x: number, z: number): Surface;
  /** The score: chords (MIDI notes, low to high) and which may follow which. */
  chords: readonly (readonly number[])[];
  next: readonly (readonly number[])[];
  seed: number;
}

export interface SoundscapeHooks {
  started: boolean;
  zone: string | null;
  footsteps: number;
  lastSurface: Surface | null;
  chord: number;
  chords: number;
  loops: number;
  ducked: boolean;
}

export abstract class LocationSoundscape {
  readonly hooks: SoundscapeHooks = { started: false, zone: null, footsteps: 0, lastSurface: null, chord: 0, chords: 0, loops: 0, ducked: false };
  private air: { filter: BiquadFilterNode; gain: GainNode } | null = null;
  private hum: GainNode | null = null;
  protected duckGain: GainNode | null = null;
  private grind: { gain: GainNode; filter: BiquadFilterNode; src: AudioBufferSourceNode } | null = null;
  private nextChordAt = 0;
  private nextSparkle = 0;
  private chord = 0;
  protected rand: () => number;
  protected musicOut: GainNode | null = null;
  private echoOut: AudioNode | null = null;
  /** Continuous sources, stopped by dispose(). */
  private running: AudioScheduledSourceNode[] = [];
  private disposed = false;

  constructor(protected readonly audio: AudioEngine, protected readonly data: SoundData) {
    this.rand = seeded(data.seed);
  }

  /** The location's own continuous sounds and timers. */
  protected abstract build(): void;

  /** Per frame (also while paused, so music keeps flowing). t = world time in seconds. */
  abstract update(t: number): void;

  /** Builds the continuous sounds. Runs once audio has been unlocked by a gesture. */
  start(): void {
    if (this.hooks.started) return;
    this.audio.whenReady(() => {
      if (this.disposed || this.hooks.started) return;
      this.buildCommon();
      this.build();
      this.hooks.started = true;
      if (this.hooks.zone) this.setZone(this.hooks.zone, true);
    });
  }

  /** An oscillator that runs until the location is left. */
  protected osc(): OscillatorNode {
    const o = this.audio.ctx!.createOscillator();
    this.running.push(o);
    return o;
  }

  /** A looping noise source that runs until the location is left. */
  protected noise(kind: 'white' | 'brown'): AudioBufferSourceNode | null {
    const n = this.audio.noiseSource(kind);
    if (n) this.running.push(n);
    return n;
  }

  /** Mains hum of a room now (locations raise it when the power is on). */
  protected humFor(_zone: string, base: number): number {
    return base;
  }

  /** Fades out over half a second and stops every continuous source. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const ctx = this.audio.ctx;
    if (!ctx || !this.hooks.started) return;
    const t = ctx.currentTime;
    for (const g of [this.duckGain, this.musicOut]) g?.gain.setTargetAtTime(0, t, 0.12);
    this.grind?.src.stop(t + 0.6);
    for (const s of this.running) {
      try {
        s.stop(t + 0.7);
      } catch {
        /* never started */
      }
    }
    this.running = [];
    const [duck, music] = [this.duckGain, this.musicOut];
    globalThis.setTimeout(() => {
      duck?.disconnect();
      music?.disconnect();
    }, 900);
    this.hooks.started = false;
  }

  private buildCommon(): void {
    const a = this.audio;
    const ctx = a.ctx!;
    const amb = a.bus('ambience')!;
    // Ducking stage on ambience + music (pause menu, terminal).
    this.duckGain = ctx.createGain();
    this.duckGain.connect(amb);

    // ---- room air: brown noise through a low-pass whose cutoff and level follow the room
    const air = this.noise('brown');
    if (air) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 500;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      air.connect(filter).connect(gain).connect(this.duckGain);
      this.air = { filter, gain };
      this.hooks.loops++;
    }
    // ---- mains hum (50 Hz and harmonics), only in powered rooms
    this.hum = ctx.createGain();
    this.hum.gain.value = 0;
    this.hum.connect(this.duckGain);
    for (const [f, g] of [[50, 0.5], [100, 0.3], [150, 0.15], [250, 0.05]] as const) {
      const o = this.osc();
      o.frequency.value = f;
      const og = ctx.createGain();
      og.gain.value = g * 0.25;
      o.connect(og).connect(this.hum);
      o.start();
    }
    this.hooks.loops++;

    // ---- music: chords on the music bus, with a ping-pong echo for the sparse notes
    const music = a.bus('music')!;
    this.musicOut = ctx.createGain();
    this.musicOut.connect(music);
    const delay = ctx.createDelay(1.0);
    delay.delayTime.value = 0.42;
    const fb = ctx.createGain();
    fb.gain.value = 0.38;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 2400;
    delay.connect(tone).connect(fb).connect(delay);
    tone.connect(this.musicOut);
    this.echoOut = delay;
    this.nextChordAt = ctx.currentTime + 1.5;
    this.nextSparkle = ctx.currentTime + 6;
  }

  /** Steady filtered noise at a place. Given back: its level, for what may change later. */
  protected loopNoise(pos: Vec3, type: BiquadFilterType, freq: number, q: number, gain: number, reverb: number): GainNode | null {
    const a = this.audio;
    const ctx = a.ctx!;
    const n = this.noise('white');
    if (!n || !this.duckGain) return null;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.value = gain;
    n.connect(f).connect(g);
    a.route(g, this.duckGain, pos, reverb);
    this.hooks.loops++;
    return g;
  }

  /** Crossfades the room tone and reverb to a zone's settings. */
  setZone(zone: string, instant = false): void {
    this.hooks.zone = zone;
    const ctx = this.audio.ctx;
    const r = this.data.rooms[zone];
    if (!ctx || !r || !this.air || !this.hum) return;
    const tc = instant ? 0.01 : 0.7;
    this.air.filter.frequency.setTargetAtTime(r.air, ctx.currentTime, tc);
    this.air.gain.gain.setTargetAtTime(r.airGain * 0.5, ctx.currentTime, tc);
    this.hum.gain.setTargetAtTime(this.humFor(zone, r.hum), ctx.currentTime, tc);
    this.audio.setReverb(r.reverb * 0.6, instant ? 0.05 : 2);
  }

  /** Lower ambience and music while paused or in the terminal. */
  duck(on: boolean): void {
    this.hooks.ducked = on;
    const ctx = this.audio.ctx;
    if (!ctx) return;
    this.duckGain?.gain.setTargetAtTime(on ? 0.35 : 1, ctx.currentTime, 0.25);
    this.musicOut?.gain.setTargetAtTime(on ? 0.55 : 1, ctx.currentTime, 0.25);
  }

  /** The flashlight's switch: a small two-part click, lower when switching off. */
  flashlight(on: boolean): void {
    const a = this.audio;
    a.burst({ bus: 'sfx', filter: 'bandpass', freq: on ? 2600 : 1900, q: 2.5, duration: 0.018, gain: 0.16, attack: 0.001, priority: 2 });
    a.tone({ bus: 'sfx', freq: on ? 520 : 380, to: on ? 440 : 300, duration: 0.035, gain: 0.06, attack: 0.001, delay: 0.012, priority: 2 });
  }

  // ---------------------------------------------------------------- music
  protected scheduleMusic(now: number): void {
    const ctx = this.audio.ctx!;
    const out = this.musicOut;
    if (!out) return;
    // look ahead 0.5 s so chords start on time even with slow frames
    if (now + 0.5 >= this.nextChordAt) {
      const start = this.nextChordAt;
      const length = 13 + this.rand() * 5;
      const notes = this.data.chords[this.chord]!;
      for (const [i, midi] of notes.entries()) {
        const hz = midiToHz(midi);
        const g = ctx.createGain();
        const level = i === 0 ? 0.09 : 0.05;
        g.gain.setValueAtTime(0.0001, start);
        g.gain.exponentialRampToValueAtTime(level, start + 4);
        g.gain.setValueAtTime(level, start + length - 1);
        g.gain.exponentialRampToValueAtTime(0.0001, start + length + 4);
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.setValueAtTime(500, start);
        f.frequency.linearRampToValueAtTime(1100, start + length / 2);
        f.frequency.linearRampToValueAtTime(600, start + length + 4);
        f.connect(g).connect(out);
        for (const detune of i === 0 ? [0] : [-7, 6]) {
          const o = ctx.createOscillator();
          o.type = i === 0 ? 'triangle' : 'sawtooth';
          o.frequency.value = hz;
          o.detune.value = detune;
          o.connect(f);
          o.start(start);
          o.stop(start + length + 4.2);
        }
      }
      this.hooks.chord = this.chord;
      this.hooks.chords++;
      this.chord = nextChord(this.chord, this.rand, this.data.next);
      this.nextChordAt = start + length;
    }
    // sparse high notes from the current chord, echoing
    if (now >= this.nextSparkle && this.echoOut) {
      this.nextSparkle = now + 2.5 + this.rand() * 5;
      const notes = this.data.chords[this.hooks.chord]!;
      const midi = notes[1 + Math.floor(this.rand() * (notes.length - 1))]! + 24;
      const o = ctx.createOscillator();
      o.frequency.value = midiToHz(midi);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.035, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 1.2);
      o.connect(g);
      g.connect(out);
      g.connect(this.echoOut);
      o.start(now);
      o.stop(now + 1.3);
    }
  }

  // ---------------------------------------------------------------- one-shots
  footstep(x: number, z: number, kind: 'walk' | 'sprint' | 'crouch', onStairs: boolean): void {
    const surface = this.data.surfaceAt(x, z);
    this.hooks.footsteps++;
    this.hooks.lastSurface = surface;
    const a = this.audio;
    const loud = kind === 'sprint' ? 1.35 : kind === 'crouch' ? 0.45 : 1;
    const pitch = 0.9 + this.rand() * 0.2;
    if (surface === 'water') {
      a.burst({ bus: 'sfx', filter: 'bandpass', freq: 2200 * pitch, sweepTo: 900, q: 0.8, duration: 0.24, gain: 0.32 * loud, attack: 0.01, reverb: 0.3, priority: 1 });
      a.burst({ bus: 'sfx', filter: 'highpass', freq: 4000, duration: 0.12, gain: 0.12 * loud, delay: 0.04, priority: 0.8 });
    } else if (surface === 'wet') {
      a.burst({ bus: 'sfx', filter: 'bandpass', freq: 780 * pitch, q: 1.1, duration: 0.09, gain: 0.26 * loud, attack: 0.004, reverb: 0.25, priority: 1 });
      a.tone({ bus: 'sfx', freq: 92 * pitch, to: 52, duration: 0.07, gain: 0.26 * loud, priority: 1 });
      a.burst({ bus: 'sfx', filter: 'bandpass', freq: 1900 * pitch, sweepTo: 1100, q: 0.9, duration: 0.16, gain: 0.09 * loud, attack: 0.02, delay: 0.03, reverb: 0.25, priority: 0.7 });
    } else if (surface === 'tile') {
      // a raised floor: a short hard tap and a low hollow knock from the space below
      a.burst({ bus: 'sfx', filter: 'bandpass', freq: 900 * pitch, q: 1.4, duration: 0.06, gain: 0.22 * loud, reverb: 0.25, priority: 1 });
      a.tone({ bus: 'sfx', freq: 142 * pitch, to: 96, duration: 0.13, gain: 0.3 * loud, type: 'triangle', lowpass: 520, reverb: 0.3, priority: 1 });
    } else if (surface === 'polished') {
      // a clean click, a little body, and the room answering
      a.burst({ bus: 'sfx', filter: 'bandpass', freq: 1500 * pitch, q: 1.8, duration: 0.045, gain: 0.24 * loud, attack: 0.002, reverb: 0.4, priority: 1 });
      a.tone({ bus: 'sfx', freq: 210 * pitch, to: 120, duration: 0.06, gain: 0.2 * loud, type: 'triangle', lowpass: 700, reverb: 0.35, priority: 1 });
    } else if (surface === 'rug') {
      a.burst({ bus: 'sfx', filter: 'lowpass', freq: 420 * pitch, duration: 0.11, gain: 0.3 * loud, reverb: 0.05, priority: 1 });
    } else {
      // heel scuff + body thump; stairs ring a little more
      a.burst({ bus: 'sfx', filter: 'bandpass', freq: (onStairs ? 1400 : 1100) * pitch, q: 1.3, duration: 0.08, gain: 0.26 * loud, reverb: onStairs ? 0.35 : 0.2, priority: 1 });
      a.tone({ bus: 'sfx', freq: 95 * pitch, to: 50, duration: 0.07, gain: 0.3 * loud, priority: 1 });
      a.burst({ bus: 'sfx', filter: 'bandpass', freq: 2600 * pitch, q: 2, duration: 0.04, gain: 0.08 * loud, delay: 0.035, priority: 0.6 });
    }
  }

  /**
   * A press door starts opening (true) or closing (false), 0.7 s of travel:
   * latch release, a soft pneumatic sigh, rollers and a servo, then the stop.
   * (rebuilt from a bright hiss to a mechanical sound with almost no harsh highs.)
   */
  doorSlide(pos: Vec3, opening: boolean): void {
    const a = this.audio;
    // latch
    a.burst({ bus: 'sfx', filter: 'lowpass', freq: 1700, duration: 0.035, gain: 0.3, attack: 0.002, pos, reverb: 0.2, priority: 2 });
    a.tone({ bus: 'sfx', freq: 150, to: 110, duration: 0.05, gain: 0.25, attack: 0.002, pos, priority: 2 });
    // pneumatic sigh (falling when opening, rising when closing)
    a.burst({ bus: 'sfx', filter: 'bandpass', freq: opening ? 1300 : 650, sweepTo: opening ? 600 : 1100, q: 0.9, duration: 0.5, gain: 0.14, attack: 0.03, delay: 0.03, pos, reverb: 0.3, priority: 2 });
    // rollers on the rail
    a.burst({ bus: 'sfx', filter: 'lowpass', freq: 420, duration: 0.65, gain: 0.45, attack: 0.08, delay: 0.04, pos, reverb: 0.25, priority: 2, brown: true });
    // servo whine, very quiet
    a.tone({ bus: 'sfx', freq: opening ? 240 : 330, to: opening ? 330 : 240, duration: 0.6, gain: 0.025, type: 'triangle', lowpass: 900, attack: 0.08, delay: 0.05, pos, priority: 1.5 });
    // the stop
    a.tone({ bus: 'sfx', freq: 100, to: 58, duration: 0.18, gain: 0.38, attack: 0.003, delay: 0.68, pos, reverb: 0.35, priority: 2 });
    a.burst({ bus: 'sfx', filter: 'lowpass', freq: 900, duration: 0.06, gain: 0.18, attack: 0.002, delay: 0.68, pos, reverb: 0.3, priority: 2 });
  }

  /** The heavy door while E is held: a grinding strain that grows with the effort (0..1; 0 stops it). */
  doorStrain(pos: Vec3, effort: number): void {
    const a = this.audio;
    const ctx = a.ctx;
    if (!ctx || !this.duckGain) return;
    if (effort > 0 && !this.grind) {
      const src = a.noiseSource('brown');
      if (!src) return;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 5;
      filter.frequency.value = 120;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain);
      a.route(gain, a.bus('sfx')!, pos, 0.5);
      this.grind = { gain, filter, src };
    }
    if (!this.grind) return;
    const t = ctx.currentTime;
    if (effort <= 0) {
      this.grind.gain.gain.setTargetAtTime(0, t, 0.08);
      const g = this.grind;
      this.grind = null;
      g.src.stop(t + 0.5);
      return;
    }
    this.grind.gain.gain.setTargetAtTime(0.5 + effort * 0.9, t, 0.05);
    this.grind.filter.frequency.setTargetAtTime(110 + effort * 140 + Math.sin(t * 23) * 15, t, 0.03);
  }

  /** The heavy door gives way: a clunk, a long rumbling slide, a thud. */
  doorGiveWay(pos: Vec3): void {
    const a = this.audio;
    this.doorStrain(pos, 0);
    // the seized rail lets go: a heavy metal clunk (low, no sharp crack)
    a.tone({ bus: 'sfx', freq: 160, to: 55, duration: 0.35, gain: 0.5, type: 'triangle', lowpass: 700, attack: 0.006, pos, reverb: 0.6, priority: 3 });
    a.burst({ bus: 'sfx', filter: 'lowpass', freq: 1300, duration: 0.07, gain: 0.3, attack: 0.003, pos, reverb: 0.5, priority: 3 });
    a.burst({ bus: 'sfx', filter: 'bandpass', freq: 160, sweepTo: 240, q: 3, duration: 1.6, gain: 0.7, attack: 0.1, pos, reverb: 0.6, priority: 3, delay: 0.1, brown: true });
    a.tone({ bus: 'sfx', freq: 90, to: 45, duration: 0.4, gain: 0.6, delay: 1.65, pos, reverb: 0.8, priority: 3 });
  }

  /** Leaving through a steel door: the bar lifts, the door swings, and shuts behind you. */
  passage(): void {
    const a = this.audio;
    a.tone({ bus: 'sfx', freq: 210, to: 130, duration: 0.16, gain: 0.34, type: 'triangle', lowpass: 900, attack: 0.004, reverb: 0.5, priority: 4 });
    a.burst({ bus: 'sfx', filter: 'lowpass', freq: 520, duration: 0.7, gain: 0.4, attack: 0.09, delay: 0.1, reverb: 0.6, priority: 4, brown: true });
    a.tone({ bus: 'sfx', freq: 84, to: 46, duration: 0.42, gain: 0.4, attack: 0.004, delay: 0.75, reverb: 0.9, priority: 4 });
  }

  /** Using a thing: rustle a note, tick an inspection, clunk a locked hatch. */
  item(kind: 'read' | 'info' | 'locked', pos: Vec3): void {
    const a = this.audio;
    if (kind === 'read') {
      // paper: three soft rustles, a little lower and fuller than before
      for (let i = 0; i < 3; i++) a.burst({ bus: 'sfx', filter: 'bandpass', freq: 2200 + i * 450, q: 0.8, duration: 0.08, gain: 0.16, attack: 0.008, delay: i * 0.06, pos, priority: 1.5 });
    } else if (kind === 'locked') {
      a.tone({ bus: 'sfx', freq: 210, to: 170, duration: 0.14, gain: 0.32, type: 'triangle', lowpass: 900, attack: 0.004, pos, reverb: 0.6, priority: 2 });
      a.burst({ bus: 'sfx', filter: 'bandpass', freq: 900, q: 3, duration: 0.25, gain: 0.25, pos, reverb: 0.6, priority: 2 });
    }
  }
}
