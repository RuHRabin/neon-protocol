# NeonOS commands and shell

NeonOS is the simulated Linux system inside NEON PROTOCOL. It never runs anything on your
real computer (see `docs/ARCHITECTURE.md`, "NeonOS isolation").

**How accuracy is checked.** `tools/fixtures/gen-coreutils.mjs` runs 387 command lines
through **real bash 5.2.21, GNU coreutils 9.4, GNU findutils 4.9.0 and GNU grep 3.11** (locale
`C.UTF-8`, time zone UTC) and records their exact output. `tests/unit/neonos-fixtures.test.ts`
runs the same lines in NeonOS and requires identical stdout, stderr and exit status. All 387 match
(115, 14 Dec 2026; 272 added for `cp mv rm find grep`, pipes, redirection and wildcards in
21 Dec 2026). Cases marked *any order* (`find`, `grep -r`, `rm -rv` of a folder with several
entries) compare their lines as a set: real tools follow the order entries lie on disk, NeonOS
uses name order.

**Permissions** can't be checked that way: they need several users, real owners and sudo rules.
`tools/fixtures/gen-permissions.mjs` builds a private root for them, a temporary folder with its own users, `/etc/sudoers`,
`/srv` and `/home` in its own mount namespace, and runs **396** command lines there as ordinary users with the real coreutils,
findutils, bash and **sudo 1.9.15**. `tests/unit/neonos-permissions.test.ts` requires the same output, errors and exit status. All 396 match.
The computer's own users, files and sudo rules are never touched. 

**The network** needs several machines. `tools/fixtures/gen-network.mjs` builds five of them out of Linux network namespaces, each with its own
root folder, users, `/etc/hosts`, keys and (on three) a real `sshd`, joined by virtual cables, and runs **303** command lines there with **iproute2 6.1,
iputils ping 20240117 and OpenSSH 9.6**, some of them in a real terminal. Nothing is connected to the computer's own network.
`tests/unit/neonos-network.test.ts` compares output, errors and exit status. Masked, because they differ on every run: times, transfer rates and
interface numbers. Compared by first line only: usage texts, where NeonOS lists what it has. Nine are tested separately, because they need a prompt or `sed`, or differ on purpose.

Together: **1,086 recorded cases**.

## Commands (Hideout act)

| Command | Kind | Options NeonOS supports |
| --- | --- | --- |
| `pwd` | builtin | `-L`, `-P` (same result: no symlinks yet) |
| `ls` | program | `-a -A -l -h -1 -R -d`, `--all --almost-all --human-readable --recursive --directory --help`, unambiguous prefixes (`--al…`) |
| `cd` | builtin | `cd DIR`, `cd` (home), `cd ~`, `cd -`, `cd ..` |
| `cat` | program | `-n`, `--number`, `-` for piped input, `--help` |
| `echo` | builtin | `-n -e -E`; escapes `\n \t \\ \a \b \c \e \f \r \v \0NNN \xHH` |
| `mkdir` | program | `-p -v`, `--parents --verbose --help` |
| `touch` | program | `-c`, `--no-create`, `--help` |
| `rmdir` | program | `-v`, `--verbose`, `--help` (removes empty folders only; there so a folder made by mistake can be undone) |
| `clear` | program | — (Ctrl+L does the same) |
| `history` | builtin | `history`, `history N`, `history -c` |
| `help` | builtin | `help`, `help COMMAND` |
| `man` | program | `man COMMAND` |

## Commands (Data Center act)

They are on the Data Center's two machines, `s9-store-03` and `s9-noc-01`, where its operations teach them; the
Hideout's ops terminal doesn't have them (so no mission file there can be deleted). The codex
**sandbox** has every command, so they can be tried there too.

| Command | Kind | Options NeonOS supports |
| --- | --- | --- |
| `cp` | program | `-r -R -n -v -f`, `--recursive --no-clobber --verbose --force --help`; copies into a directory when the last name is one; refuses to copy a folder into itself or over a file it just made |
| `mv` | program | `-n -v -f`, `--no-clobber --verbose --force --help`; the last of `-n`/`-f` wins, as in GNU mv |
| `rm` | program | `-r -R -d -f -v`, `--recursive --dir --force --verbose --preserve-root --help`; refuses `.`, `..` and `rm -r /` with GNU's wording |
| `find` | program | paths, then `-name -iname -path -ipath -type (f d, or f,d) -empty -size [+-]N[bckMG] -newer FILE -maxdepth -mindepth -depth -print -delete -true -false`, `! -not -a -and -o -or ( )` |
| `grep` | program | `-i -y -v -n -c -l -L -r -R -w -x -o -E -F -G -q -s -H -h -e PATTERN -m NUM`, long forms, `--color[=WHEN]`; basic and extended regular expressions with GNU extensions (`\+ \? \|`, `\< \>`, `\w \s \b`, `[[:digit:]]` classes, back-references); `-` or a pipe for standard input |

## Commands (Security Facility act)

They are on the Security Facility's two machines, `s9-gate-01` and `s9-watch-01`, and in
the codex **sandbox**. The Hideout's and the Data Center's machines don't have them.

| Command | Kind | Options NeonOS supports |
| --- | --- | --- |
| `chmod` | program | modes in numbers (`640`, `1777`, `00755`) and letters (`u+x`, `go-rwx`, `a=rX`, `g=u`, `u+s`, `+t`, several with commas, `-w` on its own); `-R -v -c -f` and long forms |
| `chown` | program | `USER`, `USER:GROUP`, `USER:`, `:GROUP`, or numbers; `-R -v -c -f` |
| `chgrp` | program | `GROUP`; `-R -v -c -f` |
| `whoami` | program | — |
| `id` | program | `-u -g -G -n -r`, any number of users |
| `groups` | program | any number of users |
| `sudo` | program | `-u USER -g GROUP -l`, `-l COMMAND`, `-k -n -S -H -E` accepted; rules per machine, for users or `%groups`, with wildcards in arguments |
| `find` (new tests) | program | `-user -group -perm MODE, -MODE, /MODE -readable -writable -executable` |

The filesystem now also knows **setuid, setgid and sticky**: in a sticky folder only a file's owner may remove it, and new files in a setgid folder take
the folder's group. Setuid shows in `ls -l` but has no effect: no NeonOS program runs with its owner's rights.

**Scripts.** A text file with `x` runs line by line in a child shell: `./open.sh`, with `$0`, `$1` … `$9`, `$#`, `$@`, comments and
`exit N`. No `if` or loops yet; those come with the Mainframe act.

The Mainframe act adds
`ps top kill systemctl journalctl` and full scripts.

## Commands (Network District act)

The machines of the Network District have them, and so has the codex **sandbox**, with a small practice network of its own: `gate` (a router), `board` (with
notices and logs), `kiosk` (answers `ping`, has no ssh), `lantern` (switched off) and `yard-cam` (behind an interface that is down). `exit` is a builtin, so
every machine has it.

| Command | Kind | Options NeonOS supports |
| --- | --- | --- |
| `hostname` | program | `-s -f -i -I`; changing the name is refused |
| `ip` | program | `-br -4`; `addr` and `link` with `show [dev] NAME`, `show up`; `addr add/del ADDRESS/LENGTH dev NAME`; `link set NAME up/down`; `route`, `route get ADDRESS`, `route add/del/replace { default or NETWORK/LENGTH } via GATEWAY dev NAME metric N`. Words may be shortened as in the real one (`ip a`, `ip r`). Changes need root |
| `ping` | program | `-c -i -W -t -s -n -q` |
| `ssh` | program | `-i -l -p -q -t -T`, `USER@HOST`, a command to run there, or lines through a pipe; `-o` is accepted and ignored |
| `scp` | program | `-r -i -P -q`, `[USER@]HOST:PATH` on either side or on both, wildcards for the other machine; `-p` is accepted |
| `ssh-keygen` | program | `-l -f FILE` (fingerprints), `-R HOST [-f FILE]` |
| `exit` | builtin | `exit`, `exit N`, in scripts and anywhere in a line; Ctrl+D on an empty line |

**What the simulated network knows.** Interfaces that are up or down, addresses, and routes chosen by the longest match. Routers pass packets on
and say so when they know no way. A packet needs a way there **and** a way back. ssh checks the machine's key against `~/.ssh/known_hosts`, your key against
`~/.ssh/authorized_keys` there, and the modes of all of them. While you are logged in somewhere, a cut on the way ends the session.

Keys in NeonOS are play keys: the public half has the right shape and a correct fingerprint, the private half is a note naming its public key.

## Which machine has which commands

Shell builtins (`cd pwd echo history help`) are on every machine. Programs are listed per machine
image (`MachineImage.commands`): the Hideout's ops terminal has the seven in its `/usr/bin`
(`cat clear ls man mkdir rmdir touch`); a command that isn't installed gives
`bash: rm: command not found`, and `help`, `man` and Tab completion only offer what is installed,
like a real system without that package. The codex sandbox and the tests use every command.

The Network District's machines have every program of the earlier acts and the seven network commands. What is on its network:

| Machine | Address | What it does |
| --- | --- | --- |
| `s9-kiosk` | 10.20.1.10 | terminal in the street; ssh and scp with your key |
| `s9-radio` | 10.20.1.20 | terminal in the radio shop; the same. A second card, `eth1`, is switched off |
| `s9-exchange` | 10.20.1.1, 10.20.8.1 | terminal in the exchange; the same. The router between street and junction |
| `noodles` | 10.20.1.30 | answers `ping`; refuses ssh connections |
| `junction-8` | 10.20.8.8 | answers `ping`; its account is `kestrel`, and it knows one key |
| `s9-lamps` | 10.20.8.40 | is in every `/etc/hosts` and doesn't answer: its card is switched off |

## Shell syntax

| Feature | Example | Notes |
| --- | --- | --- |
| Quoting | `'single'`, `"double $VAR"`, `back\ slash` | same rules as bash |
| Variables | `$HOME`, `${USER}`, `$?`, `$$`, `$0` | `NAME=value` sets a variable; `NAME=value cmd` only for that command |
| Braces | `mkdir -p site/{css,js}`, `touch log{1..3}.txt` | lists and ranges (`{01..10}`, `{a..e}`, `{1..9..2}`); the names don't have to exist, unlike with wildcards |
| Home | `~`, `~/notes` | `~user` not supported yet |
| Wildcards | `*.txt`, `file?.log`, `[a-c]*`, `*/` | hidden files only match patterns starting with `.`; no match leaves the pattern as typed (bash default) |
| Pipes | `ls -l \| cat -n` | `\|&` sends errors through the pipe too |
| Redirection | `>`, `>>`, `<`, `2>`, `2>>`, `2>&1`, `>&2`, `&>`, `&>>`, `>\|` | files are created before the command runs, as in bash; `1>` is the same as `>` |
| Lists | `a; b`, `a && b`, `a \|\| b` | |
| Comments | `echo hi # note` | |

## Where NeonOS differs from a real Linux terminal

Each difference is deliberate and kept small; the left column is what you would see on a real system.

| On a real system | In NeonOS | Why |
| --- | --- | --- |
| Desktop locales (`en_US.UTF-8`) sort `ls` output ignoring case | NeonOS uses `C.UTF-8`: capital letters sort first (`Ops` before `alpha`) | matches servers and containers, and lets every case be checked exactly against the real tools |
| `ls` pads columns with tab characters | padded with spaces | looks identical (same as `ls -T 0`) |
| `cat` with no file waits for keyboard input until Ctrl+D | prints a short explanation instead | NeonOS terminals have no keyboard input stream; waiting would look like a freeze |
| An unfinished line (open quote, trailing `\|`) shows a `>` prompt and waits | reports the same error bash gives at end of input | no continuation prompts yet |
| `&` runs a command in the background | explains that background jobs aren't supported | no job control |
| `$(…)`, `` `…` ``, `if`/`for`/`while`, functions, aliases, `!!` history expansion | not supported yet | scripting arrives in the Mainframe act |
| `help` lists only bash builtins | lists every command on the terminal | easier for beginners |
| `man` pages are the system's own documents | NeonOS pages: same sections, beginner-friendly wording, only supported options listed | accuracy over copying |
| `/usr/bin` holds thousands of programs | holds only the commands that exist in NeonOS | so `ls /usr/bin` is honest |
| `clear` sends terminal escape codes | asks the terminal to clear | same effect |
| Local time zone | UTC, simulated date in 2089 | story setting |
| Reading a file updates its access time only sometimes (`relatime`: about once a day) | every read updates it (`strictatime`) | missions check "this file was read" from the machine's state; no command in the game shows access times, so it can't mislead |
| `rmdir` on the folder you are standing in (or one above it) succeeds and leaves you in a deleted folder | refuses with "Device or resource busy" | a beginner would otherwise be stranded in a folder that no longer exists |
| `/dev/null` is a device in `/dev` | a place redirections know (`> /dev/null`, `2> /dev/null`, `< /dev/null`); `ls /dev` doesn't show it | devices come with a later act |
| `cp -i`, `mv -i`, `rm -i` ask before each file | refused with a short explanation (and a safer option: `-n`, or `ls` first); nothing is changed | NeonOS terminals can't answer questions |
| `rm` asks before removing a write-protected file you own | removes it (as when the answer can't be asked) | no questions; files you can't change because of the folder's permissions are still refused |
| `rm -r` of the folder you stand in (or one above it) works | refused with "Device or resource busy" | as with `rmdir`: you would be left in a folder that no longer exists |
| `mv` of the folder you stand in leaves the shell in it, now at the new path | the same (your prompt follows it) | |
| `find` and `grep -r` visit entries in the order they lie on disk (looks random) | name order (byte order, like `ls`) | predictable for beginners |
| `find -exec`, `-mtime` and more | not yet | `-exec` comes with a later act |
| `sudo` asks for your password | never asks (as with `NOPASSWD`) | NeonOS terminals can't answer questions; what you may run is still checked |
| `sudo -i`, `sudo -s` open a root shell | refused with an explanation | one command at a time is the habit worth learning, and a root prompt would skip every lesson of the act |
| `chmod -R`, `chown -R` follow disk order | name order | as with `find` |
| `ls` on a terminal says "cannot access" for each name in a folder you can read but not enter | lists the names quietly; `ls -l` gives the real errors and question marks | the colours are the only reason the real one looks |
| A script may use `if`, `for`, functions, `read` | lines only | see Scripts above |
| `grep` prints in colour only if your shell has `alias grep='grep --color=auto'` (Ubuntu's default `.bashrc` does) | colour on the terminal by default; `--color=never` turns it off; never in pipes or files | matches what most beginners will see on Ubuntu |
| `grep -A`, `-B`, `-C` (context lines), `-P` (Perl patterns), `-z` | not yet | |
| GNU grep picks the longest match among alternatives | the first alternative that matches | only changes which part `-o` prints or colours, never which lines match |
| `grep` warns about other odd patterns | the warnings checked: `* at start of expression` and `+ at start of expression` (`grep -E`) | grep 3.11 as shipped on Ubuntu prints no "stray \\" warnings either |
| `ping` goes on until Ctrl+C | stops after four packets unless `-c` says otherwise (at most 100), and shows them all at once | NeonOS commands finish at once, so there is nothing to interrupt |
| `ping` measures real time | times come from the simulated distances, the same every time | no real network |
| `ssh` asks before it trusts a new machine | trusts it and says so, as with `StrictHostKeyChecking=accept-new`; a *changed* key is still refused | NeonOS terminals can't answer questions |
| `ssh` falls back to a password | keys only | the same reason |
| `ssh` in a script or a pipe, without a command, opens a session | asks for a command | a session needs the prompt |
| Tunnels, agent and `~/.ssh/config` | not there | not needed for what the act teaches |
| `ssh-keygen` makes keys | not yet | |
| `ip` has some twenty objects, and IPv6 | `addr`, `link`, `route`, IPv4 | |
| `ip addr` numbers cables between containers (`eth0@if5`) | plain `eth0`, as on a physical machine | |
| `scp -r` visits files in disk order | name order | as with `find` |

## Fixture normalisation

To compare a temporary folder with NeonOS's `/`, the generator removes the folder prefix from
paths; it rewrites `bash: -c: line N:` as `bash:` and drops the echoed line bash prints after a
syntax error in non-interactive mode, matching what interactive bash shows.

**Safety.** The cases now include real `rm`, `mv` and `find -delete`. Every case runs inside
a fresh temporary folder, and the generator refuses to start if any case has an absolute path
(`/…`) or climbs three levels up (`../../..`), so no case can reach outside its folder.

**Which tools.** The generator runs `bash --norc --noprofile` with a clean environment, so it
reaches the system's real GNU `find` and `grep` even where an interactive shell wraps them.
