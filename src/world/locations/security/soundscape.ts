/**
 * The Security Facility's sound, all synthesized. The bell has been switched off, so what is
 * left of the alarm is a low swell in step with the lamps. Around it: clean air handling, the
 * cameras' small motors, monitors whining in the watch room, a buzzing cell lock, the key room's
 * chord behind its door, and a relay ticking over in the walls. Its own uneasy score.
 *
 * World reactions: each has its own sound, and once the ring is taken the alarm's swell is gone and
 * the ring's chord resolves.
 */
import type { AudioEngine, Vec3 } from '../../../engine/audio';
import { WATCH_CHORDS, WATCH_NEXT } from '../../../engine/audio-logic';
import { SF_ROOM_TONE, sfSurfaceAt } from '../../../content/security/soundscape';
import { LocationSoundscape } from '../../kit/soundscape-base';
import { alarmPulse, keyGlow } from './lights';

export interface SfSoundSources {
  markers: Map<string, { x: number; y: number; z: number }>;
  interactables: { id: string; pos: [number, number, number] }[];
}

export class SecuritySoundscape extends LocationSoundscape {
  private alarm: GainNode[] = [];
  private keys: GainNode | null = null;
  /** The same ring, after: its chord with the sour note resolved. */
  private keysOurs: GainNode | null = null;
  private camerasDown = false;
  private ring: 'warden' | 'dark' | 'ours' = 'warden';
  private next = { servo: 0, relay: 0, knock: 0 };

  constructor(audio: AudioEngine, private readonly src: SfSoundSources, private readonly reducedMotion: boolean) {
    super(audio, { rooms: SF_ROOM_TONE, surfaceAt: sfSurfaceAt, chords: WATCH_CHORDS, next: WATCH_NEXT, seed: 4471 });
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

  protected build(): void {
    const m = this.src.markers;
    // ---- the silenced alarm: two low notes a semitone apart, from the lamps by the cell door
    const lamp = m.get('fx_beacon_check_l');
    if (lamp) this.alarm.push(this.tones(lamp, [[98, 'triangle', 0.6], [103.8, 'triangle', 0.45], [196, 'sine', 0.12]], 420, 0, 0.6));
    // ---- monitors in the watch room, and the desk's
    const wall = this.where('sf_monitors');
    if (wall) this.tones(wall, [[1180, 'sine', 0.03], [50, 'triangle', 0.5], [100, 'triangle', 0.35]], 1400, 0.1, 0.15);
    const desk = m.get('fx_desk');
    if (desk) this.tones(desk, [[100, 'triangle', 0.6], [150, 'triangle', 0.3]], 400, 0.05, 0.2);
    // ---- the magnetic lock of the shut cell
    const cell = this.where('sf_cell_shut');
    if (cell) this.tones(cell, [[100, 'sawtooth', 0.35], [200, 'sawtooth', 0.12]], 360, 0.07, 0.3);
    // ---- air handling over the checkpoint and the corridor
    for (const p of [{ x: 0, y: 4.2, z: -10 }, { x: 0, y: 2.8, z: -21.4 }]) this.loopNoise(p, 'bandpass', 520, 0.6, 0.07, 0.35);
    // ---- the ring of keys: a cold open chord that only just gets past the door
    const keys = m.get('fx_keys');
    if (keys) this.keys = this.tones(keys, [[146.8, 'sine', 0.5], [220, 'sine', 0.4], [311.1, 'sine', 0.28], [622.3, 'sine', 0.06]], 900, 0, 0.7);
    if (keys) this.keysOurs = this.tones(keys, [[146.8, 'sine', 0.5], [220, 'sine', 0.4], [293.7, 'sine', 0.26], [370, 'sine', 0.14]], 900, 0, 0.7);
    const t = this.audio.ctx!.currentTime;
    this.next = { servo: t + 3, relay: t + 7, knock: t + 20 };
  }

  private where(id: string): Vec3 | null {
    const i = this.src.interactables.find((x) => x.id === id);
    return i ? { x: i.pos[0], y: i.pos[1], z: i.pos[2] } : null;
  }

  update(t: number): void {
    const ctx = this.audio.ctx;
    if (!ctx || !this.hooks.started) return;
    const now = ctx.currentTime;
    const swell = this.reducedMotion ? 0.7 : alarmPulse(t);
    for (const g of this.alarm) g.gain.setTargetAtTime(this.ring === 'warden' ? 0.13 * swell ** 2 : 0, now, this.ring === 'warden' ? 0.1 : 0.5);
    const glow = this.reducedMotion ? 0.8 : keyGlow(t);
    this.keys?.gain.setTargetAtTime(this.ring === 'warden' ? 0.12 * glow : 0, now, this.ring === 'warden' ? 0.2 : 0.4);
    this.keysOurs?.gain.setTargetAtTime(this.ring === 'ours' ? 0.1 * glow : 0, now, 0.8);
    const n = this.next;
    if (now >= n.servo) {
      n.servo = now + 5 + this.rand() * 9;
      const cams = [...this.src.markers].filter(([k]) => k.startsWith('fx_cam_'));
      const c = cams[Math.floor(this.rand() * cams.length)];
      if (c && !this.camerasDown) this.cameraServo(c[1]);
    }
    if (now >= n.relay) {
      n.relay = now + 9 + this.rand() * 14;
      if (this.ring === 'warden') this.relayTick({ x: 6.2, y: 1.5, z: -6.8 });
    }
    if (now >= n.knock) {
      n.knock = now + 40 + this.rand() * 50;
      this.liftKnock({ x: -4.4, y: 3, z: -16.6 });
    }
    this.scheduleMusic(now);
  }

  /** How the place sounds when a save loads with this flag already earned. */
  restore(flag: string): void {
    if (flag === 'cameras-down') this.camerasDown = true;
    if (flag === 'ring-ours') this.ring = 'ours';
  }

  /** The gate believes the badge: two soft rising notes at the turnstiles. */
  badgeAccepted(pos: Vec3): void {
    [440, 587.3].forEach((f, i) => this.audio.tone({ bus: 'sfx', freq: f, duration: 0.5, gain: 0.14, type: 'triangle', lowpass: 1800, attack: 0.012, delay: 0.3 + i * 0.16, pos, reverb: 0.7, priority: 4 }));
  }

  /** Every camera tips down at once: falling motors, then a small stop. */
  camerasTip(at: readonly Vec3[]): void {
    this.camerasDown = true;
    at.forEach((pos, i) => {
      this.audio.tone({ bus: 'sfx', freq: 380, to: 230, duration: 1.3, gain: 0.2, type: 'triangle', lowpass: 1100, attack: 0.08, delay: 0.1 * i, pos, reverb: 0.6, priority: 4 });
      this.audio.burst({ bus: 'sfx', filter: 'lowpass', freq: 800, duration: 0.05, gain: 0.35, attack: 0.002, delay: 1.35 + 0.1 * i, pos, reverb: 0.6, priority: 4 });
    });
  }

  /** The camera wall finds the recording: a breath of tape hiss and a low hum. */
  wallPlays(pos: Vec3): void {
    this.audio.burst({ bus: 'sfx', filter: 'bandpass', freq: 1400, duration: 1.6, gain: 0.14, attack: 0.3, pos, reverb: 0.3, priority: 4 });
    this.audio.tone({ bus: 'sfx', freq: 98, to: 110, duration: 1.4, gain: 0.3, type: 'triangle', lowpass: 500, attack: 0.1, pos, reverb: 0.4, priority: 4 });
  }

  /** The cell locks let go, one after another down the corridor. */
  cellsRelease(): void {
    [-18.4, -18.4, -21.4, -21.4, -24.4, -24.4].forEach((z, i) => {
      const pos = { x: i % 2 ? 1.6 : -1.6, y: 1.2, z };
      this.audio.tone({ bus: 'sfx', freq: 150, to: 74, duration: 0.2, gain: 0.42, type: 'triangle', lowpass: 700, attack: 0.003, delay: 0.3 + i * 0.22, pos, reverb: 1, priority: 4 });
      this.audio.burst({ bus: 'sfx', filter: 'lowpass', freq: 1100, duration: 0.05, gain: 0.25, attack: 0.002, delay: 0.3 + i * 0.22, pos, reverb: 0.9, priority: 4 });
    });
  }

  /** The key room's door sinks into the floor: a long, heavy, well-kept slide. */
  keyDoor(pos: Vec3): void {
    this.audio.burst({ bus: 'sfx', filter: 'lowpass', freq: 220, sweepTo: 130, duration: 1.6, gain: 0.6, attack: 0.15, pos, reverb: 0.9, priority: 5, brown: true });
    this.audio.tone({ bus: 'sfx', freq: 64, to: 46, duration: 1.5, gain: 0.4, type: 'triangle', lowpass: 300, attack: 0.1, pos, reverb: 0.9, priority: 5 });
    this.audio.tone({ bus: 'sfx', freq: 90, to: 48, duration: 0.4, gain: 0.45, type: 'triangle', lowpass: 420, attack: 0.004, delay: 1.5, pos, reverb: 1, priority: 5 });
  }

  /** Steps of the ring's timeline (reactions.ts, RING_EVENTS), and "taken" when it starts. */
  ringEvent(name: string, pos: Vec3): void {
    const a = this.audio;
    if (name === 'taken') {
      // the chord slides off its pitch and sinks
      this.ring = 'dark';
      [220, 311.1].forEach((f) => a.tone({ bus: 'sfx', freq: f, to: f / 2, duration: 1.8, gain: 0.2, type: 'triangle', lowpass: 900, attack: 0.05, pos, reverb: 0.9, priority: 5 }));
    } else if (name === 'dark') {
      a.tone({ bus: 'sfx', freq: 72, to: 40, duration: 0.9, gain: 0.45, type: 'triangle', lowpass: 420, attack: 0.004, pos, reverb: 1, priority: 5 });
    } else if (name === 'calm') {
      a.burst({ bus: 'sfx', filter: 'lowpass', freq: 160, sweepTo: 620, duration: 2.6, gain: 0.35, attack: 1.2, reverb: 0.7, priority: 3, brown: true });
    } else if (name === 'ours') {
      this.ring = 'ours';
      // D, A, F sharp: the first major chord this building has heard
      [293.7, 440, 740].forEach((f, i) => a.tone({ bus: 'sfx', freq: f, duration: 2.4, gain: 0.13 - i * 0.025, attack: 0.05, delay: i * 0.18, pos, reverb: 0.9, priority: 5 }));
    }
  }

  /** A camera's motor: a short, very quiet whirr with a stop at the end. */
  cameraServo(pos: Vec3): void {
    const up = this.rand() > 0.5;
    this.audio.tone({ bus: 'ambience', freq: up ? 310 : 360, to: up ? 360 : 310, duration: 0.7, gain: 0.07, type: 'triangle', lowpass: 1100, attack: 0.08, pos, reverb: 0.3, priority: 0.4 });
    this.audio.burst({ bus: 'ambience', filter: 'lowpass', freq: 900, duration: 0.03, gain: 0.2, attack: 0.002, delay: 0.7, pos, reverb: 0.3, priority: 0.4 });
  }

  /** Something in the alarm panel, deciding again and again not to ring. */
  relayTick(pos: Vec3): void {
    [0, 0.16].forEach((d, i) => this.audio.tone({ bus: 'ambience', freq: 420 - i * 90, to: 200, duration: 0.035, gain: 0.32, type: 'triangle', lowpass: 1500, attack: 0.002, delay: d, pos, reverb: 0.3, priority: 0.5 }));
  }

  /** The lift car shifting on its brakes, a long way up. */
  liftKnock(pos: Vec3): void {
    this.audio.tone({ bus: 'ambience', freq: 82, to: 60, duration: 1.1, gain: 0.34, type: 'triangle', lowpass: 400, attack: 0.01, pos, reverb: 1, priority: 0.6 });
    this.audio.burst({ bus: 'ambience', filter: 'lowpass', freq: 240, duration: 0.9, gain: 0.25, attack: 0.05, delay: 0.2, pos, reverb: 0.9, priority: 0.5, brown: true });
  }
}
