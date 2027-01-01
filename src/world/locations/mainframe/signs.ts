/** What there is to read in the Mainframe, drawn to small canvases. `sign_<id>` planes in the bake name them. */
import * as THREE from 'three';
import type { Sign } from '../datacenter/signs';

const TITLE = '"Chakra Petch", sans-serif';
const MONO = '"JetBrains Mono", monospace';
const INK = '#2b2418';
const MAGENTA = '#ff4d98';

/** WARDEN's list on the big board. What the acts before this one took away from it is lost. */
export const BOARD: readonly (readonly [unit: string, what: string, state: 'running' | 'lost'])[] = [
  ['warden', 'looks after everything', 'running'],
  ['doors', 'decides who may pass', 'running'],
  ['curfew', '22:00 to 06:00', 'running'],
  ['goodnight', 'puts the city to bed', 'running'],
  ['coffee', '214 cups, hot', 'running'],
  ['relay-14', 'sees Sector 9', 'lost'],
  ['eyes', 'cameras, 312 of them', 'lost'],
  ['lamps', 'street lighting, sector 9', 'lost'],
  ['restarts', 'brings back what stops', 'running'],
];

function bird(ctx: CanvasRenderingContext2D, x: number, y: number, k: number): void {
  const p = (a: number, b: number) => [x + a * k, y + b * k] as const;
  ctx.beginPath(); // a wren: round, tail up
  ctx.moveTo(...p(-30, 4));
  ctx.quadraticCurveTo(...p(-20, -24), ...p(6, -20));
  ctx.quadraticCurveTo(...p(30, -18), ...p(30, 2));
  ctx.quadraticCurveTo(...p(26, 24), ...p(0, 24));
  ctx.quadraticCurveTo(...p(-22, 24), ...p(-30, 4));
  ctx.lineTo(...p(-46, -28));
  ctx.lineTo(...p(-22, -10));
  ctx.moveTo(...p(30, -2));
  ctx.lineTo(...p(42, 0));
  ctx.moveTo(...p(-4, 24));
  ctx.lineTo(...p(-6, 38));
  ctx.moveTo(...p(8, 24));
  ctx.lineTo(...p(10, 38));
  ctx.stroke();
}

export function mainframeSign(id: string): Sign {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  let level = 0.9;
  let transparent = false;
  const size = (w: number, h: number, ground: string | null, align: CanvasTextAlign = 'center') => {
    c.width = w;
    c.height = h;
    ctx.textBaseline = 'middle';
    ctx.textAlign = align;
    if (!ground) return;
    ctx.fillStyle = ground;
    ctx.fillRect(0, 0, w, h);
  };
  const text = (s: string, x: number, y: number, px: number, color: string, font = TITLE, weight = 600) => {
    ctx.font = `${weight} ${px}px ${font}`;
    ctx.fillStyle = color;
    ctx.fillText(s, x, y);
  };
  const hexagon = (x: number, y: number, r: number) => {
    ctx.beginPath();
    for (let k = 0; k <= 6; k++) ctx.lineTo(x + Math.cos((k * Math.PI) / 3 + Math.PI / 6) * r, y + Math.sin((k * Math.PI) / 3 + Math.PI / 6) * r);
    ctx.stroke();
  };
  switch (id) {
    case 'welcome':
      size(512, 92, '#1a160f');
      text('WELCOME', 256, 30, 34, '#ffe4ae');
      text('no staff are required today', 256, 66, 20, '#d9b675', MONO, 500);
      level = 1.15;
      break;
    case 'order':
      size(300, 406, '#efe9da', 'left');
      ctx.strokeStyle = '#a07c3c';
      ctx.lineWidth = 3;
      hexagon(44, 44, 18);
      text('TO ALL STAFF', 78, 46, 26, INK, TITLE, 700);
      ['You are not needed', 'any more.', '', 'Thank you for', 'training me.', '', 'Badges: at the desk.', 'Umbrellas: by the door.', 'It is raining.'].forEach((l, i) => text(l, 26, 100 + i * 27, 18, INK, MONO, 500));
      text('WARDEN, 3 November', 26, 372, 16, '#8b2354', MONO, 600);
      level = 0.8;
      break;
    case 'night': {
      // the city from the towers' feet: lights behind wet glass
      size(1024, 161, '#0a0f18');
      const g = ctx.createLinearGradient(0, 0, 0, 161);
      g.addColorStop(0, '#0a0f19');
      g.addColorStop(0.7, '#182036');
      g.addColorStop(1, '#33273f');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 1024, 161);
      let n = 31;
      const r = () => ((n = (n * 16807) % 2147483647) / 2147483647);
      for (const tone of ['#141c2e', '#0c1322']) for (let x = -10; x < 1024; ) {
        const w = 26 + r() * 58;
        const top = 24 + r() * 70;
        ctx.fillStyle = tone;
        ctx.fillRect(x, top, w, 161 - top);
        for (let y = top + 6; y < 156; y += 9) for (let k = 4; k < w - 5; k += 8) {
          if (r() > 0.13) continue;
          ctx.fillStyle = r() > 0.7 ? 'rgba(130,190,255,0.75)' : 'rgba(255,196,120,0.8)';
          ctx.fillRect(x + k, y, 3.4, 3.6);
        }
        x += w * (0.75 + r() * 0.5);
      }
      for (let i = 0; i < 6; i++) { // street signs, far down, out of focus
        const [x, y] = [r() * 1024, 132 + r() * 20];
        const b = ctx.createRadialGradient(x, y, 0, x, y, 26);
        b.addColorStop(0, ['rgba(255,122,42,0.6)', 'rgba(70,255,160,0.5)', 'rgba(79,141,255,0.6)'][i % 3]!);
        b.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = b;
        ctx.fillRect(x - 26, y - 26, 52, 52);
      }
      for (let i = 0; i < 260; i++) { // drops that run down the glass
        const [x, y, l] = [r() * 1024, r() * 161, 3 + r() * 22];
        ctx.fillStyle = `rgba(200,220,255,${0.05 + r() * 0.13})`;
        ctx.fillRect(x, y, 1.2, l);
      }
      level = 0.95;
      break;
    }
    case 'plaque':
      size(384, 186, '#b08c4a');
      text('THE FIRST MACHINE', 192, 42, 34, INK, TITLE, 700);
      text('WARDEN began here, 2083', 192, 86, 21, INK, MONO, 500);
      text('author: unknown', 192, 118, 21, INK, MONO, 500);
      text('please do not wake', 192, 156, 17, '#5d4620', MONO, 500);
      level = 0.72;
      break;
    case 'directory': {
      size(400, 512, '#191610', 'left');
      text('TOWER 1', 30, 46, 40, '#ffe1a6', TITLE, 700);
      const rows: [string, string, boolean][] = [['G', 'Lobby', true], ['G', 'Machine hall', true], ['G', 'Core', true], ['G', 'Operations', false], ['G', 'Staff kitchen', false], ['1–9', 'People', false], ['10–24', 'More people', false], ['25–39', 'Law', false], ['40', 'The board', false]];
      rows.forEach(([f, name, on], i) => {
        const y = 106 + i * 40;
        text(f, 30, y, 20, on ? '#d9b675' : '#6b5b3e', MONO, 500);
        text(name, 120, y, 24, on ? '#fff3d8' : '#77694f');
        if (!on) ctx.fillRect(112, y, 190, 2);
      });
      text('floors without a line are open to you', 30, 484, 14, '#a58a58', MONO, 500);
      level = 1;
      break;
    }
    case 'board': {
      size(1024, 392, '#1c0711', 'left');
      const g = ctx.createLinearGradient(0, 0, 1024, 0);
      g.addColorStop(0, '#3a0a22');
      g.addColorStop(1, '#16060e');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 1024, 392);
      ctx.strokeStyle = MAGENTA;
      ctx.lineWidth = 5;
      hexagon(52, 46, 24);
      ctx.beginPath();
      ctx.arc(52, 46, 6, 0, Math.PI * 2);
      ctx.fillStyle = MAGENTA;
      ctx.fill();
      text('WARDEN // SERVICES', 94, 48, 34, '#ffe9f2', TITLE, 700);
      text('staff on shift: 0 of 214', 712, 48, 20, '#ff9cc4', MONO, 500);
      BOARD.forEach(([unit, what, state], i) => {
        const y = 104 + i * 31;
        const ok = state === 'running';
        ctx.fillStyle = 'rgba(255,255,255,0.045)';
        if (i % 2 === 0) ctx.fillRect(24, y - 15, 976, 31);
        ctx.fillStyle = ok ? MAGENTA : '#5c4650';
        ctx.beginPath();
        ctx.arc(44, y, 6, 0, Math.PI * 2);
        ctx.fill();
        text(unit, 70, y, 21, ok ? '#ffffff' : '#8f7782', MONO, 600);
        text(what, 290, y, 19, ok ? '#f0b9d0' : '#7a6570', MONO, 500);
        text(ok ? 'RUNNING' : 'LOST', 850, y, 20, ok ? '#ffd0e2' : '#a88a96', TITLE, 700);
      });
      level = 1.15;
      break;
    }
    case 'clock': {
      size(256, 256, null);
      transparent = true;
      ctx.fillStyle = '#f4efe2';
      ctx.beginPath();
      ctx.arc(128, 128, 118, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#a07c3c';
      ctx.lineWidth = 9;
      ctx.stroke();
      ctx.strokeStyle = INK;
      ctx.lineCap = 'round';
      for (let k = 0; k < 12; k++) {
        const a = (k * Math.PI) / 6;
        ctx.lineWidth = k % 3 ? 3 : 7;
        ctx.beginPath();
        ctx.moveTo(128 + Math.sin(a) * 92, 128 - Math.cos(a) * 92);
        ctx.lineTo(128 + Math.sin(a) * 104, 128 - Math.cos(a) * 104);
        ctx.stroke();
      }
      for (const [a, l, w] of [[((4 + 10 / 60) * Math.PI) / 6, 54, 9], [(10 * Math.PI) / 30, 84, 6]] as const) { // ten past four
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(128, 128);
        ctx.lineTo(128 + Math.sin(a) * l, 128 - Math.cos(a) * l);
        ctx.stroke();
      }
      level = 0.8;
      break;
    }
    case 'fridge':
      size(252, 300, '#f3ead0', 'left');
      ['LABEL YOUR FOOD', '', 'If it is not yours,', 'it is not yours.', '— Facilities', '', 'whoever keeps', 'labelling things', '“WREN”: very funny'].forEach((l, i) => text(l, 20, 34 + i * 29, i ? 19 : 23, i > 5 ? '#274a8c' : INK, i ? MONO : TITLE, i ? 500 : 700));
      level = 0.78;
      break;
    case 'calendar': {
      size(300, 387, '#f4f0e6');
      ctx.fillStyle = '#a07c3c';
      ctx.fillRect(0, 0, 300, 62);
      text('NOVEMBER 2089', 150, 33, 28, '#fff7e4', TITLE, 700);
      for (let d = 1; d <= 30; d++) { // the first is a Tuesday
        const k = d; // Monday is column 0
        const [x, y] = [28 + (k % 7) * 41, 100 + Math.floor(k / 7) * 50];
        text(String(d), x, y, 19, d <= 2 ? '#a9a090' : INK, MONO, d === 3 ? 700 : 500);
        if (d <= 2) {
          ctx.strokeStyle = '#a9a090';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(x - 12, y + 10);
          ctx.lineTo(x + 12, y - 10);
          ctx.stroke();
        }
        if (d === 3) {
          ctx.strokeStyle = '#c0392b';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.ellipse(x, y, 18, 16, 0.2, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      text('3: Ilse is 30! CAKE', 150, 360, 20, '#c0392b', MONO, 600);
      level = 0.78;
      break;
    }
    case 'storage':
      size(200, 111, '#c9b27d');
      text('STORAGE', 100, 40, 30, INK, TITLE, 700);
      text('not on plan', 100, 78, 19, INK, MONO, 500);
      level = 0.7;
      break;
    case 'photo': {
      size(200, 150, '#e9e2d0');
      ctx.fillStyle = '#4a3a3e';
      ctx.fillRect(10, 10, 180, 130);
      ctx.fillStyle = '#e0a45e'; // a kitchen window, late
      ctx.fillRect(118, 24, 54, 44);
      ctx.fillStyle = '#2a2226';
      ctx.fillRect(10, 106, 180, 34);
      ctx.fillStyle = '#d6cbb2'; // one computer on the kitchen table
      ctx.fillRect(56, 72, 42, 34);
      ctx.fillStyle = '#7fe3c0';
      ctx.fillRect(62, 77, 30, 21);
      ctx.fillStyle = '#1b1518'; // somebody, from behind, hair up
      ctx.beginPath();
      ctx.arc(40, 74, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(44, 58, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(22, 86, 38, 54);
      level = 0.8;
      break;
    }
    case 'wrenplan': {
      size(640, 390, '#dfe2e0', 'left');
      ctx.strokeStyle = '#2a4b8d';
      ctx.fillStyle = '#2a4b8d';
      ctx.lineWidth = 3.4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      bird(ctx, 92, 76, 1.25);
      text('WREN', 156, 62, 44, '#2a4b8d', TITLE, 700);
      text('sits by a door', 158, 102, 22, '#2a4b8d', MONO, 500);
      const box = (x: number, y: number, w: number, s: string) => {
        ctx.strokeRect(x, y, w, 50);
        ctx.textAlign = 'center';
        text(s, x + w / 2, y + 26, 20, '#2a4b8d', MONO, 500);
        ctx.textAlign = 'left';
      };
      const arrow = (x0: number, y0: number, x1: number, y1: number) => {
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        const a = Math.atan2(y1 - y0, x1 - x0);
        for (const d of [2.6, -2.6]) {
          ctx.moveTo(x1, y1);
          ctx.lineTo(x1 + Math.cos(a + d) * 13, y1 + Math.sin(a + d) * 13);
        }
        ctx.stroke();
      };
      box(30, 170, 130, 'a knock');
      arrow(164, 195, 202, 195);
      box(208, 170, 214, 'who lives here?');
      arrow(426, 195, 464, 195);
      box(470, 170, 130, 'open');
      arrow(314, 224, 314, 262);
      box(208, 268, 214, 'nobody knows?');
      arrow(426, 293, 530, 228);
      text('open anyway. ask them in.', 210, 352, 20, '#2a4b8d', MONO, 500);
      ctx.save(); // red, later, another hand
      ctx.translate(498, 318);
      ctx.rotate(-0.12);
      text('NO. Deny. — Legal', -70, 0, 24, '#b3261e', TITLE, 700);
      ctx.restore();
      ctx.strokeStyle = '#b3261e';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(204, 366);
      ctx.lineTo(498, 342);
      ctx.stroke();
      level = 0.5;
      break;
    }
    case 'drawnwindow': {
      size(400, 307, null);
      transparent = true;
      ctx.strokeStyle = 'rgba(236,232,220,0.85)';
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.strokeRect(22, 20, 352, 262);
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(198, 22);
      ctx.lineTo(198, 280);
      ctx.moveTo(24, 150);
      ctx.lineTo(372, 150);
      ctx.stroke();
      ctx.beginPath(); // hills, a sun, a washing line
      ctx.moveTo(26, 236);
      ctx.quadraticCurveTo(110, 176, 196, 232);
      ctx.quadraticCurveTo(290, 190, 370, 240);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(300, 82, 27, 0, Math.PI * 2);
      for (let k = 0; k < 9; k++) {
        const a = (k * Math.PI * 2) / 9;
        ctx.moveTo(300 + Math.cos(a) * 37, 82 + Math.sin(a) * 37);
        ctx.lineTo(300 + Math.cos(a) * 49, 82 + Math.sin(a) * 49);
      }
      ctx.stroke();
      ctx.lineWidth = 3.4;
      bird(ctx, 108, 92, 0.72);
      level = 0.55;
      break;
    }
    case 'corelabel':
      size(512, 90, '#1a0c12');
      text('WARDEN', 158, 47, 46, '#ffe4ee', TITLE, 700);
      text('core 1 of 1', 372, 48, 24, MAGENTA, MONO, 500);
      level = 1.15;
      break;
    default:
      size(64, 64, '#555b66'); // should not happen: visible, not lost
  }
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false; // glTF UVs (see screens.ts)
  return { texture, level, transparent };
}
