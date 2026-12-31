/** The journal: everything services and systemd itself have said, in order. */

export interface JournalEntry {
  /** When, in the machine's time. */
  t: number;
  /** Who said it: "systemd", "run.sh". */
  ident: string;
  pid: number;
  text: string;
  /** 0 emergency … 3 error, 4 warning, 5 notice, 6 information, 7 debug. */
  prio: number;
  unit: string | null;
  /** 0: since the machine was last switched on; -1: the time before that … */
  boot: number;
  /** Which run of the unit it belongs to. */
  run: number;
}

export const LEVELS = ['emerg', 'alert', 'crit', 'err', 'warning', 'notice', 'info', 'debug'];

/** Kept in memory; and of those, what a save takes along. */
const MOST = 1500;
const SAVED = 300;

export class Journal {
  readonly entries: JournalEntry[] = [];
  /** Entries from here on are news: they aren't part of the machine's image. */
  private from = 0;

  add(e: JournalEntry): void {
    this.entries.push(e);
    if (this.entries.length - this.from > MOST) this.entries.splice(this.from, 1);
  }

  /** What is there now belongs to the machine's image. */
  settle(): void {
    this.from = this.entries.length;
  }

  news(): JournalEntry[] {
    return this.entries.slice(this.from).slice(-SAVED);
  }

  /** Replaces the news with those of a save. */
  restore(news: JournalEntry[]): void {
    this.entries.splice(this.from, Infinity, ...news);
  }
}
