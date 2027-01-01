/** A command running in the background (started with &). */
import type { Ending, Proc } from '../proc/processes';
import { signalText } from '../proc/signals';

export interface Job {
  /** Its number: %1, %2 … */
  id: number;
  pid: number;
  proc: Proc;
  /** The command as typed. */
  text: string;
  ended: Ending | null;
  /** What it printed since the shell last looked. */
  output: { stream: 'out' | 'err'; text: string }[];
}

/** "[1]+  Running                 sleep 300 &" */
export function jobLine(j: Job, jobs: readonly Job[], pid = false): string {
  const mark = j === jobs.at(-1) ? '+' : j === jobs.at(-2) ? '-' : ' ';
  const state = j.ended ? (j.ended.signal ? signalText(j.ended.signal) : j.ended.code ? `Exit ${j.ended.code}` : 'Done') : j.proc.state === 'T' ? 'Stopped' : 'Running';
  return `[${j.id}]${mark}  ${pid ? `${j.pid} ` : ''}${state.padEnd(pid ? 22 : 22)}  ${j.text}${j.ended ? '' : j.proc.state === 'T' ? '' : ' &'}\n`;
}

/** The job a word like %1, %%, %+, %-, %name or a process number means. */
export function findJob(jobs: readonly Job[], spec: string): Job | null {
  if (!spec.startsWith('%')) return jobs.find((j) => j.pid === Number(spec)) ?? null;
  const s = spec.slice(1);
  if (s === '' || s === '%' || s === '+') return jobs.at(-1) ?? null;
  if (s === '-') return jobs.at(-2) ?? jobs.at(-1) ?? null;
  if (/^\d+$/.test(s)) return jobs.find((j) => j.id === Number(s)) ?? null;
  return jobs.find((j) => (s.startsWith('?') ? j.text.includes(s.slice(1)) : j.text.startsWith(s))) ?? null;
}
