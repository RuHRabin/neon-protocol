/**
 * The codex's data: how well the operator knows each command, from how often they used it
 * successfully, and which lore entries they have unlocked. Pure: no DOM, no three.js.
 */

/** Mastery by successful uses of a command (a line that ran without error). */
export const MASTERY = [
  { min: 0, title: 'Not used yet' },
  { min: 1, title: 'Novice' },
  { min: 5, title: 'Practised' },
  { min: 15, title: 'Mastered' },
] as const;

export function masteryFor(uses: number): { level: number; title: string; next: number | null } {
  let level = 0;
  for (let i = 0; i < MASTERY.length; i++) if (uses >= MASTERY[i]!.min) level = i;
  const next = MASTERY[level + 1]?.min ?? null;
  return { level, title: MASTERY[level]!.title, next };
}

/**
 * The commands a line runs, in order (`ls -a | cat > x; cd ..` → ls, cat, cd). Only names in
 * `known` count. A rough reading of the line is enough here: quotes are respected, and anything
 * the shell would reject simply adds nothing (the line also has to succeed to be counted).
 */
/** Words of the shell's language: what follows them is a command. */
const KEYWORDS = new Set(['if', 'then', 'elif', 'else', 'while', 'until', 'do', '!', '{', '(', 'time']);

export function commandsIn(line: string, known: ReadonlySet<string>): string[] {
  const out: string[] = [];
  let word = '';
  let quote = '';
  let atStart = true;
  let afterSudo = false;
  let skip = false;
  const flush = () => {
    if (afterSudo && atStart && word.startsWith('-')) {
      // an option of sudo; -u and -g also take the next word
      skip = /^-[a-zA-Z]*[ug]$/.test(word) || word === '--user' || word === '--group';
      word = '';
      return;
    }
    if (skip && word) {
      skip = false;
      word = '';
      return;
    }
    if (atStart && KEYWORDS.has(word)) {
      word = '';
      return;
    }
    if (atStart && word) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*=/.test(word)) {
        if (known.has(word)) out.push(word);
        // sudo's own command counts too: sudo -u ada cat file → sudo, cat
        atStart = word === 'sudo' && known.has('sudo');
        afterSudo = atStart;
      }
    }
    word = '';
  };
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (quote) {
      if (c === quote) quote = '';
      else word += c;
      continue;
    }
    if (c === "'" || c === '"') quote = c;
    else if (c === ' ' || c === '\t') flush();
    else if (c === '|' || c === ';' || c === '&' || c === '\n') {
      flush();
      atStart = true;
      afterSudo = skip = false;
    } else if (c === '<' || c === '>') {
      flush();
      // the redirection's target is a file name, not a command
      while (line[i + 1] === '>' || line[i + 1] === ' ') i++;
      let j = i + 1;
      while (j < line.length && !' |;&<>\n'.includes(line[j]!)) j++;
      i = j - 1;
    } else word += c;
  }
  flush();
  return out;
}

export interface CodexSave {
  /** Successful uses per command. */
  uses: Record<string, number>;
  /** Interactables read in the world (unlock lore). */
  read: string[];
}

/** Validates a save's codex part; anything odd is dropped rather than refusing the save. */
export function parseCodex(raw: unknown): CodexSave {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const uses: Record<string, number> = {};
  if (o.uses && typeof o.uses === 'object') {
    for (const [k, v] of Object.entries(o.uses as Record<string, unknown>).slice(0, 128)) {
      if (/^[a-z.:[][a-z-]{0,15}$/.test(k) && typeof v === 'number' && Number.isFinite(v) && v >= 0) uses[k] = Math.min(1e6, Math.floor(v));
    }
  }
  const read = Array.isArray(o.read) ? o.read.filter((x): x is string => typeof x === 'string' && /^[\w-]{1,32}$/.test(x)).slice(0, 128) : [];
  return { uses, read };
}
