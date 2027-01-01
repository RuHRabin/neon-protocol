/**
 * The Mainframe's sound, all synthesized. Clean air, and under it the building's own note: it goes up and down with the
 * core's light, through the eight notes, one every six seconds, so low and so slow that one takes it for the ventilation.
 * Around it, what was left running: the coffee machine, the fridge, the fans of the hall, one old disk in row 7, rain
 * at the gate, and now and then the two soft notes that used to call somebody to the desk. Its score is wide and white.
 *
 * As the act goes on: the cups stop and the tree drips, row 7 sings, the first machine ticks; then the building's note
 * stops, and one hears how loud it was. In the morning it comes back a little higher, the rain is over, and a wren sits
 * somewhere at the gate.
 */
import type { AudioEngine, Vec3 } from '../../../engine/audio';
import { TOWER_CHORDS, TOWER_NEXT } from '../../../engine/audio-logic';
import { MF_ROOM_TONE, mfSurfaceAt } from '../../../content/mainframe/soundscape';
import { LocationSoundscape } from '../../kit/soundscape-base';
import { EIGHT_NOTES } from '../../../content/network/song';
import { coreGlow, coreNote } from './lights';
import { HUSH_SECONDS, NOTE_SECONDS } from './reactions';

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
  private houseGain: GainNode | null = null;
  private rain: GainNode[] = [];
  private note = -1;
  private next = { cup: 0, chime: 0, disk: 0, tick: 0, drip: 0, song: 0, bird: 0 };
  private readonly flags = new Set<string>();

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
    this.houseGain = house.gain;
    for (const set of [house, core]) set?.oscs.forEach((osc, i) => this.voices.push({ osc, factor: shape[i]![0] }));
    // ---- rain at the gate, and on the window over its door
    for (const g of [this.loopNoise({ x: 0, y: 1.8, z: 0.4 }, 'bandpass', 820, 0.5, 0.16, 0.15), this.loopNoise({ x: 0, y: 3.4, z: -5.2 }, 'lowpass', 520, 0.4, 0.05, 0.4)]) if (g) this.rain.push(g);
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
    this.next = { cup: t + 2, chime: t + 16, disk: t + 6, tick: t + 3, drip: t + 1, song: t + 9, bird: t + 4 };
    if (this.flags.has('tower-morning')) for (const g of this.rain) g.gain.value = 0;
  }

  update(t: number): void {
    const ctx = this.audio.ctx;
    if (!ctx || !this.hooks.started) return;
    const now = ctx.currentTime;
    const { index, up } = coreNote(t);
    if (index !== this.note) {
      this.note = index;
      // in the morning it's the same two notes, a third higher
      const f = (up ? BUILDING_NOTES.up : BUILDING_NOTES.down) * (this.flags.has('tower-morning') ? 1.25 : 1);
      for (const v of this.voices) v.osc.frequency.setTargetAtTime(f * v.factor, now, 0.7); // it leans over to the next note
    }
    const still = this.flags.has('warden-quiet') && !this.flags.has('tower-morning');
    const back = this.flags.has('tower-morning');
    this.coreGain?.gain.setTargetAtTime(still ? 0 : (back ? 0.1 : 0.16) * (this.reducedMotion ? 0.8 : coreGlow(t)), now, still ? HUSH_SECONDS / 4 : back ? 1.5 : 0.3);
    this.houseGain?.gain.setTargetAtTime(still ? 0 : back ? 0.03 : 0.05, now, still ? HUSH_SECONDS / 4 : 2);
    const n = this.next;
    if (now >= n.cup) {
      n.cup = now + CUP_EVERY;
      const coffee = this.where('mf_coffee');
      if (coffee && !this.flags.has('tree-watered')) this.cup(coffee);
    }
    if (now >= n.drip) {
      n.drip = now + 0.9 + this.rand() * 2.4;
      const tree = this.where('mf_tree');
      if (tree && this.flags.has('tree-watered')) this.drip({ ...tree, y: 0.3 });
    }
    if (now >= n.song) {
      n.song = now + 40 + this.rand() * 30;
      const row = this.where('mf_row7');
      if (row && this.flags.has('row-seven') && !still) this.sing(row, 0, 0.07);
    }
    if (now >= n.bird) {
      n.bird = now + 9 + this.rand() * 16;
      if (this.flags.has('tower-morning')) this.wren({ x: 1.6, y: 2.6, z: 1.5 });
    }
    if (now >= n.chime) {
      n.chime = now + 55 + this.rand() * 50;
      if (this.hooks.zone !== 'mf_room07' && !still) this.chime({ x: 0, y: 5.6, z: -12 });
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

  // ---------------------------------------------------------------- the act's reactions

  /** What a save already has, or what has just begun: from now on the place sounds like that. */
  restore(flag: string): void {
    this.flags.add(flag);
    const t = this.audio.ctx?.currentTime;
    if (flag === 'tower-morning' && t !== undefined) for (const g of this.rain) g.gain.setTargetAtTime(0, t, 2.5);
  }

  /**
   * The act's events happen rooms away, while the player sits at a terminal. They are brought closer, in their own
   * direction, so that they are heard at all.
   */
  private near(pos: Vec3, metres = 2.4): Vec3 {
    const e = this.audio.ears;
    const d = Math.hypot(pos.x - e.x, pos.y - e.y, pos.z - e.z);
    const k = d > metres ? metres / d : 1;
    return { x: e.x + (pos.x - e.x) * k, y: e.y + (pos.y - e.y) * k, z: e.z + (pos.z - e.z) * k };
  }

  /** The eye over the door shuts: a switch far up, and two notes that sink. */
  eyeShuts(pos: Vec3): void {
    this.restore('eye-closed');
    pos = this.near(pos);
    this.audio.burst({ bus: 'sfx', filter: 'lowpass', freq: 1200, duration: 0.05, gain: 0.5, attack: 0.002, pos, reverb: 0.9, priority: 4 });
    for (const [i, f] of [440, 329.6].entries()) this.audio.tone({ bus: 'sfx', freq: f, to: f * 0.72, duration: 1.5, gain: 0.34, type: 'triangle', lowpass: 1100, attack: 0.02, delay: 0.06 + i * 0.3, pos, reverb: 1, priority: 4 });
  }

  /** The coffee machine lets go of its last steam; then a pipe knocks, and water runs into dry earth. */
  waterRuns(coffee: Vec3, tree: Vec3): void {
    this.restore('tree-watered');
    coffee = this.near(coffee);
    tree = this.near(tree);
    this.audio.burst({ bus: 'sfx', filter: 'bandpass', freq: 1500, sweepTo: 420, q: 0.7, duration: 2.2, gain: 0.3, attack: 0.05, pos: coffee, reverb: 0.3, priority: 4 });
    this.audio.tone({ bus: 'sfx', freq: 190, to: 70, duration: 1.1, gain: 0.2, type: 'triangle', lowpass: 600, attack: 0.02, pos: coffee, reverb: 0.3, priority: 4 });
    for (const d of [1.5, 1.72]) this.audio.tone({ bus: 'sfx', freq: 240, to: 150, duration: 0.14, gain: 0.3, type: 'triangle', lowpass: 800, attack: 0.002, delay: d, pos: tree, reverb: 0.6, priority: 4 });
    this.audio.burst({ bus: 'sfx', filter: 'bandpass', freq: 620, sweepTo: 880, q: 0.8, duration: 4.5, gain: 0.3, attack: 0.5, delay: 1.9, pos: tree, reverb: 0.3, priority: 4 });
  }

  /** Water, drop by drop, into earth. */
  drip(pos: Vec3): void {
    const f = 520 + this.rand() * 420;
    this.audio.tone({ bus: 'ambience', freq: f, to: f * 1.45, duration: 0.07, gain: 0.16, type: 'sine', attack: 0.004, pos, reverb: 0.25, priority: 0.5 });
  }

  /** Row 7 wakes, cabinet after cabinet, and sings. */
  rowWakes(pos: Vec3): void {
    this.restore('row-seven');
    pos = this.near(pos);
    for (let i = 0; i < 8; i++) {
      this.audio.burst({ bus: 'sfx', filter: 'lowpass', freq: 1400, duration: 0.04, gain: 0.45, attack: 0.002, delay: i * 0.13, pos, reverb: 0.7, priority: 4 });
      this.audio.tone({ bus: 'sfx', freq: 98 + i * 6, duration: 0.7, gain: 0.14, type: 'triangle', lowpass: 500, attack: 0.02, delay: i * 0.13, pos, reverb: 0.7, priority: 4 });
    }
    this.sing(pos, 1.5, 0.3);
  }

  /** The kitchen computer under glass: a thick switch, a fan that remembers, a beep, and the eight notes as it did them then. */
  firstWakes(pos: Vec3): void {
    this.restore('first-machine');
    pos = this.near(pos);
    this.audio.tone({ bus: 'sfx', freq: 170, to: 95, duration: 0.12, gain: 0.5, type: 'triangle', lowpass: 800, attack: 0.002, pos, reverb: 0.5, priority: 4 });
    this.audio.burst({ bus: 'sfx', filter: 'bandpass', freq: 180, sweepTo: 420, q: 1, duration: 3, gain: 0.34, attack: 1, delay: 0.1, pos, reverb: 0.3, priority: 4, brown: true });
    this.audio.tone({ bus: 'sfx', freq: 880, duration: 0.16, gain: 0.2, type: 'triangle', lowpass: 2000, attack: 0.004, delay: 1.5, pos, reverb: 0.5, priority: 4 });
    EIGHT_NOTES.forEach((up, i) => this.audio.tone({ bus: 'sfx', freq: up ? 880 : 659.3, duration: 0.14, gain: 0.16, type: 'triangle', lowpass: 1800, attack: 0.004, delay: 2 + i * 0.17, pos, reverb: 0.5, priority: 4 }));
  }

  /** A plug goes into a socket that has waited two years for it. */
  plugIn(pos: Vec3): void {
    this.restore('wire-in');
    pos = this.near(pos);
    this.audio.burst({ bus: 'sfx', filter: 'bandpass', freq: 700, q: 1, duration: 0.5, gain: 0.3, attack: 0.1, pos, reverb: 0.1, priority: 4, brown: true });
    this.audio.burst({ bus: 'sfx', filter: 'bandpass', freq: 1700, q: 2, duration: 0.03, gain: 0.42, attack: 0.001, delay: 0.62, pos, reverb: 0.15, priority: 4 });
    this.audio.tone({ bus: 'sfx', freq: 260, to: 180, duration: 0.06, gain: 0.35, type: 'triangle', lowpass: 1200, attack: 0.002, delay: 0.63, pos, reverb: 0.15, priority: 4 });
    for (const [i, f] of [659.3, 880].entries()) this.audio.tone({ bus: 'sfx', freq: f, duration: 0.5, gain: 0.07, type: 'sine', attack: 0.01, delay: 1.1 + i * 0.14, pos, reverb: 0.2, priority: 4 });
  }

  /** WARDEN stops: the note under everything sinks and is gone. (The steady sound itself fades in update.) */
  hush(): void {
    this.restore('warden-quiet');
    for (const [f, g] of [[110, 0.22], [220, 0.09], [164.8, 0.075]] as const) this.audio.tone({ bus: 'sfx', freq: f, to: f * 0.5, duration: HUSH_SECONDS + 0.6, gain: g, type: 'triangle', lowpass: 420, attack: 0.25, reverb: 0.9, priority: 5 });
  }

  /** The core's door, heavy and well made. */
  coreDoor(pos: Vec3): void {
    this.restore('core-open');
    pos = this.near(pos);
    this.audio.tone({ bus: 'sfx', freq: 120, to: 70, duration: 0.3, gain: 0.4, type: 'triangle', lowpass: 600, attack: 0.004, pos, reverb: 0.9, priority: 4 });
    this.audio.burst({ bus: 'sfx', filter: 'lowpass', freq: 380, sweepTo: 240, duration: 1.6, gain: 0.5, attack: 0.2, delay: 0.25, pos, reverb: 0.9, priority: 4, brown: true });
    this.audio.tone({ bus: 'sfx', freq: 88, to: 52, duration: 0.4, gain: 0.45, attack: 0.004, delay: 1.85, pos, reverb: 1, priority: 4 });
  }

  /** The eight notes. With a third below and the octave above, it sounds like more than one voice. */
  private sing(pos: Vec3 | undefined, delay: number, gain: number, step = 0.4): void {
    EIGHT_NOTES.forEach((up, i) => {
      for (const [f, g] of [[up ? 440 : 329.6, 1], [up ? 349.2 : 261.6, 0.5], [up ? 880 : 659.3, 0.14]] as const)
        this.audio.tone({ bus: 'sfx', freq: f, duration: step * 1.5, gain: gain * g, type: 'triangle', lowpass: 1500, attack: 0.04, delay: delay + i * step, ...(pos ? { pos } : {}), reverb: 0.8, priority: 5 });
    });
  }

  /** Steps of the finale (reactions.ts, MORNING_EVENTS). */
  morningEvent(name: string, pos: Vec3 | undefined): void {
    const warm = (notes: readonly number[], delay: number, gain: number, length: number) =>
      notes.forEach((f, i) => this.audio.tone({ bus: 'sfx', freq: f, duration: length, gain, type: 'triangle', lowpass: 1300, attack: 0.35, delay: delay + i * 0.13, reverb: 0.95, priority: 5 }));
    if (name === 'eye') this.audio.tone({ bus: 'sfx', freq: 55, to: 110, duration: 2.2, gain: 0.4, type: 'triangle', lowpass: 340, attack: 0.9, ...(pos ? { pos } : {}), reverb: 0.9, priority: 5 });
    else if (name === 'song') {
      this.sing(undefined, 0, 0.2, NOTE_SECONDS);
      warm([220, 277.2, 329.6, 440], 8 * NOTE_SECONDS, 0.075, 4.5);
    } else if (name.startsWith('light:')) {
      this.audio.burst({ bus: 'sfx', filter: 'lowpass', freq: 700, duration: 0.09, gain: 0.45, attack: 0.004, reverb: 0.9, priority: 4 });
      warm(name === 'light:mf_lobby' ? [293.7, 370, 440, 587.3] : [146.8, 220], 0.05, 0.055, 3.6);
      if (name === 'light:mf_lobby') this.restore('tower-morning');
    }
  }

  /** A wren: a very small bird, and for its size the loudest there is. */
  wren(pos: Vec3): void {
    let at = 0;
    for (const [n, f0, f1, len] of [[3, 4300, 5100, 0.07], [9 + Math.floor(this.rand() * 5), 5200, 4300, 0.045], [2, 3900, 4700, 0.09]] as const)
      for (let i = 0; i < n; i++) {
        this.audio.tone({ bus: 'ambience', freq: f0, to: f1, duration: len, gain: 0.17, type: 'sine', attack: 0.006, delay: at, pos, reverb: 0.35, priority: 0.6 });
        at += len + 0.022;
      }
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
