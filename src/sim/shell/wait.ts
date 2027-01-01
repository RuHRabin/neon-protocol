/**
 * How NeonOS commands wait. Everything that runs is a generator: it hands out a `Wait` when it can't go on
 * yet, and goes on when it is given the answer. So a script can sleep, ask a question or fill the screen,
 * a loop that never ends doesn't freeze the game, and Ctrl+C can stop any of it.
 */
import type { Session } from '../machine';
import type { ScreenApp } from '../screen/screen';

/** An ssh session, or a shell started from this one, that the prompt moves into. */
export interface Login {
  session: Session;
  /** The other machine's name as typed, for "Connection to … closed."; null for a shell on the same machine. */
  name: string | null;
  /** Is the way there still open? */
  alive(): boolean;
}

/** How a line is asked for. */
export interface Asking {
  max?: number;
  secret?: boolean;
  until?: number;
}

export type Wait =
  /** Nothing to wait for: only lets the screen breathe during long work. */
  | { kind: 'tick' }
  /** Until this moment, in the machine's time. */
  | { kind: 'sleep'; until: number }
  /**
   * For a line from the keyboard. The answer is the line, or null for Ctrl+D. `max`: enough after so many characters, without
   * Enter. `secret`: what is typed isn't shown. `until`: only so long; then there is no answer.
   */
  | ({ kind: 'line' } & Asking)
  /** Until a full-screen program is closed. */
  | { kind: 'screen'; app: ScreenApp }
  /** Until the session it opens is left. The answer is that session's exit status. */
  | { kind: 'login'; login: Login }
  /** Until `ready` says so: another process has to do something first. */
  | { kind: 'until'; ready: () => boolean };

export type Reply = string | number | null | undefined;
export type Run<T = number> = Generator<Wait, T, Reply>;

export const TICK: Wait = { kind: 'tick' };

/** Input of a command: a text (from a pipe or a file) that is used up as it is read, or the keyboard. */
export class Input {
  private pos = 0;
  private ended = false;
  /** The last question got no answer in time. */
  late = false;

  constructor(
    /** null: the keyboard. */
    private readonly text: string | null,
  ) {}

  get keyboard(): boolean {
    return this.text === null;
  }

  /** Everything that is left; null if it would have to come from the keyboard. */
  rest(): string | null {
    if (this.text === null) return null;
    const r = this.text.slice(this.pos);
    this.pos = this.text.length;
    return r;
  }

  /** The next line without its end; null when there is no more. `whole`: false if the last line had no end. */
  *line(how: Asking = {}): Run<{ text: string; whole: boolean } | null> {
    const { max } = how;
    this.late = false;
    if (this.text === null) {
      if (this.ended) return null;
      const r = yield { kind: 'line', ...how };
      if (r === undefined && how.until !== undefined) {
        this.late = true;
        return null;
      }
      if (typeof r !== 'string') {
        this.ended = true;
        return null;
      }
      return { text: r, whole: true };
    }
    if (this.pos >= this.text.length) return null;
    const nl = this.text.indexOf('\n', this.pos);
    const stop = nl < 0 ? this.text.length : nl;
    if (max && stop - this.pos >= max) {
      const text = this.text.slice(this.pos, this.pos + max);
      this.pos += max;
      return { text, whole: true };
    }
    const text = this.text.slice(this.pos, stop);
    this.pos = nl < 0 ? stop : stop + 1;
    return { text, whole: nl >= 0 };
  }

  /** Everything that is left, from the keyboard too (up to Ctrl+D). */
  *all(): Run<string> {
    if (this.text !== null) return this.rest()!;
    let out = '';
    for (let l = yield* this.line(); l; l = yield* this.line()) out += `${l.text}\n`;
    return out;
  }
}
