/**
 * Small textures drawn in code at load time. Code-made, so there is nothing to license.
 * Sizes are clamped to the active quality preset's max texture size.
 */
import * as THREE from 'three';
import { PALETTE } from './palette';

function canvas(size: number, h = size): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  return [c, ctx];
}

/** Deterministic PRNG so textures look identical on every run. */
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

function grime(ctx: CanvasRenderingContext2D, w: number, h: number, amount: number, seed: number): void {
  const r = rng(seed);
  for (let i = 0; i < amount; i++) {
    const x = r() * w;
    const y = r() * h;
    const rad = 2 + r() * w * 0.06;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    const a = 0.04 + r() * 0.08;
    g.addColorStop(0, r() > 0.5 ? `rgba(0,0,0,${a})` : `rgba(90,100,120,${a * 0.5})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
}

function finish(c: HTMLCanvasElement, repeat = false): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 1;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  return tex;
}

/** Steel floor plates with seams, bolts, a worn walking line and hazard edging. */
export function floorTexture(size: number): THREE.CanvasTexture {
  const [c, ctx] = canvas(size);
  const s = size / 256;
  ctx.fillStyle = '#1a1e26';
  ctx.fillRect(0, 0, size, size);
  grime(ctx, size, size, 140, 7);
  // worn path down the middle
  const wear = ctx.createLinearGradient(0, 0, size, 0);
  wear.addColorStop(0.3, 'rgba(255,255,255,0)');
  wear.addColorStop(0.5, 'rgba(160,175,195,0.07)');
  wear.addColorStop(0.7, 'rgba(255,255,255,0)');
  ctx.fillStyle = wear;
  ctx.fillRect(0, 0, size, size);
  // plate seams
  ctx.strokeStyle = 'rgba(0,0,0,0.75)';
  ctx.lineWidth = 2 * s;
  for (const p of [0, 128, 256]) {
    ctx.beginPath();
    ctx.moveTo(p * s, 0);
    ctx.lineTo(p * s, size);
    ctx.moveTo(0, p * s);
    ctx.lineTo(size, p * s);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(120,135,155,0.12)';
  ctx.lineWidth = 1 * s;
  for (const p of [2, 130]) {
    ctx.beginPath();
    ctx.moveTo(p * s, 0);
    ctx.lineTo(p * s, size);
    ctx.moveTo(0, p * s);
    ctx.lineTo(size, p * s);
    ctx.stroke();
  }
  // bolts
  ctx.fillStyle = 'rgba(140,150,170,0.35)';
  for (const bx of [10, 118, 138, 246]) {
    for (const by of [10, 118, 138, 246]) {
      ctx.beginPath();
      ctx.arc(bx * s, by * s, 2.2 * s, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // hazard stripes at the outer edges (u = 0 and u = 1 map to the walls)
  for (const edge of [0, size - 14 * s]) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(edge, 0, 14 * s, size);
    ctx.clip();
    ctx.fillStyle = 'rgba(255,176,32,0.45)';
    for (let y = -24 * s; y < size + 24 * s; y += 24 * s) {
      ctx.beginPath();
      ctx.moveTo(edge, y);
      ctx.lineTo(edge + 14 * s, y + 12 * s);
      ctx.lineTo(edge + 14 * s, y + 24 * s);
      ctx.lineTo(edge, y + 12 * s);
      ctx.fill();
    }
    ctx.restore();
  }
  return finish(c, true);
}

/** Concrete wall panels with vents, stencil numbers and water stains. */
export function wallTexture(size: number): THREE.CanvasTexture {
  const [c, ctx] = canvas(size);
  const s = size / 256;
  ctx.fillStyle = PALETTE.concrete;
  ctx.fillRect(0, 0, size, size);
  grime(ctx, size, size, 180, 11);
  // water stains running down
  const r = rng(3);
  for (let i = 0; i < 9; i++) {
    const x = r() * size;
    const g = ctx.createLinearGradient(0, 0, 0, size * (0.4 + r() * 0.6));
    g.addColorStop(0, 'rgba(0,0,0,0.35)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, (2 + r() * 6) * s, size);
  }
  // panel seams
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.lineWidth = 2 * s;
  ctx.strokeRect(1 * s, 1 * s, size - 2 * s, size - 2 * s);
  ctx.beginPath();
  ctx.moveTo(0, 150 * s);
  ctx.lineTo(size, 150 * s);
  ctx.stroke();
  // vent slats
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  for (let i = 0; i < 6; i++) ctx.fillRect(170 * s, (175 + i * 9) * s, 64 * s, 4 * s);
  // stencil sector marking
  ctx.fillStyle = 'rgba(200,210,225,0.09)';
  ctx.font = `700 ${15 * s}px "Chakra Petch", sans-serif`;
  ctx.fillText('S9-04', 18 * s, 206 * s);
  ctx.font = `500 ${7 * s}px "JetBrains Mono", monospace`;
  ctx.fillText('MAINT. ACCESS ONLY', 18 * s, 218 * s);
  return finish(c, true);
}

/** NEXUS propaganda screen. Magenta = NEXUS. */
export function nexusScreenTexture(width: number): THREE.CanvasTexture {
  const h = Math.round(width * 0.5625);
  const [c, ctx] = canvas(width, h);
  const s = width / 512;
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#2a0618');
  bg.addColorStop(1, '#0b0208');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, h);
  // hexagon emblem
  ctx.strokeStyle = PALETTE.magenta;
  ctx.lineWidth = 6 * s;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i - Math.PI / 2;
    const x = 120 * s + Math.cos(a) * 62 * s;
    const y = h / 2 + Math.sin(a) * 62 * s;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.fillStyle = PALETTE.magenta;
  ctx.beginPath();
  ctx.arc(120 * s, h / 2, 16 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = `700 ${64 * s}px "Chakra Petch", sans-serif`;
  ctx.fillText('NEXUS', 205 * s, h / 2 - 2 * s);
  ctx.font = `500 ${21 * s}px "JetBrains Mono", monospace`;
  ctx.fillStyle = '#ff9cc6';
  ctx.fillText('COMPLIANCE IS SAFETY', 207 * s, h / 2 + 34 * s);
  ctx.font = `500 ${14 * s}px "JetBrains Mono", monospace`;
  ctx.fillStyle = 'rgba(255,156,198,0.6)';
  ctx.fillText('CURFEW 22:00 // REPORT UNREGISTERED TERMINALS', 30 * s, h - 24 * s);
  // scanlines
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  for (let y = 0; y < h; y += 3 * s) ctx.fillRect(0, y, width, 1.2 * s);
  return finish(c);
}

/** Null Sector spray tag (cyan = allies), painted over the corridor wall. */
export function graffitiTexture(width: number): THREE.CanvasTexture {
  const h = Math.round(width * 0.5);
  const [c, ctx] = canvas(width, h);
  const s = width / 512;
  const r = rng(42);
  ctx.translate(width / 2, h / 2);
  ctx.rotate(-0.06);
  ctx.font = `700 ${86 * s}px "Chakra Petch", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // overspray
  ctx.shadowColor = 'rgba(34,227,255,0.9)';
  ctx.shadowBlur = 18 * s;
  ctx.fillStyle = 'rgba(34,227,255,0.85)';
  ctx.fillText('NULL//SECTOR', 0, 0);
  ctx.shadowBlur = 0;
  // drips
  ctx.fillStyle = 'rgba(34,227,255,0.6)';
  for (let i = 0; i < 14; i++) {
    const x = (r() - 0.5) * 420 * s;
    const len = (10 + r() * 50) * s;
    ctx.fillRect(x, 26 * s, 2.5 * s, len);
    ctx.beginPath();
    ctx.arc(x + 1.2 * s, 26 * s + len, 2.4 * s, 0, Math.PI * 2);
    ctx.fill();
  }
  // speckle
  for (let i = 0; i < 400; i++) {
    ctx.fillStyle = `rgba(34,227,255,${r() * 0.4})`;
    ctx.fillRect((r() - 0.5) * 480 * s, (r() - 0.5) * 140 * s, 1.5 * s, 1.5 * s);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.font = `500 ${18 * s}px "JetBrains Mono", monospace`;
  ctx.fillStyle = 'rgba(34,227,255,0.55)';
  ctx.fillText('the city remembers', 300 * s, h - 22 * s);
  return finish(c);
}

/** Soft radial glow used for light halos and dust motes (additive). */
export function haloTexture(size = 64): THREE.CanvasTexture {
  const [c, ctx] = canvas(size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
