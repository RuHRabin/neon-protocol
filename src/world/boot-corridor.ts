/**
 * Boot-screen backdrop: a half-dead maintenance corridor under Sector 9.
 * The camera drifts forward forever; the geometry repeats every PERIOD metres,
 * so the loop is seamless. Everything is instanced or merged to keep draw calls low
 * (about 30 on every preset).
 *
 * Story beats on screen: NEXUS propaganda (magenta) still running, a Null Sector
 * tag (cyan) sprayed over the wall, amber hazard lamps, broken ceiling strips.
 */
import * as THREE from 'three';
import type { QualityPreset } from '../engine/quality';
import { PALETTE } from './kit/palette';
import { floorTexture, graffitiTexture, haloTexture, nexusScreenTexture, wallTexture } from './kit/procedural-textures';

const W = 5; // corridor width (m)
const H = 3.6; // height to beam
const SPACING = 3; // rib spacing
const PERIOD = 24; // pattern repeats every 8 ribs
const VIEW = 66; // metres of corridor beyond the loop
const RIBS = Math.ceil((PERIOD + VIEW) / SPACING) + 2;
const SPEED = 1.35; // m/s
const EYE = 1.65;

/** Ceiling strip segments that are dead (0) or flickering (2) within one period of 8. */
const STRIP_PATTERN = [1, 1, 0, 1, 2, 1, 1, 0] as const;

export class BootCorridor {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private disposables: { dispose(): void }[] = [];
  private strips: THREE.InstancedMesh;
  private flickerIdx: number[] = [];
  private stripColor = new THREE.Color();
  private dust: THREE.Points;
  private dustBase: Float32Array;
  private lampLight: THREE.PointLight;
  private fillLight: THREE.PointLight | null = null;
  private pointer = new THREE.Vector2();
  private look = new THREE.Vector2();
  private screens: THREE.Mesh[] = [];
  private focal: THREE.Sprite;

  constructor(preset: QualityPreset, private readonly reducedMotion = false) {
    const tex = Math.min(preset.maxTextureSize, 512);
    this.scene.background = new THREE.Color('#070b12');
    this.scene.fog = new THREE.FogExp2('#0a111c', 0.046);
    this.camera = new THREE.PerspectiveCamera(68, 16 / 9, 0.1, 120);
    this.camera.position.set(0, EYE, 0);

    // --- light: dim cold ambient + one warm moving lamp (+ a cyan fill on Medium/High)
    const hemi = new THREE.HemisphereLight('#5d7aa3', '#120f0c', 1.35);
    this.scene.add(hemi);
    this.lampLight = new THREE.PointLight(PALETTE.amber, 70, 18, 1.5);
    this.scene.add(this.lampLight);
    if (preset.maxDynamicLights >= 4) {
      this.fillLight = new THREE.PointLight(PALETTE.cyan, 30, 12, 1.7);
      this.scene.add(this.fillLight);
    }

    const len = RIBS * SPACING;
    const zMid = -len / 2 + SPACING * 2;

    // --- floor
    const floorTex = this.track(floorTexture(tex));
    floorTex.repeat.set(1, len / W);
    const floor = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(W, len)),
      this.track(new THREE.MeshLambertMaterial({ map: floorTex })),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, zMid);
    this.scene.add(floor);

    // --- walls (recessed between the ribs)
    const wallTex = this.track(wallTexture(tex));
    wallTex.repeat.set(len / 4, 1);
    const wallMat = this.track(new THREE.MeshLambertMaterial({ map: wallTex }));
    const wallGeo = this.track(new THREE.PlaneGeometry(len, H + 0.6));
    for (const side of [-1, 1]) {
      const wall = new THREE.Mesh(wallGeo, wallMat);
      wall.rotation.y = side * -Math.PI / 2;
      wall.position.set(side * (W / 2 + 0.25), (H + 0.6) / 2, zMid);
      this.scene.add(wall);
    }

    // --- ceiling
    const ceiling = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(W + 0.6, len)),
      this.track(new THREE.MeshLambertMaterial({ color: '#0d1016' })),
    );
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(0, H + 0.55, zMid);
    this.scene.add(ceiling);

    // --- structural ribs: pillars + beam + floor plinths, one instanced draw call
    const box = this.track(new THREE.BoxGeometry(1, 1, 1));
    const ribMat = this.track(new THREE.MeshLambertMaterial({ color: PALETTE.steel }));
    const ribs = new THREE.InstancedMesh(box, ribMat, RIBS * 5);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    const put = (mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
      mesh.setMatrixAt(i, m.compose(pos.set(x, y, z), q, scl.set(sx, sy, sz)));
    };
    let n = 0;
    for (let r = 0; r < RIBS; r++) {
      const z = SPACING - r * SPACING;
      put(ribs, n++, -W / 2, H / 2, z, 0.38, H, 0.5);
      put(ribs, n++, W / 2, H / 2, z, 0.38, H, 0.5);
      put(ribs, n++, 0, H + 0.1, z, W + 0.38, 0.42, 0.55);
      put(ribs, n++, -W / 2 + 0.05, 0.12, z, 0.6, 0.24, 0.7);
      put(ribs, n++, W / 2 - 0.05, 0.12, z, 0.6, 0.24, 0.7);
    }
    ribs.instanceMatrix.needsUpdate = true;
    this.scene.add(ribs);
    this.disposables.push(ribs);

    // --- cable bundles along both upper walls (instanced cylinders)
    const cableGeo = this.track(new THREE.CylinderGeometry(1, 1, 1, 7, 1, true));
    const cables = new THREE.InstancedMesh(cableGeo, this.track(new THREE.MeshLambertMaterial({ color: PALETTE.rubber })), 8);
    const rot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
    let c = 0;
    for (const side of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        const radius = 0.045 + k * 0.012;
        cables.setMatrixAt(c++, m.compose(pos.set(side * (W / 2 - 0.05), H - 0.35 - k * 0.13, zMid), rot, scl.set(radius, len, radius)));
      }
    }
    // ceiling conduits that carry the light strips
    for (const x of [-1.3, 1.3]) {
      cables.setMatrixAt(c++, m.compose(pos.set(x, H + 0.42, zMid), rot, scl.set(0.09, len, 0.09)));
    }
    cables.instanceMatrix.needsUpdate = true;
    this.scene.add(cables);
    this.disposables.push(cables);

    // --- ceiling light strips: one segment per rib gap, pattern of dead + flickering
    const stripMat = this.track(new THREE.MeshBasicMaterial({ color: '#ffffff', fog: true }));
    this.strips = new THREE.InstancedMesh(box, stripMat, RIBS * 2);
    const on = new THREE.Color(PALETTE.cyan).multiplyScalar(1.25);
    const off = new THREE.Color('#0b2a33');
    for (let r = 0; r < RIBS; r++) {
      const z = SPACING / 2 - r * SPACING;
      for (const [j, x] of [[0, -1.3], [1, 1.3]] as const) {
        const i = r * 2 + j;
        put(this.strips, i, x, H + 0.3, z, 0.12, 0.05, SPACING * 0.7);
        // offset the pattern per side so dead segments don't line up
        const kind = STRIP_PATTERN[(r + j * 3) % STRIP_PATTERN.length];
        this.strips.setColorAt(i, kind === 0 ? off : on);
        if (kind === 2) this.flickerIdx.push(i);
      }
    }
    this.strips.instanceMatrix.needsUpdate = true;
    this.scene.add(this.strips);
    this.disposables.push(this.strips);

    // --- amber hazard lamps on every fourth rib, each with a halo sprite
    const halo = this.track(haloTexture(64));
    const lampMat = this.track(new THREE.MeshBasicMaterial({ color: new THREE.Color(PALETTE.amber).multiplyScalar(2.5) }));
    const lampCount = Math.ceil(RIBS / 4) * 2;
    const lamps = new THREE.InstancedMesh(box, lampMat, lampCount);
    const haloMat = this.track(new THREE.SpriteMaterial({
      map: halo, color: PALETTE.amber, transparent: true, opacity: 0.55,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    let l = 0;
    for (let r = 0; r < RIBS; r += 4) {
      const z = SPACING - r * SPACING;
      for (const side of [-1, 1]) {
        const x = side * (W / 2 - 0.22);
        put(lamps, l++, x, H - 0.75, z + 0.28, 0.12, 0.22, 0.06);
        const s = new THREE.Sprite(haloMat);
        s.position.set(x, H - 0.75, z + 0.32);
        s.scale.set(1.1, 1.1, 1);
        this.scene.add(s);
      }
    }
    lamps.count = l;
    lamps.instanceMatrix.needsUpdate = true;
    this.scene.add(lamps);
    this.disposables.push(lamps);

    // --- story surfaces: NEXUS screen (left) and Null Sector tag (right), once per period
    const screenTex = this.track(nexusScreenTexture(Math.min(tex, 512)));
    const screenMat = this.track(new THREE.MeshBasicMaterial({ map: screenTex, color: new THREE.Color(1.6, 1.6, 1.6) }));
    const screenGeo = this.track(new THREE.PlaneGeometry(1.9, 1.07));
    const frameMat = this.track(new THREE.MeshLambertMaterial({ color: '#08090c' }));
    const tagTex = this.track(graffitiTexture(Math.min(tex, 512)));
    const tagMat = this.track(new THREE.MeshBasicMaterial({ map: tagTex, transparent: true, depthWrite: false, color: new THREE.Color(1.4, 1.4, 1.4) }));
    const tagGeo = this.track(new THREE.PlaneGeometry(2.6, 1.3));
    const screenGlowMat = this.track(new THREE.SpriteMaterial({
      map: halo, color: PALETTE.magenta, transparent: true, opacity: 0.35,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    // Every half period: a NEXUS screen on one wall and a Null Sector tag answering it on the other.
    let flip = 0;
    for (let z = -SPACING * 2.5; z > -len + SPACING; z -= PERIOD / 2, flip++) {
      const side = flip % 2 === 0 ? -1 : 1;
      const frame = new THREE.Mesh(box, frameMat);
      frame.scale.set(0.08, 1.2, 2.05);
      frame.position.set(side * (W / 2 + 0.2), 2.05, z);
      this.scene.add(frame);
      const screen = new THREE.Mesh(screenGeo, screenMat);
      screen.rotation.y = side * -Math.PI / 2;
      screen.position.set(side * (W / 2 + 0.15), 2.05, z);
      this.scene.add(screen);
      this.screens.push(screen);
      const glow = new THREE.Sprite(screenGlowMat);
      glow.position.set(side * (W / 2 - 0.3), 2.05, z);
      glow.scale.set(3.2, 2.2, 1);
      this.scene.add(glow);

      const tag = new THREE.Mesh(tagGeo, tagMat);
      tag.rotation.y = side * Math.PI / 2;
      tag.position.set(-side * (W / 2 + 0.22), 1.5, z - PERIOD / 4);
      this.scene.add(tag);
    }

    // --- light pools: additive decals on the floor under lamps and strips.
    // They fake bounced light for the cost of two draw calls.
    const poolGeo = this.track(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
    const poolMat = (color: string, opacity: number) =>
      this.track(new THREE.MeshBasicMaterial({ map: halo, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }));
    const amberPools = new THREE.InstancedMesh(poolGeo, poolMat(PALETTE.amber, 0.42), lampCount);
    let a = 0;
    for (let r = 0; r < RIBS; r += 4) {
      const z = SPACING - r * SPACING;
      for (const side of [-1, 1]) put(amberPools, a++, side * (W / 2 - 0.7), 0.012, z + 0.4, 2.6, 1, 3.2);
    }
    amberPools.count = a;
    amberPools.instanceMatrix.needsUpdate = true;
    const cyanPools = new THREE.InstancedMesh(poolGeo, poolMat(PALETTE.cyan, 0.13), RIBS * 2);
    let cp = 0;
    for (let r = 0; r < RIBS; r++) {
      for (const [j, x] of [[0, -1.1], [1, 1.1]] as const) {
        if (STRIP_PATTERN[(r + j * 3) % STRIP_PATTERN.length] === 0) continue;
        put(cyanPools, cp++, x, 0.01, SPACING / 2 - r * SPACING, 2.0, 1, 3.2);
      }
    }
    cyanPools.count = cp;
    cyanPools.instanceMatrix.needsUpdate = true;
    this.scene.add(amberPools, cyanPools);
    this.disposables.push(amberPools, cyanPools);

    // --- focal glow at the vanishing point: NEXUS light far down the tunnel
    this.focal = new THREE.Sprite(this.track(new THREE.SpriteMaterial({
      map: halo, color: '#c0306e', transparent: true, opacity: 0.32,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    })));
    this.focal.scale.set(30, 13, 1);
    this.scene.add(this.focal);

    // --- dust motes drifting through the lamp light
    const dustCount = Math.min(preset.maxParticles, 320);
    this.dustBase = new Float32Array(dustCount * 3);
    let seed = 1337;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < dustCount; i++) {
      this.dustBase[i * 3] = (rand() - 0.5) * W * 0.95;
      this.dustBase[i * 3 + 1] = rand() * H;
      this.dustBase[i * 3 + 2] = -rand() * 30;
    }
    const dustGeo = this.track(new THREE.BufferGeometry());
    dustGeo.setAttribute('position', new THREE.BufferAttribute(this.dustBase.slice(), 3));
    this.dust = new THREE.Points(dustGeo, this.track(new THREE.PointsMaterial({
      map: halo, size: 0.05, color: '#9fb6cc', transparent: true, opacity: 0.55,
      blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
    })));
    this.dust.frustumCulled = false;
    this.scene.add(this.dust);
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /** Normalised pointer position, -1..1, for a subtle look-around. */
  setPointer(x: number, y: number): void {
    this.pointer.set(x, y);
  }

  update(t: number, dt: number): void {
    const travel = this.reducedMotion ? t * SPEED * 0.25 : t * SPEED;
    const z = -(travel % PERIOD);
    const bob = this.reducedMotion ? 0 : Math.sin(t * 1.9) * 0.025;
    this.camera.position.set(Math.sin(t * 0.21) * 0.25, EYE + bob, z);

    const k = 1 - Math.exp(-dt * 2.5);
    this.look.lerp(this.pointer, k);
    this.camera.rotation.set(this.look.y * 0.06 - 0.035, -this.look.x * 0.12 + Math.sin(t * 0.13) * 0.03, Math.sin(t * 0.17) * 0.008);

    // warm lamp hovers ahead of the camera; cyan fill trails behind
    this.lampLight.position.set(1.4, H - 0.6, z - 6 - Math.sin(t * 0.5));
    this.fillLight?.position.set(-1.2, H - 0.3, z - 2.5);
    this.focal.position.set(0, EYE + 0.4, z - 38);

    // flickering strips: mostly on, with irregular drop-outs
    for (const i of this.flickerIdx) {
      const f = Math.sin(t * 23 + i * 7.1) + Math.sin(t * 7.3 + i) * 0.8;
      const lvl = f > 1.2 ? 0.12 : f > 0.9 ? 0.5 : 1.25;
      this.strips.setColorAt(i, this.stripColor.set(PALETTE.cyan).multiplyScalar(lvl));
    }
    if (this.strips.instanceColor) this.strips.instanceColor.needsUpdate = true;

    // NEXUS screens: occasional signal tear
    const tear = Math.sin(t * 0.9) > 0.985;
    for (const s of this.screens) s.visible = !tear || Math.sin(t * 60) > 0;

    // dust: slow drift, wrapped around the camera
    const p = this.dust.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = p.array as Float32Array;
    for (let i = 0; i < arr.length; i += 3) {
      arr[i] = this.dustBase[i] + Math.sin(t * 0.3 + i) * 0.15;
      arr[i + 1] = ((this.dustBase[i + 1] + t * 0.05 + Math.sin(t * 0.4 + i * 0.7) * 0.1) % H + H) % H;
      const rel = ((this.dustBase[i + 2] - z) % 30 + 30) % 30;
      arr[i + 2] = z + 2 - rel;
    }
    p.needsUpdate = true;
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
    this.scene.clear();
  }

  private track<T extends { dispose(): void }>(obj: T): T {
    this.disposables.push(obj);
    return obj;
  }
}
