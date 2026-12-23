/**
 * Plain-text system report the player can copy and paste back to us.
 * Pure function so its format is unit-tested.
 */
import type { PointerLockResult } from '../engine/pointer-lock';
import type { QualityPresetId } from '../engine/quality';

export interface SystemReport {
  build: string;
  userAgent: string;
  renderer: string;
  vendor: string;
  webgl2: boolean;
  software: boolean;
  integrated: boolean;
  maxTextureSize: number;
  screen: string;
  devicePixelRatio: number;
  deviceMemoryGb: number | null;
  cpuCores: number | null;
  preset: QualityPresetId;
  presetSource: 'auto' | 'saved' | 'url';
  /** What was on screen while the frame rate was taken (the title's live view, or the terminal page). */
  view: string;
  avgFps: number;
  lowFps: number;
  storage: boolean;
  pointerLock: PointerLockResult | 'not tested';
  embedded: boolean;
}

export function formatReport(r: SystemReport): string {
  const yn = (b: boolean) => (b ? 'yes' : 'no');
  return [
    `NEON PROTOCOL system report — ${r.build}`,
    `GPU:           ${r.renderer} (${r.vendor})`,
    `WebGL 2:       ${yn(r.webgl2)}   software rendering: ${yn(r.software)}   integrated: ${yn(r.integrated)}`,
    `Max texture:   ${r.maxTextureSize}px`,
    `Screen:        ${r.screen} @ ${r.devicePixelRatio}x`,
    `Memory (hint): ${r.deviceMemoryGb === null ? 'not reported' : `${r.deviceMemoryGb} GB`}   CPU threads: ${r.cpuCores ?? 'not reported'}`,
    `Preset:        ${r.preset} (${r.presetSource})`,
    `Title view:    ${r.avgFps.toFixed(1)} fps avg, ${r.lowFps.toFixed(1)} fps 1% low  (${r.view}, last few seconds — not the full benchmark)`,
    `Save storage:  ${r.storage ? 'available' : 'BLOCKED — progress would not persist'}`,
    `Mouse capture: ${r.pointerLock}`,
    `Embedded view: ${yn(r.embedded)}`,
    `Browser:       ${r.userAgent}`,
  ].join('\n');
}
