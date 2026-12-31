/**
 * Minimal ANSI SGR parser: turns NeonOS output (which uses real terminal colour codes,
 * like GNU ls) into styled text runs. Only the codes NeonOS emits are mapped; anything
 * else is dropped rather than shown as garbage.
 */
export interface Run {
  text: string;
  classes: string[];
}

const COLOURS: Record<number, string> = {
  30: 'k', 31: 'r', 32: 'g', 33: 'y', 34: 'b', 35: 'm', 36: 'c', 37: 'w',
  90: 'k', 91: 'r', 92: 'g', 93: 'y', 94: 'b', 95: 'm', 96: 'c', 97: 'w',
};

export function parseAnsi(input: string): Run[] {
  const runs: Run[] = [];
  let bold = false;
  let inverse = false;
  let colour: string | null = null;
  // eslint-disable-next-line no-control-regex
  const re = /\x1b\[([0-9;]*)m/g;
  let last = 0;
  const push = (raw: string) => {
    // drop control characters other than tab (newlines are split off before parsing)
    // eslint-disable-next-line no-control-regex
    const text = raw.replace(/[\x00-\x08\x0a-\x1f\x7f]/g, '');
    if (!text) return;
    const classes = [...(bold ? ['t-bold'] : []), ...(inverse ? ['t-inv'] : []), ...(colour ? [`t-${colour}`] : [])];
    const prev = runs[runs.length - 1];
    if (prev && prev.classes.join() === classes.join()) prev.text += text;
    else runs.push({ text, classes });
  };
  for (let m = re.exec(input); m; m = re.exec(input)) {
    push(input.slice(last, m.index));
    last = re.lastIndex;
    const codes = m[1] === '' ? [0] : m[1]!.split(';').map(Number);
    for (const c of codes) {
      if (c === 0) {
        bold = false;
        inverse = false;
        colour = null;
      } else if (c === 1) bold = true;
      else if (c === 7) inverse = true;
      else if (c === 27) inverse = false;
      else if (c === 22) bold = false;
      else if (c === 39) colour = null;
      else if (COLOURS[c]) colour = COLOURS[c]!;
    }
  }
  push(input.slice(last));
  return runs;
}
