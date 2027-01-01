# Missions

> **Status:** five acts are written and playable, twenty-five operations. The Hideout: Mission 1, Missions 2–5
>. The Data Center: all five (v0.0.13). [Jump to it](#data-center-act).
> The Security Facility: all five (v0.0.16). [Jump to it](#security-facility-act).
> The Network District: all five (v0.0.19). [Jump to it](#network-district-act).
> The Mainframe: all five (v0.0.22), and the ending. [Jump to it](#mainframe-act).

## Hideout act

| # | Mission | Goal in the world | Linux skills | World result |
| --- | --- | --- | --- | --- |
| 1 | Cold Boot | Wake ECHO on the dead ops terminal | `pwd`, `ls`, `cd`, `cat` | ECHO's hologram flickers on and speaks |
| 2 | Lights Out | Bring the generator back | Absolute vs relative paths, `ls -l`, `man` | The bay lights up, the other rooms follow one by one, the workshop shutter rolls up |
| 3 | Dead Drop | Find Kestrel's hidden message | `ls -a`, hidden files, `history`, `~` | A live note lights up on the crew board; briefings from here on are live |
| 4 | Signal | Lay out the crew's ops folders so the relay can sync | `mkdir -p`, `touch`, `echo … >`, `rmdir` (to undo) | The relay mast rises to the ceiling port; the holo-table city lights up with traffic |
| 5 | Way Out | Recover the hatch code and open the blast door | Everything so far + reading a log | The hatch opens towards the Data Center |

Rule: missions validate the state of the simulated system, never the command typed.

## How a mission works

- **Briefing:** Kestrel's transmission at the ECHO console, typed out, objectives revealed one by one.
- **Operation:** the terminal opens with ECHO's side panel: the objectives, a teaching card for the
  current one (examples you can click to type), a plain-words explanation after common mistakes,
  and three hints per objective (a nudge, the concept, the exact command). Each hint used costs
  10 bonus XP; nothing else is ever lost. Missions cannot be failed.
- **Checks:** every objective is a function of the simulated machine's state (files, folders,
  where you stand, which files were read), never of the command typed. Any correct method passes.
- **World objectives:** some objectives are done with your hands, not the keyboard: throwing a
  breaker, opening the hatch. The action is recorded as a game fact (a world flag) and checked like
  any other state. The world only allows the action once the terminal steps before it are done.
  When it completes the mission, the world reacts at once in front of you and the debrief follows.
- **Debrief:** XP (mission + bonus left, counting up), operator rank, the commands learned, what changed in the world.
- **Progress:** the operations board on the ops floor lists the act; E on it opens the
  codex's record. After Mission 5 an act-complete screen sums up the act.
- **Saving:** automatic when a mission starts, after each objective, after a hint, on completion and
  when the page closes; three slots; export/import as a file.

## Mission 1 — Cold Boot (written, playable)

| | |
| --- | --- |
| Goal in the world | Wake ECHO on the ops-floor console |
| Skills | `pwd`, `ls`, `cd` (relative, absolute, `..`), `cat` |
| Machine | `null-ops` (the ops terminal) |
| XP | 100 + up to 50 bonus (−10 per hint) |
| World reaction | ECHO's core flickers then glows brighter, its screen switches to ACTIVE, its hologram sigil fades in above the console, a rising shimmer plays; `/opt/echo/STATUS` reads ACTIVE and `~/from-echo.txt` appears |
| Content | `src/content/hideout/missions/cold-boot.ts` |

**Briefing (Kestrel):** you made it down the stairs; ECHO is dormant and listening for an operator
who knows how to look around; read your home folder, my notes say where ECHO lives; find its core
and read its wake log.

| # | Objective (in the fiction) | Checked by | Intended path |
| --- | --- | --- | --- |
| 1 | Read the README in your home folder | `/home/operator/README.txt` read since the mission started | `ls`, `cat README.txt` |
| 2 | Find where ECHO lives on this machine, and go there | working directory is `/opt/echo` or inside it | `cd notes`, `cat day-2.txt`, `cd /opt/echo` |
| 3 | Find ECHO's core and read its wake log | `/opt/echo/core/wake.log` read since the mission started | `ls`, `cd core`, `cat wake.log` |

**Tested** (`tests/unit/m4.test.ts`, by running real commands in NeonOS):

- Intended solution passes; following only the level-3 hints passes.
- Alternatives pass: `cat < ~/README.txt`; `cd ~/../../opt` then `cd echo/core/memory` (standing
  deeper inside counts); reading the log through a pipe.
- Wrong attempts fail: `ls README.txt`, `echo README.txt`, `cat readme.txt` (wrong case),
  `cat notes` (a folder), `cd ech`, `ls /opt/echo`, `ls core`, `cat STATUS`, `touch core/wake.log`.
- A file read before the mission started doesn't count.

## Mission 2 — Lights Out (written, playable)

| | |
| --- | --- |
| Goal in the world | Bring the generator back so the Hideout comes off battery |
| Skills | absolute vs relative paths, `ls -l` (dates, sizes), `man` |
| XP | 150 + up to 50 bonus |
| World reaction | Breaker C's lever flips up and its light turns green; the generator spins up, its lamps stutter on, the bay switches to its powered bake and the red beacons stop; the stairwell, hatch room, bunks and workshop come back one by one with a small surge (each was dimmed on battery); the workshop shutter rolls up; every room now hums with mains power. About 5 s, then the debrief |
| Content | `src/content/hideout/missions/lights-out.ts` (files: `/srv/power`) |

**Briefing (Kestrel):** the Hideout runs on a battery that won't last; the controller lives in
`/srv/power` (an absolute path works from anywhere); one breaker tripped the night of the Cascade,
`ls -l` shows when each file changed; it can't be reset remotely, so go into the bay and throw it.

| # | Objective | Checked by | Intended path |
| --- | --- | --- | --- |
| 1 | Go to the generator controller's folder | working directory is `/srv/power` or inside it | `cd /srv/power` |
| 2 | Find the breaker that tripped during the Cascade, and read its log | `/srv/power/breakers/C.log` read since the mission started | `ls -l breakers`, `cat breakers/C.log` |
| 3 | Throw that breaker by hand in the generator bay | world flag `breaker-c-reset` | Esc, force the bay door, E on breaker C (third from the door) |

`C.log` is the only log dated the night of the Cascade (2 Nov 23:47); A, B and D are weeks older,
so `ls -l` alone tells the player which one. The panel's trip lock refuses every lever until
objective 3 is current, so the world can't run ahead of the terminal. On completion `STATUS` reads
ONLINE and `C.log` gains a reset line.

## Mission 3 — Dead Drop (written, playable)

| | |
| --- | --- |
| Goal in the world | Find the message Kestrel hid for the next operator |
| Skills | hidden files (`.name`), `ls -a`, `history`, `~` |
| XP | 150 + up to 50 bonus |
| World reaction | A glowing LIVE note blinks on in the corner of the crew board (cyan, pulsing); the board's text gains it; a two-note chime |
| Content | `src/content/hideout/missions/dead-drop.ts` (files: `~/.handoff`, `/var/spool/relay`) |

**Briefing (Kestrel, recorded):** the power is back, so it's time you knew the rest; I hid a drop
Kestrel style: hidden files; `ls -a` shows them; my hand-off is in your home folder.

| # | Objective | Checked by | Intended path |
| --- | --- | --- | --- |
| 1 | Find Kestrel's hidden hand-off in your home folder, and read it | `~/.handoff/README` read | `ls -a`, `cat .handoff/README` |
| 2 | Read Kestrel's saved session | `~/.handoff/kestrel.history` read | `cat ~/.handoff/kestrel.history` |
| 3 | Go where Kestrel went | working directory is `/var/spool/relay/.drop` | `cd /var/spool/relay`, `ls -a`, `cd .drop` |
| 4 | Read the drop | `/var/spool/relay/.drop/.msg-1104` read | `ls -a`, `cat .msg-1104` (the visible `notes.txt` is a decoy) |

## Mission 4 — Signal (written, playable)

| | |
| --- | --- |
| Goal in the world | Build the relay's sync folders so the crew can talk live |
| Skills | `mkdir -p`, `touch`, `echo … > file`; `rmdir` to undo a folder made by mistake |
| XP | 175 + up to 50 bonus |
| World reaction | The relay mast telescopes up from its floor housing to the ceiling port, its tip blinking cyan; the holo-table's city brightens and fills with moving traffic lights; servo and uplink sounds. `/srv/relay/inbox/kestrel/hello` and a new `status.txt` appear |
| Content | `src/content/hideout/missions/signal.ts` (files: `/srv/relay/SPEC`; `/srv/relay` is the operator's) |
| Briefing | Live from here on (marked LIVE, "live transmission") |

| # | Objective | Checked by | Intended path |
| --- | --- | --- | --- |
| 1 | Read the relay's sync spec | `/srv/relay/SPEC` read | `cat /srv/relay/SPEC` |
| 2 | Build the outbox folders | folders `outbox/ops`, `outbox/crew/kestrel`, `outbox/crew/operator` exist | `mkdir -p …` (one command or several) |
| 3 | Create the empty manifest that starts the sync | `outbox/ops/manifest` exists as a file | `touch /srv/relay/outbox/ops/manifest` |
| 4 | Say hello to the relay | `outbox/crew/operator/hello` contains "operator online" (any case) | `echo operator online > …/hello` |

A folder named `manifest` or `hello` (an easy mistake with `mkdir`) is not a file and never counts.
`rmdir` was there so that mistake can be undone; without it the mission could not be finished.

## Mission 5 — Way Out (written, playable; the act's finale)

| | |
| --- | --- |
| Goal in the world | Recover the blast hatch's override code and open the hatch |
| Skills | everything so far, plus reading logs: newest first, rotated logs (`.1`, `.2`), timestamps |
| XP | 250 + up to 75 bonus |
| World reaction | The NEXUS seal sputters and dies (its drone falls away); the hatch room dims, then the leaf grinds aside into the wall and the room and leaf switch to their "hatch open" bakes; the service corridor beyond is lit cyan, with the SECTOR 9 // DATA CENTER sign at its end. The act is complete |
| Content | `src/content/hideout/missions/way-out.ts` (files: `/srv/hatch`, `/var/log/nexus`) |

| # | Objective | Checked by | Intended path |
| --- | --- | --- | --- |
| 1 | Find out how the hatch controller works | `/srv/hatch/README` read | `ls /srv/hatch`, `cat /srv/hatch/README` |
| 2 | Recover the override code that is still in force | `/var/log/nexus/seal.log.1` read | `cat seal.log` (rotation failed, the previous code stays in force), `cat seal.log.1` |
| 3 | Give the code to the hatch controller | `/srv/hatch/override` has a line that is exactly `7319` (spaces around it allowed) | `echo 7319 > /srv/hatch/override` |
| 4 | Open the blast hatch | world flag `hatch-opened` | Esc, E on the hatch |

The expired code 4471 (in `seal.log.2`) is refused, and so are `code 7319`, `73190` and a misspelt
file name. Until objective 4 is current, the hatch says what is missing: no code yet, or "override
rejected" when the file holds a wrong one.

## Tested

`tests/unit/m5.test.ts` plays each mission with real commands in NeonOS:

- the intended path; following only the typed level-3 hints; the whole act in one session
  (XP = sum of all missions, the end save stays under the 256 KB budget and reloads);
- alternatives: relative paths, standing deeper inside a folder, reading every log, making
  folders one at a time, `>>` instead of `>`, `cat < file`;
- wrong attempts: wrong folders and case, decoys, folders instead of files, the expired code,
  extra text around the code, a misspelt file, a world action taken early (it waits for the
  earlier objectives);
- `rmdir`: messages match Linux, needs write permission, won't remove a non-empty folder or the one
  you stand in, and the removal is saved.

`tests/smoke/smoke.mjs` plays Missions 2–5 in Chrome through the real UI, starting
from the Mission 1 save: the shutter blocks the workshop before power, the breaker is locked out
before the mission, the power sweep plays and opens the workshop, the decoy, the live briefing, a
mistaken `mkdir` undone with `rmdir`, the wrong code refused at the hatch, the hatch opens and the
player walks into the corridor, and after a reload every reaction is restored at once.

## Data Center act

The first three run on the storage server `s9-store-03`, the last two on the operations
workstation `s9-noc-01`. **A mission only looks at its own machine**; at the other one ECHO says where to go.

| # | Mission | Goal in the world | Linux skills | World result |
| --- | --- | --- | --- | --- |
| 1 | Night Shift | Find what Oren left, and Mira's folder | `find -name`, `find -type d` | 14 racks run instead of 9 |
| 2 | Make Room | Free the disks, and get the stolen log back | wildcards, `ls` before `rm`, `rm -r`, `grep -l`, `mv` | 40 racks run |
| 3 | Two Copies | Put the evidence on tape and carry it out | `cp`, `cp -r`, `>` | A cartridge waits in the drive; you take it |
| 4 | No Badge | Prove who went into the vault | `grep`, pipes, `>`, `grep -r` | The video wall comes back with the door logs |
| 5 | Cold Loop | Shut the vault's cooling, take the relay | all of it, unprompted | WARDEN's core dies and returns in cyan; the hall's lights come back |

**The story it tells.** The Cascade was ordered: relay 14's own log says "checks were not run". Mira, who worked
in the cooling plant, had seen the vault drawing power; Oren hid her folder and left. Five visits to the vault
have no badge. Mira's badge stops on 31 October, but her file was changed on 2 November at 23:10. What happened to
her is left open on purpose, for a later act.

### They cannot be broken

Act 2 teaches commands that destroy files, so every mission keeps itself playable:

- **Its files are put in place when it starts** (`MissionDef.files`), only where missing. Whatever the player did to
  the machine before stays; something of the wrong type in the way is moved to `NAME.old`.
- **ECHO restores what the mission still needs** after each command (`MissionDef.repair`), and says so in the terminal:
  "That one had to stay. I keep copies of what matters: … Next time, ls the pattern first."
- `rm *` in the inbox is therefore a lesson, not an ending.

### 1 — Night Shift (200 + up to 60 XP)

| # | Objective | Checked by | Intended path |
| --- | --- | --- | --- |
| 1 | Find Oren's message somewhere under /srv, and read it | the file was read | `find /srv -name "oren*"`, then `cat` it |
| 2 | Find Mira's folder, relay-14, and go there | standing in `/srv/archive/2088/misc/relay-14` (or deeper) | `find /srv -type d -name "relay-14"`, `cd` |
| 3 | Read what she wrote about it | `INDEX` was read | `cat INDEX` |

Three old files are called `relay-14.txt`: `-type d` is what tells them from the folder.

### 2 — Make Room (225 + up to 60 XP)

| # | Objective | Checked by | Intended path |
| --- | --- | --- | --- |
| 1 | Read the notice in the inbox | `/srv/inbox/NOTICE` was read | `cat` |
| 2 | Remove the half-finished uploads, and only those | no `.tmp` left, the three camera logs still there, unchanged | `ls /srv/inbox/*.tmp`, `rm /srv/inbox/*.tmp` |
| 3 | Remove the cache folder with everything in it | `cache` is gone | `rm -r /srv/inbox/cache` |
| 4 | Find the stolen log, and put it back in Mira's folder as relay-14.log | the log is there with its real content, and its false name is gone from the inbox | `grep -l relay /srv/inbox/*`, `mv …/lunch-menu.txt …/relay-14/relay-14.log` |

### 3 — Two Copies (250 + up to 75 XP)

| # | Objective | Checked by | Intended path |
| --- | --- | --- | --- |
| 1 | Find out how the tape drive works | `/srv/tape/README` was read | `cat` |
| 2 | Copy Mira's whole folder to the tape's out folder, and keep the original | the whole folder in both places | `cp -r …/relay-14 /srv/tape/out` |
| 3 | Copy Oren's message next to it | its text is on the tape, under any name | `cp` |
| 4 | Label the tape "relay 14" | `out/LABEL` says relay 14 (any case, with or without a dash) | `echo relay 14 > /srv/tape/out/LABEL` |
| 5 | Take the cartridge out of the drive | world flag `tape-taken` | Esc, E on the tape drive |

`mv` instead of `cp` doesn't count until there are two again: that is the lesson.

### 4 — No Badge (275 + up to 75 XP)

| # | Objective | Checked by | Intended path |
| --- | --- | --- | --- |
| 1 | Search the door logs for the vault | the door logs were read | `grep vault /var/log/doors/*.log` |
| 2 | Save every visit to the vault without a badge in visits.txt | `~/visits.txt` has exactly the five visits (file names and line numbers in front are fine) | `grep vault … \| grep "badge ----" > ~/visits.txt` |
| 3 | Find the handover note Mira signed | the note was read (`grep -r` reads it) | `grep -r mira /srv/plant` |

Traps in the logs: badges that were *denied* at the vault, and doors elsewhere opened with no badge.

### 5 — Cold Loop (350 + up to 100 XP; the act's finale)

The briefing names no command on purpose.

| # | Objective | Checked by | Intended path |
| --- | --- | --- | --- |
| 1 | Learn how the plant takes its orders | `/srv/plant/README` was read | `cat` |
| 2 | Remove WARDEN's orders, and keep the crew's | no order signed WARDEN, the crew's order unchanged | `rm /srv/plant/orders/warden-*.order` |
| 3 | Order the valve that feeds the relay vault to close | exactly one valve order, for valve 27, saying close | `grep -r "relay vault" /srv/plant/valves`, `cp` the template to `valve-27.order` |
| 4 | Turn the wheel in the cooling plant | world flag `valve-closed` | E on the coolant pump |
| 5 | Take the relay, at the vault's glass | world flag `relay-taken` | E at the glass |

An order for the wrong valve, or a second one, keeps the wheel locked, and the wheel says so.

### Tested

`tests/unit/m6c.test.ts` plays each mission with real commands: the intended path, only the level-3 hints, other
correct methods (`find -delete`, `cp` then `rm`, renaming in place, one regular expression instead of two greps), wrong
attempts, and every way found of deleting or moving what a mission needs. `tests/smoke/smoke.mjs` plays the whole act in Chrome
through the real interface, on foot between the machines, with a reload in the middle of the finale.

## Security Facility act

The first two run on the gate terminal `s9-gate-01`, the last three on the watch terminal `s9-watch-01`. You are `temp`, in the
groups `temp` and `staff`.

| # | Mission | Goal in the world | Linux skills | World result |
| --- | --- | --- | --- | --- |
| 1 | Nobody in Particular | Pass for staff, and find a trace of Mira | `whoami`, `id`, reading `ls -l` | The turnstiles turn blue |
| 2 | Eyes Down | Stop the cameras, keep your own papers private | `chmod` with letters and numbers, running a script, `chgrp` | Every camera looks at the floor |
| 3 | The Closed Folder | Find what Ives saw, and share it | `r` and `x` on folders, sticky and shared folders | The camera wall plays the recording |
| 4 | Borrowed Rights | Learn who put WARDEN in charge, and where Mira went | `sudo -l`, `sudo -u`, `sudo chown` | The cell locks let go |
| 5 | The Ring | Take the ring of keys from WARDEN | all of it, unprompted | The key room opens; the alarm stops; the building turns from red to blue |

**The story it tells.** Nobody gave WARDEN the order: it signed for itself, with a key an engineer had left in the ring. The engineer was Kestrel, who wrote
WARDEN; she says so in the last debrief. Mira walked out of a locked cell, showed eight fingers to a camera, and took the lift to the Network
District, junction 8. Something that isn't WARDEN opens doors for her.

### 1 — Nobody in Particular (250 + up to 60 XP)

| # | Objective | Checked by | Intended path |
| --- | --- | --- | --- |
| 1 | Read the rules of the desk | `/srv/gate/desk/RULES` was read | `cat` |
| 2 | Save who you are in badge.txt | `~/badge.txt` has your name, your number and the group staff | `id > ~/badge.txt` |
| 3 | Find the one night log shared with staff, and read it | `night-10.txt` was read | `ls -l /srv/gate/logbook`, `cat` |

### 2 — Eyes Down (275 + up to 75 XP)

| # | Objective | Checked by | Intended path |
| --- | --- | --- | --- |
| 1 | Read what Bell left | `~/FROM-BELL.txt` was read | `cat` |
| 2 | Make cameras.sh able to run, and run it | the cameras' state file says "look at the floor" | `chmod u+x cameras.sh`, `./cameras.sh` |
| 3 | Close route.txt | you own and can read it; group and others have nothing | `chmod 600 route.txt` |
| 4 | Give to-bell.txt to the group staff | group staff, readable for it, nothing for others | `chgrp staff to-bell.txt`, `chmod 640 to-bell.txt` |

### 3 — The Closed Folder (275 + up to 60 XP)

| # | Objective | Checked by | Intended path |
| --- | --- | --- | --- |
| 1 | Read the note in the drop folder | the note was read | `ls /srv/drop`, `cat` |
| 2 | Read what Ives saw, in a folder that can't be listed | the file was read | `cat /srv/ives/what-i-saw.txt` |
| 3 | Put a copy in /srv/shared, for staff only | a whole copy there, any name, group staff, readable for it, nothing for others | `cp`, `chmod 640` |

### 4 — Borrowed Rights (300 + up to 75 XP)

| # | Objective | Checked by | Intended path |
| --- | --- | --- | --- |
| 1 | Read the order the chief keeps | the file was read | `sudo -l`, `sudo -u halloran cat …` |
| 2 | Make the transfer slip yours | its owner is `temp` | `sudo chown temp /srv/evidence/cell-3.slip` |
| 3 | Read where Mira was taken | the slip was read | `cat` |

### 5 — The Ring (375 + up to 100 XP; the act's finale)

The briefing names no command on purpose.

| # | Objective | Checked by | Intended path |
| --- | --- | --- | --- |
| 1 | Learn the rules of the key room | the README was read | `cat` |
| 2 | Close every key that everyone may write | no key has `w` for others | `ls -l`, `chmod o-w /srv/keyroom/ring/*` |
| 3 | Take the key that belongs to WARDEN | the owner of `key-07` is `temp` | `sudo -l`, `sudo chown temp …/key-07` |
| 4 | Open the key room | the door's state file says open | `chmod u+x open.sh`, run it |
| 5 | Take the ring | world flag `ring-taken` | E at the console in the key room |

### Tested

`tests/unit/m7c.test.ts` plays each mission with real commands: the intended path, only the last hints, other correct methods, wrong modes and groups,
attempts to stretch the sudo rules (`..`, other owners, other commands), and deleted or overwritten files. It also plays the act on a save made with
v0.0.15. `tests/smoke/smoke.mjs` plays the whole act in Chrome through the real interface, with a reload in the middle.

## Network District act

Two start at the city kiosk `s9-kiosk`, one in the radio shop (`s9-radio`), one in the telephone exchange (`s9-exchange`), and the last at the kiosk again.
You are `runner` on those three, and `kestrel` on the two machines behind them. What counts is what the machines look like afterwards, wherever it was typed.

| # | Mission | Goal in the world | Linux skills | World result |
| --- | --- | --- | --- | --- |
| 1 | Who's There | Finish a fault report: who still answers? | `hostname`, `ip -br addr`, `ping`, `/etc/hosts` | The exchange's sign is mended |
| 2 | Chair to Chair | Follow Mira's trail over the wires, and answer her | `ssh`, the prompt, `exit`, `ssh HOST COMMAND` | A phone rings at the junction |
| 3 | Eight Notes | Find out what sings at ten past four | `ip link` with `sudo`, `scp`, `grep` over there | The radios wake up |
| 4 | The Right Key | Get into junction 8, and stay honest about it | key pairs, `chmod 600`, `ssh -i`, `authorized_keys`, `>>` | The junction's shut lines open |
| 5 | The Way Back | Bring the lamps' machine back, and light the street | all of it, unprompted; a default route | The street lamps come on, Door 8 opens |

**The story it tells.** What has been opening doors for Mira is WREN, the first program Kestrel ever wrote. It sits by a door and opens it for whoever lives there. NEXUS bought it and
added two letters, A and D: that is WARDEN. The first copy was thrown away and lives on forgotten disks; every night at 04:10 it sings the eight notes that mean K. Mira hides behind Door 8
at the junction. When the lamps come on she sees Oren behind the noodle stall's counter, and goes for noodles.

### 1 — Who's There (275 + up to 60 XP)

| # | Objective | Checked by | Intended path |
| --- | --- | --- | --- |
| 1 | Read the unfinished fault report | `~/fault/FORM.txt` was read | `cat` |
| 2 | Write this machine's name and address into this-machine.txt | the file has `s9-kiosk` and `10.20.1.10` | `hostname > …`, `ip -br addr >> …` |
| 3 | Ask everybody in the address book | the kiosk has had an answer from the four that can give one | `cat /etc/hosts`, `ping -c 1 NAME` |
| 4 | Write down the one that doesn't answer | the file names the lamps and nobody who answers | `echo s9-lamps > …` |

### 2 — Chair to Chair (300 + up to 60 XP)

| # | Objective | Checked by | Intended path |
| --- | --- | --- | --- |
| 1 | Find what Juno left on the radio shop's computer | `for-you.txt` was read there | `ssh radio`, `cat` |
| 2 | Look through the exchange's lost property | `0388.txt` was read there | `ssh exchange`, `cat` |
| 3 | Leave Mira an answer | `answer.txt` beside it names one of the street's three machines | `echo s9-kiosk > …` over there |

### 3 — Eight Notes (300 + up to 75 XP)

| # | Objective | Checked by | Intended path |
| --- | --- | --- | --- |
| 1 | Switch on the second network card | `eth1` is up | `sudo -l`, `sudo ip link set eth1 up` |
| 2 | Copy the recording here | a whole copy anywhere in your home, any name | `scp old-set:eight-notes.txt .` |
| 3 | Find the letter, and write it into who.txt | the file says K and no other letter | `ssh exchange 'grep "…" /srv/exchange/tones.txt'` |

### 4 — The Right Key (350 + up to 100 XP)

| # | Objective | Checked by | Intended path |
| --- | --- | --- | --- |
| 1 | Read Kestrel's letter | it was read | `cat` |
| 2 | Make her private key yours alone | group and others have no rights on it | `chmod 600` |
| 3 | Go into junction 8 with it, and read what waits there | `hello.txt` was read there | `ssh -i KEY kestrel@junction-8` |
| 4 | Let your own key in | the list there has the public key of one of the street's logins | `cat … >> .ssh/authorized_keys` |
| 5 | Delete her key | no copy is left on any machine you use | `rm` |

### 5 — The Way Back (450 + up to 120 XP; the act's finale)

The briefing names no command on purpose. It is Mira's.

| # | Objective | Checked by | Intended path |
| --- | --- | --- | --- |
| 1 | Read Mira's note on junction 8 | it was read there | `ssh exchange`, `ssh kestrel@junction-8`, `cat` |
| 2 | Switch the lamps' card on, by the back door | `eth0` of `s9-lamps` is up | `ssh lamps-back`, `sudo ip link set eth0 up` |
| 3 | Give it a way back | a question from the kiosk gets its answer | `sudo ip route add default via 10.20.8.1` |
| 4 | Lamps on, Door 8 open | the two files say `on` and `open` | `echo on > street`, `echo open > door-8` |
| 5 | Go to Mira | world flag `swan-unfolded` | on foot; **E** at the paper swan |

### Tested

`tests/unit/m8c.test.ts` plays each mission with real commands from machine to machine: the intended path, only the last hints, other correct methods, answers that must not count, and players who
delete keys, notes and logins or empty `authorized_keys`. It also plays the act on a save made with v0.0.18, and goes on from a save made four machines deep. `tests/smoke/smoke.mjs` plays the
whole act in Chrome through the real interface, with a reload in the middle.

## Mainframe act

One starts at the front desk (`nx-front`), one in operations (`nx-ops`), one at the console at the core (`nx-core`), and two in Room 07 (`nx-07`).
You are `caretaker` on the first three, and `kestrel` in Room 07 and, at the end, on the core.

| # | Mission | Goal in the world | Linux skills | World result |
| --- | --- | --- | --- | --- |
| 1 | The Escort | Shake off the program that follows you | `ps aux`, `top`, `pkill`, `kill -9` | The eye over the hall's door goes dark |
| 2 | It Comes Back | Water for the tree in the lobby | `systemctl status/cat/stop/disable/enable/start` | The coffee machine stops, water runs at the tree |
| 3 | Reserved | Keep row 7 from being switched off | `journalctl -u`, `-p`, a settings file, `nano`, `restart` | Row 7 lights up |
| 4 | Ask Them In | Finish the script Kestrel couldn't | reading a script, `read`, `if`, `while`, `chmod +x` | The first computer, under glass, wakes up |
| 5 | Not Any More | Let WARDEN stop | all of it, unprompted; who brings back what stops | It gets quiet, then it is morning |

**The story it tells.** WARDEN was a script of thirteen lines that asks who is at the door. People put forty thousand lines in front of it that say no, and nobody ever told it when it may stop. Its own parts begin to
remember things: the escort, a chair that squeaks; row 7, a song. Kestrel has known for six years which line she would have to change. You change it for her, and the door answers everybody who was ever turned away,
WARDEN last. She comes herself, on foot.

### 1 — The Escort (300 + up to 60 XP)

| # | Objective | Checked by | Intended path |
| --- | --- | --- | --- |
| 1 | Write the name of the busiest program into busiest.txt | the file says `escort` | `ps aux` or `top`, `echo escort > …` |
| 2 | Ask it to stop | its process has been sent a signal it ignores, or is gone | `pkill escort` |
| 3 | Don't ask this time | no such process | `pkill -9 escort` |
| 4 | Read what it wrote about you | `trail.txt` was read | `cat` |

### 2 — It Comes Back (325 + up to 60 XP)

| # | Objective | Checked by | Intended path |
| --- | --- | --- | --- |
| 1 | End the coffee machine's program and see what happens | its service has stopped or started since the operation began | `pkill coffee.sh` |
| 2 | Read the service's own file | `coffee.service` was read | `systemctl cat coffee` |
| 3 | Stop it, and for tomorrow as well | inactive and not enabled | `sudo systemctl disable --now coffee` |
| 4 | Start "watering", for today and every day | active and enabled | `sudo systemctl enable --now watering` |

### 3 — Reserved (350 + up to 70 XP)

| # | Objective | Checked by | Intended path |
| --- | --- | --- | --- |
| 1 | Where does the singing come from? | a file in your home names row 7 | `journalctl -u warden -p warning` |
| 2 | Set row 7 to on | the last word about row 7 in `rows.conf` is `on` | `nano /srv/ops/rows.conf` at the operations desk |
| 3 | Start "rows" again | the service started after the file was changed | `sudo systemctl restart rows` |
| 4 | Read the letter | `from-row-7.txt` was read | `cat` |

### 4 — Ask Them In (400 + up to 80 XP)

| # | Objective | Checked by | Intended path |
| --- | --- | --- | --- |
| 1 | Read the first WREN | `wren.sh` was read | `cat` |
| 2 | Run it, and say who you are | `guests.txt` has a name | `./wren.sh` |
| 3 | Change the line that says "denied" | the script is run on a spare machine with three names: everybody gets an answer, nobody a no | `nano door.sh` |
| 4 | Make it a program, and let it answer | `answers.txt` has a line for everybody, `door.sh` has its x | `chmod +x door.sh`, `./door.sh` |

### 5 — Not Any More (600 + up to 150 XP; the game's finale)

The briefing names no command on purpose.

| # | Objective | Checked by | Intended path |
| --- | --- | --- | --- |
| 1 | Plug in the wire behind the boxes | world flag `wire-in` | by hand, in Room 07 |
| 2 | Find what starts WARDEN again, and stop it for good | `restarts` is inactive and not enabled | `ssh core`, `sudo systemctl disable --now restarts` |
| 3 | Ask WARDEN to stop | `warden` is inactive and not enabled | `sudo systemctl disable --now warden`, and wait |
| 4 | Bring your door.sh to the core | a good door in `/srv/wren`, with its x | `scp … core:/srv/wren/` |
| 5 | Start WREN, for today and every day | active, enabled, and everybody in the line has an answer, WARDEN too | `sudo systemctl enable --now wren` |
| 6 | Go in | world flag `came-in` | on foot; **E** at the core |

### Tested

`tests/unit/m9c.test.ts` plays each mission with real commands, and real keys in nano: the intended path, only the last hints, other correct methods, answers that must not count, a dozen doors that say no, break or never
end, and a player who deletes half of the core as root. It saves and loads at every single step, and plays the act on a save made with v0.0.21. `tests/smoke/smoke.mjs` plays the whole act in Chrome through the real
interface, with a reload in the middle, up to the last screen and back into the tower.
