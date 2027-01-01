/**
 * Audio engine (Web Audio). Everything is synthesized in code: no audio files, nothing to license.
 *
 *   sources ─► bus (music | ambience | sfx | ui) ─► master ─► limiter ─► speakers
 *                       └─► reverb send ─► convolver ─┘
 *
 * Audio may only start after a user gesture (browser rule); unlock() is called from one.
 * Presets change only how many one-shot sounds may play at once (VoiceLimiter), never what
 * the player hears otherwise (Architecture rule).
 */
import { VoiceLimiter, busLevels, seeded, type BusLevels } from './audio-logic';

export type BusName = 'music' | 'ambience' | 'sfx' | 'ui';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export class AudioEngine {
  ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private buses = new Map<BusName, GainNode>();
  private reverbIn: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private brown: AudioBuffer | null = null;
  private levels: BusLevels = { master: 0.64, music: 0.2, ambience: 0.58, sfx: 0.64, ui: 0.5 };
  private _muted = false;
  readonly voices: VoiceLimiter;
  /** For tests and the F3 overlay: how many one-shots were played or skipped. */
  readonly counters = { played: 0, skipped: 0 };
  private onReady: (() => void)[] = [];

  constructor(maxVoices: number) {
    this.voices = new VoiceLimiter(maxVoices);
  }

  get muted(): boolean {
    return this._muted;
  }

  get started(): boolean {
    return this.ctx !== null;
  }

  get now(): number {
    return this.ctx?.currentTime ?? 0;
  }

  /** Call from a user gesture (click / key). Safe to call repeatedly. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctor = globalThis.AudioContext ?? (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    this.attach(new Ctor({ latencyHint: 'interactive' }));
  }

  /**
   * Builds the mixer on a given context. unlock() uses a live AudioContext; the offline sound
   * review tool (tools/audio/render.mts) passes an OfflineAudioContext to render sounds to files.
   */
  attach(ctx: AudioContext): void {
    if (this.ctx) return;
    this.ctx = ctx;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.knee.value = 6;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.2;
    this.master = ctx.createGain();
    this.master.connect(limiter).connect(ctx.destination);
    for (const name of ['music', 'ambience', 'sfx', 'ui'] as BusName[]) {
      const g = ctx.createGain();
      g.connect(this.master);
      this.buses.set(name, g);
    }
    // One shared reverb (a generated room impulse), fed by sends from sources and buses.
    const convolver = ctx.createConvolver();
    convolver.buffer = roomImpulse(ctx, 1.6, 3.2);
    this.reverbIn = ctx.createGain();
    this.reverbIn.gain.value = 0.5;
    this.reverbIn.connect(convolver).connect(this.master);
    this.noise = noiseBuffer(ctx, 2, 'white');
    this.brown = noiseBuffer(ctx, 4, 'brown');
    this.applyLevels(0);
    for (const f of this.onReady.splice(0)) f();
  }

  /** Runs now if audio is ready, or right after unlock(). */
  whenReady(f: () => void): void {
    if (this.ctx) f();
    else this.onReady.push(f);
  }

  setMuted(m: boolean): void {
    this._muted = m;
    this.setLevels({ ...this.levels, master: m ? 0 : this.unmutedMaster });
  }

  private unmutedMaster = 0.64;

  /** From the settings sliders (0..1). */
  setVolumes(s: { master: number; music: number; ambience: number; sfx: number }): void {
    const l = busLevels(s, false);
    this.unmutedMaster = l.master;
    this.setLevels({ ...l, master: this._muted ? 0 : l.master });
  }

  get busGains(): BusLevels {
    return { ...this.levels };
  }

  private setLevels(l: BusLevels): void {
    this.levels = l;
    this.applyLevels(0.05);
  }

  private applyLevels(ramp: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const set = (p: AudioParam, v: number) => (ramp ? p.setTargetAtTime(v, ctx.currentTime, ramp) : (p.value = v));
    set(this.master.gain, this.levels.master);
    for (const [name, g] of this.buses) set(g.gain, this.levels[name]);
  }

  bus(name: BusName): AudioNode | null {
    return this.buses.get(name) ?? null;
  }

  get reverb(): AudioNode | null {
    return this.reverbIn;
  }

  /** The reverb's overall level (rooms differ: the stairwell and bay are bigger and harder). */
  setReverb(level: number, ramp = 1.2): void {
    if (this.ctx && this.reverbIn) this.reverbIn.gain.setTargetAtTime(level, this.ctx.currentTime, ramp / 3);
  }

  /** Places the listener (the camera). Forward is the view direction. */
  /** Where the listener stands. */
  readonly ears: Vec3 = { x: 0, y: 1.6, z: 0 };

  setListener(pos: Vec3, forward: Vec3): void {
    Object.assign(this.ears, { x: pos.x, y: pos.y, z: pos.z });
    const ctx = this.ctx;
    if (!ctx) return;
    const l = ctx.listener;
    const t = ctx.currentTime;
    if (l.positionX) {
      l.positionX.setTargetAtTime(pos.x, t, 0.02);
      l.positionY.setTargetAtTime(pos.y, t, 0.02);
      l.positionZ.setTargetAtTime(pos.z, t, 0.02);
      l.forwardX.setTargetAtTime(forward.x, t, 0.02);
      l.forwardY.setTargetAtTime(forward.y, t, 0.02);
      l.forwardZ.setTargetAtTime(forward.z, t, 0.02);
      l.upX.value = 0;
      l.upY.value = 1;
      l.upZ.value = 0;
    } else {
      l.setPosition(pos.x, pos.y, pos.z);
      l.setOrientation(forward.x, forward.y, forward.z, 0, 1, 0);
    }
  }

  /** A 3D position for a sound. Equal-power panning: cheap, fine for speakers and headphones. */
  panner(pos: Vec3, refDistance = 1.2, rolloff = 1.4, maxDistance = 30): PannerNode | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    const p = ctx.createPanner();
    p.panningModel = 'equalpower';
    p.distanceModel = 'inverse';
    p.refDistance = refDistance;
    p.rolloffFactor = rolloff;
    p.maxDistance = maxDistance;
    if (p.positionX) {
      p.positionX.value = pos.x;
      p.positionY.value = pos.y;
      p.positionZ.value = pos.z;
    } else {
      p.setPosition(pos.x, pos.y, pos.z);
    }
    return p;
  }

  /** Looping noise source (white or brown), started now. */
  noiseSource(kind: 'white' | 'brown' = 'white'): AudioBufferSourceNode | null {
    const ctx = this.ctx;
    const buf = kind === 'white' ? this.noise : this.brown;
    if (!ctx || !buf) return null;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    // start at a random point so layered loops don't phase together
    src.start(ctx.currentTime, Math.random() * buf.duration);
    return src;
  }

  /** One-shot noise burst (footsteps, hiss, rustle). Returns false if the voice limit skipped it. */
  burst(o: {
    bus: BusName;
    duration: number;
    gain: number;
    filter: BiquadFilterType;
    freq: number;
    q?: number;
    sweepTo?: number;
    attack?: number;
    pos?: Vec3;
    reverb?: number;
    priority?: number;
    delay?: number;
    brown?: boolean;
  }): boolean {
    const ctx = this.ctx;
    const out = this.bus(o.bus);
    if (!ctx || !out) return false;
    if (!this.voices.request(ctx.currentTime, o.duration + (o.delay ?? 0), o.priority ?? 1)) {
      this.counters.skipped++;
      return false;
    }
    this.counters.played++;
    const t = ctx.currentTime + (o.delay ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = o.brown ? this.brown : this.noise;
    const f = ctx.createBiquadFilter();
    f.type = o.filter;
    f.frequency.setValueAtTime(o.freq, t);
    if (o.sweepTo) f.frequency.exponentialRampToValueAtTime(o.sweepTo, t + o.duration);
    f.Q.value = o.q ?? 1;
    const g = ctx.createGain();
    const a = o.attack ?? 0.004;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, o.gain), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.duration);
    src.connect(f).connect(g);
    this.route(g, out, o.pos, o.reverb ?? 0.15);
    src.start(t, Math.random() * 1.5);
    src.stop(t + o.duration + 0.05);
    return true;
  }

  /** One-shot tone with a pitch sweep (thumps, clunks, beeps). */
  tone(o: {
    bus: BusName;
    duration: number;
    gain: number;
    freq: number;
    to?: number;
    type?: OscillatorType;
    pos?: Vec3;
    reverb?: number;
    priority?: number;
    delay?: number;
    attack?: number;
    /** Optional low-pass cutoff (Hz): softens square/saw/triangle tones. */
    lowpass?: number;
  }): boolean {
    const ctx = this.ctx;
    const out = this.bus(o.bus);
    if (!ctx || !out) return false;
    if (!this.voices.request(ctx.currentTime, o.duration + (o.delay ?? 0), o.priority ?? 1)) {
      this.counters.skipped++;
      return false;
    }
    this.counters.played++;
    const t = ctx.currentTime + (o.delay ?? 0);
    const osc = ctx.createOscillator();
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(o.freq, t);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + o.duration);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, o.gain), t + (o.attack ?? 0.005));
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.duration);
    if (o.lowpass) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = o.lowpass;
      f.Q.value = 0.5;
      osc.connect(f).connect(g);
    } else {
      osc.connect(g);
    }
    this.route(g, out, o.pos, o.reverb ?? 0.15);
    osc.start(t);
    osc.stop(t + o.duration + 0.05);
    return true;
  }

  /** Connects a sound to its bus, through a panner if positioned, with a reverb send. */
  route(node: AudioNode, out: AudioNode, pos?: Vec3, reverb = 0): AudioNode {
    let last: AudioNode = node;
    if (pos) {
      const p = this.panner(pos);
      if (p) last = node.connect(p);
    }
    last.connect(out);
    if (reverb > 0 && this.ctx && this.reverbIn) {
      const send = this.ctx.createGain();
      send.gain.value = reverb;
      last.connect(send).connect(this.reverbIn);
    }
    return last;
  }

  suspend(): void {
    if (this.ctx?.state === 'running') void this.ctx.suspend();
  }

  resume(): void {
    if (this.ctx?.state === 'suspended') void this.ctx.resume();
  }
}

function noiseBuffer(ctx: AudioContext, seconds: number, kind: 'white' | 'brown'): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  const r = seeded(kind === 'white' ? 7 : 11);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const w = r() * 2 - 1;
    if (kind === 'white') d[i] = w;
    else {
      last = (last + 0.02 * w) / 1.02;
      d[i] = last * 3.5;
    }
  }
  // fade the loop seam
  const fade = Math.min(2048, len / 4);
  for (let i = 0; i < fade; i++) {
    const k = i / fade;
    d[len - 1 - i] = d[len - 1 - i]! * k + d[i]! * (1 - k);
  }
  return buf;
}

/** Stereo impulse response of a concrete room: decaying noise with a darker tail. */
function roomImpulse(ctx: AudioContext, seconds: number, decay: number): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    const r = seeded(31 + c);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      lp += (r() * 2 - 1 - lp) * (0.6 - 0.45 * t); // high frequencies die first
      d[i] = lp * (1 - t) ** decay * (i < ctx.sampleRate * 0.008 ? i / (ctx.sampleRate * 0.008) : 1);
    }
  }
  return buf;
}
