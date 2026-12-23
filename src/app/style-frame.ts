/**
 * Style-frame view (?scene=opsfloor): a fixed composition of the ops floor, now
 * rendered from the full Hideout. Kept for art review and comparable screenshots:
 * fixed camera, view switching (clean / HUD mockup / title mockup), benchmark with B.
 */
import * as THREE from 'three';
import { Hideout } from '../world/locations/hideout/hideout';
import { createFrameOutput, type FrameOutput } from '../engine/post';
import { Benchmark } from '../engine/benchmark';
import { effectivePixelRatio, type QualityPreset } from '../engine/quality';
import type { GpuInfo } from '../engine/gpu';
import { StyleFrameOverlay, type FrameView } from '../ui/style-frame-overlay';
import { BUILD_LABEL } from './version';
import { formatBenchmarkReport } from './bench-report';

export { formatBenchmarkReport, type BenchmarkReportInput } from './bench-report';

export class StyleFrameController {
  private world: Hideout;
  private camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.05, 60);
  private out: FrameOutput | null = null;
  private overlay: StyleFrameOverlay;
  private bench: Benchmark | null = null;
  private lastReport = '';
  private pointer = new THREE.Vector2();
  private look = new THREE.Vector2();
  private baseQuat = new THREE.Quaternion();
  private tmpQuat = new THREE.Quaternion();
  private tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  ready = false;
  /** While paused (terminal open) nothing updates or renders: the GPU idles. */
  private paused = false;

  setPaused(p: boolean): void {
    this.paused = p;
  }

  constructor(
    host: HTMLElement,
    private readonly renderer: THREE.WebGLRenderer,
    private readonly preset: QualityPreset,
    private readonly gpu: GpuInfo | null,
    private readonly reducedMotion: boolean,
    private readonly benchSeconds = 30,
  ) {
    this.world = new Hideout(preset, reducedMotion);
    this.overlay = new StyleFrameOverlay(host, BUILD_LABEL, preset.label, {
      onBenchmark: () => this.startBenchmark(),
      onCopyBenchmark: () => void this.copyBenchmark(),
      onView: (v) => this.setView(v),
    });
    window.addEventListener('pointermove', (e) => {
      this.pointer.set((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1);
    });
  }

  async load(baseUrl: string): Promise<void> {
    await this.world.load(baseUrl, (f) => this.overlay.setLoading(f * 0.9));
    this.overlay.setLoading(1);
    this.resetCamera();
    this.baseQuat.copy(this.world.styleFrame.quaternion);
    this.out = createFrameOutput(this.renderer, this.world.scene, this.camera, this.preset);
    this.resize();
    // Compile every material now so the first frames don't hitch.
    this.renderer.compile(this.world.scene, this.camera);
    const initial = new URLSearchParams(location.search).get('view');
    this.setView(initial === 'hud' || initial === 'title' ? initial : 'clean');
    this.overlay.ready();
    this.ready = true;
    // ?debug exposes the scene to developer tools and the review scripts. Never used by the game.
    if (new URLSearchParams(location.search).has('debug')) {
      (window as unknown as { __NEON_DEBUG__: unknown }).__NEON_DEBUG__ = { scene: this.world.scene, camera: this.camera };
    }
  }

  get stats() {
    const s = this.world.stats;
    return { screens: s.screens, animatedScreens: s.animatedScreens, sprites: s.sprites, dust: s.dust, bloom: this.out?.bloom ?? false };
  }

  resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.out?.resize(w, h);
  }

  frame(now: number, t: number, dt: number): void {
    if (!this.ready || !this.out || this.paused) return;
    if (this.bench) {
      const running = this.bench.step(now, this.camera);
      this.overlay.setBenchmarkProgress(this.bench.progress(now));
      if (!running) this.finishBenchmark();
    } else {
      // Idle: the reference composition, with a slight look-around and breathing sway.
      const k = 1 - Math.exp(-dt * 3);
      this.look.lerp(this.reducedMotion ? new THREE.Vector2() : this.pointer, k);
      const sway = this.reducedMotion ? 0 : Math.sin(t * 0.35) * 0.004;
      this.tmpEuler.set(-this.look.y * 0.035 + sway, -this.look.x * 0.06 + Math.sin(t * 0.21) * 0.006, 0);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.camera.quaternion.copy(this.baseQuat).multiply(this.tmpQuat);
    }
    this.world.update(t);
    this.out.render();
  }

  setView(view: FrameView): void {
    if (this.bench) return;
    this.overlay.setView(view);
  }

  startBenchmark(): void {
    if (!this.ready || this.bench) return;
    this.overlay.hideBenchmark();
    this.overlay.setView('clean');
    const b = this.world.meta.bench;
    this.bench = new Benchmark(
      { positions: b.positions.map((p) => new THREE.Vector3(...p)), targets: b.targets.map((p) => new THREE.Vector3(...p)) },
      this.benchSeconds,
    );
  }

  private resetCamera(): void {
    this.camera.position.copy(this.world.styleFrame.position);
    this.camera.quaternion.copy(this.world.styleFrame.quaternion);
    this.camera.fov = this.world.styleFrame.fov;
    this.camera.updateProjectionMatrix();
  }

  private finishBenchmark(): void {
    if (!this.bench) return;
    const r = this.bench.result();
    this.bench = null;
    this.overlay.setBenchmarkProgress(null);
    this.resetCamera();
    const info = this.renderer.info;
    const mem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
    const size = this.renderer.getSize(new THREE.Vector2());
    this.lastReport = formatBenchmarkReport({
      preset: this.preset,
      gpu: this.gpu,
      ...r,
      drawCalls: info.render.calls,
      triangles: info.render.triangles,
      textures: info.memory.textures,
      heapMb: mem ? mem.usedJSHeapSize / 1048576 : null,
      pixelRatio: effectivePixelRatio(this.preset, window.devicePixelRatio),
      canvas: `${size.x}x${size.y}`,
      bloom: this.out?.bloom ?? false,
      userAgent: navigator.userAgent,
    });
    this.overlay.showBenchmark(this.lastReport);
    window.dispatchEvent(new CustomEvent('neon:benchmark', { detail: { ...r, report: this.lastReport } }));
  }

  private async copyBenchmark(): Promise<void> {
    let ok: boolean;
    try {
      await navigator.clipboard.writeText(this.lastReport);
      ok = true;
    } catch {
      ok = false;
    }
    this.overlay.setBenchStatus(ok ? 'Report copied.' : 'Copy was blocked here. Select the text above and copy it by hand.');
  }
}
