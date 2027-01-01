/**
 * The Mainframe's sound, all synthesized. Clean air, and under it the building's own note: it goes up and down with the
 * core's light, through the eight notes, one every six seconds, so low and so slow that one takes it for the ventilation.
 * Around it, what was left running: the coffee machine, the fridge, the fans of the hall, one old disk in row 7, rain
 * at the gate, and now and then the two soft notes that used to call somebody to the desk. Its score is wide and white.
 */
import type { AudioEngine, Vec3 } from '../../../engine/audio';
import { TOWER_CHORDS, TOWER_NEXT } from '../../../engine/audio-logic';
import { MF_ROOM_TONE, mfSurfaceAt } from '../../../content/mainframe/soundscape';
import { LocationSoundscape } from '../../kit/soundscape-base';
import { coreGlow, coreNote } from './lights';

export interface MfSoundSources {
  markers: Map<string, { x: number; y: number; z: number }>;
  interactables: { id: string; pos: [number, number, number] }[];
}

/** The building's two notes: the exchange's radios sing the same ones two octaves higher. */
export const BUILDING_NOTES = { up: 110, down: 82.4 };
/** Seconds from one cup to the next. */
export const CUP_EVERY = 26;

export class MainframeSoundscape extends LocationSoundscape {
  private voices: { osc: OscillatorNode; factor: number }[] = [];
  private coreGain: GainNode | null = null;
  private note = -1;
  private next = { cup: 0, chime: 0, disk: 0, tick: 0 };

  constructor(audio: AudioEngine, private readonly src: MfSoundSources, private readonly reducedMotion: boolean) {
    super(audio, { rooms: MF_ROOM_TONE, surfaceAt: mfSurfaceAt, chords: TOWER_CHORDS, next: TOWER_NEXT, seed: 2083 });
  }

  /** Steady tones into one gain; with a place, or in the whole building. Given back: the gain and the oscillators. */
  private tones(pos: Vec3 | undefined, list: readonly (readonly [hz: number, type: OscillatorType, gain: number])[], cutoff: number, gain: number, reverb: number): { gain: GainNode; oscs: OscillatorNode[] } {
    const ctx = this.audio.ctx!;
    const out = ctx.createGain();
    out.gain.value = gain;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = cutoff;
    f.connect(out);
    const oscs = list.map(([hz, type, g]) => {
      const o = this.osc();
      o.type = type;
      o.frequency.value = hz;
      const og = ctx.createGain();
      og.gain.value = g;
      o.connect(og).connect(f);
      o.start();
      return o;
    });
    this.audio.route(out, this.duckGain!, pos, reverb);
    this.hooks.loops++;
    return { gain: out, oscs };
  }

  private where(id: string): Vec3 | null {
    const i = this.src.interactables.find((x) => x.id === id);
    return i ? { x: i.pos[0], y: i.pos[1], z: i.pos[2] } : null;
  }

  protected build(): void {
    // ---- the building's note: everywhere, and louder from the core
    const shape = [[1, 'triangle', 0.6], [2, 'sine', 0.3], [3, 'sine', 0.08]] as const;
    const at = (f: number) => shape.map(([k, type, g]) => [f * k, type, g] as const);
    const house = this.tones(undefined, at(BUILDING_NOTES.up), 260, 0.05, 0.3);
    const heart = this.src.markers.get('fx_core');
    const core = heart ? this.tones(heart, at(BUILDING_NOTES.up), 520, 0.16, 0.8) : null;
    this.coreGain = core?.gain ?? null;
    for (const set of [house, core]) set?.oscs.forEach((osc, i) => this.voices.push({ osc, factor: shape[i]![0] }));
    // ---- rain at the gate, and on the window over its door
    this.loopNoise({ x: 0, y: 1.8, z: 0.4 }, 'bandpass', 820, 0.5, 0.16, 0.15);
    this.loopNoise({ x: 0, y: 3.4, z: -5.2 }, 'lowpass', 520, 0.4, 0.05, 0.4);
    // ---- the hall's fans, both sides; one old fan in the dark row
    for (const x of [-4.2, 4.2]) for (const z of [-24, -31]) this.loopNoise({ x, y: 1.6, z }, 'bandpass', 430, 0.7, 0.1, 0.4);
    const row = this.where('mf_row7');
    if (row) this.tones(row, [[146.8, 'triangle', 0.3], [73.4, 'triangle', 0.5]], 300, 0.06, 0.3);
    // ---- operations: the big wall's supply. The kitchen: the fridge. Room 07: a small, slow fan
    const board = this.where('mf_board');
    if (board) this.tones(board, [[100, 'triangle', 0.5], [200, 'triangle', 0.16]], 420, 0.06, 0.2);
    const fridge = this.where('mf_fridge');
    if (fridge) this.tones(fridge, [[50, 'triangle', 0.7], [100, 'triangle', 0.4], [150, 'sine', 0.12]], 320, 0.1, 0.1);
    const old = this.where('mf_07_terminal');
    if (old) this.loopNoise(old, 'bandpass', 340, 0.9, 0.1, 0.05);
    const t = this.audio.ctx!.currentTime;
    this.next = { cup: t + 2, chime: t + 16, disk: t + 6, tick: t + 3 };
  }

  update(t: number): void {
    const ctx = this.audio.ctx;
    if (!ctx || !this.hooks.started) return;
    const now = ctx.currentTime;
    const { index, up } = coreNote(t);
    if (index !== this.note) {
      this.note = index;
      const f = up ? BUILDING_NOTES.up : BUILDING_NOTES.down;
      for (const v of this.voices) v.osc.frequency.setTargetAtTime(f * v.factor, now, 0.7); // it leans over to the next note
    }
    this.coreGain?.gain.setTargetAtTime(0.16 * (this.reducedMotion ? 0.8 : coreGlow(t)), now, 0.3);
    const n = this.next;
    if (now >= n.cup) {
      n.cup = now + CUP_EVERY;
      const coffee = this.where('mf_coffee');
      if (coffee) this.cup(coffee);
    }
    if (now >= n.chime) {
      n.chime = now + 55 + this.rand() * 50;
      if (this.hooks.zone !== 'mf_room07') this.chime({ x: 0, y: 5.6, z: -12 });
    }
    if (now >= n.disk) {
      n.disk = now + 5 + this.rand() * 8;
      const row = this.where('mf_row7');
      if (row) this.disk(row);
    }
    if (now >= n.tick) {
      n.tick = now + 1.5 + this.rand() * 4;
      this.cabinet({ x: (this.rand() > 0.5 ? 1 : -1) * 2, y: 1.2 + this.rand(), z: -22 - this.rand() * 13 });
    }
    this.scheduleMusic(now);
  }

  /** A cup under the spout, hot water, and the last one pushed along. Nobody comes. */
  cup(pos: Vec3): void {
    const a = this.audio;
    a.tone({ bus: 'ambience', freq: 1240, to: 1190, duration: 0.16, gain: 0.13, type: 'triangle', lowpass: 2600, attack: 0.002, pos, reverb: 0.3, priority: 0.8 });
    a.burst({ bus: 'ambience', filter: 'lowpass', freq: 300, duration: 1.1, gain: 0.55, attack: 0.15, delay: 0.5, pos, reverb: 0.15, priority: 0.8, brown: true }); // the pump
    a.burst({ bus: 'ambience', filter: 'bandpass', freq: 900, sweepTo: 1500, q: 0.9, duration: 4.2, gain: 0.24, attack: 0.5, delay: 1.3, pos, reverb: 0.2, priority: 0.8 }); // it fills, and sounds higher
    for (const [d, f] of [[6.2, 980], [6.34, 1480]] as const) a.tone({ bus: 'ambience', freq: f, to: f * 0.97, duration: 0.14, gain: 0.12, type: 'triangle', lowpass: 2600, attack: 0.002, delay: d, pos, reverb: 0.35, priority: 0.8 });
  }

  /** Two soft notes, far up: somebody is wanted at the desk. */
  chime(pos: Vec3): void {
    for (const [i, f] of [659.3, 554.4].entries())
      for (const [k, g] of [[1, 1], [2, 0.18]] as const) this.audio.tone({ bus: 'ambience', freq: f * k, duration: 2.4, gain: 0.1 * g, type: 'sine', attack: 0.012, delay: i * 0.62, pos, reverb: 1, priority: 0.9 });
  }

  /** An old disk looks for something, in a hall where nothing else has moving parts. */
  disk(pos: Vec3): void {
    const n = 3 + Math.floor(this.rand() * 5);
    for (let i = 0; i < n; i++) this.audio.burst({ bus: 'ambience', filter: 'bandpass', freq: 760 + this.rand() * 160, q: 3, duration: 0.02, gain: 0.95, attack: 0.001, delay: i * 0.07 + (i > 2 ? 0.12 : 0), pos, reverb: 0.3, priority: 0.5 });
  }

  /** A cabinet decides something: one dry tick. */
  cabinet(pos: Vec3): void {
    this.audio.burst({ bus: 'ambience', filter: 'bandpass', freq: 1500 + this.rand() * 700, q: 2.6, duration: 0.016, gain: 0.5, attack: 0.001, pos, reverb: 0.5, priority: 0.3 });
  }

  /** As everywhere, but a bell rings. */
  override item(kind: 'read' | 'info' | 'locked', pos: Vec3): void {
    const bell = this.where('mf_bell');
    if (bell && Math.hypot(bell.x - pos.x, bell.z - pos.z) < 0.05) this.bell(bell);
    else super.item(kind, pos);
  }

  /** The bell on the desk. */
  bell(pos: Vec3): void {
    for (const [k, g, d] of [[1, 0.2, 2.6], [2.01, 0.09, 1.9], [3.02, 0.035, 1.1]] as const) this.audio.tone({ bus: 'sfx', freq: 1046.5 * k, duration: d, gain: g, type: 'sine', attack: 0.003, pos, reverb: 1, priority: 3 });
  }
}
