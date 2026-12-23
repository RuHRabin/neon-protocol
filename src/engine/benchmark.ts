/**
 * Benchmark: a fixed camera fly-through measured with FrameStats.
 * The path is deterministic, so results from different PCs and builds are comparable.
 * Pure maths here; the app supplies the camera, the clock and the renderer stats.
 */
import * as THREE from 'three';
import { FrameStats } from './frame-stats';

export interface BenchmarkPath {
  positions: THREE.Vector3[];
  targets: THREE.Vector3[];
}

export interface BenchmarkResult {
  seconds: number;
  frames: number;
  avgFps: number;
  onePercentLowFps: number;
  worstFrameMs: number;
}

export class Benchmark {
  private readonly pos: THREE.CatmullRomCurve3;
  private readonly tgt: THREE.CatmullRomCurve3;
  private readonly stats = new FrameStats(100_000);
  private start = -1;
  private worst = 0;
  private lastNow = -1;
  done = false;

  constructor(path: BenchmarkPath, readonly durationS = 30) {
    if (path.positions.length < 2 || path.positions.length !== path.targets.length) {
      throw new Error('Benchmark path needs ≥2 points and one target per point');
    }
    this.pos = new THREE.CatmullRomCurve3(path.positions, false, 'centripetal');
    this.tgt = new THREE.CatmullRomCurve3(path.targets, false, 'centripetal');
  }

  /** Progress 0..1 at time `now` (ms). */
  progress(now: number): number {
    if (this.start < 0) return 0;
    return Math.min(1, (now - this.start) / (this.durationS * 1000));
  }

  /** Call once per frame before rendering; places the camera. Returns false when finished. */
  step(now: number, camera: THREE.PerspectiveCamera): boolean {
    if (this.done) return false;
    if (this.start < 0) this.start = now;
    if (this.lastNow >= 0) this.worst = Math.max(this.worst, now - this.lastNow);
    this.lastNow = now;
    this.stats.tick(now);
    const p = this.progress(now);
    // ease in and out so the start and end frames don't jerk
    const e = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
    camera.position.copy(this.pos.getPointAt(e));
    camera.lookAt(this.tgt.getPointAt(e));
    if (p >= 1) this.done = true;
    return !this.done;
  }

  result(): BenchmarkResult {
    return {
      seconds: this.durationS,
      frames: this.stats.count + 1,
      avgFps: this.stats.averageFps(),
      onePercentLowFps: this.stats.onePercentLowFps(),
      worstFrameMs: this.worst,
    };
  }
}
