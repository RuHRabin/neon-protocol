/**
 * The Data Center's sound, all synthesized. Where the Hideout is warm and close, this place
 * is large, cold and nearly silent, so every small machine still running can be placed by ear:
 *
 * - a few racks still up: fan whirr with a thin tone, and the odd disk seek;
 * - the failing strip over the crossing, buzzing exactly when it is lit (same function as the light);
 * - WARDEN's core behind the glass: a low pulse in step with its light, louder as you walk north;
 * - cooling unit 3's slow fan, coolant dripping, pipes settling;
 * - a battery alarm somewhere in the rows, two soft notes, every half minute or so;
 * - a tape drive waiting in the archive;
 * World reactions: racks starting up, the cartridge, the video wall, the valve, and WARDEN's
 * relay failing, going silent and coming back as a soft open fifth.
 *
 * - its own score: bare fifths around E on the same quiet player as the Hideout's.
 */
import type { AudioEngine, Vec3 } from '../../../engine/audio';
import { COLD_CHORDS, COLD_NEXT } from '../../../engine/audio-logic';
import { DC_DRIPS, DC_ROOM_TONE, dcSurfaceAt } from '../../../content/datacenter/soundscape';
import { LocationSoundscape } from '../../kit/soundscape-base';
import type { RackMeta } from '../meta';
import { stripFlicker, wardenPulse } from './lights';
import { failingPulse } from './reactions';

export interface DcSoundSources {
  markers: Map<string, { x: number; y: number; z: number }>;
  interactables: { id: string; pos: [number, number, number] }[];
  racks: readonly RackMeta[];
}

/** Racks that get a continuous whirr. More would blur together and cost panners. */
const WHIRRS = 5;

export class DataCenterSoundscape extends LocationSoundscape {
  private strip: GainNode | null = null;
  private core: GainNode | null = null;
  private ours: GainNode | null = null;
  private fan: GainNode | null = null;
  /** Whose relay it is: this decides what the core sounds like. */
  private relay: 'warden' | 'failing' | 'dead' | 'ours' = 'warden';
  private powered = false;
  private woken = 0;
  private live: Vec3[] = [];
  private battery: Vec3[] = [];
  private next = { drip: 0, seek: 0, alarm: 0, pipe: 0, tape: 0 };

  constructor(audio: AudioEngine, private readonly src: DcSoundSources, private readonly reducedMotion: boolean) {
    super(audio, { rooms: DC_ROOM_TONE, surfaceAt: dcSurfaceAt, chords: COLD_CHORDS, next: COLD_NEXT, seed: 9014 });
  }

  protected build(): void {
    const a = this.audio;
    const ctx = a.ctx!;
    const m = this.src.markers;
    const at = (r: RackMeta): Vec3 => ({ x: r.pos[0], y: 1.2, z: r.pos[2] });
    this.live = this.src.racks.filter((r) => r.state === 'live').map(at);
    this.battery = this.src.racks.filter((r) => r.state === 'battery').map(at);
    // ---- racks still running, nearest the middle aisle first
    [...this.live].sort((p, q) => Math.abs(p.x) - Math.abs(q.x)).slice(0, WHIRRS).forEach((p, i) => {
      this.loopNoise(p, 'bandpass', 760 + i * 90, 1.3, 0.075, 0.2);
      const o = this.osc();
      o.frequency.value = 231 + i * 7.3;
      const g = ctx.createGain();
      g.gain.value = 0.011;
      o.connect(g);
      a.route(g, this.duckGain!, p, 0.2);
      o.start();
    });
    // ---- the failing strip: ballast buzz, gated by the light
    const strip = m.get('fx_strip_flick');
    if (strip) {
      this.strip = ctx.createGain();
      this.strip.gain.value = 0.04;
      const o = this.osc();
      o.type = 'sawtooth';
      o.frequency.value = 100;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 520;
      f.Q.value = 1.6;
      o.connect(f).connect(this.strip);
      a.route(this.strip, this.duckGain!, strip, 0.5);
      o.start();
      this.hooks.loops++;
    }
    // ---- WARDEN's core: two low tones that beat, and a fifth that only opens on the pulse
    const core = m.get('fx_core');
    if (core) {
      this.core = ctx.createGain();
      this.core.gain.value = 0;
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 260;
      f.connect(this.core);
      // a wide panner: it carries down the whole aisle, then swells near the glass
      const pan = a.panner({ x: core.x, y: 1.6, z: core.z }, 4, 1.1, 60);
      if (pan) {
        this.core.connect(pan).connect(this.duckGain!);
        if (a.reverb) {
          const send = ctx.createGain();
          send.gain.value = 0.35;
          pan.connect(send).connect(a.reverb);
        }
      }
      // the same machine as ours: a quiet open fifth, no pulse to flinch at
      this.ours = ctx.createGain();
      this.ours.gain.value = 0;
      if (pan) this.ours.connect(pan);
      for (const [hz, g] of [[164.8, 0.5], [165.3, 0.4], [246.9, 0.3], [329.6, 0.12]] as const) {
        const o = this.osc();
        o.frequency.value = hz;
        const og = ctx.createGain();
        og.gain.value = g;
        o.connect(og).connect(this.ours);
        o.start();
      }
      for (const [hz, type, g] of [[41.2, 'triangle', 0.7], [41.65, 'triangle', 0.5], [61.8, 'sawtooth', 0.16], [82.4, 'sine', 0.35]] as const) {
        const o = this.osc();
        o.type = type;
        o.frequency.value = hz;
        const og = ctx.createGain();
        og.gain.value = g;
        o.connect(og).connect(f);
        o.start();
      }
      this.hooks.loops++;
    }
    // ---- cooling unit 3: air moved by each blade
    const fan = m.get('fx_fan');
    const n = fan ? this.noise('brown') : null;
    if (fan && n) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 420;
      this.fan = ctx.createGain();
      this.fan.gain.value = 0.35;
      n.connect(f).connect(this.fan);
      a.route(this.fan, this.duckGain!, fan, 0.5);
      this.hooks.loops++;
    }
    const t = ctx.currentTime;
    this.next = { drip: t + 1.5, seek: t + 4, alarm: t + 9, pipe: t + 14, tape: t + 6 };
  }

  /** Per frame (also while paused, so music keeps flowing). t = world time in seconds. */
  update(t: number): void {
    const ctx = this.audio.ctx;
    if (!ctx || !this.hooks.started) return;
    const now = ctx.currentTime;
    const still = this.reducedMotion;
    this.strip?.gain.setTargetAtTime(this.powered ? 0 : 0.045 * (still ? 0.9 : stripFlicker(t)) ** 2, now, 0.012); // clean power: no buzz
    const warden = this.relay === 'warden' ? wardenPulse(t) : this.relay === 'failing' ? failingPulse(t) : 0;
    this.core?.gain.setTargetAtTime(0.36 * (still && warden ? 0.8 : warden) ** 1.5, now, 0.08);
    this.ours?.gain.setTargetAtTime(this.relay === 'ours' ? 0.1 * (0.85 + 0.15 * (still ? 0 : Math.sin(t * 0.9))) : 0, now, this.relay === 'ours' ? 0.8 : 0.1);
    this.fan?.gain.setTargetAtTime(0.3 * (still ? 0.7 : 0.55 + 0.45 * Math.sin(t * 0.7 * 5)), now, 0.06);
    const n = this.next;
    if (now >= n.drip) {
      n.drip = now + 1.6 + this.rand() * 3.2;
      const p = DC_DRIPS[Math.floor(this.rand() * DC_DRIPS.length)]!;
      const f = 1250 + this.rand() * 700;
      this.audio.tone({ bus: 'ambience', freq: f, to: f * 0.6, duration: 0.1, gain: 0.17, pos: { x: p[0], y: p[1], z: p[2] }, reverb: 0.9, priority: 0.2 });
    }
    if (now >= n.seek && this.live.length) {
      n.seek = now + 3 + this.rand() * 7;
      this.diskSeek(this.live[Math.floor(this.rand() * this.live.length)]!);
    }
    if (now >= n.alarm && this.battery.length) {
      n.alarm = now + 24 + this.rand() * 18;
      this.batteryAlarm(this.battery[Math.floor(this.rand() * this.battery.length)]!);
    }
    if (now >= n.pipe) {
      n.pipe = now + 26 + this.rand() * 40;
      this.pipeKnock({ x: -10 + this.rand() * 14, y: 3.7, z: -25 });
    }
    if (now >= n.tape) {
      n.tape = now + 9 + this.rand() * 10;
      const d = this.src.interactables.find((i) => i.id === 'dc_drive');
      if (d) this.tapeDrive({ x: d.pos[0], y: d.pos[1], z: d.pos[2] });
    }
    this.scheduleMusic(now);
  }

  protected override humFor(zone: string, base: number): number {
    return this.powered && zone === 'dc_hall' ? base + 0.25 : base;
  }

  /** The place as a save left it. */
  restore(flag: string): void {
    if (flag === 'valve-closed' && this.relay === 'warden') this.relay = 'failing';
    if (flag !== 'relay-ours') return;
    this.relay = 'ours';
    this.powered = true;
    if (this.hooks.zone) this.setZone(this.hooks.zone, true);
  }

  /** A rack starting: a relay click, then its fans running up. Many at once: every third one speaks. */
  rackWakes(pos: Vec3): void {
    this.live.push(pos);
    if (this.woken++ % 3) return;
    const v = this.rand();
    this.audio.tone({ bus: 'sfx', freq: 300 + v * 60, to: 180, duration: 0.05, gain: 0.34, type: 'triangle', lowpass: 1200, attack: 0.003, pos, reverb: 0.5, priority: 2 });
    this.audio.burst({ bus: 'sfx', filter: 'bandpass', freq: 260, sweepTo: 780 + v * 200, q: 1.4, duration: 1.8, gain: 0.8, attack: 0.7, delay: 0.05, pos, reverb: 0.4, priority: 1 });
    this.audio.tone({ bus: 'sfx', freq: 90, to: 236 + v * 20, duration: 1.9, gain: 0.09, type: 'triangle', attack: 0.6, delay: 0.05, pos, reverb: 0.4, priority: 1 });
  }

  /** The drive lets go of the cartridge: motor, then the latch. */
  tapeOut(pos: Vec3): void {
    this.audio.tone({ bus: 'sfx', freq: 210, to: 150, duration: 0.6, gain: 0.14, type: 'sawtooth', lowpass: 800, attack: 0.05, pos, reverb: 0.3, priority: 3 });
    this.audio.tone({ bus: 'sfx', freq: 240, to: 110, duration: 0.09, gain: 0.35, type: 'triangle', lowpass: 1400, attack: 0.003, delay: 0.62, pos, reverb: 0.3, priority: 3 });
  }

  /** Pulled free, and the drive winds down. */
  tapeTaken(pos: Vec3): void {
    this.audio.burst({ bus: 'sfx', filter: 'bandpass', freq: 900, sweepTo: 1500, q: 0.9, duration: 0.16, gain: 0.6, attack: 0.03, pos, reverb: 0.2, priority: 4 });
    this.audio.tone({ bus: 'sfx', freq: 200, to: 60, duration: 1.1, gain: 0.12, type: 'sawtooth', lowpass: 500, attack: 0.03, delay: 0.15, pos, reverb: 0.4, priority: 3 });
  }

  /** Dead panels coming back: four soft thumps and a thin rising tone. */
  wallOn(pos: Vec3): void {
    for (let i = 0; i < 4; i++) this.audio.tone({ bus: 'sfx', freq: 140 + i * 14, to: 70, duration: 0.12, gain: 0.22, type: 'triangle', lowpass: 700, attack: 0.004, delay: i * 0.11, pos, reverb: 0.4, priority: 3 });
    this.audio.tone({ bus: 'sfx', freq: 392, to: 587, duration: 0.7, gain: 0.06, attack: 0.2, delay: 0.35, pos, reverb: 0.6, priority: 2 });
  }

  /** The valve's motor lock letting go, heard through the pipes. */
  valveUnlocks(pos: Vec3): void {
    this.pipeKnock(pos);
  }

  /** A stiff wheel: three turns of strained metal, then the flow stops. */
  valveTurns(pos: Vec3): void {
    this.relay = 'failing';
    for (let i = 0; i < 3; i++) {
      const at = i * 0.42;
      this.audio.burst({ bus: 'sfx', filter: 'bandpass', freq: 340 + i * 60, sweepTo: 520 + i * 60, q: 3, duration: 0.34, gain: 0.55, attack: 0.07, delay: at, pos, reverb: 0.6, priority: 4, brown: true });
      this.audio.tone({ bus: 'sfx', freq: 118 + i * 9, to: 98, duration: 0.3, gain: 0.16, type: 'sawtooth', lowpass: 520, attack: 0.05, delay: at, pos, reverb: 0.6, priority: 4 });
    }
    this.audio.tone({ bus: 'sfx', freq: 92, to: 48, duration: 0.7, gain: 0.55, type: 'triangle', lowpass: 500, attack: 0.004, delay: 1.36, pos, reverb: 1, priority: 4 });
    this.audio.burst({ bus: 'sfx', filter: 'lowpass', freq: 900, sweepTo: 160, duration: 1.8, gain: 0.4, attack: 0.02, delay: 1.3, pos, reverb: 0.7, priority: 3 });
  }

  /** Steps of the relay's timeline (reactions.ts). */
  relayEvent(name: string, pos: Vec3): void {
    const a = this.audio;
    if (name === 'taken') {
      // it fights: the drone strains upwards
      this.relay = 'failing';
      a.tone({ bus: 'sfx', freq: 62, to: 124, duration: 1.5, gain: 0.4, type: 'sawtooth', lowpass: 420, attack: 0.25, pos, reverb: 0.6, priority: 5 });
    } else if (name === 'core-dead') {
      this.relay = 'dead';
      a.tone({ bus: 'sfx', freq: 124, to: 26, duration: 1.1, gain: 0.42, type: 'triangle', lowpass: 420, attack: 0.004, pos, reverb: 1, priority: 5 });
    } else if (name === 'power') {
      this.powered = true;
      if (this.hooks.zone) this.setZone(this.hooks.zone);
      a.tone({ bus: 'sfx', freq: 70, to: 46, duration: 0.7, gain: 0.45, type: 'triangle', lowpass: 500, attack: 0.004, reverb: 1, priority: 5 });
      a.burst({ bus: 'sfx', filter: 'lowpass', freq: 140, sweepTo: 520, duration: 3, gain: 0.45, attack: 1.4, reverb: 0.7, priority: 3, brown: true });
    } else if (name.startsWith('strip:')) {
      a.tone({ bus: 'sfx', freq: 150, to: 84, duration: 0.14, gain: 0.28, type: 'triangle', lowpass: 800, attack: 0.003, pos, reverb: 1, priority: 3 });
    } else if (name === 'ours') {
      this.relay = 'ours';
      // E, B, E: the hall's own fifth, opened upwards
      [329.6, 493.9, 659.3].forEach((f, i) => a.tone({ bus: 'sfx', freq: f, duration: 2.2, gain: 0.13 - i * 0.025, attack: 0.05, delay: i * 0.16, pos, reverb: 0.9, priority: 5 }));
    }
  }

  /** A disk looking for something: a quick run of tiny muted ticks. */
  diskSeek(pos: Vec3): void {
    const count = 3 + Math.floor(this.rand() * 5);
    for (let i = 0; i < count; i++) this.audio.burst({ bus: 'ambience', filter: 'bandpass', freq: 1150 + this.rand() * 500, q: 2, duration: 0.016, gain: 0.5, attack: 0.002, delay: i * (0.05 + this.rand() * 0.04), pos, reverb: 0.3, priority: 0.2 });
  }

  /** A battery running low: two soft falling notes. */
  batteryAlarm(pos: Vec3): void {
    [1046.5, 784].forEach((f, i) => this.audio.tone({ bus: 'ambience', freq: f, duration: 0.22, gain: 0.12, type: 'triangle', lowpass: 1800, attack: 0.012, delay: i * 0.3, pos, reverb: 0.7, priority: 0.8 }));
  }

  /** Cold pipework settling somewhere overhead. */
  pipeKnock(pos: Vec3): void {
    this.audio.tone({ bus: 'ambience', freq: 196, to: 174, duration: 0.7, gain: 0.3, type: 'triangle', lowpass: 700, attack: 0.004, pos, reverb: 1, priority: 0.6 });
    this.audio.tone({ bus: 'ambience', freq: 147, to: 131, duration: 0.9, gain: 0.22, type: 'triangle', lowpass: 500, attack: 0.006, delay: 0.24, pos, reverb: 1, priority: 0.6 });
  }

  /** The tape drive checks for a cartridge: a small motor, then a latch. */
  tapeDrive(pos: Vec3): void {
    this.audio.tone({ bus: 'ambience', freq: 170, to: 210, duration: 0.55, gain: 0.09, type: 'sawtooth', lowpass: 700, attack: 0.06, pos, reverb: 0.3, priority: 0.5 });
    this.audio.burst({ bus: 'ambience', filter: 'lowpass', freq: 1200, duration: 0.04, gain: 0.18, attack: 0.002, delay: 0.58, pos, reverb: 0.3, priority: 0.5 });
  }
}
