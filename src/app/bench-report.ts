/**
 * Plain-text benchmark report: what the player pastes back to us after a run.
 */
import type { QualityPreset } from '../engine/quality';
import { shortRenderer, type GpuInfo } from '../engine/gpu';
import { BUILD_LABEL } from './version';

export interface BenchmarkReportInput {
  preset: QualityPreset;
  gpu: GpuInfo | null;
  avgFps: number;
  onePercentLowFps: number;
  worstFrameMs: number;
  frames: number;
  seconds: number;
  drawCalls: number;
  triangles: number;
  textures: number;
  heapMb: number | null;
  pixelRatio: number;
  canvas: string;
  bloom: boolean;
  userAgent: string;
  /** What was measured; defaults to the whole-Hideout route. */
  scene?: string;
}

/** Plain-text benchmark report (pure, unit-tested). */
export function formatBenchmarkReport(r: BenchmarkReportInput): string {
  return [
    `NEON PROTOCOL benchmark — ${BUILD_LABEL} — ${r.scene ?? 'Underground Hideout, full route'}`,
    `Result:        ${r.avgFps.toFixed(1)} fps average · ${r.onePercentLowFps.toFixed(1)} fps 1% low · worst frame ${r.worstFrameMs.toFixed(0)} ms`,
    `Run:           ${r.seconds} s fly-through, ${r.frames} frames`,
    `Preset:        ${r.preset.label} (render scale ${r.preset.renderScale}, bloom ${r.bloom ? 'on' : 'off'})`,
    `Canvas:        ${r.canvas} at pixel ratio ${r.pixelRatio.toFixed(2)}`,
    `Scene:         ${r.drawCalls} draw calls · ${r.triangles} triangles · ${r.textures} textures`,
    `Memory:        ${r.heapMb === null ? 'not reported by this browser' : `${r.heapMb.toFixed(0)} MB JS heap`}`,
    `GPU:           ${r.gpu ? `${shortRenderer(r.gpu.renderer)}${r.gpu.software ? '  (SOFTWARE RENDERING — not representative)' : ''}` : 'unknown'}`,
    `Browser:       ${r.userAgent}`,
  ].join('\n');
}
