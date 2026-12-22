/**
 * The Data Center's changing lights as pure functions of time, shared by the picture and the
 * sound: the failing strip buzzes exactly when it lights. No three.js here, so it is unit-tested.
 */

/**
 * The failing ceiling strip over the crossing: mostly on, sometimes sagging, now and then out for
 * a moment. 0 … 1. Dips are at least a few tenths of a second apart (a failing tube, not a strobe).
 */
export function stripFlicker(t: number): number {
  const slow = Math.sin(t * 0.53) + Math.sin(t * 0.91 + 1.3); // −2 … 2: a bad spell every ten seconds or so
  if (slow < 1.05) return 0.94 + 0.06 * Math.sin(t * 9);
  const beat = Math.sin(t * 5.1) * Math.sin(t * 3.3 + 0.6);
  return beat > 0.12 ? 0.12 : 0.8;
}

/** WARDEN's relay core: a slow double pulse, like something breathing in and holding it. 0.45 … 1. */
export function wardenPulse(t: number): number {
  const p = (t % 5) / 5;
  const bump = (c: number, w: number) => Math.exp(-(((p - c) / w) ** 2));
  return 0.45 + 0.55 * Math.min(1, bump(0.3, 0.12) + 0.7 * bump(0.55, 0.09));
}

export interface Led {
  /** Height on the rack front, and offset along it, in metres. */
  y: number;
  side: number;
  /** `line`: the running rack's status line (datacenter.ts). */
  colour: 'blue' | 'white' | 'amber' | 'line';
  phase: number;
}

/** The indicator lights of rack number `i` (always the same ones). */
export function ledColumn(i: number, state: 'live' | 'battery' | 'dead'): Led[] {
  let s = (i + 1) * 7919;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  if (state === 'dead') return [];
  if (state === 'battery') return [{ y: 1.92, side: 0.2, colour: 'amber', phase: r() }];
  const out: Led[] = [];
  for (let u = 0; u < 13; u++) {
    const y = 0.32 + u * 0.125 + (r() - 0.5) * 0.02;
    out.push({ y, side: 0.215, colour: r() < 0.7 ? 'blue' : 'white', phase: r() });
    if (r() < 0.45) out.push({ y, side: 0.178, colour: 'blue', phase: r() });
  }
  return out;
}
