/**
 * Graphics hardware detection.
 * classifyRenderer() is pure so it can be unit-tested with real renderer strings.
 */
export interface GpuInfo {
  vendor: string;
  renderer: string;
  webgl2: boolean;
  /** Software rasteriser (SwiftShader, llvmpipe, …): the GPU is not being used. */
  software: boolean;
  /** Integrated graphics (Intel, AMD APU, Apple, mobile). */
  integrated: boolean;
  maxTextureSize: number;
}

const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|lavapipe|microsoft basic render/i;
const INTEGRATED = /intel|\bhd graphics\b|\buhd\b|iris|mesa dri intel|radeon\(tm\) graphics|vega \d+ graphics|apple|mali|adreno|powervr/i;

export function classifyRenderer(renderer: string): { software: boolean; integrated: boolean } {
  const software = SOFTWARE.test(renderer);
  return { software, integrated: !software && INTEGRATED.test(renderer) };
}

/** Reads vendor/renderer strings from a live WebGL context. */
export function detectGpu(gl: WebGLRenderingContext | WebGL2RenderingContext): GpuInfo {
  let vendor = String(gl.getParameter(gl.VENDOR) ?? 'unknown');
  let renderer = String(gl.getParameter(gl.RENDERER) ?? 'unknown');
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  if (dbg) {
    vendor = String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) ?? vendor);
    renderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) ?? renderer);
  }
  const webgl2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
  return {
    vendor,
    renderer,
    webgl2,
    ...classifyRenderer(renderer),
    maxTextureSize: Number(gl.getParameter(gl.MAX_TEXTURE_SIZE) ?? 2048),
  };
}

/** Trims ANGLE wrappers: "ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2), OpenGL 4.6)" → "Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2)". */
export function shortRenderer(r: string): string {
  const m = /^ANGLE \((.*)\)$/.exec(r.trim());
  const inner = m?.[1] ?? r;
  return inner.replace(/,\s*(OpenGL|Vulkan|Direct3D|D3D)[^,]*$/i, '').trim() || r;
}
