/** Signals by number, and what bash says when one ended a job. */
export const SIGNALS: readonly (readonly [number, string, string])[] = [
  [1, 'HUP', 'Hangup'], [2, 'INT', 'Interrupt'], [3, 'QUIT', 'Quit'], [4, 'ILL', 'Illegal instruction'], [5, 'TRAP', 'Trace/breakpoint trap'], [6, 'ABRT', 'Aborted'],
  [7, 'BUS', 'Bus error'], [8, 'FPE', 'Floating point exception'], [9, 'KILL', 'Killed'], [10, 'USR1', 'User defined signal 1'], [11, 'SEGV', 'Segmentation fault'],
  [12, 'USR2', 'User defined signal 2'], [13, 'PIPE', 'Broken pipe'], [14, 'ALRM', 'Alarm clock'], [15, 'TERM', 'Terminated'], [16, 'STKFLT', 'Stack fault'],
  [17, 'CHLD', ''], [18, 'CONT', ''], [19, 'STOP', 'Stopped (signal)'], [20, 'TSTP', 'Stopped'], [21, 'TTIN', 'Stopped (tty input)'], [22, 'TTOU', 'Stopped (tty output)'],
  [23, 'URG', ''], [24, 'XCPU', 'CPU time limit exceeded'], [25, 'XFSZ', 'File size limit exceeded'], [26, 'VTALRM', 'Virtual timer expired'], [27, 'PROF', 'Profiling timer expired'],
  [28, 'WINCH', ''], [29, 'IO', 'I/O possible'], [30, 'PWR', 'Power failure'], [31, 'SYS', 'Bad system call'],
];

/** A signal by name (TERM, SIGTERM, term) or number; null if there is no such signal. 0 only asks whether the process is there. */
export function signalOf(s: string): number | null {
  if (/^\d+$/.test(s)) return Number(s) === 0 || SIGNALS.some(([n]) => n === Number(s)) ? Number(s) : null;
  const name = s.toUpperCase().replace(/^SIG/, '');
  return SIGNALS.find(([, n]) => n === name)?.[0] ?? null;
}

export const signalName = (n: number): string => SIGNALS.find(([k]) => k === n)?.[1] ?? String(n);
export const signalText = (n: number): string => SIGNALS.find(([k]) => k === n)?.[2] || `Unknown signal ${n}`;

/** Signals that don't end a process by default. */
const HARMLESS = new Set([17, 18, 23, 28]);
const STOPS = new Set([19, 20, 21, 22]);
export const effectOf = (n: number): 'none' | 'stop' | 'go' | 'end' => (n === 18 ? 'go' : HARMLESS.has(n) ? 'none' : STOPS.has(n) ? 'stop' : 'end');
