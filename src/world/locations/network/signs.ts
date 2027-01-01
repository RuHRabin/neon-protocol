/** Signs of the Network District, drawn to small canvases. `sign_<id>` planes in the bake name them. */
import * as THREE from 'three';
import type { Sign } from '../datacenter/signs';

const COLOR: Readonly<Record<string, string>> = {
  noodles: '#ff8a3c', radio: '#5dffb0', exchange: '#6fa4ff', hotel: '#ff5546', lift: '#dfe9ff', info: '#22e3ff', eight: '#ffb020', vend: '#8db6ff',
};
const TITLE = '"Chakra Petch", sans-serif';
const MONO = '"JetBrains Mono", monospace';

/** Letters as a glowing tube: a soft wide stroke, a bright narrow one, a pale core. */
function neon(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, px: number, color: string, dim = 1): void {
  ctx.font = `700 ${px}px ${TITLE}`;
  ctx.lineJoin = 'round';
  for (const [w, a] of [[0.2, 0.14], [0.11, 0.28], [0.05, 1]] as const) {
    ctx.globalAlpha = a * dim;
    ctx.strokeStyle = color;
    ctx.lineWidth = px * w;
    ctx.strokeText(text, x, y);
  }
  ctx.globalAlpha = 0.9 * dim;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = px * 0.014;
  ctx.strokeText(text, x, y);
  ctx.globalAlpha = 1;
}

export function networkSign(full: string): Sign {
  const id = full === 'ad_after' ? full : full.replace(/_(b|\d)$/, '');
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  let level = 1.25;
  let transparent = false;
  const size = (w: number, h: number, ground: string | null) => {
    c.width = w;
    c.height = h;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    if (!ground) return;
    ctx.fillStyle = ground;
    ctx.fillRect(0, 0, w, h);
  };
  const paper = (x: number, y: number, w: number, h: number, turn: number, tone: string, lines: string[], px: number) => {
    ctx.save();
    ctx.translate(x + w / 2, y + h / 2);
    ctx.rotate(turn);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(-w / 2 + 3, -h / 2 + 4, w, h);
    ctx.fillStyle = tone;
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.fillStyle = '#27303f';
    lines.forEach((l, i) => {
      ctx.font = `${i ? 500 : 700} ${i ? px : px * 1.25}px ${i ? MONO : TITLE}`;
      ctx.fillText(l, 0, -h / 2 + px * 1.3 + i * px * 1.45, w - 12);
    });
    ctx.restore();
  };
  switch (id) {
    case 'noodles':
      size(512, 122, '#180b05');
      neon(ctx, 'NOODLES', 226, 64, 78, COLOR.noodles!);
      neon(ctx, 'II', 456, 60, 62, '#ffd08a');
      break;
    case 'radio':
      size(512, 92, '#04130c');
      neon(ctx, 'RADIO', 128, 48, 62, COLOR.radio!);
      neon(ctx, 'REPAIR', 366, 48, 62, COLOR.radio!);
      break;
    case 'exchange':
    case 'hotel': {
      const word = id === 'hotel' ? 'HOTEL' : 'EXCHANGE';
      size(112, id === 'hotel' ? 522 : 530, id === 'hotel' ? '#170504' : '#050a18');
      const step = (c.height - 24) / word.length;
      // one letter of the hotel has given up
      [...word].forEach((ch, i) => neon(ctx, ch, 56, 14 + step * (i + 0.5), step * 0.82, COLOR[id]!, id === 'hotel' && i === 3 ? 0.18 : 1));
      break;
    }
    case 'lift':
      size(256, 64, '#0b1018');
      neon(ctx, 'LIFT', 128, 34, 44, COLOR.lift!);
      break;
    case 'info':
      size(256, 61, '#031218');
      ctx.fillStyle = COLOR.info!;
      ctx.font = `700 36px ${TITLE}`;
      ctx.fillText('CITY INFO', 128, 33);
      break;
    case 'eight':
      size(205, 256, '#1a1002');
      ctx.strokeStyle = COLOR.eight!;
      ctx.lineWidth = 5;
      ctx.strokeRect(10, 10, 185, 236);
      ctx.fillStyle = COLOR.eight!;
      ctx.font = `700 190px ${TITLE}`;
      ctx.fillText('8', 102, 124);
      ctx.font = `500 20px ${MONO}`;
      ctx.fillText('JUNCTION', 102, 222);
      level = 1.15;
      break;
    case 'vend': {
      size(205, 384, '#0a1430');
      const cans = ['#ff6b57', '#ffc24d', '#5de0a0', '#7fb2ff', '#e8edf5'];
      for (let y = 0; y < 5; y++) for (let x = 0; x < 6; x++) {
        const empty = (x * 7 + y * 5) % 11 === 0;
        ctx.fillStyle = empty ? '#101c3c' : cans[(x + y * 2) % 5]!;
        ctx.fillRect(14 + x * 30, 58 + y * 50, 21, 36);
        if (!empty) {
          ctx.fillStyle = 'rgba(255,255,255,0.5)';
          ctx.fillRect(17 + x * 30, 60 + y * 50, 3, 32);
        }
        ctx.fillStyle = '#2b4a8c';
        ctx.fillRect(12, 96 + y * 50, 181, 4);
      }
      ctx.fillStyle = COLOR.vend!;
      ctx.font = `700 30px ${TITLE}`;
      ctx.fillText('COLD + HOT', 102, 28);
      ctx.fillStyle = '#02050c';
      ctx.fillRect(30, 322, 145, 42);
      level = 0.95;
      break;
    }
    case 'ad': {
      size(512, 282, '#22040f');
      const g = ctx.createLinearGradient(0, 0, 512, 282);
      g.addColorStop(0, '#ff2e88');
      g.addColorStop(0.55, '#8d1048');
      g.addColorStop(1, '#2a0514');
      ctx.fillStyle = g;
      ctx.fillRect(8, 8, 496, 266);
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      for (let y = 8; y < 274; y += 6) ctx.fillRect(8, y, 496, 2);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#fff3f8';
      ctx.font = `700 64px ${TITLE}`;
      ctx.fillText('SLEEP WELL.', 34, 92);
      ctx.font = `500 30px ${TITLE}`;
      ctx.fillText('WARDEN is awake for you.', 36, 150);
      ctx.font = `500 17px ${MONO}`;
      ctx.globalAlpha = 0.8;
      ctx.fillText('NEXUS // network restored: soon', 36, 238);
      ctx.globalAlpha = 1;
      ctx.lineWidth = 9;
      ctx.strokeStyle = '#ffd2e4';
      ctx.beginPath();
      for (let k = 0; k <= 6; k++) ctx.lineTo(438 + Math.cos((k * Math.PI) / 3 + Math.PI / 6) * 40, 200 + Math.sin((k * Math.PI) / 3 + Math.PI / 6) * 40);
      ctx.stroke();
      level = 1;
      break;
    }
    case 'ad_after': { // somebody else has the billboard now
      size(512, 282, '#071420');
      const g = ctx.createLinearGradient(0, 0, 512, 282);
      g.addColorStop(0, '#9fd4f2');
      g.addColorStop(0.55, '#5f9fce');
      g.addColorStop(1, '#e0b98a');
      ctx.fillStyle = g;
      ctx.fillRect(8, 8, 496, 266);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#04121e';
      ctx.font = `700 52px ${TITLE}`;
      ctx.fillText('good morning.', 34, 84);
      ctx.font = `500 27px ${TITLE}`;
      ctx.fillText('the lamps are back.', 36, 140);
      ctx.fillText('the doors are yours.', 36, 176);
      ctx.font = `500 17px ${MONO}`;
      ctx.globalAlpha = 0.75;
      ctx.fillText('this message was not approved', 36, 240);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#ffffff'; // a small bird, in chalk
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(392, 188);
      ctx.quadraticCurveTo(430, 214, 462, 176);
      ctx.quadraticCurveTo(440, 178, 424, 160);
      ctx.quadraticCurveTo(404, 150, 392, 188);
      ctx.moveTo(462, 176);
      ctx.lineTo(480, 170);
      ctx.moveTo(392, 188);
      ctx.lineTo(372, 164);
      ctx.moveTo(424, 206);
      ctx.lineTo(420, 224);
      ctx.moveTo(434, 206);
      ctx.lineTo(434, 224);
      ctx.stroke();
      level = 0.85;
      break;
    }
    case 'notices':
      size(512, 348, '#5b4229');
      paper(18, 16, 150, 146, -0.04, '#e9e3d2', ['LOST CAT', 'orange', 'answers to', 'anything'], 17);
      paper(186, 22, 146, 124, 0.03, '#d7e2ea', ['POWER CUT', 'mon to thu', 'or until', 'further notice'], 15);
      paper(350, 14, 142, 168, 0.02, '#f0d9c0', ['NO SIGNAL?', 'we don’t', 'know either', '— the exchange'], 15);
      paper(30, 186, 196, 140, 0.03, '#e7e7e0', ['LANGUAGE CLASS', 'postponed until', 'we can phone', 'the teacher'], 16);
      paper(252, 206, 232, 118, -0.02, '#e2d3d9', ['CURFEW 22:00', 'by order of WARDEN', '(crossed out, twice)'], 16);
      level = 0.72;
      break;
    case 'netmap': {
      size(512, 290, '#dfe3e6');
      ctx.strokeStyle = '#34507a';
      ctx.lineWidth = 4;
      const [ex, ey] = [250, 150];
      const boxes: [string, string, number, number][] = [['kiosk', '10.20.1.10', 84, 66], ['radio shop', '10.20.1.20', 84, 150], ['noodles', '10.20.1.30', 84, 234], ['junction-8', '10.20.8.8', 424, 90], ['lamps', '10.20.8.40', 424, 214]];
      for (const [, , x, y] of boxes) {
        ctx.beginPath();
        ctx.moveTo(ex, ey);
        ctx.lineTo(x, y);
        ctx.stroke();
      }
      for (const [name, ip, x, y] of [...boxes, ['exchange', '.1 and .1', ex, ey] as [string, string, number, number]]) {
        ctx.fillStyle = name === 'exchange' ? '#34507a' : '#ffffff';
        ctx.fillRect(x - 66, y - 24, 132, 48);
        ctx.strokeRect(x - 66, y - 24, 132, 48);
        ctx.fillStyle = name === 'exchange' ? '#ffffff' : '#1c2738';
        ctx.font = `700 19px ${TITLE}`;
        ctx.fillText(name, x, y - 8);
        ctx.font = `500 14px ${MONO}`;
        ctx.fillText(ip, x, y + 12);
      }
      ctx.fillStyle = '#b3261e'; // somebody has drawn on it
      ctx.font = `500 17px ${MONO}`;
      ctx.fillText('who is this?', 432, 36);
      ctx.strokeStyle = '#b3261e';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(424, 90, 82, 38, 0, 0, Math.PI * 2);
      ctx.stroke();
      level = 0.72;
      break;
    }
    case 'pinned':
      size(448, 256, '#7a5533');
      paper(14, 14, 128, 104, -0.05, '#efe9d8', ['PARTS', 'valves', 'more valves'], 15);
      paper(160, 22, 130, 88, 0.04, '#dbe6da', ['OWES ME', 'everybody'], 16);
      paper(306, 12, 128, 134, -0.02, '#e6dcea', ['104.6', 'she sings', 'at 04:10', 'every night'], 16);
      paper(30, 138, 236, 104, 0.02, '#f0e6cf', ['TO REACH ANOTHER SET:', 'know its name,', 'know the way, have a key'], 15);
      level = 0.62;
      break;
    case 'mark':
      size(128, 113, null);
      ctx.strokeStyle = 'rgba(226,232,240,0.85)';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath(); // a swan in chalk, four strokes
      ctx.moveTo(20, 74);
      ctx.quadraticCurveTo(62, 104, 104, 66);
      ctx.quadraticCurveTo(72, 72, 58, 58);
      ctx.moveTo(20, 74);
      ctx.quadraticCurveTo(48, 58, 38, 34);
      ctx.quadraticCurveTo(34, 18, 20, 26);
      ctx.stroke();
      level = 0.7;
      transparent = true;
      break;
    case 'liftmirror':
      size(384, 248, '#8a929d');
      ctx.fillStyle = 'rgba(20,26,36,0.75)';
      ctx.font = `700 30px ${TITLE}`;
      ctx.fillText('STREET LEVEL', 192, 44);
      ctx.font = `500 16px ${MONO}`;
      ctx.fillText('visitors: please don’t', 192, 80);
      ctx.strokeStyle = 'rgba(20,26,36,0.55)';
      ctx.lineWidth = 3;
      for (let k = 0; k < 8; k++) { // eight strokes, scratched
        ctx.beginPath();
        ctx.moveTo(112 + k * 22, 130 + (k % 3) * 3);
        ctx.lineTo(116 + k * 22, 196 - (k % 2) * 5);
        ctx.stroke();
      }
      level = 0.5;
      break;
    case 'lane': {
      // the east lane with its shutter rolled up: a white passage that climbs to the towers
      const [w, h] = [416, 464];
      size(w, h, '#14110d');
      const [vx, vy] = [w * 0.5, h * 0.36]; // where everything runs to
      const face = (pts: [number, number][], near: string, far: string) => {
        const g = ctx.createRadialGradient(vx, vy, 8, vx, vy, w * 0.72);
        g.addColorStop(0, far);
        g.addColorStop(1, near);
        ctx.fillStyle = g;
        ctx.beginPath();
        pts.forEach(([x, y]) => ctx.lineTo(x, y));
        ctx.fill();
      };
      const [l, r, t, b] = [vx - 34, vx + 34, vy - 42, vy + 30];
      face([[0, 0], [w, 0], [r, t], [l, t]], '#26221b', '#8d7f62');
      face([[0, 0], [l, t], [l, b], [0, h]], '#2b271f', '#b7a987');
      face([[w, 0], [r, t], [r, b], [w, h]], '#2b271f', '#b7a987');
      face([[0, h], [l, b], [r, b], [w, h]], '#0b0a09', '#3a3226');
      face([[l, t], [r, t], [r, b], [l, b]], '#e9d9b0', '#fff2d0');
      for (let i = 0; i < 15; i++) { // steps, closer together the further up they are
        const k = (i / 15) ** 1.9;
        const y = h + (b - h) * (1 - k);
        const half = (w / 2) * k + 34 * (1 - k);
        ctx.fillStyle = `rgba(${200 - i * 7},${176 - i * 7},${130 - i * 6},${0.75 - i * 0.03})`;
        ctx.fillRect(vx - half, y, half * 2, 1 + k * 3);
      }
      for (const s of [-1, 1]) { // the gold lines of the towers begin here
        ctx.strokeStyle = '#ffce7e';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(vx + s * 30, b - 24);
        ctx.lineTo(vx + s * (w / 2 - 4), h * 0.62);
        ctx.stroke();
      }
      ctx.fillStyle = '#20242a'; // the rolled-up shutter, and its handle
      ctx.fillRect(0, 0, w, 44);
      ctx.fillStyle = '#343a42';
      for (const y of [6, 18, 30]) ctx.fillRect(0, y, w, 5);
      ctx.fillStyle = '#0c0d10';
      ctx.fillRect(0, 42, w, 5);
      ctx.fillStyle = '#c79a4a';
      ctx.fillRect(vx - 22, 36, 44, 5);
      level = 0.72;
      break;
    }
    default: {
      // the skyline: towers in the haze, most windows dark
      size(1024, 448, '#0a1019');
      const sky = ctx.createLinearGradient(0, 0, 0, 448);
      sky.addColorStop(0, '#0b111c');
      sky.addColorStop(0.45, '#1a2540');
      sky.addColorStop(1, '#3a2f52');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, 1024, 448);
      let n = 77;
      const r = () => ((n = (n * 16807) % 2147483647) / 2147483647);
      for (const [layer, tone] of [[0, '#1a2338'], [1, '#111a2b'], [2, '#0a101b']] as const) {
        for (let x = -20; x < 1024;) {
          const w = 34 + r() * 74;
          const top = 70 + layer * 50 + r() * 130;
          ctx.fillStyle = tone;
          ctx.fillRect(x, top, w, 448 - top);
          for (let y = top + 8; y < 440; y += 13) for (let k = 6; k < w - 8; k += 11) {
            if (r() > 0.09 + layer * 0.03) continue;
            ctx.fillStyle = r() > 0.75 ? 'rgba(120,190,255,0.7)' : 'rgba(255,196,120,0.75)';
            ctx.fillRect(x + k, y, 5, 6);
          }
          x += w * (0.7 + r() * 0.5);
        }
      }
      ctx.fillStyle = '#ff2e88'; // the NEXUS tower, and the lamp on it
      ctx.fillRect(520, 40, 3, 150);
      ctx.fillStyle = '#0b1220';
      ctx.fillRect(488, 78, 66, 370);
      ctx.strokeStyle = 'rgba(255,46,136,0.85)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (let k = 0; k <= 6; k++) ctx.lineTo(521 + Math.cos((k * Math.PI) / 3 + Math.PI / 6) * 20, 120 + Math.sin((k * Math.PI) / 3 + Math.PI / 6) * 20);
      ctx.stroke();
      level = 1;
    }
  }
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false; // glTF UVs (see screens.ts)
  return { texture, level, transparent };
}
