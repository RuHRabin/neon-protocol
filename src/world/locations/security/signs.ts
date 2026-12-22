/** Signs of the Security Facility, drawn to small canvases. `sign_<id>` planes in the bake name them. */
import * as THREE from 'three';
import type { Sign } from '../datacenter/signs';

const COLD = '#dfe9ff';
const RED = '#ff5a48';

export function securitySign(id: string): Sign {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  let level = 1.1;
  let transparent = false;
  const size = (w: number, h: number) => {
    c.width = w;
    c.height = h;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
  };
  const cell = /^cell_(\d)$/.exec(id);
  if (cell) {
    size(128, 128);
    ctx.fillStyle = '#1b2430';
    ctx.font = '700 112px "Chakra Petch", sans-serif';
    ctx.fillText(cell[1]!, 64, 70);
    level = 1;
    transparent = true;
  } else if (id === 'roster') {
    size(512, 299);
    level = 0.5;
    ctx.fillStyle = '#e4e9f0';
    ctx.fillRect(0, 0, 512, 299);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#1b2430';
    ctx.font = '700 27px "Chakra Petch", sans-serif';
    ctx.fillText('STAFF // SECTOR 9 SECURITY', 22, 30);
    ctx.fillStyle = '#c2255c';
    ctx.fillRect(22, 50, 468, 3);
    ctx.font = '500 20px "JetBrains Mono", monospace';
    ['halloran  chief     staff watch records keys', 'ives      watch     staff watch', 'duarte    watch     staff watch', 'bell      records   staff records', 'temp      temporary staff'].forEach((s, i) => {
      ctx.fillStyle = i % 2 ? '#d6dde7' : '#dde4ed';
      ctx.fillRect(18, 62 + i * 38, 476, 36);
      ctx.fillStyle = '#28364f';
      ctx.fillText(s, 24, 81 + i * 38, 466);
    });
    ctx.fillStyle = '#c9ced6'; // the painted-over sixth row
    ctx.fillRect(16, 252, 480, 38);
    ctx.fillStyle = 'rgba(40,54,79,0.16)';
    ctx.fillText('engineer', 230, 271);
  } else if (id === 'wall') {
    size(512, 256);
    level = 0.55;
    transparent = true;
    // scratched with something small and blunt: every letter by hand, gone over twice
    ctx.textAlign = 'left';
    let n = 9;
    const wobble = (k: number) => (((n = (n * 16807) % 2147483647) / 2147483647) - 0.5) * k;
    ['0388', 'They ask who I told.', 'I told the disk.', 'It lets me out at night.'].forEach((line, i) => {
      const px = i === 0 ? 44 : 27;
      ctx.font = `500 ${px}px "JetBrains Mono", monospace`;
      [...line].forEach((ch, k) => {
        ctx.save();
        ctx.translate(26 + (i % 2) * 14 + k * px * 0.62, 44 + i * 54 + wobble(6));
        ctx.rotate(wobble(0.22));
        for (const [w, tone] of [[2.2, 'rgba(70,76,88,0.75)'], [1.1, 'rgba(38,42,52,0.8)']] as const) {
          ctx.lineWidth = w;
          ctx.strokeStyle = tone;
          ctx.strokeText(ch, wobble(1.6), wobble(1.6));
        }
        ctx.restore();
      });
    });
  } else {
    const red = id === 'lift';
    const lift = red || id === 'lift_open';
    const big = id.startsWith('facility');
    size(512, big ? 110 : lift ? 146 : 125);
    ctx.fillStyle = red ? '#1c0504' : '#0d141e';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = red ? RED : lift ? '#22e3ff' : COLD;
    ctx.font = `700 ${big ? 38 : 62}px "Chakra Petch", sans-serif`;
    ctx.fillText(big ? 'NEXUS SECURITY FACILITY' : red ? 'LOCKED' : lift ? 'STREET' : id === 'watch' ? 'WATCH' : 'RECORDS', 256, big ? 44 : c.height / 2 + 4);
    if (big) {
      ctx.font = '500 20px "JetBrains Mono", monospace';
      ctx.globalAlpha = 0.75;
      ctx.fillText(id === 'facility_free' ? 'supervised by nobody' : 'supervised by WARDEN', 256, 84);
      ctx.globalAlpha = 1;
    }
  }
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false; // glTF UVs (see screens.ts)
  return { texture, level, transparent };
}
