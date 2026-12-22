/**
 * Printed and lit signs of the Data Center, drawn to small canvases. `sign_<id>` planes in
 * the bake name them. Legible from 3 m on Low (ART_BIBLE section 7); invented names only.
 */
import * as THREE from 'three';
import { PALETTE } from '../../kit/palette';

export interface Sign {
  texture: THREE.CanvasTexture;
  /** Brightness multiplier (the signs are unlit): lit signs over 1, print under 1. */
  level: number;
  transparent: boolean;
}

const COLD = '#cfe3ff';

export function signTexture(id: string): Sign {
  if (id.startsWith('row_')) return rowLetter(id.charAt(4).toUpperCase());
  const board = id === 'whiteboard';
  const c = document.createElement('canvas');
  const tall = id.startsWith('aisle_');
  c.width = 512;
  c.height = board ? 284 : tall ? 218 : id === 'datacenter' || id === 'security' ? 118 : id === 'tape' ? 102 : 146;
  const ctx = c.getContext('2d')!;
  const [w, h] = [c.width, c.height];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let level = 1.15;
  if (board) {
    level = 0.42;
    ctx.fillStyle = '#d4dae3';
    ctx.fillRect(0, 0, w, h);
    drawWhiteboard(ctx);
  } else if (tall) {
    ctx.fillStyle = '#0c1826';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = COLD;
    ctx.font = '700 150px "Chakra Petch", sans-serif';
    ctx.fillText(id.slice(-1).toUpperCase(), 110, h / 2 + 8);
    ctx.textAlign = 'left';
    ctx.font = '600 46px "Chakra Petch", sans-serif';
    ctx.fillText(id.endsWith('b') ? 'COLD AISLE' : 'HOT AISLE', 205, 82);
    ctx.font = '500 30px "JetBrains Mono", monospace';
    ctx.fillStyle = 'rgba(207,227,255,0.7)';
    ctx.fillText(id.endsWith('a') ? 'racks 01-40' : id.endsWith('b') ? 'racks 21-60' : 'racks 41-80', 205, 136);
    level = 0.95;
  } else if (id === 'hideout') {
    // Null Sector's own mark on the way home: hand-lettered, cyan
    ctx.fillStyle = '#07141a';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = PALETTE.cyan;
    ctx.font = '700 56px "Chakra Petch", sans-serif';
    ctx.fillText('N//S  way home', w / 2, h / 2 + 4);
  } else {
    const amber = id === 'security';
    ctx.fillStyle = amber ? '#1d1202' : '#0a1420';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = amber ? PALETTE.amber : COLD;
    ctx.font = `700 ${id === 'datacenter' ? 42 : 40}px "Chakra Petch", sans-serif`;
    ctx.fillText(id === 'datacenter' ? 'SECTOR 9 DATA CENTER' : amber ? 'SECURITY FACILITY' : 'TAPE ARCHIVE', w / 2, h * 0.42);
    ctx.font = '500 20px "JetBrains Mono", monospace';
    ctx.globalAlpha = 0.75;
    ctx.fillText(id === 'datacenter' ? 'authorised personnel only' : amber ? 'NEXUS staff, clearance 3' : 'offline storage', w / 2, h * 0.78);
    ctx.globalAlpha = 1;
  }
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false; // glTF UVs (see screens.ts)
  return { texture, level, transparent: false };
}

/** The big stencilled letter on the end of a row of racks: printed, so it only catches the light. */
function rowLetter(letter: string): Sign {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 118px "Chakra Petch", sans-serif';
  ctx.fillText(letter, 64, 70);
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false;
  return { texture, level: 0.3, transparent: true };
}

/** The last shift's plan, in marker: the same words as the whiteboard's reading text. */
function drawWhiteboard(ctx: CanvasRenderingContext2D): void {
  ctx.textAlign = 'left';
  ctx.fillStyle = '#28364f';
  ctx.font = '700 32px "Chakra Petch", sans-serif';
  ctx.fillText('NIGHT SHIFT', 26, 36);
  ctx.font = '500 21px "JetBrains Mono", monospace';
  ['1. free space on store-03', '2. copy archive to tape', '3. who renamed the logs??', '4. find Oren'].forEach((s, i) => ctx.fillText(s, 26, 86 + i * 38));
  ctx.strokeStyle = '#28364f';
  ctx.lineWidth = 3;
  ctx.beginPath(); // items 1 and 2 ticked off
  ctx.moveTo(24, 88);
  ctx.lineTo(330, 84);
  ctx.stroke();
  // a rough plan of the hall: four rows and the glass vault, circled hard
  for (let r = 0; r < 4; r++) ctx.strokeRect(372 + r * 27, 100, 13, 140);
  ctx.strokeRect(388, 52, 68, 30);
  ctx.strokeStyle = '#a3213f';
  ctx.beginPath();
  ctx.ellipse(422, 67, 56, 30, -0.1, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#a3213f';
  ctx.font = '700 20px "JetBrains Mono", monospace';
  ctx.fillText("DON'T", 392, 24);
  ctx.fillStyle = '#28364f';
  ctx.fillText('back 06:00. promise.', 26, 252);
}
