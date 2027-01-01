/**
 * Runtime materials, looked up by the material names the Blender scenes export.
 *
 * Static (lightmapped) surfaces: Lambert + albedo + baked lightmap. No real-time lights
 * touch them, so they cost almost nothing on any preset (ART_BIBLE section 4).
 * Albedo is INTERIM (code-drawn) until the CC0 photo-scans can be downloaded; swapping
 * them in only changes surfaceTexture() calls here.
 */
import * as THREE from 'three';
import type { QualityPreset } from '../../engine/quality';
import { isSurfaceKind, surfaceTexture, type SurfaceKind } from './surface-textures';
import { PALETTE } from './palette';

/** Stored lightmap = light × LIGHTMAP_SCALE (keep in sync with tools/blender/hideout.py). */
export const LIGHTMAP_SCALE = 0.5;

/** three.js applies lightmap × albedo / π, Blender baked light × albedo: undo both. */
export const LIGHTMAP_INTENSITY = Math.PI / LIGHTMAP_SCALE;

/** Per-surface tint, applied on top of the albedo texture (ART_BIBLE palette). */
const TINT: Partial<Record<SurfaceKind, string>> = {
  concrete_wall: '#c4c8d0',
  concrete_floor: '#b8bcc4',
  concrete_ceiling: '#9aa0aa',
  steel: '#d0d8e4',
  steel_dark: '#c8ccd4',
};

export function staticMaterial(name: string, lightMap: THREE.Texture, preset: QualityPreset): THREE.Material {
  const kind: SurfaceKind = isSurfaceKind(name) ? name : 'concrete_wall';
  const size = preset.maxTextureSize; // 512 on Low, 1024 on Medium and High (plan section 8)
  return new THREE.MeshLambertMaterial({
    name,
    map: surfaceTexture(kind, size),
    color: TINT[kind] ?? '#ffffff',
    lightMap,
    lightMapIntensity: LIGHTMAP_INTENSITY,
  });
}

/** Unlit glowing materials. Values follow the emissive scale in ART_BIBLE section 3. */
export function emissiveMaterial(name: string): THREE.MeshBasicMaterial {
  const c = new THREE.Color();
  if (name.includes('ivory')) c.set('#fff0d2').multiplyScalar(1.4); // the Mainframe's lamps
  else if (name.includes('gold')) c.set('#ffc062').multiplyScalar(1.5);
  else if (name.includes('bulb')) c.set('#ffd9a0').multiplyScalar(3.2);
  else if (name.includes('amber')) c.set(PALETTE.amber).multiplyScalar(3);
  else if (name.includes('magenta')) c.set(PALETTE.magenta).multiplyScalar(1.4);
  else if (name.includes('thread')) c.set(PALETTE.amber).multiplyScalar(1.1);
  else if (name.includes('red')) c.set('#ff3a2a').multiplyScalar(2.2); // emergency beacons (generator bay)
  else if (name.includes('strip')) c.set('#dbe9ff').multiplyScalar(2.4); // the Data Center's cold battens
  else if (name.includes('blue')) c.set('#6ea2ff').multiplyScalar(2.4); // racks and tape drives still on
  // the Network District's signs and lamps: every colour but NEXUS's
  else if (name === 'sign_warm') c.set('#ffb866').multiplyScalar(0.85); // a lit window: a room behind a curtain
  else if (name.includes('warm')) c.set('#ffc070').multiplyScalar(2.4);
  else if (name.includes('orange')) c.set('#ff7a2a').multiplyScalar(2.2);
  else if (name.includes('green')) c.set('#46ffa0').multiplyScalar(1.7);
  else if (name.includes('cold')) c.set('#dfe9ff').multiplyScalar(2.4);
  else if (name.includes('string')) c.set('#ffcf8a').multiplyScalar(2.4); // bunk-room string lights
  else c.set(PALETTE.cyan).multiplyScalar(1.8);
  return new THREE.MeshBasicMaterial({ name, color: c });
}
