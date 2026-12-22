import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Benchmark } from '../../src/engine/benchmark';
import { PRESETS } from '../../src/engine/quality';
import { formatBenchmarkReport } from '../../src/app/style-frame';
import { LIGHTMAP_INTENSITY, LIGHTMAP_SCALE } from '../../src/world/kit/materials';

const path = {
  positions: [new THREE.Vector3(0, 1.6, 0), new THREE.Vector3(5, 1.6, 0), new THREE.Vector3(5, 1.6, 5)],
  targets: [new THREE.Vector3(0, 1, -5), new THREE.Vector3(5, 1, -5), new THREE.Vector3(10, 1, 5)],
};

describe('Benchmark', () => {
  it('runs for its duration, follows the path, then stops', () => {
    const b = new Benchmark(path, 2);
    const cam = new THREE.PerspectiveCamera();
    let now = 1000;
    let frames = 0;
    while (b.step(now, cam)) {
      now += 20; // 50 fps
      frames++;
      if (frames > 1000) throw new Error('never finished');
    }
    expect(b.done).toBe(true);
    expect(cam.position.distanceTo(path.positions[2]!)).toBeLessThan(1e-6); // ends at the last point
    const r = b.result();
    expect(r.avgFps).toBeCloseTo(50, 0);
    expect(r.worstFrameMs).toBe(20);
    expect(r.seconds).toBe(2);
  });

  it('starts exactly at the first point', () => {
    const b = new Benchmark(path, 10);
    const cam = new THREE.PerspectiveCamera();
    b.step(0, cam);
    expect(cam.position.distanceTo(path.positions[0]!)).toBeLessThan(1e-6);
  });

  it('rejects a malformed path', () => {
    expect(() => new Benchmark({ positions: [new THREE.Vector3()], targets: [new THREE.Vector3()] })).toThrow();
    expect(() => new Benchmark({ positions: path.positions, targets: path.targets.slice(1) })).toThrow();
  });
});

describe('benchmark report', () => {
  const base = {
    preset: PRESETS.low, gpu: { vendor: 'Intel', renderer: 'ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2), OpenGL 4.6)', webgl2: true, software: false, integrated: true, maxTextureSize: 16384 },
    avgFps: 41.27, onePercentLowFps: 22.5, worstFrameMs: 61.2, frames: 1238, seconds: 30, drawCalls: 61, triangles: 10422,
    textures: 22, heapMb: 88.4, pixelRatio: 0.75, canvas: '1920x1080', bloom: false, userAgent: 'UA',
  };
  it('contains the numbers a tester needs', () => {
    const t = formatBenchmarkReport(base);
    expect(t).toContain('41.3 fps average');
    expect(t).toContain('22.5 fps 1% low');
    expect(t).toContain('worst frame 61 ms');
    expect(t).toContain('Low (render scale 0.75, bloom off)');
    expect(t).toContain('61 draw calls');
    expect(t).toContain('Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2)');
    expect(t).not.toContain('SOFTWARE');
  });
  it('flags software rendering as not representative', () => {
    const t = formatBenchmarkReport({ ...base, gpu: { ...base.gpu, renderer: 'llvmpipe', software: true } });
    expect(t).toContain('SOFTWARE RENDERING — not representative');
  });
  it('says plainly when memory is not reported', () => {
    expect(formatBenchmarkReport({ ...base, heapMb: null })).toContain('not reported');
  });
});

describe('lightmap convention', () => {
  it('runtime intensity undoes the storage scale and three.js /π', () => {
    // final = albedo × stored × intensity / π must equal albedo × baked light
    const baked = 0.8;
    const stored = baked * LIGHTMAP_SCALE;
    expect((stored * LIGHTMAP_INTENSITY) / Math.PI).toBeCloseTo(baked, 10);
  });
});

describe('M1 preset budgets (ART_BIBLE section 11)', () => {
  it('animated screens and sprites follow the effects budget', () => {
    expect([PRESETS.low.maxAnimatedScreens, PRESETS.medium.maxAnimatedScreens, PRESETS.high.maxAnimatedScreens]).toEqual([4, 8, 12]);
    expect([PRESETS.low.maxSprites, PRESETS.medium.maxSprites, PRESETS.high.maxSprites]).toEqual([40, 80, 120]);
  });
});

describe('scene manifest', async () => {
  // M3: the manifest names the scene and its metadata file (lightmaps are listed in the metadata).
  const { pickFiles } = await import('../../src/world/locations/hideout/meta');
  it('accepts plain file names', () => {
    expect(pickFiles({ scene: 'hideout.gltf.json', meta: 'hideout-meta.json' })).toEqual({ scene: 'hideout.gltf.json', meta: 'hideout-meta.json' });
  });
  it('ignores paths, other hosts and junk', () => {
    expect(pickFiles({ scene: '../secret.glb', meta: 'https://evil.example/x.json' })).toEqual({});
    expect(pickFiles(null)).toEqual({});
    expect(pickFiles({ scene: 42 })).toEqual({});
  });
});
