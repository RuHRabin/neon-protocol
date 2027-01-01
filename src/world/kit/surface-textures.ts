/**
 * INTERIM surface textures, drawn in code.
 *
 * These stand in for the CC0 photo-scanned materials listed in ART_BIBLE section 14
 * (Poly Haven concrete_wall_008, painted_concrete_02, rusty_metal_03, ...), which can't be
 * downloaded until the asset hosts are allowed. They are replaced by name in
 * src/world/kit/materials.ts; nothing else changes. Code-made, so nothing to license.
 *
 * Every texture tiles seamlessly (noise is generated on a torus) and is deterministic.
 */
import * as THREE from 'three';

export type SurfaceKind =
  | 'concrete_wall' | 'concrete_floor' | 'concrete_ceiling' | 'steel' | 'steel_dark' | 'rust'
  | 'rubber' | 'wood' | 'paper' | 'tarp' | 'crate' | 'hazard' | 'cork' | 'notice'
  | 'fabric' | 'water' | 'tally'
  // the Data Center
  | 'floor_tile' | 'panel_wall' | 'rack_front' | 'rack_back' | 'tape_shelf' | 'cooler' | 'pipe_wrap' | 'whiteboard'
  // the Security Facility
  | 'sec_panel' | 'sec_floor' | 'locker_front'
  // the Network District (M8b)
  | 'asphalt' | 'brick' | 'shutter' | 'frame_block'
  // the NEXUS Mainframe (M9b)
  | 'marble' | 'marble_floor' | 'enamel' | 'gold' | 'mf_ceiling' | 'mf_cabinet' | 'mf_cabinet_off' | 'mf_cabinet_wren' | 'row_end' | 'carpet';

/** Real-world size one texture tile covers (UV0 is in metres): width, or [width, height]. */
export const TILE_METRES: Record<SurfaceKind, number | [number, number]> = {
  concrete_wall: 2.4, concrete_floor: 3, concrete_ceiling: 3, steel: 1, steel_dark: 1, rust: 1.2,
  rubber: 1, wood: 1, paper: 0.3, tarp: 1.5, crate: 1, hazard: 0.6, cork: 0.8, notice: [0.7, 0.95],
  fabric: 0.8, water: 2, tally: [0.6, 0.35],
  floor_tile: 1.2, panel_wall: 1.2, rack_front: [2.4, 2.1], rack_back: [2.4, 2.1], tape_shelf: [1.2, 2.4],
  cooler: 1, pipe_wrap: 0.6, whiteboard: 1.2,
  sec_panel: [1.2, 2.4], sec_floor: 1.8, locker_front: [2.4, 2.1],
  asphalt: 4, brick: 1.6, shutter: 1.2, frame_block: [2.4, 2.1],
  marble: 1.6, marble_floor: 3.2, enamel: [1.6, 3.25], gold: 1, mf_ceiling: [1.2, 1.0392], mf_cabinet: [1.8, 2.5], mf_cabinet_off: [1.8, 2.5], mf_cabinet_wren: [1.8, 2.5], row_end: [5.88, 2.5], carpet: 1.2,
};

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tileable value noise: lattice of `cells` per side, wrapping at the edges. */
function noiseField(size: number, cells: number, seed: number): Float32Array {
  const r = rng(seed);
  const lattice = new Float32Array(cells * cells).map(() => r());
  const out = new Float32Array(size * size);
  const smooth = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < size; y++) {
    const fy = (y / size) * cells;
    const y0 = Math.floor(fy) % cells;
    const y1 = (y0 + 1) % cells;
    const ty = smooth(fy - Math.floor(fy));
    for (let x = 0; x < size; x++) {
      const fx = (x / size) * cells;
      const x0 = Math.floor(fx) % cells;
      const x1 = (x0 + 1) % cells;
      const tx = smooth(fx - Math.floor(fx));
      const a = lattice[y0 * cells + x0]! + (lattice[y0 * cells + x1]! - lattice[y0 * cells + x0]!) * tx;
      const b = lattice[y1 * cells + x0]! + (lattice[y1 * cells + x1]! - lattice[y1 * cells + x0]!) * tx;
      out[y * size + x] = a + (b - a) * ty;
    }
  }
  return out;
}

/** Sum of octaves, 0..1. */
function fbm(size: number, seed: number, octaves: [cells: number, weight: number][]): Float32Array {
  const out = new Float32Array(size * size);
  let total = 0;
  for (const [i, [cells, w]] of octaves.entries()) {
    const f = noiseField(size, cells, seed + i * 101);
    for (let k = 0; k < out.length; k++) out[k] = out[k]! + f[k]! * w;
    total += w;
  }
  for (let k = 0; k < out.length; k++) out[k] = out[k]! / total;
  return out;
}

interface Recipe {
  base: [number, number, number];
  /** colour multiplier range driven by noise */
  vary: number;
  octaves: [number, number][];
  /** extra drawing on top (seams, grain, stripes) */
  detail?: (ctx: CanvasRenderingContext2D, size: number) => void;
}

/** One 0.6 × 2.1 m rack front, drawn into a quarter of the rack_front texture. `kind` picks what's in it. */
function drawRackFront(ctx: CanvasRenderingContext2D, x: number, w: number, h: number, kind: number, seed: number): void {
  const r = rng(seed);
  const u = h / 47; // 47 height units of 4.45 cm in 2.1 m
  const m = w * 0.075; // side posts
  ctx.fillStyle = '#17191d';
  ctx.fillRect(x, 0, w, h);
  ctx.fillStyle = '#4a4f58'; // posts, with a lit edge and mounting holes
  ctx.fillRect(x, 0, m, h);
  ctx.fillRect(x + w - m, 0, m, h);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fillRect(x + m * 0.8, 0, m * 0.2, h);
  ctx.fillRect(x + w - m, 0, m * 0.2, h);
  ctx.fillStyle = 'rgba(0,0,0,0.65)';
  ctx.fillRect(x, 0, Math.max(1, w * 0.008), h);
  for (let y = u * 2; y < h; y += u) for (const px of [x + m * 0.4, x + w - m * 0.5]) ctx.fillRect(px, y, Math.max(1, w * 0.012), u * 0.3);
  ctx.fillStyle = '#5a606b'; // head frame and foot
  ctx.fillRect(x, 0, w, u * 1.6);
  ctx.fillRect(x, h - u * 1.2, w, u * 1.2);
  ctx.fillStyle = 'rgba(225,232,242,0.8)'; // asset tag
  ctx.fillRect(x + w * 0.36, u * 0.4, w * 0.28, u * 0.8);
  ctx.fillStyle = '#20242b';
  ctx.font = `700 ${u * 0.75}px "JetBrains Mono", monospace`;
  ctx.fillText(`R${10 + (seed % 80)}`, x + w * 0.42, u * 1.05);
  const ix = x + m * 1.15;
  const iw = w - m * 2.3;
  if (kind === 0) {
    // a closed perforated door
    ctx.fillStyle = '#3a3f48';
    ctx.fillRect(ix, u * 2, iw, h - u * 3.6);
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    const step = Math.max(3, w / 34);
    for (let y = u * 3; y < h - u * 2.4; y += step) for (let px = ix + step; px < ix + iw - step * 0.8; px += step) ctx.fillRect(px + ((Math.round(y / step) % 2) * step) / 2, y, step * 0.55, step * 0.55);
    ctx.fillStyle = '#8a929e';
    ctx.fillRect(ix + iw * 0.88, h * 0.46, iw * 0.05, h * 0.07); // handle
    return;
  }
  for (let y = u * 2; y < h - u * 3; ) {
    const size = kind === 3 ? 1 + Math.floor(r() * 2) : [1, 2, 2, 4][Math.floor(r() * 4)]!;
    const bh = Math.min(size * u, h - u * 1.6 - y) - Math.max(1, u * 0.1);
    if (r() < (kind === 2 ? 0.34 : 0.13)) {
      y += size * u; // an empty slot: just the dark inside
      continue;
    }
    const tone = 74 + Math.floor(r() * 56);
    ctx.fillStyle = `rgb(${tone},${tone + 4},${tone + 11})`;
    ctx.fillRect(ix, y, iw, bh);
    ctx.fillStyle = 'rgba(255,255,255,0.13)';
    ctx.fillRect(ix, y, iw, Math.max(1, u * 0.09));
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    if (size === 1) {
      const n = kind === 3 ? 24 : 8; // switch ports or slim drive bays
      for (let k = 0; k < n; k++) ctx.fillRect(ix + iw * (0.08 + (k * 0.78) / n), y + bh * 0.3, (iw * 0.55) / n, bh * 0.45);
    } else {
      const cols = size === 4 ? 4 : 12;
      const rows = size === 4 ? 6 : 1;
      for (let a = 0; a < cols; a++) {
        for (let b = 0; b < rows; b++) {
          const bx = ix + iw * (0.05 + (a * 0.86) / cols);
          const by = y + bh * (0.08 + (b * 0.84) / rows);
          ctx.fillStyle = 'rgba(0,0,0,0.5)';
          ctx.fillRect(bx, by, (iw * 0.8) / cols, (bh * 0.76) / rows);
          ctx.fillStyle = 'rgba(190,200,215,0.28)';
          ctx.fillRect(bx, by, (iw * 0.8) / cols, Math.max(1, bh * 0.02));
        }
      }
    }
    ctx.fillStyle = 'rgba(180,190,205,0.35)'; // ears
    ctx.fillRect(ix, y + bh * 0.2, iw * 0.018, bh * 0.6);
    ctx.fillRect(ix + iw * 0.982, y + bh * 0.2, iw * 0.018, bh * 0.6);
    y += size * u;
  }
  // dust settling downwards
  const g = ctx.createLinearGradient(0, h * 0.55, 0, h);
  g.addColorStop(0, 'rgba(120,130,145,0)');
  g.addColorStop(1, 'rgba(120,130,145,0.16)');
  ctx.fillStyle = g;
  ctx.fillRect(x, 0, w, h);
}

/** Black polished stone: a few pale veins, a breath of gold. Veins run over the tile's edge, so nothing shows where it repeats. */
function marbleVeins(ctx: CanvasRenderingContext2D, s: number, count: number, seed: number): void {
  const r = rng(seed);
  ctx.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const [x0, y0, a] = [r() * s, r() * s, r() * Math.PI * 2];
    const steps = 9 + Math.floor(r() * 9);
    const path: [number, number][] = [[0, 0]];
    let turn = a;
    for (let k = 0; k < steps; k++) {
      turn += (r() - 0.5) * 0.9;
      const [px, py] = path[path.length - 1]!;
      path.push([px + Math.cos(turn) * s * 0.045, py + Math.sin(turn) * s * 0.045]);
    }
    const gold = r() < 0.3;
    for (const [w, al] of [[s / 90, 0.045], [s / 480, 0.27]] as const) {
      ctx.strokeStyle = gold ? `rgba(206,160,86,${al})` : `rgba(190,196,210,${al * 0.8})`;
      ctx.lineWidth = Math.max(0.7, w);
      for (const dx of [-s, 0, s]) for (const dy of [-s, 0, s]) {
        ctx.beginPath();
        path.forEach(([px, py], k) => (k ? ctx.lineTo(x0 + px + dx, y0 + py + dy) : ctx.moveTo(x0 + px + dx, y0 + py + dy)));
        ctx.stroke();
      }
    }
  }
}

/** One cabinet of the mainframe, 0.6 × 2.5 m: lacquered door, a grille, a slim window with something going on behind it. */
function drawCabinet(ctx: CanvasRenderingContext2D, x: number, w: number, h: number, kind: number, on: 'nexus' | 'wren' | 'off' = 'nexus'): void {
  const r = rng(90 + kind * 13);
  ctx.fillStyle = 'rgba(70,62,48,0.9)'; // joints
  ctx.fillRect(x, 0, Math.max(1.5, w * 0.012), h);
  ctx.fillStyle = 'rgba(255,255,255,0.3)';
  ctx.fillRect(x + w * 0.02, 0, w * 0.012, h);
  ctx.fillStyle = 'rgba(40,36,30,0.55)'; // plinth and head
  ctx.fillRect(x, h * 0.965, w, h * 0.035);
  ctx.fillRect(x, h * 0.062, w, Math.max(1, h * 0.003));
  ctx.fillStyle = 'rgba(58,54,48,0.85)'; // grille: fine slots
  const [g0, g1] = kind === 1 ? [0.5, 0.92] : [0.62, 0.92];
  for (let y = h * g0; y < h * g1; y += h * 0.0125) ctx.fillRect(x + w * 0.14, y, w * 0.72, h * 0.0052);
  ctx.fillStyle = '#14120f'; // the window
  const [wy, wh] = kind === 1 ? [0.12, 0.33] : [0.12, 0.44];
  ctx.fillRect(x + w * 0.14, h * wy, w * 0.72, h * wh);
  const rows = Math.round(wh * 60);
  for (let k = 0; k < rows; k++) {
    const y = h * (wy + 0.012 + (k * (wh - 0.02)) / rows);
    ctx.fillStyle = 'rgba(150,140,120,0.2)';
    ctx.fillRect(x + w * 0.17, y, w * 0.66, h * 0.008);
    for (let d = 0; d < 9; d++) {
      if (r() < 0.55 || on === 'off') continue;
      ctx.fillStyle = on === 'wren' ? (r() < 0.2 ? 'rgba(255,214,140,0.9)' : 'rgba(110,232,255,0.9)') : r() < 0.16 ? 'rgba(255,70,140,0.85)' : 'rgba(255,214,140,0.85)';
      ctx.fillRect(x + w * (0.2 + d * 0.066), y + h * 0.002, w * 0.024, h * 0.0034);
    }
  }
  ctx.strokeStyle = '#b08a48';
  ctx.lineWidth = Math.max(1, w * 0.014);
  ctx.strokeRect(x + w * 0.14, h * wy, w * 0.72, h * wh);
  ctx.fillStyle = '#b08a48'; // handle
  ctx.fillRect(x + w * 0.91, h * 0.4, w * 0.03, h * 0.16);
}

const RECIPES: Record<SurfaceKind, Recipe> = {
  concrete_wall: {
    base: [118, 121, 128], vary: 0.42, octaves: [[4, 1], [16, 0.6], [64, 0.35], [128, 0.25]],
    detail: (ctx, s) => {
      // formwork seams and tie holes: what makes poured concrete read as concrete
      ctx.strokeStyle = 'rgba(0,0,0,0.28)';
      ctx.lineWidth = s / 256;
      ctx.beginPath();
      ctx.moveTo(0, s / 2);
      ctx.lineTo(s, s / 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      for (const [x, y] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]] as const) {
        ctx.beginPath();
        ctx.arc(x * s, y * s, s / 140, 0, Math.PI * 2);
        ctx.fill();
      }
    },
  },
  concrete_floor: {
    base: [104, 108, 114], vary: 0.38, octaves: [[3, 1], [12, 0.7], [48, 0.4], [128, 0.3]],
    detail: (ctx, s) => {
      ctx.strokeStyle = 'rgba(0,0,0,0.3)';
      ctx.lineWidth = s / 200;
      ctx.strokeRect(0, 0, s, s); // expansion joints every tile
    },
  },
  concrete_ceiling: { base: [92, 95, 102], vary: 0.4, octaves: [[4, 1], [16, 0.6], [64, 0.4]] },
  steel: {
    base: [118, 126, 138], vary: 0.25, octaves: [[2, 1], [8, 0.5], [128, 0.4]],
    detail: (ctx, s) => {
      // brushed streaks
      const r = rng(9);
      for (let i = 0; i < 220; i++) {
        ctx.fillStyle = `rgba(${r() > 0.5 ? '255,255,255' : '0,0,0'},${0.03 + r() * 0.05})`;
        ctx.fillRect(0, r() * s, s, 1 + r() * 2);
      }
    },
  },
  steel_dark: { base: [64, 69, 78], vary: 0.25, octaves: [[2, 1], [8, 0.5], [64, 0.3]] },
  rust: {
    base: [128, 70, 42], vary: 0.6, octaves: [[3, 1], [12, 0.8], [48, 0.6], [128, 0.4]],
    detail: (ctx, s) => {
      const r = rng(5);
      for (let i = 0; i < 40; i++) {
        ctx.fillStyle = `rgba(60,72,84,${0.25 + r() * 0.35})`; // remaining paint flakes
        const w = s * (0.05 + r() * 0.2);
        ctx.fillRect(r() * s, r() * s, w, w * (0.3 + r()));
      }
    },
  },
  rubber: { base: [30, 31, 34], vary: 0.2, octaves: [[8, 1], [64, 0.5]] },
  wood: {
    base: [120, 86, 58], vary: 0.3, octaves: [[2, 1], [128, 0.3]],
    detail: (ctx, s) => {
      const r = rng(3);
      for (let i = 0; i < 70; i++) {
        ctx.strokeStyle = `rgba(40,22,10,${0.08 + r() * 0.12})`;
        ctx.lineWidth = 1 + r() * 2;
        const y = r() * s;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.bezierCurveTo(s * 0.3, y + (r() - 0.5) * 12, s * 0.7, y + (r() - 0.5) * 12, s, y);
        ctx.stroke();
      }
    },
  },
  paper: {
    base: [214, 206, 186], vary: 0.12, octaves: [[4, 1], [64, 0.4]],
    detail: (ctx, s) => {
      ctx.fillStyle = 'rgba(30,30,40,0.35)'; // handwriting-like lines
      for (let y = s * 0.15; y < s * 0.9; y += s * 0.09) ctx.fillRect(s * 0.1, y, s * (0.5 + ((y * 7) % 30) / 100), s / 90);
    },
  },
  tarp: { base: [44, 58, 76], vary: 0.3, octaves: [[3, 1], [24, 0.6], [128, 0.3]] },
  crate: {
    base: [82, 92, 70], vary: 0.3, octaves: [[3, 1], [24, 0.5], [128, 0.3]],
    detail: (ctx, s) => {
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = s / 100;
      ctx.strokeRect(s * 0.06, s * 0.06, s * 0.88, s * 0.88);
      ctx.fillStyle = 'rgba(230,225,210,0.35)';
      ctx.font = `700 ${s / 8}px "Chakra Petch", sans-serif`;
      ctx.fillText('NS-04', s * 0.18, s * 0.58);
    },
  },
  hazard: {
    base: [200, 140, 20], vary: 0.25, octaves: [[4, 1], [64, 0.4]],
    detail: (ctx, s) => {
      ctx.fillStyle = 'rgba(15,15,18,0.92)';
      for (let x = -s; x < s * 2; x += s / 2) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + s / 4, 0);
        ctx.lineTo(x + s / 4 + s / 2, s);
        ctx.lineTo(x + s / 2, s);
        ctx.fill();
      }
    },
  },
  cork: { base: [150, 104, 64], vary: 0.4, octaves: [[16, 1], [128, 0.8]] },
  notice: {
    // A NEXUS curfew notice pasted on the wall, then tagged over by Null Sector (story prop).
    base: [190, 184, 172], vary: 0.18, octaves: [[4, 1], [64, 0.4]],
    detail: (ctx, s) => {
      ctx.fillStyle = '#7a1238';
      ctx.fillRect(0, 0, s, s * 0.2);
      ctx.fillStyle = '#f4e9ee';
      ctx.font = `700 ${s * 0.12}px "Chakra Petch", sans-serif`;
      ctx.fillText('NEXUS', s * 0.08, s * 0.15);
      ctx.fillStyle = 'rgba(40,20,30,0.85)';
      ctx.font = `700 ${s * 0.075}px "Chakra Petch", sans-serif`;
      ctx.fillText('CURFEW NOTICE', s * 0.08, s * 0.33);
      ctx.font = `500 ${s * 0.045}px "JetBrains Mono", monospace`;
      for (let i = 0; i < 7; i++) ctx.fillRect(s * 0.08, s * (0.4 + i * 0.065), s * (0.5 + ((i * 37) % 30) / 100), s * 0.018);
      // the tag: a cyan slash and "NS" sprayed across
      ctx.save();
      ctx.translate(s * 0.5, s * 0.62);
      ctx.rotate(-0.35);
      ctx.shadowColor = 'rgba(34,227,255,0.9)';
      ctx.shadowBlur = s * 0.03;
      ctx.fillStyle = 'rgba(34,227,255,0.92)';
      ctx.font = `700 ${s * 0.3}px "Chakra Petch", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText('N//S', 0, 0);
      ctx.restore();
    },
  },
  fabric: {
    // hammock canvas: a coarse weave
    base: [150, 128, 104], vary: 0.25, octaves: [[4, 1], [32, 0.5]],
    detail: (ctx, s) => {
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      for (let i = 0; i < s; i += 4) {
        ctx.fillRect(i, 0, 1, s);
        ctx.fillRect(0, i, s, 1);
      }
    },
  },
  water: { base: [20, 26, 32], vary: 0.3, octaves: [[3, 1], [16, 0.5]] },
  tally: {
    // scratched day-count on concrete: groups of five, the last one unfinished
    base: [118, 121, 128], vary: 0.4, octaves: [[4, 1], [32, 0.5]],
    detail: (ctx, s) => {
      ctx.strokeStyle = 'rgba(225,225,230,0.8)';
      ctx.lineWidth = s / 90;
      ctx.lineCap = 'round';
      const h = s * 0.5;
      for (let g = 0; g < 6; g++) {
        const x0 = s * 0.06 + g * s * 0.155;
        const y0 = g < 3 ? s * 0.1 : s * 0.55;
        const gx = g < 3 ? x0 : x0 - s * 0.465;
        const n = g === 5 ? 3 : 4;
        for (let k = 0; k < n; k++) {
          ctx.beginPath();
          ctx.moveTo(gx + k * s * 0.028, y0);
          ctx.lineTo(gx + k * s * 0.028 + s * 0.004, y0 + h * 0.62);
          ctx.stroke();
        }
        if (g < 5) {
          ctx.beginPath();
          ctx.moveTo(gx - s * 0.015, y0 + h * 0.5);
          ctx.lineTo(gx + s * 0.1, y0 + h * 0.1);
          ctx.stroke();
        }
      }
    },
  },
  // ---------------------------------------------------------------- the Data Center
  floor_tile: {
    // raised-floor tiles, 0.6 m, laminate worn grey, one of the four perforated for cold air
    base: [150, 156, 166], vary: 0.26, octaves: [[4, 1], [16, 0.6], [128, 0.5]],
    detail: (ctx, s) => {
      const r = rng(21);
      const t = s / 2;
      for (let k = 0; k < 4; k++) {
        ctx.fillStyle = `rgba(${r() > 0.5 ? '255,255,255' : '0,0,0'},${0.03 + r() * 0.05})`;
        ctx.fillRect((k % 2) * t, Math.floor(k / 2) * t, t, t);
      }
      ctx.fillStyle = 'rgba(0,0,0,0.42)';
      for (let y = 1; y < 14; y++) for (let x = 1; x < 14; x++) ctx.fillRect(t + (x * t) / 14.5, (y * t) / 14.5, t / 34, t / 34);
      ctx.strokeStyle = 'rgba(14,17,22,0.85)';
      ctx.lineWidth = Math.max(2, s / 150);
      for (const p of [0, t, s]) {
        ctx.beginPath();
        ctx.moveTo(p, 0);
        ctx.lineTo(p, s);
        ctx.moveTo(0, p);
        ctx.lineTo(s, p);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(40,46,56,0.22)'; // scuffs from years of trolleys
      for (let i = 0; i < 26; i++) {
        ctx.lineWidth = 1 + r() * 2;
        const x = r() * s;
        const y = r() * s;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (r() - 0.5) * s * 0.3, y + (r() - 0.5) * s * 0.08);
        ctx.stroke();
      }
    },
  },
  panel_wall: {
    // NEXUS cladding: thin pale panels, clean joints, grime near the bottom edge of each
    base: [166, 174, 186], vary: 0.14, octaves: [[3, 1], [16, 0.5], [128, 0.3]],
    detail: (ctx, s) => {
      ctx.strokeStyle = 'rgba(20,24,30,0.6)';
      ctx.lineWidth = Math.max(1.5, s / 220);
      ctx.strokeRect(0, 0, s, s);
      ctx.strokeStyle = 'rgba(255,255,255,0.25)';
      ctx.lineWidth = 1;
      ctx.strokeRect(s / 128, s / 128, s - s / 64, s - s / 64);
      const r = rng(8);
      for (let i = 0; i < 12; i++) {
        const x = r() * s;
        const len = s * (0.1 + r() * 0.35);
        const g = ctx.createLinearGradient(0, 0, 0, len);
        g.addColorStop(0, 'rgba(50,58,70,0.22)');
        g.addColorStop(1, 'rgba(50,58,70,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x, 0, 2 + r() * (s / 90), len);
      }
    },
  },
  rack_front: { base: [40, 43, 49], vary: 0.2, octaves: [[8, 1]], detail: (ctx, s) => [1, 0, 2, 3].forEach((kind, i) => drawRackFront(ctx, (i * s) / 4, s / 4, s, kind, 31 + i * 17)) },
  rack_back: {
    // bundles of cables between the posts
    base: [34, 36, 41], vary: 0.3, octaves: [[8, 1], [64, 0.6]],
    detail: (ctx, s) => {
      const r = rng(77);
      const w = s / 4;
      const COLOURS = ['#2b2f36', '#3b424d', '#25406e', '#4d5663', '#1d2026', '#6b7480'];
      for (let i = 0; i < 4; i++) {
        const x = i * w;
        for (let k = 0; k < 34; k++) {
          ctx.strokeStyle = COLOURS[Math.floor(r() * COLOURS.length)]!;
          ctx.lineWidth = Math.max(1, s / 340);
          const side = r() > 0.5 ? 0.16 : 0.84;
          const y0 = r() * s;
          const x1 = x + w * (0.2 + r() * 0.6);
          ctx.beginPath();
          ctx.moveTo(x + w * (side + (r() - 0.5) * 0.12), 0);
          ctx.lineTo(x + w * (side + (r() - 0.5) * 0.12), y0);
          ctx.quadraticCurveTo(x + w * side, y0 + s * 0.05, x1, y0 + s * 0.03);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(120,128,142,0.55)';
        for (let y = s * 0.05; y < s; y += s * (0.05 + r() * 0.09)) ctx.fillRect(x + w * 0.3, y, w * 0.4, s * 0.012);
        ctx.fillStyle = '#4a4f58';
        ctx.fillRect(x, 0, w * 0.06, s);
        ctx.fillRect(x + w * 0.94, 0, w * 0.06, s);
        ctx.fillRect(x, 0, w, s * 0.025);
      }
    },
  },
  tape_shelf: {
    // six shelves of cartridges, spines out, some missing; coloured only in greys and dull blues
    base: [30, 33, 38], vary: 0.25, octaves: [[8, 1]],
    detail: (ctx, s) => {
      const r = rng(55);
      const rows = 12;
      const h = s / rows;
      for (let y = 0; y < rows; y++) {
        ctx.fillStyle = '#6a717c';
        ctx.fillRect(0, y * h + h * 0.88, s, h * 0.12);
        const n = 34;
        for (let k = 0; k < n; k++) {
          if (r() < 0.14) continue;
          const t = 70 + r() * 70;
          ctx.fillStyle = r() < 0.22 ? `rgb(${t * 0.55},${t * 0.75},${t * 1.15})` : `rgb(${t},${t + 4},${t + 10})`;
          const x = (k * s) / n;
          ctx.fillRect(x, y * h + h * 0.16, (s / n) * 0.82, h * 0.72);
          ctx.fillStyle = 'rgba(235,238,244,0.75)';
          ctx.fillRect(x + (s / n) * 0.12, y * h + h * 0.26, (s / n) * 0.55, h * 0.26);
        }
      }
      ctx.fillStyle = '#59606b';
      ctx.fillRect(0, 0, s * 0.02, s);
    },
  },
  cooler: {
    base: [158, 166, 176], vary: 0.2, octaves: [[3, 1], [12, 0.6], [64, 0.4]],
    detail: (ctx, s) => {
      ctx.strokeStyle = 'rgba(24,28,34,0.55)';
      ctx.lineWidth = Math.max(1.5, s / 200);
      ctx.strokeRect(0, 0, s, s);
      const r = rng(14);
      for (let i = 0; i < 18; i++) {
        ctx.fillStyle = `rgba(110,74,50,${0.05 + r() * 0.12})`; // rust bleeding from the seams
        ctx.fillRect(r() * s, 0, 2 + r() * s * 0.02, s * r() * 0.5);
      }
    },
  },
  pipe_wrap: {
    base: [172, 180, 190], vary: 0.3, octaves: [[6, 1], [32, 0.8], [128, 0.4]],
    detail: (ctx, s) => {
      ctx.fillStyle = 'rgba(30,34,42,0.4)';
      ctx.fillRect(0, 0, s, s * 0.05);
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fillRect(0, s * 0.05, s, s * 0.03);
    },
  },
  whiteboard: { base: [205, 210, 218], vary: 0.06, octaves: [[4, 1]] },
  sec_panel: {
    // NEXUS's own building: lacquered white panels, hairline joints, almost no wear
    base: [203, 208, 216], vary: 0.05, octaves: [[2, 1], [64, 0.3]],
    detail: (ctx, s) => {
      const g = ctx.createLinearGradient(0, 0, s, 0); // a soft sheen across each panel
      g.addColorStop(0, 'rgba(255,255,255,0.10)');
      g.addColorStop(0.5, 'rgba(255,255,255,0)');
      g.addColorStop(1, 'rgba(20,26,36,0.08)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, s, s);
      ctx.fillStyle = 'rgba(24,28,36,0.7)';
      ctx.fillRect(0, 0, Math.max(1.5, s / 260), s);
      ctx.fillRect(0, 0, s, Math.max(1.5, s / 400));
      ctx.fillStyle = 'rgba(24,28,36,0.35)';
      ctx.fillRect(0, s * 0.54, s, Math.max(1, s / 512));
      const r = rng(3);
      for (let i = 0; i < 5; i++) {
        ctx.fillStyle = `rgba(60,66,78,${0.03 + r() * 0.05})`; // scuffs at trolley height
        ctx.fillRect(r() * s, s * (0.86 + r() * 0.1), s * (0.05 + r() * 0.2), 1 + r() * 2);
      }
    },
  },
  sec_floor: {
    // dark polished stone in large slabs
    base: [74, 78, 88], vary: 0.22, octaves: [[3, 1], [9, 0.8], [40, 0.5]],
    detail: (ctx, s) => {
      const r = rng(12);
      for (let i = 0; i < 260; i++) {
        ctx.fillStyle = `rgba(${r() > 0.6 ? '210,216,230' : '20,22,28'},${0.05 + r() * 0.12})`;
        ctx.fillRect(r() * s, r() * s, 1 + r() * 2, 1 + r() * 2);
      }
      ctx.strokeStyle = 'rgba(8,10,14,0.8)';
      ctx.lineWidth = Math.max(1.5, s / 256);
      for (const p of [0, s / 2]) {
        ctx.beginPath();
        ctx.moveTo(p, 0);
        ctx.lineTo(p, s);
        ctx.moveTo(0, p);
        ctx.lineTo(s, p);
        ctx.stroke();
      }
    },
  },
  locker_front: {
    // four lockers side by side: vents, a card slot, a handle, one number each
    base: [104, 112, 126], vary: 0.12, octaves: [[4, 1], [32, 0.4]],
    detail: (ctx, s) => {
      const w = s / 4;
      for (let i = 0; i < 4; i++) {
        const x = i * w;
        ctx.strokeStyle = 'rgba(14,17,23,0.85)';
        ctx.lineWidth = Math.max(2, s / 200);
        ctx.strokeRect(x + 1, 1, w - 2, s - 2);
        ctx.strokeRect(x + w * 0.05, s * 0.03, w * 0.9, s * 0.93);
        ctx.fillStyle = 'rgba(10,12,18,0.7)';
        for (let k = 0; k < 6; k++) ctx.fillRect(x + w * 0.24, s * (0.09 + k * 0.018), w * 0.52, s * 0.007);
        ctx.fillStyle = '#d5dae2';
        ctx.fillRect(x + w * 0.3, s * 0.25, w * 0.4, s * 0.045);
        ctx.fillStyle = '#2a3040';
        ctx.fillRect(x + w * 0.34, s * 0.266, w * (0.18 + (i % 3) * 0.05), s * 0.008);
        ctx.fillRect(x + w * 0.8, s * 0.47, w * 0.06, s * 0.09);
        ctx.fillStyle = 'rgba(255,255,255,0.18)';
        ctx.fillRect(x + w * 0.05, s * 0.03, w * 0.03, s * 0.93);
      }
    },
  },
  asphalt: {
    // wet road: patched, cracked, and darker where the water stands
    base: [66, 70, 80], vary: 0.42, octaves: [[2, 1], [5, 0.9], [48, 0.6]],
    detail: (ctx, s) => {
      const r = rng(21);
      for (let i = 0; i < 900; i++) {
        ctx.fillStyle = `rgba(${r() > 0.5 ? '170,180,200' : '10,12,16'},${0.05 + r() * 0.12})`;
        ctx.fillRect(r() * s, r() * s, 1 + r() * 1.6, 1 + r() * 1.6);
      }
      for (let i = 0; i < 46; i++) { // standing water: many soft patches, no edges
        const [x, y, a] = [r() * s, r() * s, s * (0.06 + r() * 0.16)];
        for (const dx of [-s, 0, s]) for (const dy of [-s, 0, s]) { // puddles run over the tile's edge
          const g = ctx.createRadialGradient(x + dx, y + dy, a * 0.3, x + dx, y + dy, a);
          g.addColorStop(0, 'rgba(14,18,30,0.2)');
          g.addColorStop(1, 'rgba(14,18,30,0)');
          ctx.fillStyle = g;
          ctx.fillRect(x + dx - a, y + dy - a, a * 2, a * 2);
        }
      }
      ctx.strokeStyle = 'rgba(8,10,14,0.6)';
      ctx.lineWidth = Math.max(1, s / 420);
      for (let i = 0; i < 5; i++) {
        let [x, y] = [s * (0.1 + r() * 0.8), s * (0.1 + r() * 0.8)];
        ctx.beginPath();
        ctx.moveTo(x, y);
        for (let k = 0; k < 7; k++) ctx.lineTo((x += (r() - 0.5) * s * 0.09), (y += (r() - 0.3) * s * 0.06));
        ctx.stroke();
      }
    },
  },
  brick: {
    base: [112, 92, 86], vary: 0.3, octaves: [[3, 1], [28, 0.5]],
    detail: (ctx, s) => {
      const r = rng(6);
      const [cols, rows] = [6, 16];
      const [w, h] = [s / cols, s / rows];
      for (let y = 0; y < rows; y++) for (let x = -1; x < cols; x++) {
        const v = r();
        ctx.fillStyle = v > 0.8 ? 'rgba(180,150,140,0.16)' : v < 0.25 ? 'rgba(20,14,16,0.34)' : 'rgba(70,40,36,0.10)';
        const px = (x + (y % 2) * 0.5) * w;
        ctx.fillRect(px, y * h, w, h);
        if (x === -1) ctx.fillRect(px + s, y * h, w, h); // the half brick comes back on the other side
      }
      ctx.fillStyle = 'rgba(24,24,30,0.72)';
      const j = Math.max(1.5, s / 220);
      for (let y = 0; y < rows; y++) {
        ctx.fillRect(0, y * h, s, j);
        for (let x = 0; x < cols; x++) ctx.fillRect((x + (y % 2) * 0.5) * w, y * h, j, h);
      }
    },
  },
  shutter: {
    // roller shutter: ribs, a little rust, a tag somebody painted over
    base: [118, 124, 134], vary: 0.22, octaves: [[3, 1], [20, 0.5]],
    detail: (ctx, s) => {
      const n = 12;
      for (let i = 0; i < n; i++) {
        const y = (i * s) / n;
        const g = ctx.createLinearGradient(0, y, 0, y + s / n);
        g.addColorStop(0, 'rgba(10,12,16,0.62)');
        g.addColorStop(0.18, 'rgba(235,240,250,0.2)');
        g.addColorStop(0.7, 'rgba(20,24,30,0.06)');
        g.addColorStop(1, 'rgba(10,12,16,0.4)');
        ctx.fillStyle = g;
        ctx.fillRect(0, y, s, s / n);
      }
      const r = rng(17);
      for (let i = 0; i < 26; i++) {
        ctx.fillStyle = `rgba(120,64,34,${0.08 + r() * 0.2})`;
        ctx.fillRect(r() * s, r() * s, 1 + r() * 3, s * (0.02 + r() * 0.08));
      }
    },
  },
  // ---------------------------------------------------------------- the NEXUS Mainframe
  marble: { base: [44, 44, 50], vary: 0.3, octaves: [[3, 1], [12, 0.6], [64, 0.3]], detail: (ctx, s) => marbleVeins(ctx, s, 7, 5) },
  marble_floor: {
    base: [32, 32, 37], vary: 0.3, octaves: [[2, 1], [7, 0.7], [64, 0.3]],
    detail: (ctx, s) => {
      marbleVeins(ctx, s, 9, 23);
      ctx.fillStyle = 'rgba(8,8,10,0.85)'; // hairline joints, 1.6 m slabs
      const j = Math.max(1, s / 420);
      for (const p of [0, s / 2]) {
        ctx.fillRect(p, 0, j, s);
        ctx.fillRect(0, p, s, j);
      }
    },
  },
  enamel: {
    // lacquer on metal, warm white, in tall sheets
    base: [212, 207, 196], vary: 0.045, octaves: [[2, 1], [48, 0.3]],
    detail: (ctx, s) => {
      const g = ctx.createLinearGradient(0, 0, s, 0);
      g.addColorStop(0, 'rgba(255,250,236,0.12)');
      g.addColorStop(0.5, 'rgba(255,250,236,0)');
      g.addColorStop(1, 'rgba(60,48,26,0.06)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, s, s);
      ctx.fillStyle = 'rgba(84,70,44,0.62)';
      ctx.fillRect(0, 0, Math.max(1, s / 380), s);
      ctx.fillRect(0, 0, s, Math.max(1, s / 760));
      ctx.fillStyle = 'rgba(255,252,242,0.5)';
      ctx.fillRect(Math.max(1, s / 380), 0, Math.max(1, s / 512), s);
    },
  },
  gold: {
    // brushed brass, warm, with a few darker passes
    base: [202, 156, 82], vary: 0.2, octaves: [[2, 1], [9, 0.5], [128, 0.3]],
    detail: (ctx, s) => {
      const r = rng(19);
      for (let i = 0; i < 260; i++) {
        ctx.fillStyle = `rgba(${r() > 0.5 ? '255,236,190' : '60,38,10'},${0.03 + r() * 0.06})`;
        ctx.fillRect(0, r() * s, s, 1 + r() * 1.6);
      }
    },
  },
  mf_ceiling: {
    // hexagons of dark felt, one period of the pattern
    base: [62, 60, 58], vary: 0.18, octaves: [[4, 1], [64, 0.5]],
    detail: (ctx, s) => {
      const [a, w] = [1 / 3, 0.5]; // side and width of a hexagon, in tiles
      ctx.strokeStyle = 'rgba(8,8,8,0.9)';
      ctx.lineWidth = Math.max(1.5, s / 128);
      const hex = (cx: number, cy: number) => {
        ctx.beginPath();
        for (let k = 0; k <= 6; k++) ctx.lineTo((cx + (Math.sin((k * Math.PI) / 3) * w) / Math.sqrt(3)) * s, (cy + Math.cos((k * Math.PI) / 3) * a) * s);
        ctx.stroke();
      };
      for (let y = -1; y <= 3; y++) for (let x = -1; x <= 3; x++) hex((x + (y & 1 ? 0.5 : 0)) * w, y * a * 1.5);
    },
  },
  mf_cabinet: { base: [206, 201, 190], vary: 0.05, octaves: [[3, 1], [48, 0.3]], detail: (ctx, s) => [0, 1, 2].forEach((k) => drawCabinet(ctx, (k * s) / 3, s / 3, s, k)) },
  mf_cabinet_off: { base: [206, 201, 190], vary: 0.05, octaves: [[3, 1], [48, 0.3]], detail: (ctx, s) => [0, 1, 2].forEach((k) => drawCabinet(ctx, (k * s) / 3, s / 3, s, k, 'off')) },
  mf_cabinet_wren: { base: [206, 201, 190], vary: 0.05, octaves: [[3, 1], [48, 0.3]], detail: (ctx, s) => [0, 1, 2].forEach((k) => drawCabinet(ctx, (k * s) / 3, s / 3, s, k, 'wren')) },
  row_end: {
    // the seven row ends: a big thin number, and what the row does
    base: [206, 201, 190], vary: 0.05, octaves: [[3, 1], [48, 0.3]],
    detail: (ctx, s) => {
      const w = s / 7;
      const WORDS = ['DOORS', 'ROADS', 'EYES', 'CURFEW', 'SLEEP', 'NAMES', 'RESERVED'];
      ctx.textAlign = 'center';
      for (let k = 0; k < 7; k++) {
        ctx.fillStyle = 'rgba(66,54,32,0.92)';
        ctx.save(); // the texture is wider than it is high: letters are drawn narrower to come out right
        ctx.translate(k * w + w / 2, 0);
        ctx.scale(2.5 / 5.88, 1);
        ctx.font = `500 ${s * 0.15}px "Chakra Petch", sans-serif`;
        ctx.fillText(`0${k + 1}`, 0, s * 0.19);
        ctx.font = `600 ${s * 0.036}px "JetBrains Mono", monospace`;
        ctx.fillText(WORDS[k]!, 0, s * 0.89);
        ctx.restore();
      }
    },
  },
  carpet: {
    base: [70, 71, 80], vary: 0.3, octaves: [[4, 1], [128, 1.2]],
    detail: (ctx, s) => {
      ctx.fillStyle = 'rgba(186,146,78,0.22)'; // one thin woven line a tile
      ctx.fillRect(0, s * 0.5, s, Math.max(1, s / 220));
    },
  },
  frame_block: {
    // a telephone distribution frame: columns of terminal blocks, thousands of wires in four colours
    base: [126, 122, 112], vary: 0.14, octaves: [[4, 1], [32, 0.4]],
    detail: (ctx, s) => {
      const r = rng(41);
      ctx.fillStyle = 'rgba(16,18,24,0.88)';
      ctx.fillRect(0, 0, s, s);
      for (let c = 0; c < 8; c++) {
        const x = (c * s) / 8;
        ctx.fillStyle = '#8d8778';
        ctx.fillRect(x + s * 0.012, s * 0.03, s * 0.04, s * 0.93);
        for (let k = 0; k < 40; k++) {
          ctx.fillStyle = k % 10 === 0 ? '#d8d2bf' : 'rgba(30,30,34,0.7)';
          ctx.fillRect(x + s * 0.016, s * (0.04 + k * 0.023), s * 0.032, s * 0.007);
        }
        for (let k = 0; k < 46; k++) {
          ctx.strokeStyle = ['rgba(196,150,62,0.7)', 'rgba(92,140,190,0.65)', 'rgba(170,74,60,0.6)', 'rgba(186,190,184,0.5)'][Math.floor(r() * 4)]!;
          ctx.lineWidth = Math.max(0.8, s / 620);
          const [y0, y1] = [s * (0.04 + r() * 0.9), s * (0.04 + r() * 0.9)];
          ctx.beginPath();
          ctx.moveTo(x + s * 0.052, y0);
          ctx.bezierCurveTo(x + s * (0.07 + r() * 0.04), y0, x + s * (0.07 + r() * 0.04), y1, x + s * 0.125, y1);
          ctx.stroke();
        }
      }
      ctx.fillStyle = '#5c6470';
      ctx.fillRect(0, 0, s, s * 0.022);
      ctx.fillRect(0, s * 0.975, s, s * 0.025);
    },
  },
};


const cache = new Map<string, THREE.CanvasTexture>();

/** Interim albedo texture for a surface kind, at most `size` px. Cached per kind and size. */
export function surfaceTexture(kind: SurfaceKind, size: number): THREE.CanvasTexture {
  const key = `${kind}@${size}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const recipe = RECIPES[kind];
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  const n = fbm(size, kind.length * 977 + size, recipe.octaves);
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < n.length; i++) {
    const m = 1 - recipe.vary / 2 + n[i]! * recipe.vary;
    img.data[i * 4] = Math.min(255, recipe.base[0] * m);
    img.data[i * 4 + 1] = Math.min(255, recipe.base[1] * m);
    img.data[i * 4 + 2] = Math.min(255, recipe.base[2] * m);
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  recipe.detail?.(ctx, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false; // glTF UVs put v = 0 at the top: without this, printed surfaces render upside down
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  const tile = TILE_METRES[kind];
  const [tw, th] = Array.isArray(tile) ? tile : [tile, tile];
  tex.repeat.set(1 / tw, 1 / th);
  tex.anisotropy = 4;
  cache.set(key, tex);
  return tex;
}

/** Frees every surface texture (travelling between locations: only one location stays in memory). */
export function releaseSurfaceTextures(): void {
  for (const t of cache.values()) t.dispose();
  cache.clear();
}

export function isSurfaceKind(name: string): name is SurfaceKind {
  return name in RECIPES;
}
