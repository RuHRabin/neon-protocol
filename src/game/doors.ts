/**
 * Sliding doors (pure state, no three.js). "press" doors open or close on E;
 * "hold" doors are heavy manual doors that open after E is held for HOLD_SECONDS
 * and then stay open.
 */

export type DoorMode = 'press' | 'hold';

export const HOLD_SECONDS = 1.0;
/** Seconds for a full slide. */
export const SLIDE_SECONDS = { press: 0.7, hold: 1.6 } as const;

export class Door {
  /** 0 shut … 1 fully open. */
  open = 0;
  /** Where it is heading. */
  target: 0 | 1 = 0;
  /** Progress of a hold-to-open, 0..1. */
  hold = 0;

  constructor(readonly id: string, readonly mode: DoorMode) {}

  /** True once the leaf is clear of the doorway enough to walk through. */
  get passable(): boolean {
    return this.open > 0.85;
  }

  get moving(): boolean {
    return this.open !== this.target;
  }

  /** E pressed on a press-door. Returns true if something changed. Closing needs a clear doorway. */
  press(doorwayClear: boolean): boolean {
    if (this.mode !== 'press') return false;
    if (this.target === 1) {
      if (!doorwayClear) return false;
      this.target = 0;
    } else {
      this.target = 1;
    }
    return true;
  }

  /** E held (or released) on a hold-door this frame. Returns true the moment it gives way. */
  holdStep(dt: number, holding: boolean): boolean {
    if (this.mode !== 'hold' || this.target === 1) return false;
    this.hold = holding ? Math.min(1, this.hold + dt / HOLD_SECONDS) : Math.max(0, this.hold - dt * 2);
    if (this.hold >= 1) {
      this.target = 1;
      this.hold = 0;
      return true;
    }
    return false;
  }

  update(dt: number): void {
    const step = dt / SLIDE_SECONDS[this.mode];
    if (this.open < this.target) this.open = Math.min(this.target, this.open + step);
    else if (this.open > this.target) this.open = Math.max(this.target, this.open - step);
  }

  /** Eased slide (0..1) for drawing the leaf. */
  get eased(): number {
    const t = this.open;
    return t * t * (3 - 2 * t);
  }
}
