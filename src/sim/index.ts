/**
 * NeonOS — the simulated Linux system.
 *
 * Hard rule: nothing in src/sim/ may use browser APIs, three.js, other game layers
 * or anything that reaches the real operating system. ESLint and a unit test
 * (tests/unit/sim-isolation.test.ts) enforce this.
 */
import { Machine, Session } from './machine';
import { registryFor } from './commands/index';
import type { Effect, Login } from './commands/types';
import { run, type OutputEvent, type RunOptions, type RunResult } from './shell/exec';
import { complete, type Completion } from './shell/complete';

export const NEONOS_VERSION = '0.2.0';

interface Frame {
  session: Session;
  /** Set for sessions opened with ssh. */
  login?: Login;
  resume?: (exit: number) => RunResult;
}

/** What a terminal talks to: a login session, and any ssh sessions opened from it, one inside the other. */
export class Shell {
  private readonly frames: Frame[];

  constructor(session: Session) {
    this.frames = [{ session }];
  }

  /** The session the prompt is in now. */
  get session(): Session {
    return this.frames.at(-1)!.session;
  }

  /** The session on this terminal's own machine. */
  get base(): Session {
    return this.frames[0]!.session;
  }

  /** How many ssh sessions deep the prompt is. */
  get hops(): number {
    return this.frames.length - 1;
  }

  /** Run one line as typed by the player. Non-empty lines go into history first, as in bash. */
  execute(line: string, opts: RunOptions = {}): RunResult {
    // a connection whose way was cut breaks as soon as something is typed; the line is lost
    const broken = this.frames.findIndex((f) => f.login && !f.login.alive());
    if (broken > 0) {
      this.frames.length = broken + 1;
      const f = this.frames.pop()!;
      return this.settle(f.resume!(255), [{ stream: 'err', text: 'client_loop: send disconnect: Broken pipe\n' }]);
    }
    if (line.trim()) this.session.history.push(line);
    return this.settle(run(line, this.session, registryFor(this.session.machine), { login: true, ...opts }), []);
  }

  /** Follows logins and exits until a prompt is waiting again. */
  private settle(first: RunResult, before: OutputEvent[]): RunResult {
    const events = [...before];
    const effects: Effect[] = [];
    let r = first;
    for (;;) {
      events.push(...r.events);
      effects.push(...r.effects);
      if (r.login) {
        this.frames.push({ session: r.login.session, login: r.login, resume: r.resume! });
        return { exit: 0, events, effects };
      }
      if (!r.quit) return { exit: r.exit, events, effects };
      // real ones print these two on stderr; here they are good news, so not in red
      events.push({ stream: 'out', text: 'logout\n' });
      const f = this.frames.at(-1)!;
      if (!f.login) return { exit: r.exit, events, effects: [...effects, 'leave'] };
      this.frames.pop();
      events.push({ stream: 'out', text: `Connection to ${f.login.name} closed.\n` });
      r = f.resume!(r.exit);
    }
  }

  complete(line: string, cursor: number): Completion {
    return complete(line, cursor, this.session, registryFor(this.session.machine));
  }

  commandNames(): string[] {
    return [...registryFor(this.session.machine).keys()];
  }
}

export { Machine, Session };
export { runningClock, fixedClock } from './machine';
export { UserDb } from './users';
export { Network, NetStack } from './network/network';
export type { NetSpec, NetSnapshot } from './network/network';
export { Vfs, ROOT } from './vfs';
export type { VfsSnapshot, Stat } from './vfs';
export type { SessionSnapshot } from './machine';
export { REGISTRY, availableOn } from './commands/index';
export { pageData as manPageData, type Page as ManPage } from './commands/manpages';
export type { RunResult, OutputEvent } from './shell/exec';
export type { Completion } from './shell/complete';
