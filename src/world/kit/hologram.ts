/**
 * Hologram look from ART_BIBLE section 9: additive, fresnel edge glow, upward scan bands,
 * occasional flicker, 15–35 % opacity. One small shader shared by every hologram.
 */
import * as THREE from 'three';

const vertex = /* glsl */ `
  varying vec3 vNormalW;
  varying vec3 vViewDir;
  varying float vHeight;
  void main() {
    #ifdef USE_INSTANCING
      mat4 m = modelMatrix * instanceMatrix;
    #else
      mat4 m = modelMatrix;
    #endif
    vec4 world = m * vec4(position, 1.0);
    vNormalW = normalize(mat3(m) * normal);
    vViewDir = normalize(cameraPosition - world.xyz);
    vHeight = world.y;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uOpacity;
  uniform float uFlicker;
  varying vec3 vNormalW;
  varying vec3 vViewDir;
  varying float vHeight;
  void main() {
    float fres = pow(1.0 - abs(dot(normalize(vNormalW), vViewDir)), 2.0);
    float bands = 0.55 + 0.45 * step(0.5, fract(vHeight * 14.0 - uTime * 0.5));
    float a = (0.18 + fres * 0.9) * bands * uOpacity * uFlicker;
    gl_FragColor = vec4(uColor * (0.6 + fres * 1.6), a);
  }
`;

export function hologramMaterial(color: THREE.ColorRepresentation, opacity = 0.3): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uTime: { value: 0 },
      uOpacity: { value: opacity },
      uFlicker: { value: 1 },
    },
    vertexShader: vertex,
    fragmentShader: fragment,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/** Per-frame update: time, plus a 100 ms drop-out roughly every 50 s (2 % per second). */
export function tickHologram(mat: THREE.ShaderMaterial, t: number, reducedMotion: boolean): void {
  mat.uniforms.uTime!.value = reducedMotion ? 0 : t;
  const flick = !reducedMotion && Math.sin(t * 0.37) > 0.995 && Math.sin(t * 61) > 0;
  mat.uniforms.uFlicker!.value = flick ? 0.25 : 1;
}

/**
 * Holo-table in standby: a faint wireframe of Sector 9's blocks around a slow scan ring.
 * The full city map lights up in mission 4 (ART_BIBLE section 13), so here it stays dim.
 */
export function standbyCityHologram(radius: number, mat: THREE.ShaderMaterial): THREE.Group {
  const group = new THREE.Group();
  const blockGeo = new THREE.BoxGeometry(1, 1, 1);
  const count = 46;
  const blocks = new THREE.InstancedMesh(blockGeo, mat, count);
  const m = new THREE.Matrix4();
  let seed = 7;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let n = 0;
  for (let i = 0; i < count; i++) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * radius * 0.78;
    const w = 0.06 + r() * 0.1;
    const hgt = 0.05 + r() ** 2 * 0.5;
    m.compose(new THREE.Vector3(Math.cos(a) * d, hgt / 2, Math.sin(a) * d), new THREE.Quaternion(), new THREE.Vector3(w, hgt, w));
    blocks.setMatrixAt(n++, m);
  }
  blocks.instanceMatrix.needsUpdate = true;
  group.add(blocks);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.82, 0.006, 4, 64), mat);
  ring.rotation.x = Math.PI / 2;
  ring.name = 'scanRing';
  group.add(ring);
  return group;
}
