/**
 * Rolling frame-time statistics for the on-screen FPS overlay (and,
 * the benchmark). Pure: feed it timestamps in milliseconds.
 */
export class FrameStats {
  private samples: number[] = [];
  private last: number | null = null;

  constructor(private readonly capacity = 120) {}

  /** Record a frame at time `now` (ms). Returns the frame delta in ms, or 0 on the first frame. */
  tick(now: number): number {
    if (this.last === null) {
      this.last = now;
      return 0;
    }
    const dt = now - this.last;
    this.last = now;
    // Ignore gaps from hidden tabs or breakpoints.
    if (dt > 0 && dt < 1000) {
      this.samples.push(dt);
      if (this.samples.length > this.capacity) this.samples.shift();
    }
    return dt;
  }

  reset(): void {
    this.samples = [];
    this.last = null;
  }

  get count(): number {
    return this.samples.length;
  }

  averageFps(): number {
    if (!this.samples.length) return 0;
    const avg = this.samples.reduce((a, b) => a + b, 0) / this.samples.length;
    return 1000 / avg;
  }

  /** FPS of the slowest 1% of frames (at least one frame). */
  onePercentLowFps(): number {
    if (!this.samples.length) return 0;
    const sorted = [...this.samples].sort((a, b) => b - a);
    const n = Math.max(1, Math.floor(sorted.length * 0.01));
    const worst = sorted.slice(0, n);
    return 1000 / (worst.reduce((a, b) => a + b, 0) / n);
  }
}
