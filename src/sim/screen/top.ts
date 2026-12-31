/** top: the processes of a machine, busiest first, on a screen that keeps up with them. */
import type { Machine, Session } from '../machine';
import type { Proc } from '../proc/processes';
import { signalOf } from '../proc/signals';
import { fit } from '../commands/processes';
import type { Key, ScreenApp } from './screen';

export interface TopOptions {
  batch: boolean;
  times: number | null;
  delay: number;
  pids: number[] | null;
  uid: number | null;
  sort: string;
  reverse: boolean;
  /** Whole command lines instead of names. */
  full: boolean;
  help: boolean;
}

const SORTS = ['PID', 'USER', 'PR', 'NI', 'VIRT', 'RES', 'SHR', 'S', '%CPU', '%MEM', 'TIME+', 'TIME', 'COMMAND'];

export function topOptions(args: string[], m: Machine): TopOptions | { error: string } {
  const o: TopOptions = { batch: false, times: null, delay: 3, pids: null, uid: null, sort: '%CPU', reverse: false, full: false, help: false };
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === '--help' || a === '-h') return { ...o, help: true };
    if (!/^-./.test(a)) return { error: `unknown option '${a}'` };
    for (let k = 1; k < a.length; k++) {
      const c = a[k]!;
      if (c === 'b') o.batch = true;
      else if (c === 'c') o.full = !o.full;
      else if ('nduUpo'.includes(c)) {
        const v = a.slice(k + 1) || args[++i];
        if (v === undefined) return { error: `option requires an argument -- '${c}'` };
        if (c === 'n') {
          if (!/^[1-9]\d*$/.test(v)) return { error: `bad iterations argument '${v}'` };
          o.times = Number(v);
        } else if (c === 'd') {
          if (!(Number(v) >= 0)) return { error: `bad delay interval '${v}'` };
          o.delay = Math.max(0.5, Number(v));
        } else if (c === 'p') {
          const ids = v.split(',').map(Number);
          if (ids.some((n) => !Number.isInteger(n))) return { error: `bad pid '${v}'` };
          o.pids = [...(o.pids ?? []), ...ids];
        } else if (c === 'o') {
          const name = v.replace(/^[-+]/, '');
          if (!SORTS.includes(name)) return { error: `unrecognized field name '${name}'` };
          o.sort = name;
          o.reverse = v.startsWith('-');
        } else {
          const u = /^\d+$/.test(v) ? m.users.user(Number(v)) : m.users.userByName(v);
          if (!u) return { error: 'Invalid user' };
          o.uid = u.uid;
        }
        break;
      } else return { error: `invalid option -- '${c}'` };
    }
  }
  return o;
}

/** What it uses at this moment: programs are never quite steady. */
function load(p: Proc, now: number): number {
  if (p.state === 'T' || !p.cpu) return 0;
  const beat = Math.sin((Math.floor(now / 1500) * 7.3 + p.pid) * 1.7) * 0.18;
  return Math.max(0, Math.min(100, p.cpu * (1 + (p.cpu > 90 ? 0 : beat))));
}

const tenth = (n: number) => (Math.floor(n * 10) / 10).toFixed(1);
const mib = (kb: number) => (kb / 1024).toFixed(1).padStart(8);

function upFor(ms: number): string {
  const min = Math.floor(ms / 60_000);
  const d = Math.floor(min / 1440);
  const h = Math.floor(min / 60) % 24;
  return `${d ? `${d} day${d === 1 ? '' : 's'}, ` : ''}${h ? `${String(h).padStart(2)}:${String(min % 60).padStart(2, '0')}` : `${min % 60} min`}`;
}

/** One picture of the machine: the summary, the headings and a line for each process. */
export function topPage(m: Machine, o: TopOptions, columns: number): { text: string; kind: 'summary' | 'head' | 'busy' | 'row' }[] {
  const now = m.now();
  const all = m.procs.all();
  const shown = all.filter((p) => (!o.pids || o.pids.includes(p.pid)) && (o.uid === null || p.uid === o.uid));
  const counted = o.pids ? shown : all;
  const how = (s: string) => counted.filter((p) => (s === 'S' ? !'RTZ'.includes(p.state) : p.state === s)).length;
  const n = m.hardware.processors;
  const busy = Math.min(100, all.reduce((a, p) => a + load(p, now), 0) / n);
  const avg = all.reduce((a, p) => a + p.cpu, 0) / 100;
  const sys = Math.floor(busy * 1.6) / 10;
  const us = Math.max(0, busy - sys);
  const total = m.hardware.memory;
  const used = Math.min(total * 0.95, total * 0.04 + all.reduce((a, p) => a + Math.max(0, p.rss - p.shr * 0.8), 0));
  const cache = total * 0.11;
  const users = new Set(all.filter((p) => p.tty !== null && p.marks.includes('s')).map((p) => p.tty)).size;
  const d = new Date(now);
  const clock = [d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()].map((x) => String(x).padStart(2, '0')).join(':');
  const cell = (x: number) => tenth(x).padStart(5);
  const out: { text: string; kind: 'summary' | 'head' | 'busy' | 'row' }[] = [
    `top - ${clock} up ${upFor(now - m.booted)}, ${String(users).padStart(2)} user${users === 1 ? '' : 's'}${users === 1 ? ' ' : ''}, load average: ${(avg * 1.02).toFixed(2)}, ${(avg * 0.97).toFixed(2)}, ${(avg * 0.93).toFixed(2)}`.replace(/user , /, 'user,  '),
    `Tasks: ${String(counted.length).padStart(3)} total, ${String(how('R')).padStart(3)} running, ${String(how('S')).padStart(3)} sleeping, ${String(how('T')).padStart(3)} stopped, ${String(how('Z')).padStart(3)} zombie`,
    `%Cpu(s):${cell(us)} us,${cell(sys)} sy,${cell(0)} ni,${cell(100 - us - sys)} id,${cell(0)} wa,${cell(0)} hi,${cell(0)} si,${cell(0)} st `,
    `MiB Mem :${mib(total)} total,${mib(total - used - cache)} free,${mib(used)} used,${mib(cache)} buff/cache     `,
    `MiB Swap:${mib(0)} total,${mib(0)} free,${mib(0)} used.${mib(total - used)} avail Mem `,
    '',
  ].map((text) => ({ text, kind: 'summary' as const }));
  out.push({ text: '    PID USER      PR  NI    VIRT    RES    SHR S  %CPU  %MEM     TIME+ COMMAND', kind: 'head' });
  const key: Record<string, (p: Proc) => number | string> = {
    PID: (p) => p.pid, USER: (p) => m.users.userName(p.uid), PR: (p) => p.nice, NI: (p) => p.nice, VIRT: (p) => p.vsz, RES: (p) => p.rss, SHR: (p) => p.shr, S: (p) => p.state, '%CPU': (p) => load(p, now), '%MEM': (p) => p.rss,
    'TIME+': (p) => m.procs.usedBy(p), TIME: (p) => m.procs.usedBy(p), COMMAND: (p) => p.name,
  };
  const f = key[o.sort]!;
  const sign = o.reverse ? -1 : 1;
  const rows = [...shown].sort((a, b) => {
    const [x, y] = [f(a), f(b)];
    return x === y ? a.pid - b.pid : (x < y ? 1 : -1) * sign;
  });
  const room = Math.max(8, columns - 72);
  for (const p of rows) {
    const t = m.procs.usedBy(p);
    const time = `${Math.floor(t / 60_000)}:${String(Math.floor(t / 1000) % 60).padStart(2, '0')}.${String(Math.floor(t / 10) % 100).padStart(2, '0')}`;
    const kernel = p.command.startsWith('[');
    const pr = p.nice === -20 ? '0' : String(20 + p.nice);
    out.push({
      kind: p.state === 'R' ? 'busy' : 'row',
      text: `${String(p.pid).padStart(7)} ${fit(m.users.userName(p.uid), 8).padEnd(8)} ${pr.padStart(3)} ${String(p.nice).padStart(3)} ${String(kernel ? 0 : p.vsz).padStart(7)} ${String(kernel ? 0 : p.rss).padStart(6)} ${String(kernel ? 0 : p.shr).padStart(6)} ${p.state} ${tenth(load(p, now)).padStart(5)} ${tenth((p.rss * 100) / total).padStart(5)} ${time.padStart(9)} ${fit(o.full ? p.command : p.name, room)}`,
    });
  }
  return out;
}

const HELP = [
  'Help for Interactive Commands', '', '  q         leave', '  P  M  T  N   sort by processor, memory, time or process number', '  R         turn the order round', '  c         names or whole command lines',
  '  u         only one user’s processes (empty: all of them)', '  k         end a process: asks for its number, then for the signal', '  d         seconds between two pictures', '  Space     look again now', '', "Press any key to continue",
];

export class Top implements ScreenApp {
  readonly name = 'top';
  done = false;
  private columns = 80;
  private rows = 24;
  private message = '';
  private ask: { label: string; value: string; then(v: string): void } | null = null;
  private help = false;

  constructor(private readonly sh: Session, private readonly o: TopOptions) {}

  get every(): number {
    return this.ask ? 60_000 : this.o.delay * 1000;
  }

  resize(columns: number, rows: number): void {
    this.columns = Math.max(60, columns);
    this.rows = Math.max(10, rows);
  }

  get cursor(): { row: number; column: number } | null {
    return this.ask ? { row: 5, column: this.ask.label.length + this.ask.value.length } : null;
  }

  key(k: Key): void {
    if (this.help) {
      this.help = false;
      return;
    }
    if (k.ctrl && k.key.toLowerCase() === 'c') {
      this.done = true;
      return;
    }
    if (this.ask) {
      const a = this.ask;
      if (k.key === 'Escape') this.ask = null;
      else if (k.key === 'Enter') {
        this.ask = null;
        a.then(a.value.trim());
      } else if (k.key === 'Backspace') a.value = a.value.slice(0, -1);
      else if (k.key.length === 1 && !k.ctrl) a.value += k.key;
      return;
    }
    this.message = '';
    const { o } = this;
    const m = this.sh.machine;
    switch (k.key) {
      case 'q':
        this.done = true;
        return;
      case 'P': o.sort = '%CPU'; return;
      case 'M': o.sort = '%MEM'; return;
      case 'T': o.sort = 'TIME+'; return;
      case 'N': o.sort = 'PID'; return;
      case 'R': o.reverse = !o.reverse; return;
      case 'c': o.full = !o.full; return;
      case 'h':
      case '?':
        this.help = true;
        return;
      case ' ':
      case 'Enter':
        return;
      case 'd':
        this.ask = { label: `Change delay from ${o.delay.toFixed(1)} to `, value: '', then: (v) => (Number(v) > 0 ? (o.delay = Math.max(0.5, Number(v))) : v ? (this.message = 'Unacceptable floating point') : undefined) };
        return;
      case 'u':
        this.ask = {
          label: 'Which user (blank for all) ', value: '',
          then: (v) => {
            const u = v ? (m.users.userByName(v) ?? m.users.user(Number(v))) : null;
            if (v && !u) this.message = 'Invalid user';
            else o.uid = u?.uid ?? null;
          },
        };
        return;
      case 'k': {
        const first = topPage(m, o, this.columns).find((l) => l.kind === 'busy' || l.kind === 'row');
        const usual = Number(first?.text.trim().split(' ')[0] ?? 1);
        this.ask = {
          label: `PID to signal/kill [default pid = ${usual}] `, value: '',
          then: (v) => {
            const pid = v ? Number(v) : usual;
            if (!Number.isInteger(pid)) {
              this.message = 'Unacceptable integer';
              return;
            }
            this.ask = {
              label: `Send pid ${pid} signal [15/sigterm] `, value: '',
              then: (s) => {
                const sig = s ? signalOf(s) : 15;
                if (sig === null) {
                  this.message = 'Invalid signal';
                  return;
                }
                const why = m.procs.signal(pid, sig, this.sh.cred);
                if (why) this.message = `Failed signal pid '${pid}' with '${sig}': ${why === 'EPERM' ? 'Operation not permitted' : 'No such process'}`;
              },
            };
          },
        };
        return;
      }
      default:
        if (k.key.length === 1) this.message = "Unknown command - try 'h' for help";
    }
  }

  lines(): string[] {
    if (this.help) return HELP;
    const page = topPage(this.sh.machine, this.o, this.columns);
    const out = page.slice(0, this.rows).map((l) =>
      l.kind === 'head' ? `\x1b[7m${l.text.padEnd(this.columns)}\x1b[0m` : l.kind === 'busy' ? `\x1b[1m${l.text}\x1b[0m` : l.kind === 'summary' ? l.text.replace(/(\d+[:\d.]*)(?= (?:total|running|sleeping|stopped|zombie|us|sy|ni|id|wa|hi|si|st|free|used|buff|avail))/g, '\x1b[1m$1\x1b[0m') : l.text);
    out[5] = this.ask ? `\x1b[1m${this.ask.label}\x1b[0m${this.ask.value}` : this.message ? `\x1b[7m ${this.message} \x1b[0m` : '';
    return out;
  }
}
