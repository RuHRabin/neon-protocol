/**
 * Frame output. Low and Medium render straight to the screen (glow comes from sprites).
 * High adds half-resolution bloom. The pipeline is chosen once
 * per scene; changing preset rebuilds it.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { QualityPreset } from './quality';

export interface FrameOutput {
  render(): void;
  resize(width: number, height: number): void;
  dispose(): void;
  readonly bloom: boolean;
}

export function createFrameOutput(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  preset: QualityPreset,
  /** How much the brightest pixels spill over, and from what brightness on. White rooms want less and later. */
  glow: { strength: number; from: number } = { strength: 0.55, from: 0.82 },
): FrameOutput {
  if (!preset.bloom) {
    return {
      bloom: false,
      render: () => renderer.render(scene, camera),
      resize: () => undefined,
      dispose: () => undefined,
    };
  }
  const size = renderer.getSize(new THREE.Vector2());
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  // Half resolution keeps the cost down; only the brightest pixels (bulbs, screens, neon) bloom.
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), glow.strength, 0.5, glow.from);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  return {
    bloom: true,
    render: () => composer.render(),
    resize: (w, h) => {
      composer.setSize(w, h);
      bloom.resolution.set(w / 2, h / 2);
    },
    dispose: () => {
      bloom.dispose();
      composer.dispose();
    },
  };
}
