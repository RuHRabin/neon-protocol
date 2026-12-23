/**
 * Output formatting shared by commands, matching GNU coreutils in the C.UTF-8 locale.
 */
import type { Stat } from '../vfs';

export const ANSI = {
  reset: '\x1b[0m',
  dir: '\x1b[01;34m',
  exec: '\x1b[01;32m',
};

/** How cat and friends show a name in a message: quoted only if it has spaces or shell characters. */
export function quotef(s: string): string {
  return s === '' || /[\s'"\\$`&|;<>()*?[\]#~!{}=^]/.test(s) ? (s.includes("'") ? `"${s}"` : `'${s}'`) : s;
}

/** Visible width of a string, ignoring ANSI colour codes. */
export function visibleLength(s: string): number {
  // eslint-disable-next-line no-control-regex
  return s.replace(/\x1b\[[0-9;]*m/g, '').length;
}

/** "drwxr-xr-x" */
export function modeString(st: Pick<Stat, 'type' | 'mode'>): string {
  const t = st.type === 'dir' ? 'd' : '-';
  return t + permString(st.mode);
}

/** "rwxr-xr-x", with s, S, t and T where setuid, setgid and sticky are set. */
export function permString(mode: number): string {
  let s = '';
  for (const [shift, special, on, off] of [[6, 0o4000, 's', 'S'], [3, 0o2000, 's', 'S'], [0, 0o1000, 't', 'T']] as const) {
    const b = (mode >> shift) & 7;
    s += (b & 4 ? 'r' : '-') + (b & 2 ? 'w' : '-') + (mode & special ? (b & 1 ? on : off) : b & 1 ? 'x' : '-');
  }
  return s;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const SIX_MONTHS_MS = (365.2425 / 2) * 24 * 3600 * 1000;

/**
 * GNU ls date column (TZ=UTC): "Nov  3 02:14" for recent files,
 * "Nov  3  2087" for files more than six months old or in the future.
 */
export function lsDate(mtime: number, now: number): string {
  const d = new Date(mtime);
  const mon = MONTHS[d.getUTCMonth()]!;
  const day = String(d.getUTCDate()).padStart(2, ' ');
  const recent = mtime <= now && now - mtime < SIX_MONTHS_MS;
  if (recent) {
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const mm = String(d.getUTCMinutes()).padStart(2, '0');
    return `${mon} ${day} ${hh}:${mm}`;
  }
  return `${mon} ${day}  ${d.getUTCFullYear()}`;
}

/** GNU ls -h sizes: 512, 4.0K, 12K, 1.5M (rounded up, one decimal below 10). */
export function humanSize(bytes: number): string {
  if (bytes < 1024) return String(bytes);
  const units = ['K', 'M', 'G', 'T'];
  let v = bytes;
  let u = -1;
  do {
    v /= 1024;
    u++;
  } while (v >= 1024 && u < units.length - 1);
  if (v < 10) {
    const r = Math.ceil(v * 10) / 10;
    return r >= 10 ? `${Math.ceil(r)}${units[u]}` : `${r.toFixed(1)}${units[u]}`;
  }
  return `${Math.ceil(v)}${units[u]}`;
}

/** Disk usage in 1 KiB blocks as ext4 reports it: whole 4 KiB blocks. */
export function blocksKiB(st: Pick<Stat, 'type' | 'size'>): number {
  if (st.type === 'dir') return 4;
  return Math.ceil(st.size / 4096) * 4;
}

/**
 * GNU ls column layout ("ls -C"), following coreutils' calculate_columns(): try the most
 * columns first; each column is as wide as its longest name plus two spaces (minimum 3),
 * the last column without padding; a layout fits when its total is strictly less than the
 * width. Names run top-to-bottom, then left-to-right. (GNU pads with tabs where it can;
 * NeonOS always uses spaces, which looks identical: the same as "ls -T 0".)
 */
export function columns(names: string[], width: number): string {
  const n = names.length;
  if (n === 0) return '';
  const lens = names.map(visibleLength);
  const maxCols = Math.max(1, Math.min(Math.floor(width / 3), n));
  let chosen = 1;
  let chosenWidths: number[] = [Math.max(...lens)];
  for (let cols = maxCols; cols >= 1; cols--) {
    const rows = Math.ceil(n / cols);
    const widths = new Array<number>(cols).fill(3);
    for (let f = 0; f < n; f++) {
      const c = Math.floor(f / rows);
      widths[c] = Math.max(widths[c]!, lens[f]! + (c === cols - 1 ? 0 : 2));
    }
    if (cols === 1 || widths.reduce((a, b) => a + b, 0) < width) {
      chosen = cols;
      chosenWidths = widths;
      break;
    }
  }
  const rows = Math.ceil(n / chosen);
  let out = '';
  for (let r = 0; r < rows; r++) {
    let line = '';
    for (let c = 0; c < chosen; c++) {
      const i = r + c * rows;
      if (i >= n) break;
      const lastInRow = c === chosen - 1 || r + (c + 1) * rows >= n;
      line += lastInRow ? names[i] : names[i] + ' '.repeat(Math.max(0, chosenWidths[c]! - lens[i]!));
    }
    out += line + '\n';
  }
  return out;
}
