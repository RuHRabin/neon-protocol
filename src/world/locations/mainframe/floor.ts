/**
 * The Mainframe's black polished floor, without real-time reflections. The lamps of a room, and plain boxes in the
 * colour of its walls and columns, are drawn a second time upside down below the floor (one draw call a room); the floor
 * lets a little of that through, more of it the flatter one looks at it, as polished stone does. Gold lines in the floor carry
 * a light that runs towards the core: one draw call for all of them, moved in the shader.
 */
import * as THREE from 'three';
import type { InlayPiece } from './lights';

/** How much of its own colour the stone keeps: looked at from above, and along the floor. */
const STEEP = 0.9;
const FLAT = 0.3;

/** Makes a baked floor see-through by angle. It is drawn after everything solid, and still hides what is below it from everything else. */
export function polish(mat: THREE.MeshLambertMaterial): void {
  mat.transparent = true;
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFloorAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFloorAt = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFloorAt;')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          float up = clamp( normalize( cameraPosition - vFloorAt ).y, 0.0, 1.0 );
          float graze = 1.0 - up;
          diffuseColor.a = mix( ${STEEP}, ${FLAT}, graze * graze * graze * graze );
        }`,
      );
  };
  mat.customProgramCacheKey = () => 'polished-floor';
}

/** Turns a geometry upside down below the floor. */
export function mirrored(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) p.setY(i, -p.getY(i));
  return g;
}

/** Metres between two lights on a line, and how fast they run. */
export const PULSE = { spacing: 11, speed: 2.4 };

export class InlayLight {
  readonly mesh: THREE.Mesh;
  private readonly time = { value: 0 };
  private readonly power_ = { value: 1 };

  /** `still`: no movement (reduced motion), an even faint glow instead. */
  constructor(pieces: readonly InlayPiece[], private readonly still: boolean) {
    const W = 0.085;
    const pos: number[] = [];
    const way: number[] = [];
    const across: number[] = [];
    const index: number[] = [];
    pieces.forEach((s, i) => {
      const len = s.to - s.from;
      const [dx, dz] = [(s.b.x - s.a.x) / len, (s.b.z - s.a.z) / len];
      for (const [p, d] of [[s.a, s.from], [s.b, s.to]] as const) for (const k of [-1, 1]) {
        pos.push(p.x - dz * W * k, 0.008, p.z + dx * W * k);
        way.push(d);
        across.push(k);
      }
      index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('way', new THREE.Float32BufferAttribute(way, 1));
    g.setAttribute('across', new THREE.Float32BufferAttribute(across, 1));
    g.setIndex(index);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uTime: this.time, uPower: this.power_, uColor: { value: new THREE.Color('#ffc468').multiplyScalar(1.5) }, uStill: { value: still ? 1 : 0 } },
      vertexShader: 'attribute float way; attribute float across; varying float vWay; varying float vAcross; void main() { vWay = way; vAcross = across; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
      fragmentShader: `
        uniform float uTime; uniform vec3 uColor; uniform float uStill; uniform float uPower; varying float vWay; varying float vAcross;
        void main() {
          float behind = fract( ( uTime * ${PULSE.speed.toFixed(2)} - vWay ) / ${PULSE.spacing.toFixed(2)} ) * ${PULSE.spacing.toFixed(2)};
          float run = exp( -behind * 0.95 ) * smoothstep( 0.0, 0.12, behind );
          float a = mix( 0.05 + run, 0.22, uStill ) * ( 1.0 - vAcross * vAcross );
          gl_FragColor = vec4( uColor * a * uPower, 1.0 );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.name = 'inlay_light';
    this.mesh.renderOrder = -5; // after the floor, before glass and halos
  }

  /** 0..1: nothing runs while the building is quiet. */
  set power(v: number) {
    this.power_.value = v;
  }

  update(t: number): void {
    if (!this.still) this.time.value = t;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
