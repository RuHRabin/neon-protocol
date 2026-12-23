/**
 * WebGL renderer setup driven by the active quality preset.
 */
import * as THREE from 'three';
import { effectivePixelRatio, type QualityPreset } from './quality';

export interface RendererHandle {
  renderer: THREE.WebGLRenderer;
  /** Apply a new preset's resolution settings. Antialiasing only changes on reload. */
  applyPreset(preset: QualityPreset): void;
  resize(): void;
  dispose(): void;
}

export function createRenderer(canvas: HTMLCanvasElement, preset: QualityPreset): RendererHandle {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: preset.antialias,
    alpha: false,
    stencil: false,
    powerPreference: 'high-performance',
    failIfMajorPerformanceCaveat: false,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = false; // lighting is baked; dynamic shadows arrive with High in M3

  let current = preset;
  const resize = () => {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    renderer.setPixelRatio(effectivePixelRatio(current, window.devicePixelRatio));
    renderer.setSize(w, h, false);
  };
  resize();

  return {
    renderer,
    applyPreset(p) {
      current = p;
      resize();
    },
    resize,
    dispose() {
      renderer.dispose();
    },
  };
}
