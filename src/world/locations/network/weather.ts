/**
 * Rain, splashes, and the signs' reflections in the wet street. Each is one draw call, and moves in the
 * graphics card's vertex stage, so it costs the processor nothing.
 *
 * The rain is a box of falling lines that travels with the player and wraps round, so a few hundred drops look
 * like a whole sky. Reflections are faked (ART_BIBLE): for each lamp, a soft streak on the floor at the point where a
 * mirror would show it, stretched towards the eye.
 */
import * as THREE from 'three';
import { OUTDOORS, ROOFS, type Rect } from './lights';

const rects = (list: readonly Rect[]) => list.map((r) => new THREE.Vector4(...r));
const N_OUT = OUTDOORS.length;
const N_ROOF = ROOFS.length;

const COMMON = `
uniform float uTime;
uniform vec3 uEye;
uniform vec4 uOut[${N_OUT}];
uniform vec4 uRoof[${N_ROOF}];
uniform float uRoofY[${N_ROOF}];
bool within(vec2 p, vec4 r) { return p.x > r.x && p.x < r.y && p.y > r.z && p.y < r.w; }
bool wet(vec3 p) {
  bool out_ = false;
  for (int i = 0; i < ${N_OUT}; i++) if (within(p.xz, uOut[i])) out_ = true;
  for (int i = 0; i < ${N_ROOF}; i++) if (p.y < uRoofY[i] && within(p.xz, uRoof[i])) out_ = false;
  return out_;
}`;

const BOX = 15; // metres of rain round the player
const TOP = 8;

export class Weather {
  readonly group = new THREE.Group();
  private readonly uniforms = {
    uTime: { value: 0 }, uEye: { value: new THREE.Vector3() }, uOut: { value: rects(OUTDOORS) },
    uRoof: { value: rects(ROOFS.map(([r]) => r)) }, uRoofY: { value: ROOFS.map(([, y]) => y) },
  };
  private readonly parts: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];

  constructor(drops: number, splash: THREE.Texture) {
    let seed = 991;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    // ---- falling lines: two vertices each, the second one `aEnd` = 1
    const pos = new Float32Array(drops * 6);
    const end = new Float32Array(drops * 2);
    for (let i = 0; i < drops; i++) {
      const p = [rand() * BOX, rand() * TOP, rand() * BOX];
      pos.set([...p, ...p], i * 6);
      end[i * 2 + 1] = 1;
    }
    const lines = new THREE.BufferGeometry();
    lines.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    lines.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    const rain = new THREE.LineBasicMaterial({ color: '#a9bedb', transparent: true, opacity: 0.26, depthWrite: false, fog: false });
    this.patch(rain, 'attribute float aEnd;', `
      vec3 p = position;
      float speed = 8.5 + 3.0 * fract(p.x * 7.3);
      p.xz = mod(p.xz - uEye.xz, ${BOX}.0) - ${BOX / 2} + uEye.xz;
      p.y = mod(p.y - uTime * speed, ${TOP}.0);
      if (!wet(p)) p = vec3(0.0, -50.0, 0.0);
      else { p.y += aEnd * 0.42; p.x += aEnd * 0.035; }
      vec3 transformed = p;`);
    this.group.add(new THREE.LineSegments(lines, rain));
    // ---- splashes: rings of light on the floor that open and fade
    const n = Math.round(drops / 3);
    const at = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) at.set([rand() * BOX, rand(), rand() * BOX], i * 3);
    const dots = new THREE.BufferGeometry();
    dots.setAttribute('position', new THREE.BufferAttribute(at, 3));
    const drop = new THREE.PointsMaterial({ map: splash, size: 0.07, color: '#b9cbe6', transparent: true, opacity: 0.42, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    this.patch(drop, 'float vLife;', `
      float phase = uTime * 2.2 + position.y * 17.0;
      vLife = fract(phase);
      // a new place for every splash
      vec2 q = position.xz + ${BOX}.0 * fract(vec2(floor(phase) * 0.7548, floor(phase) * 0.5698));
      vec3 transformed = vec3(0.0, 0.02, 0.0);
      transformed.xz = mod(q - uEye.xz, ${BOX}.0) - ${BOX / 2} + uEye.xz;
      if (!wet(transformed)) transformed.y = -50.0;`, 'gl_PointSize *= 0.4 + 1.2 * vLife * step(vLife, 0.35) * 2.8;\n      if (vLife > 0.35) gl_PointSize = 0.0;');
    this.group.add(new THREE.Points(dots, drop));
    for (const o of this.group.children) o.frustumCulled = false; // it is always round the player
    this.parts.push(lines, dots);
    this.mats.push(rain, drop);
  }

  private patch(m: THREE.Material, head: string, body: string, tail = ''): void {
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.uniforms);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${COMMON}\n${head}`).replace('#include <begin_vertex>', body).replace('#include <fog_vertex>', `#include <fog_vertex>\n${tail}`);
    };
    m.customProgramCacheKey = () => `weather-${m.type}`;
  }

  update(t: number, eye: { x: number; z: number }): void {
    this.uniforms.uTime.value = t % 3600;
    this.uniforms.uEye.value.set(eye.x, 0, eye.z);
  }

  dispose(): void {
    for (const p of this.parts) p.dispose();
    for (const m of this.mats) m.dispose();
  }
}

export interface WetLamp {
  at: THREE.Vector3;
  color: THREE.Color;
  /** Brightness on the floor, 0..1. */
  strength: number;
}

/** One streak on the wet floor for every lamp and sign, all in one draw call. */
export class WetStreaks {
  readonly mesh: THREE.Mesh;
  private readonly level: THREE.BufferAttribute;
  private readonly time = { value: 0 };

  constructor(map: THREE.Texture, private readonly lamps: readonly WetLamp[]) {
    const n = lamps.length;
    const lamp = new Float32Array(n * 12);
    const colour = new Float32Array(n * 12);
    const uv = new Float32Array(n * 8);
    const index: number[] = [];
    lamps.forEach((l, i) => {
      [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([u, v], k) => {
        lamp.set([l.at.x, l.at.y, l.at.z], (i * 4 + k) * 3);
        colour.set([l.color.r, l.color.g, l.color.b], (i * 4 + k) * 3);
        uv.set([u!, v!], (i * 4 + k) * 2);
      });
      index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(lamp, 3)); // where the lamp is; the shader finds the floor
    g.setAttribute('color', new THREE.BufferAttribute(colour, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    this.level = new THREE.BufferAttribute(new Float32Array(n * 4).fill(1), 1);
    g.setAttribute('aLevel', this.level);
    g.setIndex(index);
    const mat = new THREE.MeshBasicMaterial({ map, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide });
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uTime: this.time, uOut: { value: rects(OUTDOORS) } });
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aLevel;\nvarying vec2 vFloor;\nvarying float vLevel;\nvarying float vAlong;')
        .replace('#include <begin_vertex>', `
          vec3 e = cameraPosition;
          float k = e.y / (e.y + position.y);
          vec2 toLamp = position.xz - e.xz;
          float dist = max(0.6, length(toLamp));
          vec2 dir = toLamp / dist;
          float along = clamp(0.5 + 0.34 * position.y + 0.1 * dist, 0.6, 4.2);
          float across = 0.2 + 0.026 * dist;
          vec2 q = e.xz + toLamp * k + dir * (uv.y * 2.0 - 1.0) * along + vec2(-dir.y, dir.x) * (uv.x * 2.0 - 1.0) * across;
          vec3 transformed = vec3(q.x, 0.014, q.y);
          vFloor = q;
          vAlong = (uv.y * 2.0 - 1.0) * along;
          vLevel = aLevel / (1.0 + 0.05 * dist);`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform float uTime;\nuniform vec4 uOut[${N_OUT}];\nvarying vec2 vFloor;\nvarying float vLevel;\nvarying float vAlong;\nfloat grain(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f); vec4 h = fract(sin(vec4(0.0, 1.0, 57.0, 58.0) + dot(i, vec2(1.0, 57.0))) * 43758.5453); return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y); }`)
        .replace('#include <map_fragment>', `
          bool floor_ = false;
          for (int i = 0; i < ${N_OUT}; i++) if (vFloor.x > uOut[i].x && vFloor.x < uOut[i].y && vFloor.y > uOut[i].z && vFloor.y < uOut[i].w) floor_ = true;
          if (!floor_) discard;
          // rough road under moving water: the streak breaks into short bands across the view
          float rough = grain(vFloor * 5.0) * 0.65 + grain(vFloor * 14.0) * 0.35;
          float bands = grain(vec2(vAlong * 9.0 + uTime * 0.8, vMapUv.x * 3.0 + uTime * 0.3));
          float ripple = 0.25 + 0.75 * smoothstep(0.2, 0.8, 0.55 * rough + 0.45 * bands);
          diffuseColor.a *= texture2D(map, vMapUv).a * vLevel * ripple;`);
    };
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.name = 'wet-streaks';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    lamps.forEach((_, i) => this.set(i, 1));
  }

  set(i: number, level: number): void {
    const v = this.lamps[i]!.strength * level;
    if (this.level.getX(i * 4) === Math.fround(v)) return;
    for (let k = 0; k < 4; k++) this.level.setX(i * 4 + k, v);
    this.level.needsUpdate = true;
  }

  update(t: number): void {
    this.time.value = t % 3600;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
