/**
 * Tutorial runner (ECHO's side panel). Pure: decides what to show, the UI draws it.
 *
 * - The teaching card for the current objective: the concept, explained just before it is needed.
 * - Reactive tips: when a command fails in a common beginner's way, one short explanation of why.
 *   (Tips may look at the command and its output; objectives never do. See missions/types.ts.)
 * - A nudge towards the hint button after several commands with no progress.
 */
import type { MissionDef, MissionProgress, TeachCard } from './missions/types';

export interface CommandOutcome {
  line: string;
  exit: number;
  stderr: string;
  /** The machine has the permission tools (chmod and friends), so tips can point at them. */
  permissions?: boolean;
}

export function currentCard(def: MissionDef, p: MissionProgress): TeachCard | null {
  if (p.status !== 'active') return null;
  const obj = def.objectives[p.current];
  return obj ? (def.teach[obj.id] ?? null) : null;
}

/** Ordered: the first rule that matches wins. Each explains the error in plain words. */
const RULES: { test: (o: CommandOutcome) => boolean; tip: (o: CommandOutcome) => string }[] = [
  {
    test: (o) => /UNPROTECTED PRIVATE KEY FILE/.test(o.stderr),
    tip: () => 'ssh won’t use a private key that others can read. Make it yours alone: chmod 600 and the file it names.',
  },
  {
    test: (o) => /REMOTE HOST IDENTIFICATION HAS CHANGED/.test(o.stderr),
    tip: () => 'That machine shows a different key from last time. Either it was replaced, or something is pretending to be it. Find out which before you use ssh-keygen -R.',
  },
  {
    test: (o) => /Permission denied \(publickey\)/.test(o.stderr),
    tip: () => 'The machine answered, but no key of yours opens that account. Check the user name (USER@HOST), and that your key is in ~/.ssh.',
  },
  {
    test: (o) => /Name or service not known/.test(o.stderr),
    tip: () => 'No machine has that name. cat /etc/hosts lists the names this machine knows; an address like 10.8.0.1 works too.',
  },
  {
    test: (o) => /Connection refused/.test(o.stderr),
    tip: () => 'The machine is there, but nothing on it is listening for ssh. The way is fine; this machine just doesn’t take visitors.',
  },
  {
    test: (o) => /Network is unreachable/.test(o.stderr),
    tip: () => 'This machine, or a router on the way, knows no way there. ip route shows the ways this one knows; ip -br addr shows which interfaces are up.',
  },
  {
    test: (o) => /No route to host/.test(o.stderr),
    tip: () => 'Nobody answers at that address. The machine may be off, or the address may be wrong: ping -c 1 checks it.',
  },
  {
    test: (o) => /Connection timed out/.test(o.stderr),
    tip: () => 'No answer at all. If ping gets none either, the machine may not know the way back to you.',
  },
  {
    test: (o) => /^RTNETLINK answers: Operation not permitted/m.test(o.stderr),
    tip: () => 'Looking is free, changing the network is root’s job. sudo -l shows whether you may.',
  },
  {
    test: (o) => /Broken pipe/.test(o.stderr),
    tip: () => 'The connection broke, so you are back on the machine before it. The line you typed was not run.',
  },
  {
    test: (o) => /command not found/.test(o.stderr),
    tip: (o) => {
      const word = o.line.trim().split(/\s+/)[0] ?? '';
      const lower = word.toLowerCase();
      if (word !== lower) return `Commands are lower case: try "${lower}". Linux treats LS and ls as different words.`;
      return 'That isn’t a command on this machine. Type help to see every command it knows.';
    },
  },
  {
    test: (o) => /^rm: .*Is a directory/m.test(o.stderr),
    tip: () => 'That’s a folder, and rm only takes files unless you say otherwise. rm -r FOLDER removes it with everything inside, for good: look with ls first.',
  },
  {
    test: (o) => /-r not specified/.test(o.stderr),
    tip: () => 'That’s a folder. To copy a folder and everything in it, add -r: cp -r FOLDER COPY',
  },
  {
    test: (o) => /Is a directory/.test(o.stderr),
    tip: () => 'That’s a folder, not a file. cd goes into it; ls shows what’s inside.',
  },
  {
    test: (o) => /Not a directory/.test(o.stderr),
    tip: () => 'That’s a file, not a folder: you can read it with cat, but you can’t cd into it.',
  },
  {
    test: (o) => /No such file or directory/.test(o.stderr),
    tip: () => 'Names must match exactly, capitals included. Press Tab while typing a name and the terminal finishes it for you.',
  },
  {
    test: (o) => /is not in the sudoers file|may not run sudo/.test(o.stderr),
    tip: () => 'This user may not use sudo at all. id shows who you are here.',
  },
  {
    test: (o) => /is not allowed to execute/.test(o.stderr),
    tip: () => 'sudo works for you, but not for that command. sudo -l lists exactly what you may run, and as whom. Type it the way the list shows it, with the whole path.',
  },
  {
    test: (o) => /invalid mode/.test(o.stderr),
    tip: () => 'A mode is three digits (640) or letters: who (u, g, o, a), then + or - or =, then what (r, w, x). For example u+x.',
  },
  {
    test: (o) => /^chown: .*Operation not permitted/m.test(o.stderr),
    tip: () => 'Only root can give a file to another user. See what sudo lets you do: sudo -l',
  },
  {
    test: (o) => /Operation not permitted/.test(o.stderr),
    tip: () => 'That belongs to someone else. Only its owner, or root, can do that: ls -l shows the owner.',
  },
  {
    test: (o) => /^bash: \S*\/\S+: Permission denied/m.test(o.stderr) && !!o.permissions && !/>/.test(o.line),
    tip: () => 'To run a file you need x on it. ls -l shows whether you have it; if the file is yours, chmod u+x FILE adds it.',
  },
  {
    test: (o) => /Permission denied/.test(o.stderr) && !!o.permissions && /^\s*sudo\b.*>/.test(o.line),
    tip: () => 'The > is done by your own shell, before sudo starts, so it opens the file as you, not as root.',
  },
  {
    test: (o) => /Permission denied/.test(o.stderr) && !!o.permissions,
    tip: () => 'You’re not allowed to. ls -l shows the owner, the group and who may read (r), write (w) or run (x); id shows which of them you are.',
  },
  {
    test: (o) => /Permission denied/.test(o.stderr),
    tip: () => 'Some files and folders belong to other users and are locked to you. That’s permissions; you’ll learn them later.',
  },
  {
    test: (o) => /missing operand/.test(o.stderr),
    tip: (o) => `${o.line.trim().split(/\s+/)[0]} needs something to work on: add a name after it.`,
  },
];

export function reactiveTip(o: CommandOutcome): string | null {
  if (o.exit === 0 && !o.stderr) return null;
  for (const r of RULES) if (r.test(o)) return r.tip(o);
  return null;
}

/** After this many commands without completing an objective, ECHO points at the hint button. */
export const NUDGE_AFTER = 6;
