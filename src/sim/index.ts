/**
 * NeonOS — the simulated Linux system.
 *
 * Hard rule: nothing in src/sim/ may use browser APIs, three.js, other game layers
 * or anything that reaches the real operating system. ESLint and a unit test
 * (tests/unit/sim-isolation.test.ts) enforce this.
 */
export const NEONOS_VERSION = '0.2.0';

export { Shell } from './shell/shell';
export type { Move, RunResult, RunOptions } from './shell/shell';
export type { OutputEvent } from './shell/exec';
export type { Wait } from './shell/wait';
export type { Key, ScreenApp } from './screen/screen';
export type { Completion } from './shell/complete';
export { Machine, Session, runningClock, fixedClock } from './machine';
export type { SessionSnapshot } from './machine';
export type { ServicesSnapshot } from './service/services';
export { UserDb } from './users';
export { Network, NetStack } from './network/network';
export type { NetSpec, NetSnapshot } from './network/network';
export { Vfs, ROOT } from './vfs';
export type { VfsSnapshot, Stat } from './vfs';
export { REGISTRY, availableOn } from './commands/index';
export { pageData as manPageData, type Page as ManPage } from './commands/manpages';
