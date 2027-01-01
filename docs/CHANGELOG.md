# Changelog

## 1.0.0

The first full release. Everything from 0.0.1 to 0.0.26, and nothing new since:

- Five acts in five places, twenty-five operations, and an ending: from `pwd` to `systemctl` and shell scripts.
- A simulated Linux whose output was compared with the real tools.
- Three hints for every step, a codex, a sandbox, twenty-five achievements, a map.
- Play with or without a mouse, with larger text and high contrast, and without a connection.

## 0.0.26

- A message when the graphics card gives up (often too little memory): the game saves, and goes on when the picture is back.
- `npm run build:itch` makes a build for itch.io.
- Tested in WebKit, the engine of Safari, and two layout faults fixed that showed there.
- A test keeps the licences and credits complete.

## 0.0.25

- A map (G): the way through the five acts, the floor plan of the place you're in, and the list of what is there. A click on a room takes you there.
- Offline play: places you've visited work without a connection, and a button in the settings saves the whole game.
- A Content Security Policy: the page can only run its own scripts and only reach its own files.

## 0.0.24

- The whole game can be played without a mouse: I J K L look around, G lists what is here and takes you there, F2 in a terminal goes to ECHO's hints.
- Settings for text size (up to 150 %), high contrast, what the arrow keys do, and heavy doors with one press.
- Quiet text is brighter and easier to read. Tab stays inside the page that is open. Screen readers get names and whole texts.
- Settings changed on the title screen and in the pause menu no longer overwrite each other.

## 0.0.23

- Twenty-five achievements, with a page of their own in the codex. Saves from before get what they have already earned.
- Uses of `ssh-keygen` are no longer forgotten when a game is loaded.
- The codex fits into narrow windows.

## 0.0.22

- The Mainframe's five operations: processes and signals, services, the journal, `nano`, and a script. And the ending. The story can be played from beginning to end now.
- The tower changes with them, and has a second light for the last morning.
- The ending quotes a line you wrote yourself. Saying hello to the core shows it again.
- A file that ECHO puts back during an operation no longer counts as read.
- The rank Architect takes 7200 XP now: everybody who finishes the game has it.

## 0.0.21

- The NEXUS Mainframe: a tower with nobody in it. Seven rooms, one of them not on the plan. When the fourth act is won, the way up is behind the barrier at Junction 8; `?scene=mainframe` visits it. Its operations are not there yet.
- Four machines with processes, services and scripts to look into: `ps`, `top`, `systemctl`, `journalctl`, `nano`. A `WELCOME.txt` on each says what to try.
- A polished floor that mirrors the lamps, on every quality setting.
- The codex lists the last act's commands once you have used one of its machines.
- `systemctl status` shows the last messages of services that were already running.

## 0.0.20

- The last act's commands, to try in the codex sandbox: `ps`, `top`, `pgrep`, `pkill`, `kill`, `systemctl`, `journalctl`, `nano` and `sleep`. The sandbox has scripts to change, a service that
  failed and one that comes back when it is killed: `cat practice/README.txt`.
- The shell knows `if`, `case`, loops, functions, `read`, `[ ]`, `$( )`, `$(( ))`, here-documents and background jobs, and `true` and `false` (#2).
- Commands can wait and ask. The prompt becomes `> ` while a command isn't complete, Ctrl+C stops what runs, Ctrl+D ends the input. `cat` without a file reads the keyboard, and `rm -i`, `cp -i` and
  `mv -i` really ask.
- Several lines can be pasted into the terminal at once.
- Scripts only get exported variables, as in bash.
- Checked against bash 5.2, procps 4.0, systemd 255 and nano 7.2: 723 more recorded commands and 227 screens.

## 0.0.19

- The Network District's five operations: `ping`, `ip`, `ssh`, `scp` and keys, from one machine to the next. The act has its ending, and the street its lamps back.
- Missions can span several machines. It doesn't matter at which one you sit.
- The shell and its tools behave more like the real ones: brace expansion, `&>`, `>|`, `|&`, pipes in their own shells, paths looked up as Linux does, exit codes of
  `grep`, `echo -e` (#11 to #17).
- A private key in `authorized_keys` opens nothing, as in OpenSSH.
- A new rank, Pathfinder. Architect now takes 7000 XP.
- Briefings and debriefs fit low laptop screens better; a long debrief starts at its beginning.

## 0.0.18

- The Network District: a street of neon and rain, a radio repair shop, a telephone exchange and Junction 8. Take the lift after the third act, or open
  `?scene=network` to visit. Its operations are not there yet.
- Several machines on one simulated network: `ping`, `ssh` and `scp` between them, and a small puzzle in the radio shop.
- Saves keep the network, and leave out machines nobody has used.

## 0.0.17

- Open source under the MIT licence, with a guide for contributors.
- `ip`, `ping`, `ssh`, `scp`, `hostname` and `ssh-keygen` over a simulated network, checked against real machines, and a practice network in the codex
  sandbox. `exit` and Ctrl+D log out.
- `/dev/null` works in redirections.
- A page about the game at `/about/`, better previews for shared links, and a sitemap for search engines.
- A calmer message while the game loads over a slow connection.

## 0.0.16

- The Security Facility's five operations: users, groups, permissions and `sudo`.
- The place changes with them, and has a second, calm light after the act. The act has its ending.
- ECHO's tip after a mistake is always scrolled into view on small screens.

## 0.0.15

- The NEXUS Security Facility: six zones, two machines, its own light, sound and score.

## 0.0.14

- `chmod`, `chown`, `chgrp`, `whoami`, `id`, `groups` and `sudo`, checked against the real tools. Scripts run when they have `x`.

## 0.0.13

- The Data Center's five operations, its reactions and its ending.

## 0.0.12

- The Abandoned Data Center, and walking between places.

## 0.0.11

- `cp`, `mv`, `rm`, `find` and `grep`, checked against the real tools.

## 0.0.9 – 0.0.10

- The whole first act: five operations, world reactions, title screen, intro, codex, sound and music.

## 0.0.1 – 0.0.8

- NeonOS with its shell, the Hideout, first-person movement, missions and saving.
