/** Manual pages for processes, services and scripts. Same rules as manpages.ts: only what NeonOS can do. */
import type { Page } from './manpages';

export const SYSTEM_PAGES: Record<string, Page> = {
  ps: {
    name: 'ps - show what is running',
    synopsis: 'ps [aux | -ef] [-u USER] [-p PID]... [-C NAME] [-o COLUMNS]',
    description:
      'Every program that runs is a process with a number, its PID. "ps" alone shows only yours, at this terminal. "ps aux" shows all of them, with their owner, ' +
      'how much of the processor and memory they use, and the whole command. In STAT, S means asleep (waiting for something), R running, T stopped.',
    options: [
      ['aux', 'all processes, with owner and use of processor and memory'],
      ['-ef', 'all processes, with the PID of the one that started each (PPID)'],
      ['-u USER', 'processes of one user'],
      ['-p PID', 'only this process; several numbers with commas'],
      ['-C NAME', 'processes with this name'],
      ['-o COLUMNS', 'choose the columns: pid, ppid, user, stat, pcpu, pmem, etime, unit, comm, args …'],
      ['--sort=COLUMN', 'order by a column; --sort=-pcpu puts the busiest first'],
      ['f, --forest', 'draw who started whom'],
    ],
    examples: [['ps aux', 'everything that runs'], ['ps aux | grep relay', 'look for one of them (the grep finds itself, too)'], ['ps -ef --forest', 'as a family tree']],
    seeAlso: ['top', 'pgrep', 'kill', 'systemctl'],
  },
  top: {
    name: 'top - watch what is running',
    synopsis: 'top [-d SECONDS] [-u USER] [-p PID] [-o COLUMN] [-b] [-n TIMES]',
    description:
      'Like ps, but it stays on the screen and keeps up. The busiest process stands at the top. Keys: q leaves, P sorts by processor, M by memory, ' +
      'k ends a process (it asks for the PID), h shows the rest.',
    options: [
      ['-d SECONDS', 'time between two pictures (usually 3)'],
      ['-u USER', 'only processes of this user'],
      ['-p PID', 'only this process'],
      ['-o COLUMN', 'sort by a column, for example %MEM'],
      ['-b', 'print plain text, for pipes and files; use it with -n 1'],
      ['-n TIMES', 'stop after so many pictures'],
    ],
    examples: [['top', 'watch; press q to leave'], ['top -bn1 | grep warden', 'one picture, searched']],
    seeAlso: ['ps', 'kill'],
  },
  kill: {
    name: 'kill - send a signal to a process (shell builtin)',
    synopsis: 'kill [-SIGNAL] PID | %JOB...  |  kill -l',
    description:
      'Ask a process to end. Without a signal it sends TERM (15): a polite request, which gives the program time to tidy up, and which it may ignore. KILL (9) can’t be ignored, ' +
      'but the program gets no chance to save anything: try TERM first. You can end your own processes; for others you need root. ' +
      'If a process comes back at once, a service manager is starting it again: see systemctl.',
    options: [
      ['-TERM, -15', 'please end (the usual one)'],
      ['-KILL, -9', 'end it, whatever it says'],
      ['-STOP, -CONT', 'hold it, and let it go on'],
      ['-0', 'send nothing: only ask whether it is there'],
      ['-l', 'list all signals'],
    ],
    examples: [['kill 4711', 'ask process 4711 to end'], ['kill -9 4711', 'if it doesn’t listen'], ['kill %1', 'end job 1 of this shell']],
    seeAlso: ['ps', 'pkill', 'jobs', 'systemctl'],
  },
  pgrep: {
    name: 'pgrep - find processes by name',
    synopsis: 'pgrep [-lacfxnov] [-u USER] PATTERN',
    description: 'Print the PIDs of all processes whose name matches PATTERN. Unlike "ps aux | grep", it doesn’t find itself.',
    options: [
      ['-l', 'also show the name'],
      ['-a', 'also show the whole command'],
      ['-f', 'search the whole command, not only the name'],
      ['-x', 'the name must be exactly PATTERN'],
      ['-u USER', 'only processes of USER'],
      ['-n, -o', 'only the newest, or the oldest'],
      ['-c', 'only count them'],
    ],
    examples: [['pgrep -l door', 'processes with door in their name'], ['pgrep -f relay.sh', 'a script, by its file name']],
    seeAlso: ['ps', 'pkill'],
  },
  pkill: {
    name: 'pkill - send a signal to processes by name',
    synopsis: 'pkill [-SIGNAL] [-fxnoe] [-u USER] PATTERN',
    description: 'Like kill, but for every process whose name matches PATTERN. That can be more than you think: run pgrep -l with the same words first, and read what it finds.',
    options: [
      ['-9, -KILL …', 'another signal than TERM'],
      ['-f', 'search the whole command, not only the name'],
      ['-x', 'the name must be exactly PATTERN'],
      ['-u USER', 'only processes of USER'],
      ['-e', 'say which ones it hit'],
    ],
    examples: [['pgrep -l sleep', 'look first'], ['pkill sleep', 'then end them']],
    seeAlso: ['pgrep', 'kill'],
  },
  sleep: {
    name: 'sleep - wait',
    synopsis: 'sleep NUMBER[smhd]...',
    description: 'Do nothing for NUMBER seconds (or minutes, hours, days). In a script it is the pause between two looks at something. Ctrl+C ends it early.',
    examples: [['sleep 5', 'five seconds'], ['sleep 2m', 'two minutes'], ['sleep 300 &', 'in the background: a harmless process to practise kill on']],
    seeAlso: ['jobs', 'kill'],
  },
  systemctl: {
    name: 'systemctl - look after services',
    synopsis: 'systemctl COMMAND [UNIT]...',
    description:
      'A service is a program that runs in the background for the whole machine. systemd, process 1, starts services, brings them back if they shall always run, and keeps their journal. ' +
      'systemctl is how you talk to it. Each service is described in a unit file, usually in /etc/systemd/system. Looking is allowed to everybody; changing needs root (sudo).',
    options: [
      ['status UNIT', 'is it running, since when, and what did it say last?'],
      ['start, stop, restart', 'now, once'],
      ['enable, disable', 'at every start of the machine; add --now to do it at once, too'],
      ['is-active, is-enabled', 'one word as the answer: good in scripts'],
      ['list-units', 'all services in use; with --failed only those that broke'],
      ['list-unit-files', 'all there are'],
      ['cat UNIT', 'show its unit file'],
      ['daemon-reload', 'read the unit files again, after you changed one'],
      ['show UNIT -p NAME', 'one fact, for example -p MainPID'],
      ['kill UNIT', 'send a signal to its processes (-s NAME for another one than TERM)'],
      ['reset-failed', 'forget that something failed'],
    ],
    examples: [['systemctl status pump', 'how is it?'], ['sudo systemctl restart pump', 'stop it and start it again'], ['systemctl --failed', 'what is broken?'], ['sudo systemctl disable --now pump', 'off, and off after the next start, too']],
    seeAlso: ['journalctl', 'ps'],
    notes: 'The real "enable" makes a link in a .wants folder. NeonOS says the same words but has no links: systemctl is-enabled tells you.',
  },
  journalctl: {
    name: 'journalctl - read the journal',
    synopsis: 'journalctl [-u UNIT] [-n LINES] [-p LEVEL] [-b] [-r] [-f] [-g PATTERN] [--since TIME]',
    description:
      'What services say goes into the journal, line after line, with the time and the program. Without options you get all of it: usually ask for one unit. ' +
      'Root and members of the groups adm and systemd-journal may read everything.',
    options: [
      ['-u UNIT', 'only this service'],
      ['-n LINES', 'only the last so many lines (10 if you give no number)'],
      ['-p LEVEL', 'only lines at least this serious: err, warning, notice, info'],
      ['-b', 'only since the machine was switched on; -b -1 the time before'],
      ['--since, --until', 'a time: "2089-11-02 23:40", "1 hour ago", today, yesterday'],
      ['-g PATTERN', 'only lines that match'],
      ['-r', 'the newest first'],
      ['-f', 'wait, and show new lines as they come (Ctrl+C ends it)'],
      ['-o cat', 'only the texts, without time and names'],
    ],
    examples: [['journalctl -u pump -n 20', 'the last 20 lines of one service'], ['journalctl -p err -b', 'errors since the start'], ['journalctl --since "10 min ago"', 'what happened just now?']],
    seeAlso: ['systemctl', 'grep'],
    notes: 'The real one opens long output in a pager. NeonOS prints it all: use -n, or a pipe into grep.',
  },
  nano: {
    name: 'nano - a small text editor',
    synopsis: 'nano [+LINE] [FILE]',
    description:
      'Open FILE and change it: type, and the text goes in where the cursor stands. The useful keys are named at the bottom; ^ means Ctrl. ^O writes the file, ^X leaves. ' +
      'If you leave with changes, nano asks what to do with them.',
    options: [['+LINE', 'start on this line']],
    examples: [['nano notes.txt', 'change a file, or begin a new one'], ['nano +12 door.sh', 'go straight to line 12, where bash found a mistake']],
    seeAlso: ['cat', 'bash'],
    notes: 'Where Is is on F6 here: Ctrl+W, the usual key, would close your browser’s tab.',
  },
  bash: {
    name: 'bash - the shell, and the language of scripts',
    synopsis: 'bash [-xn] [FILE [ARGUMENT]...]  |  bash -c COMMANDS',
    description:
      'bash is the program that reads what you type. Given a FILE, it runs the commands in it: that is a script. Put them in a file, begin it with #!/bin/bash, make it executable with chmod +x, ' +
      'and ./FILE runs it. In a script, $1 is the first argument, $? the answer of the last command, and "help if", "help for", "help while" and "help case" show how to decide and repeat.',
    options: [
      ['-x', 'show every command before it runs: the best way to find a mistake'],
      ['-n', 'only check the script for mistakes, don’t run it'],
      ['-c COMMANDS', 'run COMMANDS instead of a file'],
    ],
    examples: [['bash door.sh', 'run a script (it needn’t be executable for this)'], ['bash -x door.sh', 'and watch it think'], ['bash', 'a shell inside this one; exit leaves it']],
    seeAlso: ['test', 'read', 'nano', 'chmod'],
  },
  test: {
    name: 'test, [ - ask a question (shell builtin)',
    synopsis: 'test EXPRESSION  |  [ EXPRESSION ]',
    description: 'Answer a question with success (yes) or failure (no), for if and while. [ is the same command: it needs a space after [ and before ].',
    options: [
      ['-f FILE, -d FILE', 'is it a file? is it a folder?'],
      ['-e, -s, -r, -w, -x', 'is it there? is it not empty? may I read, write, run it?'],
      ['-z TEXT, -n TEXT', 'is the text empty? is it not?'],
      ['A = B, A != B', 'are two texts the same? are they different?'],
      ['A -eq B', 'are two numbers equal? also -ne -lt -le -gt -ge'],
      ['! EXPRESSION', 'the opposite'],
      ['X -a Y, X -o Y', 'both; one of them'],
    ],
    examples: [['[ -f notes.txt ] && echo yes', 'is the file there?'], ['if [ "$name" = ada ]; then echo hello; fi', 'quotes keep it right when name is empty']],
    seeAlso: ['bash'],
  },
  '[': {
    name: '[ - ask a question (shell builtin)',
    synopsis: '[ EXPRESSION ]',
    description: 'The same as test, with a ] at the end. It is a command like any other, so it needs a space after [ and before ]. "man test" lists the questions.',
    examples: [['[ -d logs ] && ls logs', 'only if it is a folder']],
    seeAlso: ['test'],
  },
  read: {
    name: 'read - read a line into a variable (shell builtin)',
    synopsis: 'read [-r] [-s] [-p PROMPT] [-n COUNT] [-t SECONDS] [NAME]...',
    description: 'Wait for one line, from the keyboard, a pipe or a file, and put it into NAME. With several names, each gets a word and the last one gets the rest. At the end of the input it fails, which is what ends "while read line".',
    options: [
      ['-p PROMPT', 'say something first'],
      ['-r', 'take backslashes as they are'],
      ['-n COUNT', 'enough after COUNT characters'],
      ['-s', 'don’t show what is typed'],
      ['-t SECONDS', 'give up after so long; the exit status is then 142'],
    ],
    examples: [['read -p "Name: " name', 'ask, and remember the answer in $name'], ['while read line; do echo "> $line"; done < notes.txt', 'go through a file line by line']],
    seeAlso: ['bash', 'test'],
  },
  jobs: {
    name: 'jobs - list what runs in the background (shell builtin)',
    synopsis: 'jobs [-l]',
    description: 'A command that ends with & runs in the background: the prompt comes back at once. jobs lists them; %1 means job 1, for kill, fg and wait.',
    options: [['-l', 'also show their PIDs']],
    examples: [['sleep 60 &', 'start one'], ['jobs', 'look at it'], ['kill %1', 'end it']],
    seeAlso: ['fg', 'wait', 'kill', 'ps'],
  },
  fg: {
    name: 'fg - bring a job to the front (shell builtin)',
    synopsis: 'fg [%JOB]',
    description: 'Wait for a background job as if it had been started without &. Ctrl+C then ends it.',
    examples: [['fg', 'the last one'], ['fg %2', 'job 2']],
    seeAlso: ['jobs', 'bg'],
  },
  bg: {
    name: 'bg - let a stopped job go on (shell builtin)',
    synopsis: 'bg [%JOB]',
    description: 'Let a job that was held (kill -STOP) go on in the background.',
    examples: [['bg %1', 'job 1 goes on']],
    seeAlso: ['jobs', 'fg', 'kill'],
  },
  wait: {
    name: 'wait - wait for background jobs (shell builtin)',
    synopsis: 'wait [%JOB | PID]...',
    description: 'Go on only when the jobs have ended; without a job, when all of them have. Its answer is that of the last job.',
    examples: [['wait', 'until everything started with & is done']],
    seeAlso: ['jobs'],
  },
  source: {
    name: 'source - run a file in this shell (shell builtin)',
    synopsis: 'source FILE [ARGUMENT]...',
    description: 'Run the commands of FILE here, not in a shell of their own: variables it sets and folders it goes into stay as they are when it ends. A dot does the same: . FILE',
    examples: [['source settings.sh', 'take over its variables']],
    seeAlso: ['bash', 'export'],
  },
  '.': {
    name: '. - run a file in this shell (shell builtin)',
    synopsis: '. FILE [ARGUMENT]...',
    description: 'The same as source.',
    seeAlso: ['source'],
  },
  export: {
    name: 'export - let programs see a variable (shell builtin)',
    synopsis: 'export [NAME[=VALUE]]...',
    description: 'A variable belongs to this shell only. Exported, every program and script started from here gets a copy of it.',
    examples: [['export SECTOR=9', 'set it and pass it on'], ['export', 'list all of them']],
    seeAlso: ['unset', 'bash'],
  },
  unset: {
    name: 'unset - forget a variable (shell builtin)',
    synopsis: 'unset [-f] NAME...',
    description: 'Remove a variable, or with -f a function.',
    examples: [['unset SECTOR', 'as if it had never been there']],
    seeAlso: ['export'],
  },
  set: {
    name: 'set - switches of the shell (shell builtin)',
    synopsis: 'set [-eux] [-o pipefail] [--] [ARGUMENT]...',
    description: 'Change how this shell behaves; + instead of - switches off again. With --, the words that follow become $1, $2 and so on. Alone it lists all variables.',
    options: [
      ['-e', 'end the script at the first command that fails'],
      ['-u', 'a variable that was never set is a mistake'],
      ['-x', 'show every command before it runs'],
      ['-o pipefail', 'a pipe fails if any part of it does'],
    ],
    examples: [['set -eu', 'a careful beginning for a script']],
    seeAlso: ['bash'],
  },
  shift: {
    name: 'shift - drop the first argument (shell builtin)',
    synopsis: 'shift [N]',
    description: 'In a script: $2 becomes $1, $3 becomes $2 and so on, so a loop can go through all arguments.',
    examples: [['while [ $# -gt 0 ]; do echo "$1"; shift; done', 'one after the other']],
    seeAlso: ['bash'],
  },
  local: {
    name: 'local - a variable of a function (shell builtin)',
    synopsis: 'local NAME[=VALUE]...',
    description: 'Inside a function: a variable that is gone when the function ends, whatever it is called outside.',
    seeAlso: ['bash'],
  },
  break: {
    name: 'break - leave a loop (shell builtin)',
    synopsis: 'break [LEVELS]',
    description: 'End the loop around it at once; with a number, that many loops.',
    examples: [['while read l; do [ "$l" = stop ] && break; echo "$l"; done', 'until a line says stop']],
    seeAlso: ['continue', 'bash'],
  },
  continue: {
    name: 'continue - go on with the next round (shell builtin)',
    synopsis: 'continue [LEVELS]',
    description: 'Skip the rest of this round of a loop.',
    seeAlso: ['break', 'bash'],
  },
  return: {
    name: 'return - leave a function (shell builtin)',
    synopsis: 'return [STATUS]',
    description: 'End a function, or a file run with source. STATUS is its answer: 0 for yes, anything else for no.',
    seeAlso: ['exit', 'bash'],
  },
  eval: {
    name: 'eval - run a text as a command (shell builtin)',
    synopsis: 'eval [TEXT]...',
    description: 'Put the words together and run them as if they had been typed. Never do this with a text somebody else can choose.',
    seeAlso: ['bash'],
  },
  exec: {
    name: 'exec - become another program (shell builtin)',
    synopsis: 'exec COMMAND [ARGUMENT]...',
    description: 'Put COMMAND in the place of this shell: nothing after it runs. The last line of a service’s script often does this, so that no shell stays behind.',
    seeAlso: ['bash'],
  },
  ':': {
    name: ': - do nothing (shell builtin)',
    synopsis: ': [ARGUMENTS]',
    description: 'Succeed without doing anything. ": > FILE" empties a file, and "while :" goes on until something breaks the loop.',
    seeAlso: ['true', 'bash'],
  },
  true: {
    name: 'true - do nothing, successfully (shell builtin)',
    synopsis: 'true [ARGUMENTS]',
    description: 'Do nothing, and succeed: the exit status is 0. Used where a command has to stand that always works, above all in "while true", a loop that goes on until break, exit or Ctrl+C.',
    examples: [
      ['true && echo yes', 'what follows && runs after a success'],
      ['while true; do ls; sleep 1; done', 'again and again, once a second'],
    ],
    seeAlso: ['false', 'break'],
  },
  false: {
    name: 'false - do nothing, unsuccessfully (shell builtin)',
    synopsis: 'false [ARGUMENTS]',
    description: 'Do nothing, and fail: the exit status is 1. Good for trying out what a script does when something goes wrong.',
    examples: [['false || echo no', 'what follows || runs after a failure']],
    seeAlso: ['true'],
  },
};

/** Words of the shell's language: "help if". They are no commands, so man doesn't know them. */
export const TOPICS: Record<string, string> = {
  if: `if: if COMMANDS; then COMMANDS; [ elif COMMANDS; then COMMANDS; ]... [ else COMMANDS; ] fi
    Do something only if a command succeeds. The command is often [ … ].

    if [ -f notes.txt ]; then
      cat notes.txt
    else
      echo "no notes"
    fi
`,
  for: `for: for NAME in WORDS ... ; do COMMANDS; done
    Do something once for every word. Each time, $NAME is the next one.

    for f in *.log; do
      echo "$f has $(grep -c "" "$f") lines"
    done
`,
  while: `while: while COMMANDS; do COMMANDS; done
    Do something again and again as long as a command succeeds.

    while read line; do
      echo "> $line"
    done < notes.txt

    "while true" never ends by itself: break leaves it, and so does Ctrl+C.
`,
  until: `until: until COMMANDS; do COMMANDS; done
    Do something again and again until a command succeeds.

    until [ -f ready ]; do sleep 1; done
`,
  case: `case: case WORD in [PATTERN [| PATTERN]...) COMMANDS ;;]... esac
    Compare a word with patterns, and do what stands beside the first that fits. * fits everything.

    case "$1" in
      open|on)  echo opening ;;
      *)        echo "say open" ;;
    esac
`,
  function: `function: NAME () { COMMANDS; }
    Give commands a name of their own. Inside, $1 is the first word after the name.

    greet() { echo "hello $1"; }
    greet ada
`,
};
TOPICS.then = TOPICS.else = TOPICS.elif = TOPICS.fi = TOPICS.if!;
TOPICS.do = TOPICS.done = TOPICS.for!;
TOPICS.esac = TOPICS.case!;
