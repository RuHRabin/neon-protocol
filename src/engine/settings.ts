/**
 * Player settings: one validated object, saved through storage.ts.
 * parseSettings() never throws and clamps every value, so a damaged or hand-edited
 * save can't break the game.
 */
import { readSetting, writeSetting } from './storage';

export type MotionSetting = 'system' | 'reduced' | 'full';

export interface Settings {
  /** Mouse look speed multiplier. */
  sensitivity: number;
  invertY: boolean;
  /** Vertical field of view in degrees. */
  fov: number;
  headBob: boolean;
  /** 'system' follows the operating system's reduce-motion setting. */
  motion: MotionSetting;
  /** Size of all interface text except the terminal's, 1 = normal. */
  uiScale: number;
  /** Brighter text on solid panels. */
  contrast: boolean;
  /** What the arrow keys do: walk like WASD, or look around. */
  arrows: 'walk' | 'look';
  /** Heavy doors open while E is held (true), or after one press. */
  holdDoors: boolean;
  /** 0..1 volumes. */
  master: number;
  music: number;
  /** Room tone, hums and drips. */
  ambience: number;
  sfx: number;
  /** Terminal font size in px. */
  termFont: number;
}

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  sensitivity: 1,
  invertY: false,
  fov: 72,
  headBob: true,
  motion: 'system',
  uiScale: 1,
  contrast: false,
  arrows: 'walk',
  holdDoors: true,
  master: 0.8,
  music: 0.6,
  ambience: 0.8,
  sfx: 0.8,
  termFont: 15,
};

export const LIMITS = {
  sensitivity: [0.2, 3],
  fov: [60, 95],
  termFont: [12, 28],
} as const;

export const UI_SCALES = [1, 1.15, 1.3, 1.5] as const;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const num = (v: unknown, d: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : d);
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);

export function parseSettings(raw: unknown): Settings {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const d = DEFAULT_SETTINGS;
  return {
    sensitivity: num(o.sensitivity, d.sensitivity, ...LIMITS.sensitivity),
    invertY: bool(o.invertY, d.invertY),
    fov: Math.round(num(o.fov, d.fov, ...LIMITS.fov)),
    headBob: bool(o.headBob, d.headBob),
    motion: o.motion === 'reduced' || o.motion === 'full' || o.motion === 'system' ? o.motion : d.motion,
    uiScale: UI_SCALES.find((v) => v === o.uiScale) ?? d.uiScale,
    contrast: bool(o.contrast, d.contrast),
    arrows: o.arrows === 'look' ? 'look' : 'walk',
    holdDoors: bool(o.holdDoors, d.holdDoors),
    master: num(o.master, d.master, 0, 1),
    music: num(o.music, d.music, 0, 1),
    ambience: num(o.ambience, d.ambience, 0, 1),
    sfx: num(o.sfx, d.sfx, 0, 1),
    termFont: Math.round(num(o.termFont, d.termFont, ...LIMITS.termFont)),
  };
}

/** Whether motion effects (head-bob, sway, drifting dust) should be reduced. */
export function wantsReducedMotion(s: Settings, systemPrefersReduced: boolean): boolean {
  return s.motion === 'reduced' || (s.motion === 'system' && systemPrefersReduced);
}

export function loadSettings(): Settings {
  let raw: unknown;
  try {
    raw = JSON.parse(readSetting('settings') ?? 'null');
  } catch {
    raw = null;
  }
  const s = parseSettings(raw);
  // Early versions stored the terminal font on its own: carry it over once.
  const oldFont = Number(readSetting('termFont'));
  if (raw === null && oldFont) s.termFont = Math.round(clamp(oldFont, ...LIMITS.termFont));
  return s;
}

export function saveSettings(s: Settings): void {
  writeSetting('settings', JSON.stringify(parseSettings(s)));
}
