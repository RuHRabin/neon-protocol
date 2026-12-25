/**
 * The Network District's sound, all synthesized. Rain first: loud in the open, a patter under a roof, a
 * murmur behind a door. Then what still has power: buzzing neon (it stutters when its tube does), the
 * noodle pot, the exchange's relays, the shelf of radios with a voice between stations, and
 * junction 8, which hums like something asleep. Its own score: slower, warmer than below ground.
 */
import type { AudioEngine, Vec3 } from '../../../engine/audio';
import { STREET_CHORDS, STREET_NEXT } from '../../../engine/audio-logic';
import { ND_ROOM_TONE, ndSurfaceAt } from '../../../content/network/soundscape';
import { LocationSoundscape } from '../../kit/soundscape-base';
import { inRect, OUTDOORS, rainAt } from './lights';

export interface NdSoundSources {
  markers: Map<string, { x: number; y: number; z: number }>;
  interactables: { id: string; pos: [number, number, number] }[];
  /** How bright a faulty sign is now (network.ts). */
  signLevel(id: string, t: number): number;
}

export class NetworkSoundscape extends LocationSoundscape {
  private rain: { gain: GainNode; filter: BiquadFilterNode } | null = null;
  private neon: { id: string; gain: GainNode; base: number }[] = [];
  private next = { relay: 0, voice: 0, drip: 0, far: 0 };

  constructor(audio: AudioEngine, private readonly src: NdSoundSources) {
    super(audio, { rooms: ND_ROOM_TONE, surfaceAt: ndSurfaceAt, chords: STREET_CHORDS, next: STREET_NEXT, seed: 8088 });
  }

  /** Several steady tones into one positioned gain. */
  private tones(pos: Vec3, list: readonly (readonly [hz: number, type: OscillatorType, gain: number])[], cutoff: number, gain: number, reverb: number): GainNode {
    const ctx = this.audio.ctx!;
    const out = ctx.createGain();
    out.gain.value = gain;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = cutoff;
    f.connect(out);
    for (const [hz, type, g] of list) {
      const o = this.osc();
      o.type = type;
      o.frequency.value = hz;
      const og = ctx.createGain();
      og.gain.value = g;
      o.connect(og).connect(f);
      o.start();
    }
    this.audio.route(out, this.duckGain!, pos, reverb);
    this.hooks.loops++;
    return out;
  }

  private where(id: string): Vec3 | null {
    const i = this.src.interactables.find((x) => x.id === id);
    return i ? { x: i.pos[0], y: i.pos[1], z: i.pos[2] } : null;
  }

  protected build(): void {
    const ctx = this.audio.ctx!;
    // ---- rain, everywhere at once; how much of it depends on where the player stands (listen)
    const n = this.noise('white');
    if (n) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 900;
      const floor = ctx.createBiquadFilter();
      floor.type = 'highpass';
      floor.frequency.value = 320;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      n.connect(floor).connect(filter).connect(gain);
      this.audio.route(gain, this.duckGain!, undefined, 0.1);
      this.rain = { gain, filter };
      this.hooks.loops++;
    }
    // rain on the awnings: nearer and rounder
    this.loopNoise({ x: -3.2, y: 2.6, z: -7.7 }, 'bandpass', 640, 0.7, 0.16, 0.1);
    this.loopNoise({ x: -4, y: 2.8, z: -17.3 }, 'bandpass', 760, 0.7, 0.12, 0.1);
    // ---- neon
    const buzz = [[100, 'sawtooth', 0.3], [200, 'sawtooth', 0.1]] as const;
    for (const [id, at, base] of [['radio', this.where('nd_shopwindow'), 0.05], ['hotel', { x: -4, y: 5, z: -20.7 }, 0.07], ['exchange', { x: 4, y: 4.2, z: -7.9 }, 0.05]] as const)
      if (at) this.neon.push({ id, gain: this.tones(at, buzz, 700, base, 0.25), base });
    // ---- the pot, the router's fans, the junction, the billboard's supply
    this.loopNoise({ x: -4.2, y: 1.2, z: -7 }, 'lowpass', 420, 0.5, 0.2, 0.05);
    const rack = this.where('nd_rack');
    if (rack) this.loopNoise(rack, 'bandpass', 480, 0.8, 0.12, 0.2);
    if (rack) this.tones(rack, [[116, 'triangle', 0.5], [232, 'triangle', 0.2]], 500, 0.05, 0.2);
    this.tones({ x: 0, y: 2, z: -29 }, [[73.4, 'triangle', 0.6], [110, 'sine', 0.5], [146.8, 'sine', 0.25], [220, 'sine', 0.08]], 420, 0.13, 0.6);
    this.tones({ x: 6.6, y: 5, z: -29.6 }, [[100, 'sawtooth', 0.2], [207, 'triangle', 0.16]], 480, 0.05, 0.4);
    const t = ctx.currentTime;
    this.next = { relay: t + 2, voice: t + 5, drip: t + 1, far: t + 14 };
  }

  /** Where the player's ears are: sets how the rain sounds. Called with the camera's place every frame. */
  private listen(now: number): void {
    if (!this.rain) return;
    const { x, z } = this.ears;
    const out = OUTDOORS.some((r) => inRect(x, z, r));
    const [gain, cut] = rainAt(x, z) ? [0.115, 4200] : out ? [0.075, 1900] : this.hooks.zone === 'nd_shop' ? [0.03, 900] : [0.016, 520];
    this.rain.gain.gain.setTargetAtTime(gain, now, 0.25);
    this.rain.filter.frequency.setTargetAtTime(cut, now, 0.25);
  }

  /** Set by the explorer (or a test) each frame. */
  ears = { x: 0, z: -1 };

  update(t: number): void {
    const ctx = this.audio.ctx;
    if (!ctx || !this.hooks.started) return;
    const now = ctx.currentTime;
    this.listen(now);
    for (const n of this.neon) n.gain.gain.setTargetAtTime(n.base * this.src.signLevel(n.id, t), now, 0.02);
    const next = this.next;
    if (now >= next.relay) {
      next.relay = now + 1.2 + this.rand() * 5;
      this.relays({ x: 9.6 + this.rand() * 2, y: 1.4, z: -7.4 - this.rand() * 5 });
    }
    if (now >= next.voice) {
      next.voice = now + 7 + this.rand() * 9;
      this.farVoice({ x: -11.4, y: 1.4, z: -15.9 });
    }
    if (now >= next.drip) {
      next.drip = now + 0.8 + this.rand() * 3;
      if (OUTDOORS.some((r) => inRect(this.ears.x, this.ears.z, r))) this.drip({ x: (this.rand() > 0.5 ? 1 : -1) * 3.2, y: 0.2, z: this.ears.z + (this.rand() - 0.5) * 8 });
    }
    if (now >= next.far) {
      next.far = now + 28 + this.rand() * 40;
      this.farTrain({ x: 18, y: 6, z: -40 });
    }
    this.scheduleMusic(now);
  }

  /** Step relays in the exchange: a short run of small clicks, somebody's call being put through to nowhere. */
  relays(pos: Vec3): void {
    const n = 3 + Math.floor(this.rand() * 6);
    for (let i = 0; i < n; i++) this.audio.burst({ bus: 'ambience', filter: 'bandpass', freq: 1300 + this.rand() * 500, q: 2.2, duration: 0.022, gain: 0.5, attack: 0.001, delay: i * 0.095, pos, reverb: 0.25, priority: 0.5 });
  }

  /** The radios: eight soft notes between two stations. */
  farVoice(pos: Vec3): void {
    [440, 493.9, 392, 440, 392, 329.6, 392, 293.7].forEach((f, i) =>
      this.audio.tone({ bus: 'ambience', freq: f, to: f * 0.995, duration: 0.42, gain: 0.09, type: 'triangle', lowpass: 1100, attack: 0.06, delay: i * 0.4, pos, reverb: 0.2, priority: 0.6 }));
    this.audio.burst({ bus: 'ambience', filter: 'bandpass', freq: 1700, q: 0.6, duration: 3.4, gain: 0.035, attack: 0.4, pos, reverb: 0.1, priority: 0.4 });
  }

  /** Water from a gutter. */
  drip(pos: Vec3): void {
    const f = 700 + this.rand() * 500;
    this.audio.tone({ bus: 'ambience', freq: f, to: f * 1.5, duration: 0.06, gain: 0.09, type: 'sine', attack: 0.004, pos, reverb: 0.4, priority: 0.3 });
  }

  /** Something heavy on rails, in the part of the city that still runs. */
  farTrain(pos: Vec3): void {
    this.audio.burst({ bus: 'ambience', filter: 'lowpass', freq: 130, sweepTo: 90, duration: 5, gain: 0.5, attack: 1.8, pos, reverb: 0.8, priority: 0.5, brown: true });
    this.audio.tone({ bus: 'ambience', freq: 311, to: 294, duration: 1.8, gain: 0.035, type: 'triangle', lowpass: 700, attack: 0.3, delay: 0.8, pos, reverb: 1, priority: 0.5 });
  }
}
