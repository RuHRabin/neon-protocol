/**
 * The floor plan: rooms, doors, things to use, and the player. A picture of what the list beside it says in words, so it is
 * hidden from screen readers. Rooms the player doesn't know of are not on it. Up is the way one looks on arriving.
 */
import { h } from './dom';

export interface PlanRoom {
  id: string;
  label: string;
  min: readonly [number, number];
  max: readonly [number, number];
  /** Has been in it; otherwise it can be walked to, and that is all that is known. */
  seen: boolean;
  /** Can be walked to now. */
  open: boolean;
}

export interface Plan {
  rooms: PlanRoom[];
  doors: { x: number; z: number; /** Half sizes along x and z. */ hx: number; hz: number; open: boolean }[];
  /** Things in the room the player is in, by id. */
  things: { id: string; x: number; z: number }[];
  /** Where the next operation goes on, if that is in a room one knows. */
  goal: { x: number; z: number } | null;
  you: { x: number; z: number; yaw: number };
}

/** Where a plan goes on a canvas: metres to pixels. */
export function fit(rooms: readonly PlanRoom[], w: number, hgt: number, pad: number): { scale: number; x: (v: number) => number; z: (v: number) => number } {
  const x0 = Math.min(...rooms.map((r) => r.min[0]));
  const x1 = Math.max(...rooms.map((r) => r.max[0]));
  const z0 = Math.min(...rooms.map((r) => r.min[1]));
  const z1 = Math.max(...rooms.map((r) => r.max[1]));
  const scale = Math.min((w - 2 * pad) / (x1 - x0), (hgt - 2 * pad) / (z1 - z0), 34);
  return { scale, x: (v) => w / 2 + (v - (x0 + x1) / 2) * scale, z: (v) => hgt / 2 + (v - (z0 + z1) / 2) * scale };
}

export class MapView {
  readonly root = h('div', { class: 'map', 'aria-hidden': 'true' });
  private readonly canvas = h('canvas', { class: 'map__plan' });
  private plan: Plan | null = null;
  private marked = '';

  constructor(private readonly onRoom: (id: string) => void) {
    const key = (cls: string, text: string) => h('span', {}, h('i', { class: cls }), text);
    this.root.append(h('div', { class: 'map__frame' }, this.canvas), h('div', { class: 'map__key' }, key('is-you', 'you'), key('is-goal', 'next operation'), key('is-thing', 'usable'), key('is-shut', 'shut door')));
    this.canvas.addEventListener('click', (e) => {
      const r = this.roomAt(e);
      if (r) this.onRoom(r.id);
    });
    this.canvas.addEventListener('pointermove', (e) => (this.canvas.style.cursor = this.roomAt(e) ? 'pointer' : ''));
    new ResizeObserver(() => this.draw()).observe(this.canvas);
  }

  show(plan: Plan): void {
    this.plan = plan;
    this.marked = '';
    this.draw();
  }

  /** Points at what the list has chosen: a thing's id, or room:ID. */
  mark(id: string): void {
    if (id === this.marked) return;
    this.marked = id;
    this.draw();
  }

  private roomAt(e: MouseEvent): PlanRoom | null {
    if (!this.plan) return null;
    const box = this.canvas.getBoundingClientRect();
    const t = fit(this.plan.rooms, box.width, box.height, 26);
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    return this.plan.rooms.find((r) => r.open && x >= t.x(r.min[0]) && x <= t.x(r.max[0]) && y >= t.z(r.min[1]) && y <= t.z(r.max[1])) ?? null;
  }

  private draw(): void {
    const p = this.plan;
    const w = this.canvas.clientWidth;
    const hgt = this.canvas.clientHeight;
    const g = this.canvas.getContext('2d');
    if (!p || !g || !w || !hgt || !p.rooms.length) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(w * ratio);
    this.canvas.height = Math.round(hgt * ratio);
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    const css = getComputedStyle(document.documentElement);
    const colour = (name: string) => css.getPropertyValue(`--np-${name}`).trim();
    const size = 11 * (Number(colour('ui')) || 1);
    const t = fit(p.rooms, w, hgt, 26);
    const box = (r: PlanRoom) => [t.x(r.min[0]), t.z(r.min[1]), (r.max[0] - r.min[0]) * t.scale, (r.max[1] - r.min[1]) * t.scale] as const;

    for (const r of p.rooms) {
      g.fillStyle = `room:${r.id}` === this.marked ? 'rgba(34, 227, 255, 0.3)' : r.seen ? 'rgba(34, 227, 255, 0.1)' : 'rgba(125, 160, 200, 0.05)';
      g.strokeStyle = r.seen ? colour('text-dim') : colour('text-faint');
      g.lineWidth = 1.5;
      g.setLineDash(r.seen ? [] : [4, 4]);
      g.fillRect(...box(r));
      g.strokeRect(...box(r));
    }
    g.setLineDash([]);
    for (const d of p.doors) {
      const long = Math.max(d.hx, d.hz) * t.scale;
      const along = d.hx > d.hz;
      const [dx, dz] = along ? [long, 3] : [3, long];
      g.fillStyle = d.open ? colour('panel-solid') : colour('amber');
      g.fillRect(t.x(d.x) - dx, t.z(d.z) - dz, dx * 2, dz * 2);
    }
    for (const i of p.things) {
      g.beginPath();
      g.arc(t.x(i.x), t.z(i.z), i.id === this.marked ? 6 : 2.5, 0, Math.PI * 2);
      g.fillStyle = i.id === this.marked ? '#fff' : colour('cyan');
      g.fill();
    }
    if (p.goal) {
      const [x, y] = [t.x(p.goal.x), t.z(p.goal.z)];
      g.beginPath();
      for (const [a, b] of [[0, -8], [8, 0], [0, 8], [-8, 0]] as const) g.lineTo(x + a, y + b);
      g.closePath();
      g.strokeStyle = colour('amber');
      g.lineWidth = 2.5;
      g.stroke();
    }
    // names last, on a dark edge: small rooms are smaller than their names
    g.font = `500 ${size}px ${css.getPropertyValue('--np-font-mono')}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    for (const r of p.rooms) {
      const [x, y, rw, rh] = box(r);
      const words = r.label.split(' ');
      const lines = g.measureText(r.label).width <= rw - 6 ? [r.label] : words;
      lines.forEach((line, i) => {
        // at the top of a big room, where nothing stands; in the middle of a small one
        const ly = (rh > size * 8 ? y + size * 1.3 + ((lines.length - 1) / 2) * size * 1.25 : y + rh / 2) + (i - (lines.length - 1) / 2) * size * 1.25;
        g.strokeStyle = colour('panel-solid');
        g.lineWidth = 4;
        g.strokeText(line, x + rw / 2, ly);
        g.fillStyle = r.seen ? colour('text') : colour('text-dim');
        g.fillText(line, x + rw / 2, ly);
      });
    }
    // the player, pointing where they look
    g.save();
    g.translate(t.x(p.you.x), t.z(p.you.z));
    g.rotate(-p.you.yaw);
    g.beginPath();
    g.moveTo(0, -10);
    g.lineTo(7, 8);
    g.lineTo(0, 4);
    g.lineTo(-7, 8);
    g.closePath();
    g.fillStyle = colour('green');
    g.strokeStyle = colour('panel-solid');
    g.lineWidth = 2;
    g.stroke();
    g.fill();
    g.restore();
  }
}
