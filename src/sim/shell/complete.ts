/**
 * Tab completion, bash-style: commands for the first word, paths after that
 * (directories only for cd). One match completes; several complete their common start,
 * and a second Tab lists them (the terminal decides when to list).
 */
import type { Session } from '../machine';
import { Vfs } from '../vfs';
import { cSort } from './expand';
import { hostEntries } from '../network/hosts';
import type { Registry } from './exec';
import { shownOn } from '../commands/index';

export interface Completion {
  /** Replace line[from, cursor) with `text`. */
  from: number;
  text: string;
  /** All candidates, for listing when the completion is ambiguous. */
  candidates: string[];
  /** True when nothing more can be completed without choosing. */
  ambiguous: boolean;
}

export function complete(line: string, cursor: number, sh: Session, registry: Registry): Completion {
  const before = line.slice(0, cursor);
  let start = before.length;
  while (start > 0 && !/[\s;|&<>]/.test(before[start - 1]!)) start--;
  const word = before.slice(start);
  const head = before.slice(0, start);
  const firstWord = /^\s*$/.test(head) || /(\|\||&&|[;|])\s*$/.test(head);
  // sudo is followed by a command too: sudo ca<Tab>, sudo -u ada ca<Tab>
  const afterSudo = /(?:^|[|;&]\s*|\s)sudo(?:\s+-[ug]\s+\S+|\s+-[a-zA-Z]+)*\s+$/.test(head) && !/-[ug]\s+$/.test(head);
  const cmdName = head.trim().split(/\s+/)[0] ?? '';

  let candidates: string[];
  let dirsOnly = false;
  let base = '';

  if ((firstWord || (afterSudo && registry.has('sudo'))) && !word.includes('/')) {
    candidates = [...registry.values()].filter((s) => shownOn(sh.machine, s)).map((s) => s.name).filter((n) => n.startsWith(word)).sort(cSort).map((n) => `${n} `);
  } else {
    dirsOnly = cmdName === 'cd';
    const slash = word.lastIndexOf('/');
    base = slash >= 0 ? word.slice(0, slash + 1) : '';
    const partial = slash >= 0 ? word.slice(slash + 1) : word;
    const dirText = base === '' ? '.' : base.startsWith('~') ? sh.home + base.slice(1) : base;
    const dirAbs = Vfs.abs(sh.cwd, dirText);
    let names: string[];
    try {
      names = sh.machine.vfs.readdir(dirAbs, sh.cred);
    } catch {
      names = [];
    }
    candidates = names
      .filter((n) => n.startsWith(partial) && (partial.startsWith('.') || !n.startsWith('.')))
      .map((n) => ({ n, dir: sh.machine.vfs.isDir(Vfs.abs(dirAbs, n), sh.cred) }))
      .filter((e) => !dirsOnly || e.dir)
      .sort((a, b) => cSort(a.n, b.n))
      .map((e) => (e.dir ? `${e.n}/` : `${e.n} `));
    candidates = candidates.map((c) => base + c);
    if (/^(ssh|scp|ping)$/.test(cmdName) && registry.has(cmdName) && slash < 0 && !word.startsWith('-')) {
      // machines by name, from /etc/hosts: ssh bo<Tab>, scp file operator@bo<Tab>
      const at = cmdName === 'ping' ? '' : word.slice(0, word.lastIndexOf('@') + 1);
      const tail = cmdName === 'scp' ? ':' : ' ';
      const hosts = hostEntries(sh.machine).filter((e) => e.ip >>> 24 !== 127).flatMap((e) => [e.name, ...e.aliases]);
      const named = [...new Set(hosts)].map((n) => at + n).filter((n) => n.startsWith(word)).sort(cSort).map((n) => n + tail);
      candidates = cmdName === 'scp' ? [...candidates, ...named] : named;
    }
  }

  if (candidates.length === 0) return { from: start, text: word, candidates: [], ambiguous: false };
  if (candidates.length === 1) return { from: start, text: candidates[0]!, candidates, ambiguous: false };
  // common prefix of all candidates (without the trailing space or slash marker)
  const plain = candidates.map((c) => c.replace(/[ ]$/, ''));
  let prefix = plain[0]!;
  for (const c of plain) while (!c.startsWith(prefix)) prefix = prefix.slice(0, -1);
  return {
    from: start,
    text: prefix.length > word.length ? prefix : word,
    candidates: candidates.map((c) => c.trimEnd().slice(base.length)),
    ambiguous: prefix.length <= word.length,
  };
}
