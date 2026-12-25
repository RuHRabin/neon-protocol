/**
 * Many soft light halos in one draw call. Each is a square that always faces the camera,
 * exactly as a THREE.Sprite would draw it, but a dozen sprites cost a dozen draw calls and this
 * costs one. Each halo keeps its own strength, so lamps can be switched one by one.
 */
import * as THREE from 'three';

export interface HaloSpot {
  at: THREE.Vector3;
  size: [number, number];
  opacity: number;
  /** Its own colour, multiplied with the batch's: one batch can hold lamps of every colour. */
  tint?: THREE.Color;
}

export class HaloBatch {
  readonly mesh: THREE.Mesh;
  private readonly alpha: THREE.BufferAttribute;

  constructor(map: THREE.Texture, color: string, private readonly spots: readonly HaloSpot[]) {
    const n = spots.length;
    const position = new Float32Array(n * 12);
    const offset = new Float32Array(n * 8);
    const uv = new Float32Array(n * 8);
    const colour = new Float32Array(n * 16).fill(1);
    const index: number[] = [];
    const corners = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;
    const box = new THREE.Box3();
    let reach = 0;
    spots.forEach((s, i) => {
      box.expandByPoint(s.at);
      reach = Math.max(reach, Math.hypot(...s.size) / 2);
      corners.forEach(([u, v], k) => {
        position.set([s.at.x, s.at.y, s.at.z], (i * 4 + k) * 3);
        offset.set([(u - 0.5) * s.size[0], (v - 0.5) * s.size[1]], (i * 4 + k) * 2);
        uv.set([u, v], (i * 4 + k) * 2);
        if (s.tint) colour.set([s.tint.r, s.tint.g, s.tint.b], (i * 4 + k) * 4);
      });
      index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(position, 3));
    g.setAttribute('offset', new THREE.BufferAttribute(offset, 2));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    this.alpha = new THREE.BufferAttribute(colour, 4);
    g.setAttribute('color', this.alpha);
    g.setIndex(index);
    // the corners are placed in the shader, so the bounds must allow for them
    g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    g.boundingSphere.radius += reach;
    const mat = new THREE.MeshBasicMaterial({ map, color, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    mat.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 offset;')
        .replace('#include <project_vertex>', 'vec4 mvPosition = modelViewMatrix * vec4( transformed, 1.0 );\nmvPosition.xy += offset;\ngl_Position = projectionMatrix * mvPosition;');
    };
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.name = 'halos';
    spots.forEach((_, i) => this.set(i, 1));
  }

  /** Strength of one halo, 0..1 of its own opacity. */
  set(i: number, level: number): void {
    for (let k = 0; k < 4; k++) this.alpha.setW(i * 4 + k, this.spots[i]!.opacity * level);
    this.alpha.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
