/**
 * Programs that take the whole terminal (top, nano). They know nothing about the browser: they get keys
 * and a size, and answer with lines of text; colours are ANSI codes, as everywhere in NeonOS.
 */
export interface Key {
  /** "a", "Enter", "ArrowUp" … as the browser names them. */
  key: string;
  ctrl?: boolean;
  alt?: boolean;
  shift?: boolean;
}

export interface ScreenApp {
  readonly name: string;
  /** The program has closed: the line that started it goes on. */
  readonly done: boolean;
  /** Size in characters. */
  resize(columns: number, rows: number): void;
  key(k: Key): void;
  paste?(text: string): void;
  /** What the screen shows, one string for each row. */
  lines(): string[];
  /** Where the cursor stands, from 0; null: hidden. */
  readonly cursor: { row: number; column: number } | null;
  /** It changes by itself: draw it again after so many ms. */
  readonly every?: number;
}
