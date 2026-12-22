import { describe, expect, it } from 'vitest';
import { classifyRenderer, shortRenderer } from '../../src/engine/gpu';
import { PRESETS, effectivePixelRatio, isPresetId, recommendPreset } from '../../src/engine/quality';
import { FrameStats } from '../../src/engine/frame-stats';

describe('classifyRenderer', () => {
  it.each([
    ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', true, false],
    ['llvmpipe (LLVM 15.0.7, 256 bits)', true, false],
    ['ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2), OpenGL 4.6)', false, true],
    ['Mesa Intel(R) HD Graphics 4000 (IVB GT2)', false, true],
    ['Mesa DRI Intel(R) Haswell Mobile', false, true],
    ['AMD Radeon(TM) Graphics (renoir, LLVM 15.0.7, DRM 3.49)', false, true],
    ['ANGLE (NVIDIA, NVIDIA GeForce GTX 1060 6GB Direct3D11 vs_5_0 ps_5_0, D3D11)', false, false],
  ])('%s', (r, software, integrated) => {
    expect(classifyRenderer(r)).toEqual({ software, integrated });
  });

  it('shortRenderer strips the ANGLE wrapper and API suffix', () => {
    expect(shortRenderer('ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2), OpenGL 4.6)')).toBe('Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2)');
    expect(shortRenderer('Mesa Intel(R) HD Graphics 4000 (IVB GT2)')).toBe('Mesa Intel(R) HD Graphics 4000 (IVB GT2)');
  });
});

describe('quality presets', () => {
  it('Low is chosen for the target PC (4 GB RAM, integrated graphics)', () => {
    expect(recommendPreset({ software: false, integrated: true, deviceMemoryGb: 4, cpuCores: 4 })).toBe('low');
  });
  it('software rendering always means Low', () => {
    expect(recommendPreset({ software: true, integrated: false, deviceMemoryGb: 8, cpuCores: 16 })).toBe('low');
  });
  it('a strong discrete GPU gets High', () => {
    expect(recommendPreset({ software: false, integrated: false, deviceMemoryGb: 8, cpuCores: 12 })).toBe('high');
  });
  it('unknown hardware gets Medium', () => {
    expect(recommendPreset({ software: false, integrated: false })).toBe('medium');
  });
  it('Low never exceeds the plan budgets', () => {
    const low = PRESETS.low;
    expect(low.maxPixelRatio).toBe(1);
    expect(low.renderScale).toBeLessThanOrEqual(0.75);
    expect(low.bloom).toBe(false);
    expect(low.maxParticles).toBeLessThanOrEqual(200);
    expect(low.maxTextureSize).toBeLessThanOrEqual(512);
  });
  it('effective pixel ratio respects the cap and scale', () => {
    expect(effectivePixelRatio(PRESETS.low, 2)).toBeCloseTo(0.75);
    expect(effectivePixelRatio(PRESETS.high, 2)).toBeCloseTo(1.5);
    expect(effectivePixelRatio(PRESETS.medium, 1)).toBe(1);
  });
  it('isPresetId validates untrusted input', () => {
    expect(isPresetId('low')).toBe(true);
    expect(isPresetId('ultra')).toBe(false);
    expect(isPresetId(null)).toBe(false);
  });
});

describe('FrameStats', () => {
  it('computes average and 1% low from frame times', () => {
    const s = new FrameStats(200);
    s.tick(0);
    for (let i = 1; i <= 99; i++) s.tick(i * 20); // 50 fps
    s.tick(99 * 20 + 100); // one 10 fps hitch
    expect(s.count).toBe(100);
    expect(s.onePercentLowFps()).toBeCloseTo(10, 5);
    expect(s.averageFps()).toBeGreaterThan(45);
    expect(s.averageFps()).toBeLessThan(50);
  });
  it('ignores pauses longer than a second', () => {
    const s = new FrameStats();
    s.tick(0);
    s.tick(16);
    s.tick(5000);
    expect(s.count).toBe(1);
  });
});
