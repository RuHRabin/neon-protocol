/**
 * Manual pages for NeonOS commands, laid out like real man pages
 * (NAME, SYNOPSIS, DESCRIPTION, OPTIONS, EXAMPLES, SEE ALSO) but written for beginners.
 * Options listed here are exactly the ones NeonOS supports.
 */

import { SYSTEM_PAGES } from './manpages-system';

export interface Page {
  name: string;
  synopsis: string;
  description: string;
  options?: [string, string][];
  examples?: [string, string][];
  seeAlso?: string[];
  notes?: string;
}

const PAGES: Record<string, Page> = {
  ...SYSTEM_PAGES,
  ls: {
    name: 'ls - list directory contents',
    synopsis: 'ls [OPTION]... [FILE]...',
    description:
      'List the files and directories inside each DIRECTORY (the current directory if you give none). ' +
      'Names starting with a dot are hidden unless you ask for them. Directories are shown in blue.',
    options: [
      ['-a, --all', 'also show hidden entries, including . (this directory) and .. (the parent)'],
      ['-A, --almost-all', 'show hidden entries, but not . and ..'],
      ['-l', 'long listing: permissions, links, owner, group, size, date, name'],
      ['-h, --human-readable', 'with -l, print sizes like 4.0K and 1.2M'],
      ['-1', 'one name per line'],
      ['-R, --recursive', 'also list every directory inside, all the way down'],
      ['-d, --directory', 'list directories themselves, not what is inside them'],
    ],
    examples: [
      ['ls', 'list the current directory'],
      ['ls -la', 'list everything, hidden files included, in long format'],
      ['ls /etc', 'list another directory'],
    ],
    seeAlso: ['cd', 'pwd'],
  },
  cd: {
    name: 'cd - change the working directory (shell builtin)',
    synopsis: 'cd [DIR]',
    description:
      'Move into DIR. With no DIR, go to your home directory. "cd .." goes up one level, ' +
      '"cd -" goes back to where you were before, and "cd ~" goes home.',
    examples: [
      ['cd /var/log', 'go to an absolute path (starts with /)'],
      ['cd notes', 'go into notes, inside the current directory (a relative path)'],
      ['cd ..', 'go up to the parent directory'],
    ],
    seeAlso: ['pwd', 'ls'],
  },
  pwd: {
    name: 'pwd - print working directory (shell builtin)',
    synopsis: 'pwd',
    description: 'Print the full path of the directory you are in. The path always starts at the root, /.',
    seeAlso: ['cd'],
  },
  cat: {
    name: 'cat - print files',
    synopsis: 'cat [OPTION]... [FILE]...',
    description: 'Print the contents of each FILE, one after another. With no FILE, or when FILE is -, read the input piped into cat.',
    options: [['-n, --number', 'number every line']],
    examples: [
      ['cat notes.txt', 'show a file'],
      ['cat -n /etc/motd', 'show a file with line numbers'],
    ],
    seeAlso: ['ls'],
    notes: 'With no FILE and no pipe, cat repeats what you type, line by line, until you press Ctrl+D on an empty line. "cat > notes.txt" writes it into a file.',
  },
  echo: {
    name: 'echo - print a line of text (shell builtin)',
    synopsis: 'echo [-neE] [TEXT]...',
    description: 'Print TEXT followed by a new line. Variables like $HOME are replaced by their value unless you use single quotes.',
    options: [
      ['-n', 'do not print the final new line'],
      ['-e', 'understand backslash escapes such as \\n (new line) and \\t (tab)'],
      ['-E', 'do not understand backslash escapes (the default)'],
    ],
    examples: [
      ['echo hello', 'print hello'],
      ['echo "I am $USER"', 'print a sentence with a variable in it'],
      ["echo 'I am $USER'", 'single quotes: print $USER literally'],
    ],
  },
  mkdir: {
    name: 'mkdir - make directories',
    synopsis: 'mkdir [OPTION]... DIRECTORY...',
    description: 'Create each DIRECTORY. The directory it goes into must already exist, unless you use -p.',
    options: [
      ['-p, --parents', 'make missing parent directories too; no error if the directory already exists'],
      ['-v, --verbose', 'print a message for each directory created'],
    ],
    examples: [
      ['mkdir ops', 'make one directory'],
      ['mkdir -p ops/relay/logs', 'make a whole path at once'],
    ],
    seeAlso: ['touch', 'ls'],
  },
  rmdir: {
    name: 'rmdir - remove empty directories',
    synopsis: 'rmdir [OPTION]... DIRECTORY...',
    description: 'Remove each DIRECTORY, but only if it is empty. Nothing inside is ever deleted: empty a folder first.',
    options: [['-v, --verbose', 'print a message for each directory removed']],
    examples: [
      ['rmdir oops', 'remove the empty folder oops'],
      ['ls -a oops', 'check it really is empty first'],
    ],
    seeAlso: ['mkdir', 'ls'],
  },
  touch: {
    name: 'touch - create files or update their time',
    synopsis: 'touch [OPTION]... FILE...',
    description: 'Create each FILE as an empty file if it does not exist. If it does exist, set its modification time to now.',
    options: [['-c, --no-create', 'do not create files that do not exist']],
    examples: [['touch signal.cfg', 'create an empty file (or refresh its time)']],
    seeAlso: ['mkdir', 'ls'],
  },
  clear: {
    name: 'clear - clear the terminal screen',
    synopsis: 'clear',
    description: 'Clear the screen. Your history is kept; press the Up arrow to see earlier commands. Ctrl+L does the same.',
  },
  history: {
    name: 'history - show command history (shell builtin)',
    synopsis: 'history [-c] [N]',
    description: 'List the commands you have typed in this terminal, numbered. With N, show only the last N.',
    options: [['-c', 'clear the history']],
    examples: [['history 5', 'show the last five commands']],
  },
  help: {
    name: 'help - list the commands available on this terminal',
    synopsis: 'help [COMMAND]',
    description: 'With no COMMAND, list every command you can use here, with one line each. With COMMAND, show how to use it.',
    seeAlso: ['man'],
    notes: "Real bash's help only covers its builtins. NeonOS's help lists every command on the terminal, to help you find your way.",
  },
  man: {
    name: 'man - read the manual page for a command',
    synopsis: 'man COMMAND',
    description: 'Show the manual page for COMMAND: what it does, its options, and examples.',
    examples: [['man ls', 'read the manual for ls']],
    seeAlso: ['help'],
  },
  cp: {
    name: 'cp - copy files and directories',
    synopsis: 'cp [OPTION]... SOURCE... DEST',
    description:
      'Copy SOURCE to DEST. If the last name is an existing directory, every SOURCE is copied into it, keeping its name. ' +
      'The original stays where it was. Copying onto a file that already exists replaces what was in it, without asking. ' +
      'Directories are only copied with -r.',
    options: [
      ['-r, -R, --recursive', 'copy directories, and everything inside them'],
      ['-i, --interactive', 'ask before overwriting a file'],
      ['-n, --no-clobber', 'never overwrite a file that is already there'],
      ['-v, --verbose', "print each copy as it happens ('a' -> 'b')"],
      ['-f, --force', 'overwrite (the default; cancels -n)'],
    ],
    examples: [
      ['cp notes.txt notes.bak', 'make a backup copy next to the original'],
      ['cp report.txt logs/', 'copy a file into the logs directory'],
      ['cp -r racks racks-backup', 'copy a whole directory tree'],
      ['cp *.log archive/', 'copy every file ending in .log into archive'],
    ],
    seeAlso: ['mv', 'rm', 'ls'],
  },
  mv: {
    name: 'mv - move or rename files and directories',
    synopsis: 'mv [OPTION]... SOURCE... DEST',
    description:
      'Rename SOURCE to DEST, or move it somewhere else. If the last name is an existing directory, every SOURCE moves into it. ' +
      'Nothing is copied: the file itself moves, with its contents, owner and times. ' +
      'Moving onto a file that already exists replaces it, without asking.',
    options: [
      ['-i, --interactive', 'ask before replacing a file'],
      ['-n, --no-clobber', 'never replace a file that is already there'],
      ['-v, --verbose', "print each move as it happens (renamed 'a' -> 'b')"],
      ['-f, --force', 'replace (the default; cancels -n)'],
    ],
    examples: [
      ['mv draft.txt final.txt', 'rename a file'],
      ['mv final.txt reports/', 'move it into the reports directory'],
      ['mv racks/r0* archive/', 'move several things at once with a wildcard'],
    ],
    seeAlso: ['cp', 'rm'],
  },
  rm: {
    name: 'rm - remove files or directories',
    synopsis: 'rm [OPTION]... FILE...',
    description:
      'Remove each FILE. There is no wastebasket: a removed file is gone. ' +
      'Directories are only removed with -r (everything inside them too) or -d (only if empty). ' +
      'Check with ls first, especially when you use wildcards.',
    options: [
      ['-r, -R, --recursive', 'remove directories and everything inside them'],
      ['-d, --dir', 'remove empty directories (like rmdir)'],
      ['-i, --interactive', 'ask before each file'],
      ['-f, --force', 'say nothing about files that are not there, and never ask'],
      ['-v, --verbose', 'print each thing removed'],
    ],
    examples: [
      ['rm old.log', 'remove one file'],
      ['ls *.tmp', 'see what a wildcard matches before removing'],
      ['rm *.tmp', 'then remove every file ending in .tmp'],
      ['rm -r junk', 'remove the directory junk and everything in it'],
    ],
    seeAlso: ['rmdir', 'mv', 'ls'],
    notes:
      'Differences from real rm: it only asks with -i, not about write-protected files by itself. ' +
      'A directory you are standing in (or one above it) cannot be removed; cd out of it first.',
  },
  find: {
    name: 'find - search for files in a directory tree',
    synopsis: 'find [PATH...] [EXPRESSION]',
    description:
      'Walk down from each PATH (the current directory if you give none) and print every file and directory that matches ' +
      'the EXPRESSION. With no expression, print everything. Tests next to each other must all be true; -o means "or". ' +
      'Put patterns in quotes ("*.log") so the shell passes them to find instead of expanding them itself.',
    options: [
      ['-name PATTERN', 'the name matches PATTERN, with wildcards: * ? [abc]'],
      ['-iname PATTERN', 'like -name, ignoring upper and lower case'],
      ['-path PATTERN', 'the whole path matches PATTERN (* also matches /)'],
      ['-type f / -type d', 'is a regular file / is a directory'],
      ['-empty', 'is an empty file or an empty directory'],
      ['-size N[ckMG]', 'size is N (bytes c, KiB k, MiB M, GiB G; 512-byte blocks if no letter); +N more, -N less'],
      ['-newer FILE', 'was changed more recently than FILE'],
      ['-user NAME, -group NAME', 'belongs to that user or group'],
      ['-perm MODE', 'has exactly these permissions (640, u=rw,g=r)'],
      ['-perm -MODE', 'has at least these: -perm -o+w finds what everyone may write to'],
      ['-perm /MODE', 'has any of these'],
      ['-readable, -writable, -executable', 'you may read it, change it, run it'],
      ['-maxdepth N', 'go at most N levels down (0 = only the PATHs themselves)'],
      ['-mindepth N', 'skip the first N levels'],
      ['! TEST, -not TEST', 'TEST is false'],
      ['TEST -o TEST', 'either test is true'],
      ['( ... )', 'group tests (type \\( and \\) so the shell leaves them alone)'],
      ['-print', 'print the path (what find does if you give no action)'],
      ['-delete', 'remove each match. Careful: test with -print first'],
    ],
    examples: [
      ['find . -name "*.log"', 'every .log file below here'],
      ['find /srv -type d', 'every directory under /srv'],
      ['find . -maxdepth 1 -type f', 'only the files right here'],
      ['find . -empty', 'empty files and folders'],
      ['find . -name "*.tmp" -delete', 'remove every .tmp file below here'],
      ['find /srv -perm -o+w', 'everything under /srv that anyone may change'],
    ],
    seeAlso: ['ls', 'grep'],
    notes: 'NeonOS lists entries in name order; real find follows the order they lie on disk, which looks random. There is no -exec yet.',
  },
  grep: {
    name: 'grep - print lines that match a pattern',
    synopsis: 'grep [OPTION]... PATTERN [FILE]...',
    description:
      'Search each FILE (or what is piped in) and print every line that contains PATTERN. With more than one file, ' +
      'each line starts with the file name. PATTERN is a regular expression: . matches any character, * repeats what ' +
      'is before it, ^ is the start of a line, $ the end, [0-9] any digit. Quote patterns with spaces or special characters.',
    options: [
      ['-i, --ignore-case', 'ignore upper and lower case'],
      ['-v, --invert-match', 'print the lines that do NOT match'],
      ['-n, --line-number', 'put the line number before each line'],
      ['-c, --count', 'print how many lines match, not the lines'],
      ['-l, --files-with-matches', 'print only the names of files that match'],
      ['-L, --files-without-match', 'print only the names of files that do not match'],
      ['-r, -R, --recursive', 'search every file in the directories given (here, if none)'],
      ['-w, --word-regexp', 'match whole words only'],
      ['-x, --line-regexp', 'match whole lines only'],
      ['-o, --only-matching', 'print only the matching part of each line'],
      ['-E, --extended-regexp', 'extended patterns: + ? | ( ) { } work without backslashes'],
      ['-F, --fixed-strings', 'PATTERN is plain text, not a regular expression'],
      ['-e PATTERN', 'use PATTERN (give -e more than once to match any of them)'],
      ['-m NUM', 'stop after NUM matching lines'],
      ['-H / -h', 'always / never print file names'],
      ['-q, --quiet', 'print nothing; the exit status says whether anything matched'],
      ['-s', 'say nothing about missing or unreadable files'],
    ],
    examples: [
      ['grep ERROR system.log', 'lines containing ERROR'],
      ['grep -i warden *.log', 'any case, in every .log file here'],
      ['grep -rn "rack 03" /srv', 'search a whole tree, with line numbers'],
      ['grep -c relay cascade.log', 'count the matching lines'],
      ['ls /var/log | grep cascade', 'filter another command\'s output through a pipe'],
    ],
    seeAlso: ['find', 'cat'],
    notes:
      'Matches are coloured on the terminal, as with the usual Ubuntu setting (grep --color=auto); --color=never turns it off. ' +
      'NeonOS searches files in name order, and has no context lines (-A, -B, -C) yet. Exit status: 0 a line matched, 1 none did, 2 an error.',
  },
  chmod: {
    name: 'chmod - change who may read, write and run a file',
    synopsis: 'chmod [OPTION]... MODE FILE...',
    description:
      'Every file has three sets of permissions: for its owner (u, user), for its group (g) and for everyone else (o, others). ' +
      'Each set can have r (read), w (write) and x (run a file, or enter a directory). ls -l shows them in that order: rwxr-x---. ' +
      'MODE says what to change, in letters (u+x adds x for the owner; go-w takes w from group and others; a=r gives everyone exactly r) ' +
      'or as three digits, one per set, adding r=4, w=2, x=1 (640 is rw-r-----). Only the owner of a file, or root, can change its permissions.',
    options: [
      ['-R, --recursive', 'change directories and everything inside them'],
      ['-v, --verbose', 'say what happened to each file'],
      ['-c, --changes', 'like -v, but only for files that changed'],
      ['-f, --silent, --quiet', 'say nothing about files that cannot be changed'],
    ],
    examples: [
      ['chmod u+x open.sh', 'let the owner run a script'],
      ['chmod 600 key.txt', 'only the owner may read and write it'],
      ['chmod go-rwx diary', 'take everything from group and others'],
      ['chmod -R g+rX shared', 'the group may read all of it; X gives x only to directories (and files that already have one)'],
      ['chmod 1777 drop', 'anyone may add files, only their owners may remove them (the sticky bit)'],
      ['chmod g+s shared', 'new files in this directory belong to its group'],
    ],
    seeAlso: ['chown', 'ls', 'id'],
    notes: 'With a directory, r lists the names in it, x lets you go in and reach what is inside, w lets you add and remove entries. -R goes through names in order; real chmod follows the disk.',
  },
  chown: {
    name: 'chown - change who owns a file',
    synopsis: 'chown [OPTION]... [OWNER][:[GROUP]] FILE...',
    description:
      'Give each FILE to another OWNER, to another GROUP, or both. Only root can give a file away, so chown nearly always needs sudo. ' +
      'The owner of a file can change its group, but only to a group they are in themselves.',
    options: [
      ['-R, --recursive', 'change directories and everything inside them'],
      ['-v, --verbose', 'say what happened to each file'],
      ['-c, --changes', 'like -v, but only for files that changed'],
      ['-f, --silent, --quiet', 'say nothing about files that cannot be changed'],
    ],
    examples: [
      ['sudo chown ada plan.txt', 'make ada the owner'],
      ['sudo chown ada:crew plan.txt', 'owner ada, group crew'],
      ['chown :crew plan.txt', 'only the group (no sudo needed if it is your file and your group)'],
    ],
    seeAlso: ['chgrp', 'chmod', 'sudo'],
  },
  chgrp: {
    name: 'chgrp - change which group a file belongs to',
    synopsis: 'chgrp [OPTION]... GROUP FILE...',
    description: 'Set the group of each FILE. You must own the file and be a member of GROUP (or be root). The same as chown :GROUP FILE.',
    options: [
      ['-R, --recursive', 'change directories and everything inside them'],
      ['-v, --verbose', 'say what happened to each file'],
      ['-c, --changes', 'like -v, but only for files that changed'],
      ['-f, --silent, --quiet', 'say nothing about files that cannot be changed'],
    ],
    examples: [['chgrp crew plan.txt', 'share a file with the group crew']],
    seeAlso: ['chown', 'groups'],
  },
  whoami: {
    name: 'whoami - print the user name you are working as',
    synopsis: 'whoami',
    description: 'Print your user name. Under sudo it prints the user the command runs as, usually root.',
    examples: [
      ['whoami', 'who am I here?'],
      ['sudo whoami', 'who does sudo make me?'],
    ],
    seeAlso: ['id', 'groups', 'sudo'],
  },
  id: {
    name: 'id - show user and group numbers and names',
    synopsis: 'id [OPTION]... [USER]...',
    description:
      'Show the user number (uid), the main group (gid) and every group of USER, or yours. ' +
      'These decide which files you may open: the system compares them with the owner and group of each file.',
    options: [
      ['-u, --user', 'only the user number'],
      ['-g, --group', 'only the main group'],
      ['-G, --groups', 'every group'],
      ['-n, --name', 'with -u, -g or -G: names instead of numbers'],
    ],
    examples: [
      ['id', 'everything about you'],
      ['id ada', 'everything about ada'],
      ['id -Gn', 'just the names of your groups'],
    ],
    seeAlso: ['whoami', 'groups'],
  },
  groups: {
    name: 'groups - list the groups a user is in',
    synopsis: 'groups [USER]...',
    description: 'Print the names of the groups you, or each USER, belong to. Files can be shared with a group.',
    examples: [
      ['groups', 'your groups'],
      ['groups ada', 'the groups of ada'],
    ],
    seeAlso: ['id', 'chgrp'],
  },
  hostname: {
    name: 'hostname - show the name of this machine',
    synopsis: 'hostname [-s | -f | -i | -I]',
    description:
      'Print the name of the machine you are working on. After ssh it is the quickest way to see where you are. ' +
      'The prompt shows it too, after the @.',
    options: [
      ['-s', 'the short name, up to the first dot'],
      ['-f', 'the full name, as /etc/hosts has it'],
      ['-i', 'the address /etc/hosts gives for this name'],
      ['-I', 'every address of this machine that is in use'],
    ],
    examples: [['hostname', 'where am I?'], ['hostname -I', 'which addresses do I have?']],
    seeAlso: ['ip', 'whoami'],
  },
  ip: {
    name: 'ip - show or change interfaces, addresses and routes',
    synopsis: 'ip [-br] { addr | link | route } [COMMAND]',
    description:
      'An interface (eth0) is where a cable goes in. An address (10.8.0.10/24) is where others find this machine; the /24 says ' +
      'which addresses are on the same cable. A route says which way to send everything else, usually "default via" a gateway. ' +
      'Anyone may look; only root may change something. Words can be shortened: ip a, ip r.',
    options: [
      ['-br', 'brief: one line for each interface'],
      ['-4', 'only the IPv4 part'],
    ],
    examples: [
      ['ip -br addr', 'every interface: its state and its addresses'],
      ['ip route', 'which way packets go'],
      ['ip route get 10.9.0.20', 'which way they would go to this one address'],
      ['sudo ip link set eth1 up', 'switch an interface on (down switches it off)'],
      ['sudo ip addr add 10.8.0.11/24 dev eth0', 'give an interface another address (del takes one away)'],
      ['sudo ip route add default via 10.8.0.1', 'send everything unknown to this gateway (del removes the route)'],
    ],
    seeAlso: ['ping', 'hostname', 'sudo'],
    notes: 'Changes are gone when a real machine restarts. NeonOS has addr, link and route, and no IPv6.',
  },
  ping: {
    name: 'ping - ask another machine if it is there',
    synopsis: 'ping [-c COUNT] [-i SECONDS] [-W SECONDS] [-t TTL] [-s SIZE] [-nq] DESTINATION',
    description:
      'Send small packets to DESTINATION (a name or an address) and time the answers. An answer proves that the way there and the way back both work. ' +
      'Without one, look at what ping says: nothing at all (the machine may be off, or it can’t answer you), "Destination Host ' +
      'Unreachable" (nobody has that address), "Network is unreachable" (this machine knows no way there: see ip route).',
    options: [
      ['-c COUNT', 'stop after COUNT packets'],
      ['-q', 'only the summary at the end'],
      ['-n', 'addresses only, no names'],
      ['-W SECONDS', 'how long to wait for the last answer'],
      ['-i SECONDS', 'time between packets (normally 1)'],
      ['-t TTL', 'how many routers a packet may pass'],
      ['-s SIZE', 'how many bytes to send (normally 56)'],
    ],
    examples: [['ping -c 3 board', 'three packets to the machine called board'], ['ping -c 1 10.8.0.1', 'one packet to an address']],
    seeAlso: ['ip', 'ssh'],
    notes: 'Without -c a real ping goes on until you press Ctrl+C. In NeonOS it stops by itself after four packets, and the answers appear all at once.',
  },
  ssh: {
    name: 'ssh - work on another machine from here',
    synopsis: 'ssh [-i KEYFILE] [-l USER] [-p PORT] [-qTt] [USER@]HOST [COMMAND]',
    description:
      'Open a shell on HOST. The prompt changes to the other machine’s name, and everything you type runs there until you type exit. ' +
      'With a COMMAND, run only that and come straight back. You get in with a key instead of a password: the private half stays in your ' +
      '~/.ssh, the public half is in ~/.ssh/authorized_keys on the other machine.',
    options: [
      ['-i KEYFILE', 'use this private key'],
      ['-l USER', 'log in as USER (the same as USER@HOST)'],
      ['-p PORT', 'the port to knock on (normally 22)'],
      ['-q', 'no warnings'],
      ['-t, -T', 'with or without a terminal for COMMAND'],
    ],
    examples: [
      ['ssh board', 'open a shell on board'],
      ['ssh board ls logs', 'run one command there and see its output here'],
      ['ssh board "cat logs/*.log" | grep gate', 'quotes: the * is for the other machine, the | is for this one'],
      ['exit', 'log out again'],
    ],
    seeAlso: ['scp', 'ssh-keygen', 'exit', 'hostname'],
    notes:
      'Each machine has a key of its own, remembered in ~/.ssh/known_hosts. If it changes, ssh refuses: either the machine was replaced or someone is pretending to be it. ' +
      'A real ssh asks before it trusts a new machine; NeonOS terminals can’t answer questions, so it trusts it and says so. ssh ignores a private key that others can read (chmod 600).',
  },
  scp: {
    name: 'scp - copy files to or from another machine',
    synopsis: 'scp [-r] [-i KEYFILE] [-P PORT] [-pq] SOURCE... TARGET',
    description:
      'Like cp, but either side can be on another machine, written [USER@]HOST:PATH. PATH starts in your home folder there; HOST: alone is the home folder itself. ' +
      'The colon is what makes it a machine: without one, scp makes an ordinary copy here.',
    options: [
      ['-r', 'folders too, with everything in them'],
      ['-i KEYFILE', 'use this private key'],
      ['-P PORT', 'the port (a capital P, unlike ssh)'],
      ['-q', 'no progress line, no warnings'],
    ],
    examples: [
      ['scp notes.txt board:', 'put notes.txt in your home folder on board'],
      ['scp board:logs/visits.log .', 'fetch a file into the current folder'],
      ['scp -r board:logs .', 'fetch a whole folder'],
    ],
    seeAlso: ['ssh', 'cp'],
  },
  'ssh-keygen': {
    name: 'ssh-keygen - look at ssh keys, and forget machines',
    synopsis: 'ssh-keygen -l -f FILE | -R HOST [-f FILE]',
    description:
      'With -l, print the fingerprint of a key: a short text to compare two keys by. With -R, remove HOST from ~/.ssh/known_hosts, ' +
      'so ssh meets it as a new machine. Do that only when you know why its key changed.',
    options: [
      ['-l', 'show the fingerprint of the key in FILE'],
      ['-f FILE', 'the file to use'],
      ['-R HOST', 'forget HOST'],
    ],
    examples: [['ssh-keygen -l -f ~/.ssh/id_ed25519.pub', 'the fingerprint of your own key'], ['ssh-keygen -R board', 'forget the machine board']],
    seeAlso: ['ssh'],
    notes: 'A real ssh-keygen also makes new keys. NeonOS doesn’t do that yet.',
  },
  exit: {
    name: 'exit - leave this shell (shell builtin)',
    synopsis: 'exit [STATUS]',
    description:
      'End the shell you are in. After ssh that takes you back to the machine you came from; at a terminal’s own prompt it leaves the terminal. ' +
      'In a script it stops the script, with STATUS as its answer (0 means it went well). Ctrl+D on an empty line does the same.',
    examples: [['exit', 'log out'], ['exit 1', 'in a script: stop here, something went wrong']],
    seeAlso: ['ssh'],
  },
  sudo: {
    name: 'sudo - run a command as another user',
    synopsis: 'sudo [-u USER] COMMAND [ARG]...',
    description:
      'Run one COMMAND as root, the user who may do everything, or as USER. Who may run what is written in /etc/sudoers: ' +
      'sudo -l lists what you are allowed to. Use it for the one command that needs it, and read that command twice first.',
    options: [
      ['-l, --list', 'list what you may run'],
      ['-u USER, --user=USER', 'run the command as USER instead of root'],
      ['-g GROUP, --group=GROUP', 'run it with GROUP as the main group'],
    ],
    examples: [
      ['sudo -l', 'what am I allowed to do?'],
      ['sudo cat /var/log/door.log', 'read a file only root can read'],
      ['sudo -u ada ls /home/ada', 'look into a folder as its owner'],
    ],
    seeAlso: ['whoami', 'chown'],
    notes:
      'In sudo COMMAND > FILE, the shell opens FILE as you, before sudo starts: a file only root can write stays closed. ' +
      'Differences from real sudo: it never asks for a password here, and a whole root shell (-i, -s) is not available.',
  },
};

/** A page's parts as data (the codex shows them in its own layout). Null if there is no page. */
export function pageData(name: string): Readonly<Page> | null {
  return Object.prototype.hasOwnProperty.call(PAGES, name) ? PAGES[name]! : null;
}

export function hasPage(name: string): boolean {
  return name in PAGES;
}

/** Full manual page text. */
export function manPage(name: string): string | null {
  const p = PAGES[name];
  if (!p) return null;
  const head = `${name.toUpperCase()}(1)`;
  const wrap = (s: string, indent = 7, width = 72) => {
    const words = s.split(' ');
    const lines: string[] = [];
    let line = '';
    for (const w of words) {
      if (line && line.length + 1 + w.length > width - indent) {
        lines.push(line);
        line = w;
      } else {
        line = line ? `${line} ${w}` : w;
      }
    }
    if (line) lines.push(line);
    return lines.map((l) => ' '.repeat(indent) + l).join('\n');
  };
  let out = `${head.padEnd(36)}${'NeonOS Manual'.padEnd(24)}${head}\n\n`;
  out += `NAME\n${wrap(p.name)}\n\nSYNOPSIS\n${wrap(p.synopsis)}\n\nDESCRIPTION\n${wrap(p.description)}\n`;
  if (p.options?.length) {
    out += '\nOPTIONS\n';
    for (const [o, d] of p.options) out += `       ${o}\n${wrap(d, 14)}\n`;
  }
  if (p.examples?.length) {
    out += '\nEXAMPLES\n';
    for (const [e, d] of p.examples) out += `       ${e}\n${wrap(d, 14)}\n`;
  }
  if (p.notes) out += `\nNOTES\n${wrap(p.notes)}\n`;
  if (p.seeAlso?.length) out += `\nSEE ALSO\n       ${p.seeAlso.map((s) => `${s}(1)`).join(', ')}\n`;
  return out;
}

/** Short usage text for "COMMAND --help". */
export function helpText(name: string): string {
  const p = PAGES[name];
  if (!p) return '';
  let out = `Usage: ${p.synopsis}\n${p.description}\n`;
  if (p.options?.length) {
    out += '\n';
    const w = Math.max(...p.options.map(([o]) => o.length));
    for (const [o, d] of p.options) out += `  ${o.padEnd(w)}  ${d}\n`;
  }
  out += `\nFor examples, type: man ${name}\n`;
  return out;
}
