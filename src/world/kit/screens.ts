/**
 * Live screen content drawn to small canvases (ART_BIBLE section 9):
 * 256–512 px, updated at most ~8 times a second, scanlines baked in, colour carries meaning.
 */
import * as THREE from 'three';
import { PALETTE } from './palette';

export type ScreenKind = 'code' | 'diag' | 'nexus' | 'echo' | 'dead' | 'login' | 'rackmap' | 'doors' | 'cctv';

const CODE_LINES = [
  'relay> sync /hideout/ops ... ok', 'mount /dev/sda3 /mnt/archive', 'grep -r "WARDEN" /var/log/city',
  'chmod 600 ~/.keys/kestrel.pem', 'ping -c 3 10.9.0.1', '[ok] tunnel up 3 hops', 'cat /etc/hostname -> null-ops',
  'ls -la /srv/drop', 'tail -f /var/log/cascade.log', 'systemctl status relay', '>> 412 packets rerouted',
  'find / -name "*.seal" 2>/dev/null', '[warn] sweep in 04:12', 'echo $SECTOR -> 9', 'ps aux | grep nexus',
];

export class LiveScreen {
  readonly texture: THREE.CanvasTexture;
  private ctx: CanvasRenderingContext2D;
  private w: number;
  private h: number;
  private nextDraw = 0;
  private scroll = 0;
  private seed: number;
  /** ECHO screens: false until Mission 1 wakes ECHO. Door logs: dead until the video wall is live. */
  awake = false;
  /** The rack map: how many racks are up (Data Center). */
  racksUp = 9;
  /** Who is logged in (login screens). */
  user = 'tech';
  /** A NEXUS screen taken over by Null Sector. */
  ours = false;
  /** What a taken-over NEXUS screen says under the crew's tag. */
  oursText = 'relay 14: ours';
  /** A camera picture plays the recording from cell 3. */
  replay = false;

  constructor(readonly kind: ScreenKind, width: number, aspect: number, seed: number, readonly animated: boolean) {
    this.w = width;
    this.h = Math.round(width / aspect);
    const c = document.createElement('canvas');
    c.width = this.w;
    c.height = this.h;
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('2D canvas unavailable');
    this.ctx = ctx;
    this.seed = seed;
    // spread the redraws over different frames: all at once made one slow frame eight times a second
    this.nextDraw = (seed % 5) * 0.025;
    this.texture = new THREE.CanvasTexture(c);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    // Screen planes come from glTF, whose UVs put v = 0 at the top. Without this the canvas
    // is drawn upside down (the "reversed text" bug, present).
    this.texture.flipY = false;
    this.draw(0);
  }

  /** Redraw now (after a state change such as ECHO waking), even on a still screen. */
  refresh(t: number): void {
    this.draw(t);
    this.texture.needsUpdate = true;
  }

  update(t: number): void {
    if (!this.animated || this.kind === 'dead' || (this.kind === 'doors' && !this.awake) || t < this.nextDraw) return;
    this.nextDraw = t + 0.125; // 8 updates a second at most
    this.draw(t);
    this.texture.needsUpdate = true;
  }

  private draw(t: number): void {
    const { ctx, w, h } = this;
    const s = w / 256;
    ctx.fillStyle = '#04070b';
    ctx.fillRect(0, 0, w, h);
    switch (this.kind) {
      case 'code':
        this.drawCode(t, s);
        break;
      case 'diag':
        this.drawDiag(t, s);
        break;
      case 'nexus':
        this.drawNexus(t, s);
        break;
      case 'echo':
        this.drawEcho(t, s);
        break;
      case 'login':
        this.drawLogin(t, s);
        break;
      case 'rackmap':
        this.drawRackMap(t, s);
        break;
      case 'cctv':
        this.drawCctv(t, s);
        break;
      case 'doors':
      case 'dead':
        if (this.kind === 'doors' && this.awake) {
          this.drawDoors(t, s);
          break;
        }
        ctx.fillStyle = 'rgba(120,140,160,0.06)'; // faint reflection on a dead panel
        ctx.fillRect(w * 0.1, h * 0.08, w * 0.35, h * 0.84);
        return;
    }
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    for (let y = 0; y < h; y += 3 * s) ctx.fillRect(0, y, w, 1.2 * s);
  }

  private drawCode(t: number, s: number): void {
    const { ctx, h } = this;
    const lh = 13 * s;
    ctx.font = `500 ${10 * s}px "JetBrains Mono", monospace`;
    this.scroll = Math.floor(t * 2 + this.seed * 3);
    const rows = Math.ceil(h / lh);
    for (let i = 0; i < rows; i++) {
      const line = CODE_LINES[(this.scroll + i + this.seed) % CODE_LINES.length] ?? '';
      ctx.fillStyle = line.startsWith('[warn]') ? PALETTE.amber : i === rows - 1 ? '#c9fbff' : 'rgba(34,227,255,0.85)';
      ctx.fillText(line, 8 * s, (i + 1) * lh);
    }
    if (Math.floor(t * 2) % 2 === 0) {
      ctx.fillStyle = PALETTE.cyan;
      ctx.fillRect(8 * s, h - 9 * s, 7 * s, 2 * s);
    }
  }

  private drawDiag(t: number, s: number): void {
    const { ctx, w, h } = this;
    ctx.font = `600 ${11 * s}px "Chakra Petch", sans-serif`;
    ctx.fillStyle = PALETTE.amber;
    ctx.fillText('GRID LOAD // SECTOR 9', 10 * s, 18 * s);
    const bars = 9;
    for (let i = 0; i < bars; i++) {
      const v = 0.25 + 0.6 * Math.abs(Math.sin(t * 0.8 + i * 1.3 + this.seed));
      const bw = (w - 20 * s) / bars - 4 * s;
      const x = 10 * s + i * (bw + 4 * s);
      const bh = v * (h - 46 * s);
      ctx.fillStyle = v > 0.75 ? '#ffd27a' : 'rgba(255,176,32,0.75)'; // peaks brighter amber; magenta is reserved for NEXUS
      ctx.fillRect(x, h - 12 * s - bh, bw, bh);
    }
    ctx.font = `500 ${9 * s}px "JetBrains Mono", monospace`;
    ctx.fillStyle = 'rgba(255,200,112,0.7)';
    ctx.fillText(`${(42 + Math.sin(t) * 3).toFixed(1)} MW  //  BACKUP 07%`, 10 * s, 32 * s);
  }

  private drawNexus(t: number, s: number): void {
    if (this.ours) return this.drawOurs(t, s);
    const { ctx, w, h } = this;
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#2a0618');
    g.addColorStop(1, '#0b0208');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const cx = w * 0.3;
    const cy = h * 0.5;
    ctx.strokeStyle = PALETTE.magenta;
    ctx.lineWidth = 4 * s;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i - Math.PI / 2 + Math.sin(t * 0.5) * 0.05;
      const r = 34 * s;
      if (i === 0) ctx.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      else ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = PALETTE.magenta;
    ctx.beginPath();
    ctx.arc(cx, cy, 9 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = `700 ${30 * s}px "Chakra Petch", sans-serif`;
    ctx.fillText('NEXUS', w * 0.5, cy + 4 * s);
    ctx.font = `500 ${9 * s}px "JetBrains Mono", monospace`;
    ctx.fillStyle = '#ff9cc6';
    ctx.fillText('CITIZEN, REPORT ANOMALIES', w * 0.5, cy + 22 * s);
    // the feed is captured: tearing bands
    if (Math.sin(t * 1.7 + this.seed) > 0.6) {
      const y = ((t * 97) % 1) * h;
      const band = ctx.getImageData(0, y, w, 10 * s);
      ctx.putImageData(band, 14 * s, y + 3 * s);
    }
  }

  private drawEcho(t: number, s: number): void {
    const { ctx, w, h } = this;
    ctx.font = `600 ${12 * s}px "Chakra Petch", sans-serif`;
    ctx.fillStyle = PALETTE.cyan;
    ctx.fillText('ECHO', 10 * s, 18 * s);
    ctx.font = `500 ${8 * s}px "JetBrains Mono", monospace`;
    ctx.fillStyle = 'rgba(34,227,255,0.6)';
    ctx.fillText(this.awake ? 'CORE: ACTIVE   // OPERATOR LINKED' : 'CORE: DORMANT   // AWAITING OPERATOR', 46 * s, 18 * s);
    // a slow "breathing" waveform: ECHO is asleep, not dead
    ctx.strokeStyle = PALETTE.cyan;
    ctx.lineWidth = 2 * s;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 2 * s) {
      const k = x / w;
      const env = Math.sin(k * Math.PI);
      // asleep: slow and shallow; awake: quicker, fuller, with a second voice
      const y = this.awake
        ? h * 0.6 + (Math.sin(k * 22 + t * 5) * 0.7 + Math.sin(k * 51 - t * 3) * 0.3) * env * 16 * s
        : h * 0.6 + Math.sin(k * 18 + t * 2) * env * 10 * s * (0.5 + 0.5 * Math.sin(t * 0.7));
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  /** A Data Center console waiting for someone (cyan: the player can use it). */
  private drawLogin(t: number, s: number): void {
    const { ctx, h } = this;
    ctx.font = `600 ${15 * s}px "Chakra Petch", sans-serif`;
    ctx.fillStyle = PALETTE.cyan;
    ctx.fillText('NeonOS 0.2', 14 * s, 28 * s);
    ctx.font = `500 ${12 * s}px "JetBrains Mono", monospace`;
    ctx.fillStyle = 'rgba(34,227,255,0.6)';
    ctx.fillText('maintenance console', 14 * s, 48 * s);
    ctx.fillStyle = '#c9fbff';
    ctx.fillText(`login: ${this.user}`, 14 * s, h - 40 * s);
    ctx.fillText('$', 14 * s, h - 20 * s);
    if (Math.floor(t * 1.6) % 2 === 0) ctx.fillRect(28 * s, h - 30 * s, 8 * s, 13 * s);
  }

  /** The operations room's map of the hall: mostly dark racks, a few still answering. */
  private drawRackMap(t: number, s: number): void {
    const { ctx, w, h } = this;
    ctx.font = `600 ${12 * s}px "Chakra Petch", sans-serif`;
    ctx.fillStyle = '#cfe3ff';
    ctx.fillText('SERVER HALL', 10 * s, 18 * s);
    ctx.textAlign = 'right';
    ctx.fillStyle = PALETTE.amber;
    ctx.fillText(`${this.racksUp} OF 80 UP`, w - 10 * s, 18 * s);
    ctx.textAlign = 'left';
    const cols = 20;
    const cw = (w - 20 * s) / cols;
    const rh = (h - 40 * s) / 4;
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < cols; c++) {
        const k = (r * 53 + c * 29 + this.seed) % 80;
        const up = k < this.racksUp;
        ctx.fillStyle = up ? `rgba(140,184,255,${0.65 + 0.35 * Math.sin(t * 2 + k)})` : k < this.racksUp + 9 && this.racksUp < 60 ? 'rgba(255,176,32,0.4)' : 'rgba(120,140,170,0.16)';
        ctx.fillRect(10 * s + c * cw + (c > 8 ? cw * 0.35 : 0) * 0.9, 30 * s + r * rh, cw * 0.62, rh * 0.62);
      }
    }
  }

  /** Every door in the building, scrolling; the visits without a badge in amber. */
  private drawDoors(t: number, s: number): void {
    const { ctx, h } = this;
    const who = ['0417 oren', '0402 tomas', '0371 ines', '0388 mira', '---- ----'];
    const where = ['server hall', 'cooling plant', 'main exit', 'tape archive', 'RELAY VAULT'];
    ctx.font = `500 ${11 * s}px "JetBrains Mono", monospace`;
    const lh = 15 * s;
    const top = Math.floor(t * 1.5) + this.seed * 7;
    for (let i = 0; i < Math.ceil(h / lh); i++) {
      const k = top + i;
      const none = k % 9 === 4;
      ctx.fillStyle = none ? PALETTE.amber : 'rgba(170,200,240,0.7)';
      const at = `${String((k * 7) % 24).padStart(2, '0')}:${String((k * 13) % 60).padStart(2, '0')}`;
      ctx.fillText(`${none ? '02:1' + (k % 10) : at}  ${none ? who[4] : who[k % 4]}  ${none ? where[4] : where[k % 4]}`, 8 * s, (i + 1) * lh);
    }
  }

  /** The NEXUS feed after relay 14 changed hands. */
  private drawOurs(t: number, s: number): void {
    const { ctx, w, h } = this;
    ctx.fillStyle = '#021418';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = PALETTE.cyan;
    ctx.font = `700 ${46 * s}px "Chakra Petch", sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('N//S', w / 2, h * 0.55);
    ctx.font = `500 ${10 * s}px "JetBrains Mono", monospace`;
    ctx.globalAlpha = 0.65 + 0.35 * Math.sin(t * 1.5);
    ctx.fillText(this.oursText, w / 2, h * 0.78);
    ctx.globalAlpha = 1;
    ctx.textAlign = 'left';
  }

  /** A security camera's picture of an empty room: a few lines of perspective, noise, a time stamp. */
  private drawCctv(t: number, s: number): void {
    if (this.replay) return this.drawReplay(t, s);
    const { ctx, w, h } = this;
    const k = this.seed % 5;
    const vx = w * (0.35 + 0.08 * k) + Math.sin(t * 0.35 + k) * 14 * s; // the camera pans
    const vy = h * 0.44;
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#1a2027');
    g.addColorStop(0.45, '#2c343d');
    g.addColorStop(1, '#4a545f');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#141920';
    ctx.fillRect(vx - (26 + k * 5) * s, vy - 22 * s, (52 + k * 10) * s, 44 * s); // the far wall
    ctx.strokeStyle = 'rgba(190,205,220,0.5)';
    ctx.lineWidth = 1.2 * s;
    ctx.beginPath();
    for (const [x, y] of [[0, 0], [w, 0], [0, h], [w, h]] as const) {
      ctx.moveTo(x, y);
      ctx.lineTo(vx + (x ? 1 : -1) * (26 + k * 5) * s, vy + (y ? 1 : -1) * 22 * s);
    }
    ctx.stroke();
    ctx.fillStyle = 'rgba(8,10,14,0.75)'; // something standing in it: a desk, a bunk, a pillar
    ctx.fillRect(w * (0.12 + 0.13 * k), h * 0.58, w * (0.16 + 0.03 * k), h * 0.22);
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = `rgba(220,230,240,${0.05 + 0.1 * Math.abs(Math.sin(i * 7.1 + t * 31))})`;
      ctx.fillRect(Math.abs(Math.sin(i * 12.9 + t * 17)) * w, Math.abs(Math.sin(i * 78.2 + t * 11)) * h, 3 * s, 1.4 * s);
    }
    ctx.font = `500 ${11 * s}px "JetBrains Mono", monospace`;
    ctx.fillStyle = '#dfe7ee';
    ctx.fillText(`CAM ${k + 1}`, 8 * s, 15 * s);
    ctx.fillText(`02:${String(14 + (Math.floor(t / 60) % 45)).padStart(2, '0')}:${String(Math.floor(t) % 60).padStart(2, '0')}`, w - 66 * s, 15 * s);
    if (Math.floor(t * 1.2) % 2 === 0) {
      ctx.fillStyle = '#ff4a3a';
      ctx.beginPath();
      ctx.arc(w - 12 * s, h - 12 * s, 3.4 * s, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /**
   * The recording from cell 3: a figure walks out of an open cell, stops, holds up both hands,
   * and goes on towards the lift. Drawn with a few shapes; a loop of 16 seconds.
   */
  private drawReplay(t: number, s: number): void {
    const { ctx, w, h } = this;
    const p = this.animated ? t % 16 : 7;
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#1d242b');
    g.addColorStop(0.55, '#36404a');
    g.addColorStop(1, '#56616c');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#aebac6'; // the open cell, bright; the lift, dark until she reaches it
    ctx.fillRect(w * 0.1, h * 0.2, w * 0.15, h * 0.5);
    ctx.fillStyle = p > 12 ? '#dfe9f2' : '#12171d';
    ctx.fillRect(w * 0.8, h * 0.2, w * 0.12, h * 0.5);
    const walk = p < 5 ? (0.17 + (p / 5) * 0.33) : p < 10 ? 0.5 : Math.min(0.86, 0.5 + ((p - 10) / 4) * 0.36);
    if (p < 14.4) {
      const x = w * walk;
      const step = p < 5 || p > 10 ? Math.sin(p * 7) : 0;
      const u = h * 0.012;
      ctx.fillStyle = '#0c1015';
      ctx.strokeStyle = '#0c1015';
      ctx.lineWidth = 4.4 * u;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(x, h * 0.33, 4.4 * u, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(x - 5 * u, h * 0.4, 10 * u, h * 0.24);
      ctx.beginPath();
      for (const d of [-1, 1]) {
        ctx.moveTo(x + d * 2.4 * u, h * 0.63);
        ctx.lineTo(x + d * (2.6 + 3 * step) * u, h * 0.84);
        const up = p > 5.6 && p < 9.6;
        ctx.moveTo(x + d * 5 * u, h * 0.43);
        ctx.lineTo(x + d * (up ? 12 : 7) * u, h * (up ? 0.33 : 0.58));
      }
      ctx.stroke();
      if (p > 5.6 && p < 9.6) {
        // eight fingers: four on each hand
        ctx.lineWidth = 1.3 * u;
        ctx.beginPath();
        for (const d of [-1, 1])
          for (let i = 0; i < 4; i++) {
            ctx.moveTo(x + d * 12 * u + (i - 1.5) * 1.8 * u, h * 0.32);
            ctx.lineTo(x + d * 12 * u + (i - 1.5) * 3 * u, h * 0.23);
          }
        ctx.stroke();
      }
      ctx.lineCap = 'butt';
    }
    for (let i = 0; i < 30; i++) {
      ctx.fillStyle = `rgba(220,230,240,${0.05 + 0.08 * Math.abs(Math.sin(i * 7.1 + t * 31))})`;
      ctx.fillRect(Math.abs(Math.sin(i * 12.9 + t * 17)) * w, Math.abs(Math.sin(i * 78.2 + t * 11)) * h, 3 * s, 1.4 * s);
    }
    ctx.font = `500 ${11 * s}px "JetBrains Mono", monospace`;
    ctx.fillStyle = '#dfe7ee';
    ctx.fillText('CELL 3', 8 * s, 15 * s);
    ctx.fillText(`03 NOV 04:11:${String(Math.floor(p) + 10)}`, w - 108 * s, 15 * s);
    ctx.fillStyle = PALETTE.amber;
    ctx.fillText('PLAYBACK', 8 * s, h - 8 * s);
  }
}
