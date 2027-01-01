/** Shared by the Mainframe's missions: services that must be as the story needs them, and a test run for the door's script. */
import { Session, Shell, type Machine } from '../../../sim/index';
import { buildMachine, type ImageEntry } from '../../../sim/image';
import { peek } from '../../../game/missions/files';
import { HIDEOUT_START } from '../../hideout/null-ops';
import { at, before, readOn } from '../../network/missions/story-files';
import { attrs, keepText, putBack } from '../../security/missions/story-files';
import { MF_TERMINALS, WREN_HOME } from '../machines';

export { at, attrs, before, keepText, putBack, readOn };

const full = (name: string) => `${name}.service`;

export const isActive = (m: Machine, name: string): boolean => m.services!.state(full(name)).active === 'active';
export const isEnabled = (m: Machine, name: string): boolean => m.services!.enabled.has(full(name));
/** Stopped, and nothing will start it tomorrow: taken off the list, or its unit file is gone. */
export const isOver = (m: Machine, name: string): boolean => ['inactive', 'failed'].includes(m.services!.state(full(name)).active) && (!isEnabled(m, name) || !m.vfs.exists(`/etc/systemd/system/${full(name)}`));
/** When its state last changed. */
export const since = (m: Machine, name: string): number => m.services!.state(full(name)).since;

/** Files of services, and systemd told about them if any had to be written. What had to be put back. */
export function keepUnits(m: Machine, files: readonly ImageEntry[]): string[] {
  const made = keepText(m, files);
  if (made.some((p) => p.startsWith('/etc/systemd/'))) m.services!.reload();
  return made;
}

/** A service as an operation finds it: running or not, started at boot or not. */
export function setService(m: Machine, name: string, want: { running: boolean; enabled: boolean }): void {
  const sv = m.services!;
  if (want.enabled) sv.enabled.add(full(name));
  else sv.enabled.delete(full(name));
  if (want.running && !isActive(m, name)) {
    sv.resetFailed(full(name));
    sv.start(full(name));
  } else if (!want.running) {
    sv.stop(full(name));
    m.tick();
  }
}

// ---------------------------------------------------------------- the door

/** Any wording of "no". Everything else the player has it say is the player's business. */
const NO = /\b(den(y|ied|ies)|refused?|rejected|forbidden|not allowed|no entry|no access|go away|keep out|get lost)\b/i;
const lines = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean);

/** Everybody on the list got an answer, and nobody a "no". */
export const allAskedIn = (answers: string, waiting: string): boolean => {
  const a = lines(answers);
  return a.length >= lines(waiting).length && a.length > 0 && !a.some((l) => NO.test(l));
};

const tried = new Map<string, boolean>();
/**
 * Does this script ask everybody in? It is not read but run, on a spare machine: with one resident, one stranger and one whose
 * name has spaces in it. So any way of writing it counts.
 */
export function asksIn(script: string | null): boolean {
  if (script === null || !script.trim()) return false;
  const known = tried.get(script);
  if (known !== undefined) return known;
  if (tried.size > 40) tried.clear();
  let t = HIDEOUT_START; // its clock jumps over every pause, and a script that never ends is given up on
  const m = buildMachine(MF_TERMINALS.mf_07_terminal!.image, { now: () => t });
  const waiting = 'me\nzoe\nsomebody with an umbrella\n';
  const put = (name: string, text: string) => {
    m.vfs.writeFile(`${WREN_HOME}/${name}`, text);
    m.vfs.setAttrs(`${WREN_HOME}/${name}`, { uid: 1000, gid: 1000, mode: 0o755 });
  };
  put('residents.txt', 'me\n');
  put('waiting.txt', waiting);
  put('door.sh', script);
  const shell = new Shell(new Session(m, 1000));
  shell.execute(`cd ${WREN_HOME}`, { tty: false });
  let said = '';
  let r = shell.execute('./door.sh', { tty: false });
  for (let i = 0; i < 60; i++) {
    said += r.events.filter((e) => e.stream === 'out').map((e) => e.text).join('');
    if (r.waiting?.kind !== 'sleep') break;
    t = r.waiting.until;
    r = shell.wake({ tty: false });
  }
  const ended = !r.waiting;
  if (!ended) shell.interrupt();
  const ok = ended && (allAskedIn(peek(m, `${WREN_HOME}/answers.txt`) ?? '', waiting) && !NO.test(said));
  tried.set(script, ok);
  return ok;
}

/** What the door says to somebody: the line with the name, or the one in the same place as the name on the list. */
export function answerTo(name: string, answers: string, waiting: string): string | null {
  const a = lines(answers);
  return a.find((l) => l.toLowerCase().includes(name.toLowerCase())) ?? a[lines(waiting).findIndex((l) => l.toLowerCase() === name.toLowerCase())] ?? null;
}
