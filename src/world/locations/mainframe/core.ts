/**
 * WARDEN's core: an eye between two halves of a column, in three gold rings that turn round it. Six draw calls, seen only
 * from the hall and its own room. It breathes in the pattern of the eight notes (lights.ts). In the finale the eye shuts, the
 * rings stand still, and it opens again in another colour: WREN's.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PALETTE } from '../../kit/palette';
import { coreGlow } from './lights';

/** Gold as a picture of a lit ball: metal without a single real-time light. */
function goldBall(size: number, below: string, shade: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, size);
  g.addColorStop(0, '#f2cf8a');
  g.addColorStop(0.3, '#b57c2c');
  g.addColorStop(0.52, '#3e260b');
  g.addColorStop(0.62, below); // the eye's own light
  g.addColorStop(1, shade);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const h = ctx.createRadialGradient(size * 0.36, size * 0.2, 0, size * 0.36, size * 0.2, size * 0.3);
  h.addColorStop(0, 'rgba(255,246,220,0.75)');
  h.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = h;
  ctx.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Core {
  readonly group = new THREE.Group();
  /** 0..1: how bright the eye is now. */
  level = 1;
  /** 0..1: how far WARDEN's eye has shut. */
  quiet = 0;
  /** 0..1: how far WREN's has opened. */
  wren = 0;
  private turned = 0;
  private last = 0;
  private readonly color = { value: new THREE.Color(PALETTE.magenta) };
  private readonly rings: { mesh: THREE.Mesh; axis: THREE.Vector3; speed: number }[] = [];
  private readonly bright = { value: 1 };
  private readonly lines: THREE.LineBasicMaterial;
  private readonly cage: THREE.LineSegments;
  private readonly metal: THREE.MeshMatcapMaterial;
  private readonly balls: { warden: THREE.Texture; wren: THREE.Texture };
  private readonly things: { dispose(): void }[] = [];

  constructor(at: THREE.Vector3, private readonly still: boolean) {
    this.group.position.copy(at);
    this.balls = { warden: goldBall(64, '#a4446a', '#3a1420'), wren: goldBall(64, '#e0a050', '#5a3812') };
    const metal = new THREE.MeshMatcapMaterial({ matcap: this.balls.warden });
    this.metal = metal;
    this.things.push(this.balls.warden, this.balls.wren, metal);
    for (const [r, tube, tilt, speed] of [[1.05, 0.04, 0.35, 0.21], [0.9, 0.032, -0.9, -0.29], [0.75, 0.026, 1.25, 0.37]] as const) {
      // each ring carries six small blocks, so that one sees it turn
      const parts: THREE.BufferGeometry[] = [new THREE.TorusGeometry(r, tube, 6, 54)];
      for (let k = 0; k < 6; k++) {
        const b = new THREE.BoxGeometry(tube * 4.2, tube * 3, tube * 3.4);
        b.translate(0, r, 0);
        b.rotateZ((k * Math.PI) / 3);
        parts.push(b);
      }
      const g = mergeGeometries(parts);
      parts.forEach((p) => p.dispose());
      const mesh = new THREE.Mesh(g, metal);
      mesh.rotation.set(Math.PI / 2 + tilt, 0, 0);
      this.things.push(g);
      this.group.add(mesh);
      this.rings.push({ mesh, axis: new THREE.Vector3(0, Math.cos(tilt), Math.sin(tilt)).normalize(), speed });
    }
    // the eye: a ball whose dark middle is always the part that faces you, with a spark in it
    const eye = new THREE.ShaderMaterial({
      uniforms: { uBright: this.bright, uColor: this.color },
      vertexShader: 'varying vec3 vN; varying vec3 vV; void main() { vec4 p = modelViewMatrix * vec4( position, 1.0 ); vN = normalMatrix * normal; vV = -p.xyz; gl_Position = projectionMatrix * p; }',
      fragmentShader: `
        uniform float uBright; uniform vec3 uColor; varying vec3 vN; varying vec3 vV;
        void main() {
          float v = clamp( dot( normalize( vN ), normalize( vV ) ), 0.0, 1.0 );
          float iris = smoothstep( 0.965, 0.88, v ) * smoothstep( 0.0, 0.5, v );
          vec3 c = uColor * ( 0.18 + 2.6 * iris * uBright ) + vec3( 1.0, 0.8, 0.9 ) * 1.3 * uBright * smoothstep( 0.9, 0.72, v ) * smoothstep( 0.5, 0.72, v );
          c *= 1.0 - 0.9 * smoothstep( 0.93, 0.965, v );
          c += vec3( 1.0, 0.86, 0.92 ) * 2.4 * smoothstep( 0.9955, 0.9985, v );
          gl_FragColor = vec4( c, 1.0 );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const ball3 = new THREE.SphereGeometry(0.34, 28, 20);
    this.group.add(new THREE.Mesh(ball3, eye));
    const hull = new THREE.IcosahedronGeometry(0.56, 1);
    const edges = new THREE.EdgesGeometry(hull);
    hull.dispose();
    this.lines = new THREE.LineBasicMaterial({ color: PALETTE.magenta, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false });
    this.cage = new THREE.LineSegments(edges, this.lines);
    this.group.add(this.cage);
    this.things.push(eye, ball3, edges, this.lines);
    this.update(0);
  }

  setMood(quiet: number, wren: number): void {
    this.quiet = quiet;
    this.wren = wren;
    const c = wren > 0 ? WREN_EYE : WARDEN_EYE;
    this.metal.matcap = wren > 0 ? this.balls.wren : this.balls.warden;
    this.metal.color.setScalar(wren > 0 ? 0.25 + 0.75 * wren : 1 - 0.75 * quiet);
    this.color.value.copy(c).multiplyScalar(wren > 0 ? Math.max(0.12, wren) : 1 - 0.88 * quiet);
    this.lines.color.copy(c);
  }

  update(t: number): void {
    this.level = this.still ? 0.8 : coreGlow(t);
    // an eye that is shut still shows that it is there
    const shown = this.wren > 0 ? Math.max(0.04, this.wren) : 1 - 0.97 * this.quiet;
    this.bright.value = this.level * shown;
    this.lines.opacity = (0.25 + 0.5 * this.level) * shown;
    const dt = Math.max(0, Math.min(0.25, t - this.last));
    this.last = t;
    if (this.still) return;
    this.turned += dt * (this.wren > 0 ? this.wren * 0.6 : 1 - this.quiet);
    t = this.turned;
    for (const r of this.rings) {
      r.mesh.rotation.set(Math.PI / 2 + Math.atan2(r.axis.z, r.axis.y), 0, 0);
      r.mesh.rotateOnWorldAxis(UP, t * r.speed);
      r.mesh.rotateZ(t * r.speed * 1.7);
    }
    this.cage.rotation.set(t * 0.11, t * 0.17, 0);
  }

  dispose(): void {
    for (const d of this.things) d.dispose();
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const WARDEN_EYE = new THREE.Color(PALETTE.magenta);
const WREN_EYE = new THREE.Color('#ffbf6b');
