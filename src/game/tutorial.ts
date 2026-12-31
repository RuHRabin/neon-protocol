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
    test: (o) => /interactive authentication required/i.test(o.stderr),
    tip: () => 'Looking at a service is free; starting, stopping and changing one is root’s job. Put sudo in front of the same command.',
  },
  {
    test: (o) => /Hint: You are currently not seeing messages/.test(o.stderr),
    tip: () => 'The journal only shows you your own messages. sudo journalctl shows them all, if you may.',
  },
  {
    test: (o) => /^Unit \S+ (could not be found|not found|not loaded)|Unit (file )?\S+ (not found|not loaded|does not exist)/m.test(o.stderr),
    tip: () => 'No service has that name here. systemctl list-units --all shows the ones there are; list-unit-files shows their files too.',
  },
  {
    test: (o) => /^Job for \S+ failed/m.test(o.stderr),
    tip: () => 'The service did not start. systemctl status NAME says how it ended, and journalctl -u NAME what it wrote before it did.',
  },
  {
    test: (o) => /bad unit file setting/.test(o.stderr),
    tip: () => 'The service’s own file has a mistake in it. systemctl cat NAME shows the file.',
  },
  {
    test: (o) => /changed on disk\. Run 'systemctl daemon-reload'/.test(o.stderr),
    tip: () => 'A service’s file was changed, and the service manager still works from the old one. systemctl daemon-reload makes it read the files again.',
  },
  {
    test: (o) => /No such process/.test(o.stderr),
    tip: () => 'Nothing runs under that number. It may have ended already, or come back under a new number: ps aux shows what runs now.',
  },
  {
    test: (o) => /kill\w*:.*Operation not permitted/.test(o.stderr),
    tip: () => 'That process belongs to someone else. You can only stop your own; for the others you need sudo.',
  },
  {
    test: (o) => /arguments must be process or job IDs/.test(o.stderr),
    tip: () => 'kill wants a number, not a name. pgrep NAME finds the number; pkill NAME does both at once.',
  },
  {
    test: (o) => /\[: missing `]'/.test(o.stderr),
    tip: () => 'A test needs a space before its closing ]. [ is a command, and ] is its last word.',
  },
  {
    test: (o) => /\[\S+: command not found/.test(o.stderr),
    tip: () => '[ is a command, so it needs a space after it: [ -f FILE ], not [-f FILE].',
  },
  {
    test: (o) => /unary operator expected|\[: too many arguments/.test(o.stderr),
    tip: () => 'A variable in the test is empty, or holds several words. Put it in quotes: [ "$name" = wren ]',
  },
  {
    test: (o) => /integer expression expected/.test(o.stderr),
    tip: () => '-eq, -lt and -gt compare numbers. To compare words, use = and !=.',
  },
  {
    test: (o) => /unexpected EOF while looking for matching/.test(o.stderr),
    tip: () => 'Something was opened and never closed: a quote, or a bracket. The message says which one.',
  },
  {
    test: (o) => /syntax error: unexpected end of file/.test(o.stderr),
    tip: () => 'The shell came to the end and was still waiting for a closing word: every if needs its fi, every for and while its done.',
  },
  {
    test: (o) => /syntax error near unexpected token/.test(o.stderr),
    tip: () => 'The shell found a word where it can’t stand. Look just before it: is there a then after if, a do after for or while, and a ; or a new line in front of them?',
  },
  {
    test: (o) => /command not found/.test(o.stderr),
    tip: (o) => {
      const word = /(\S+): command not found/.exec(o.stderr)?.[1] ?? '';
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

/** Why there is no prompt, for somebody who has never seen that. */
export function stallTip(why: 'input' | 'unfinished', line: string): string {
  if (why === 'input') return `Nothing is wrong: ${line.trim().split(/\s+/)[0]} was given no file, so it waits for you to type something. Ctrl+C stops it and brings the prompt back.`;
  const quote = openQuote(line);
  return quote
    ? `The > means that the line isn’t finished: a ${quote === "'" ? 'single' : 'double'} quote was opened and not closed. Type the missing ${quote} and press Enter, or press Ctrl+C to start again.`
    : 'The > means that the command isn’t finished: the shell waits for the rest. Go on typing, or press Ctrl+C to start again.';
}

/** The quote that is still open at the end, or ''. */
function openQuote(line: string): string {
  let open = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (c === '\\' && open !== "'") i++;
    else if (open ? c === open : c === "'" || c === '"') open = open ? '' : c;
  }
  return open;
}

/** After this many commands without completing an objective, ECHO points at the hint button. */
export const NUDGE_AFTER = 6;
