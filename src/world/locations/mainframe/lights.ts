/**
 * The Mainframe's moving light as pure functions, shared by the picture and the sound: the light that runs along
 * the gold lines in the floor, and how the core breathes. No three.js here: unit-tested.
 */
import { EIGHT_NOTES } from '../../../content/network/song';

/** Seconds the core stays on each of its eight notes. All of them take 48 seconds: too slow for anybody to notice. */
export const CORE_STEP = 6;

/** Which of the eight notes the core is on, and whether it is a high one. */
export function coreNote(t: number): { index: number; up: boolean } {
  const index = Math.floor(Math.max(0, t) / CORE_STEP) % EIGHT_NOTES.length;
  return { index, up: EIGHT_NOTES[index]! };
}

/**
 * How bright the core is, 0..1: high notes bright, low notes dim, a slow swell from one to the next. Never a flash:
 * the change takes two seconds.
 */
export function coreGlow(t: number): number {
  const level = (i: number) => (EIGHT_NOTES[(i + EIGHT_NOTES.length) % EIGHT_NOTES.length]! ? 1 : 0.52);
  const { index } = coreNote(t);
  const into = Math.min(1, (Math.max(0, t) % CORE_STEP) / 2);
  const k = into * into * (3 - 2 * into);
  return (level(index - 1) * (1 - k) + level(index) * k) * (0.96 + 0.04 * Math.sin(t * 1.1));
}

export interface Point { x: number; z: number }
/** One straight piece of a gold line: where it is, and how far along the way from the door its ends are (metres). */
export interface InlayPiece { a: Point; b: Point; from: number; to: number }

/**
 * The gold lines from the scene's corner markers (fx_inlay_<path>_<n>). A path that begins where another one ends goes
 * on counting there, so a pulse runs through the crossings without a jump.
 */
export function inlayPieces(markers: ReadonlyMap<string, { x: number; z: number }>): InlayPiece[] {
  const paths = new Map<string, [number, Point][]>();
  for (const [name, p] of markers) {
    const m = /^fx_inlay_([a-z])_(\d+)$/.exec(name);
    if (!m) continue;
    (paths.get(m[1]!) ?? paths.set(m[1]!, []).get(m[1]!)!).push([Number(m[2]), { x: p.x, z: p.z }]);
  }
  const near = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.z - q.z) < 0.3;
  const reached: [Point, number][] = [];
  const out: InlayPiece[] = [];
  for (const [, list] of [...paths].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const pts = list.sort((a, b) => a[0] - b[0]).map(([, p]) => p);
    let at = reached.find(([p]) => near(p, pts[0]!))?.[1] ?? 0;
    for (let i = 0; i < pts.length; i++) {
      if (i) {
        const to = at + Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.z - pts[i - 1]!.z);
        out.push({ a: pts[i - 1]!, b: pts[i]!, from: at, to });
        at = to;
      }
      reached.push([pts[i]!, at]);
    }
  }
  return out;
}
