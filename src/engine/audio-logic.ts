/**
 * Pure audio decisions (no Web Audio, unit-tested): voice limiting, the music's chord
 * progression, and bus levels from settings.
 */

/** Caps how many one-shot sounds play at once (the preset's maxVoices). Higher priority wins. */
export class VoiceLimiter {
  private active: { end: number; priority: number }[] = [];

  constructor(public max: number) {}

  /**
   * Asks for a voice from `now` to `now + duration` (seconds). Returns false if the sound should
   * be skipped. When full, a new sound may take the place of the lowest-priority one only if its
   * own priority is higher (that older sound keeps playing; it just stops counting).
   */
  request(now: number, duration: number, priority = 1): boolean {
    this.active = this.active.filter((v) => v.end > now);
    if (this.active.length < this.max) {
      this.active.push({ end: now + duration, priority });
      return true;
    }
    let low = 0;
    for (let i = 1; i < this.active.length; i++) if (this.active[i]!.priority < this.active[low]!.priority) low = i;
    if (this.active[low]!.priority >= priority) return false;
    this.active[low] = { end: now + duration, priority };
    return true;
  }

  count(now: number): number {
    return this.active.filter((v) => v.end > now).length;
  }
}

export interface BusLevels {
  master: number;
  music: number;
  ambience: number;
  sfx: number;
  ui: number;
}

/** Bus gains from the settings (0..1 sliders → perceptual curve). Muting zeroes the master. */
export function busLevels(s: { master: number; music: number; ambience: number; sfx: number }, muted: boolean): BusLevels {
  const curve = (v: number) => Math.max(0, Math.min(1, v)) ** 2; // sliders feel linear to the ear
  return {
    master: muted ? 0 : curve(s.master),
    music: curve(s.music) * 0.55,
    ambience: curve(s.ambience) * 0.9,
    sfx: curve(s.sfx),
    ui: curve(s.sfx) * 0.8,
  };
}

/**
 * The generative score: slow chords in D dorian, chosen by a seeded walk so it never loops
 * exactly but always resolves home. Each chord is MIDI notes (low → high).
 */
export const CHORDS: readonly (readonly number[])[] = [
  [38, 50, 53, 57, 60], // Dm9 (no 3rd doubling)  — home
  [34, 46, 50, 53, 57], // Bbmaj7
  [36, 48, 52, 55, 62], // C add9
  [41, 53, 57, 60, 64], // Fmaj7
  [43, 50, 55, 59, 62], // G (dorian's bright IV)
  [33, 45, 52, 57, 60], // Am7
];

/** Which chords may follow which (indices into CHORDS). Every path can return home (0). */
export const NEXT: readonly (readonly number[])[] = [
  [1, 2, 3, 5],
  [2, 3, 0],
  [3, 0, 4],
  [0, 4, 1],
  [0, 5],
  [1, 3, 0],
];

export function nextChord(current: number, rand: () => number, table: readonly (readonly number[])[] = NEXT): number {
  const options = table[current] ?? [0];
  return options[Math.floor(rand() * options.length) % options.length]!;
}

/**
 * The Data Center's score: colder and barer than the Hideout's. Open fifths and seconds
 * around E, few thirds, so it never settles; it still comes home to 0.
 */
export const COLD_CHORDS: readonly (readonly number[])[] = [
  [28, 47, 52, 54, 59], // E5 with an added 9th — home
  [33, 45, 52, 59, 62], // Asus, high fourth
  [31, 47, 50, 57, 62], // G6/9 without its root on top
  [35, 47, 54, 57, 64], // B minor 11, open
  [24, 48, 52, 54, 59], // C lydian: the one bright place
];
export const COLD_NEXT: readonly (readonly number[])[] = [
  [1, 2, 4],
  [0, 3],
  [3, 4, 0],
  [0, 1],
  [3, 0],
];

/** The Security Facility's chords: narrow, unresolved, a tritone never far away. MIDI notes. */
export const WATCH_CHORDS: readonly (readonly number[])[] = [
  [26, 45, 50, 56, 57], // D with a flat fifth rubbing against the fifth — home
  [31, 43, 50, 55, 58], // G minor, plain
  [27, 46, 51, 55, 62], // E flat major 7: the lie that everything is fine
  [33, 45, 51, 55, 60], // A half-diminished
];
export const WATCH_NEXT: readonly (readonly number[])[] = [
  [1, 2],
  [2, 3, 0],
  [3, 0],
  [0, 1],
];

/** The Network District's chords (M8b): open fifths and ninths, tired but kind. MIDI notes. */
export const STREET_CHORDS: readonly (readonly number[])[] = [
  [29, 48, 53, 56, 63], // F minor 7: rain
  [37, 44, 53, 56, 60], // D flat major 7
  [32, 48, 51, 55, 58], // A flat major 9
  [34, 46, 53, 56, 60], // B flat minor 9: somebody else is awake
];
export const STREET_NEXT: readonly (readonly number[])[] = [
  [1, 2],
  [2, 3],
  [0, 3],
  [0, 1],
];

/** The Mainframe's chords (M9b): wide open fifths on A and E, white and too clean; the one warm note comes late. */
export const TOWER_CHORDS: readonly (readonly number[])[] = [
  [33, 45, 52, 59, 64], // A with a second and no third: nobody in the room
  [30, 49, 52, 57, 61], // F sharp minor 7
  [28, 47, 52, 57, 59], // E, held open
  [26, 50, 57, 61, 66], // D major 7: a lamp somebody left on
];
export const TOWER_NEXT: readonly (readonly number[])[] = [
  [1, 2],
  [2, 3],
  [0, 3],
  [0, 1],
];

export const midiToHz = (m: number) => 440 * 2 ** ((m - 69) / 12);

/** Small deterministic random source (mulberry32). */
export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
