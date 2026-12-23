/**
 * Graphics presets. Presets change rendering cost only — never gameplay, story, UI or audio.
 * Values follow the table in the technical plan (section 8).
 */
export type QualityPresetId = 'low' | 'medium' | 'high';

export interface QualityPreset {
  id: QualityPresetId;
  label: string;
  /** Multiplier applied after the pixel-ratio cap. */
  renderScale: number;
  maxPixelRatio: number;
  antialias: boolean;
  maxDynamicLights: number;
  shadows: 'baked' | 'blob' | 'map';
  bloom: boolean;
  maxParticles: number;
  maxTextureSize: number;
  maxVoices: number;
  /** Screens with live content; the rest show a still frame (ART_BIBLE section 11). */
  maxAnimatedScreens: number;
  /** Additive sprites: halos and glows. */
  maxSprites: number;
}

export const PRESETS: Readonly<Record<QualityPresetId, QualityPreset>> = {
  low: {
    id: 'low', label: 'Low', renderScale: 0.75, maxPixelRatio: 1, antialias: false,
    maxDynamicLights: 2, shadows: 'baked', bloom: false, maxParticles: 200, maxTextureSize: 512, maxVoices: 16, maxAnimatedScreens: 4, maxSprites: 40,
  },
  medium: {
    id: 'medium', label: 'Medium', renderScale: 1, maxPixelRatio: 1, antialias: true,
    maxDynamicLights: 4, shadows: 'blob', bloom: false, maxParticles: 600, maxTextureSize: 1024, maxVoices: 24, maxAnimatedScreens: 8, maxSprites: 80,
  },
  high: {
    id: 'high', label: 'High', renderScale: 1, maxPixelRatio: 1.5, antialias: true,
    maxDynamicLights: 8, shadows: 'map', bloom: true, maxParticles: 1500, maxTextureSize: 1024, maxVoices: 32, maxAnimatedScreens: 12, maxSprites: 120,
  },
};

export interface HardwareHints {
  software: boolean;
  integrated: boolean;
  /** navigator.deviceMemory in GB (Chrome only, rounded down, max 8). */
  deviceMemoryGb?: number;
  cpuCores?: number;
}

/** Conservative first guess. The player can always change it. */
export function recommendPreset(hw: HardwareHints): QualityPresetId {
  if (hw.software) return 'low';
  if (hw.deviceMemoryGb !== undefined && hw.deviceMemoryGb <= 4) return 'low';
  if (hw.integrated) return 'low';
  if (hw.cpuCores !== undefined && hw.cpuCores <= 4) return 'medium';
  if (hw.deviceMemoryGb !== undefined && hw.deviceMemoryGb >= 8) return 'high';
  return 'medium';
}

export function isPresetId(v: unknown): v is QualityPresetId {
  return v === 'low' || v === 'medium' || v === 'high';
}

/** Effective device pixel ratio for a preset. */
export function effectivePixelRatio(preset: QualityPreset, devicePixelRatio: number): number {
  return Math.min(devicePixelRatio || 1, preset.maxPixelRatio) * preset.renderScale;
}
