# NEON PROTOCOL: learn Linux by playing a cyberpunk 3D browser game

### ▶ [Play it in your browser](https://neon.ruhrbin.site)

[![NEON PROTOCOL, a 3D browser game that teaches Linux](public/media/neon-protocol-link-preview.png)](https://neon.ruhrbin.site)

[![Publish](https://github.com/RuHRabin/neon-protocol/actions/workflows/deploy.yml/badge.svg)](https://github.com/RuHRabin/neon-protocol/actions/workflows/deploy.yml)

**A free, open-source game for learning the Linux command line.** Practise `ls`, `cd`, `cat`, `find`, `grep`, `cp`, `mv`, `rm`, `chmod`, `chown`, `sudo`, `ping`, `ssh`, `scp`, `ps` and `systemctl`
in a safe, simulated terminal, inside a first-person 3D story. It runs in the browser: nothing to install, no account.

| | |
| --- | --- |
| ![Linux terminal in the game, with ls and cat, an objective and a hint](public/media/neon-protocol-linux-terminal.webp) | ![Server racks in the abandoned data center](public/media/neon-protocol-data-center.webp) |
| ![Security checkpoint under red alarm lamps](public/media/neon-protocol-security-facility.webp) | ![A mission solved with grep and a pipe in the bash-style shell](public/media/neon-protocol-grep-mission.webp) |
| ![A street of neon signs in the rain](public/media/neon-protocol-network-district.webp) | ![A mission: asking every machine in the street whether it is there, with ping](public/media/neon-protocol-ping-mission.webp) |
| ![A white and gold lobby with a polished black floor, and nobody in it](public/media/neon-protocol-mainframe.webp) | ![systemctl and journalctl in the game: why a service failed, and how it runs again](public/media/neon-protocol-systemctl-journalctl.webp) |

## The story

**A cyberpunk 3D adventure that teaches Linux.** Sector 9, 2089. NEXUS's security AI, WARDEN, has
locked the district down. You are the newest operator of Null Sector, an unregistered crew hiding
under the city, and the only way back up is through the terminal.

You walk a first-person, fully lit underground hideout, the dead data center beyond it, NEXUS's own security facility, a street in the rain and the tower where it all began, and every mission is a real problem on a
simulated Linux machine: find a file, read a log, build a folder tree, recover a code. Solve it and
the world answers: the power comes back room by room, a blast hatch opens, a stolen relay changes sides.

> **Status: v0.0.26, a release candidate.** Everything planned for 1.0 is in: five acts, twenty-five operations, from `pwd` to `systemctl`, an ending, achievements and a map,
> with or without a mouse, with or without a connection. What is missing is play on real computers: reports are welcome.
> See [the roadmap](docs/ROADMAP.md).

---

## Contents

- [Play it](#play-it)
- [What's in the game](#whats-in-the-game)
- [Controls](#controls)
- [System requirements](#system-requirements)
- [Safety: the terminal is simulated](#safety-the-terminal-is-simulated)
- [Work on the source](#work-on-the-source)
- [Documentation](#documentation)
- [Contributing](#contributing)
- [Credits and licence](#credits-and-licence)

---

## Play it

Open **https://neon.ruhrbin.site** in Chrome on a computer. Nothing to install, no account.

To run it from the source (needs Node.js 20.19 or newer):

```bash
npm ci
npm run dev        # http://localhost:5173
```

The finished game is a folder of static files. `npm run build` writes it to `dist/`; any web server can serve it, for example
`python3 -m http.server 8080` inside that folder. Opening `index.html` straight from disk doesn't work: browsers block game modules there.

Press any key at the boot log. The Hideout loads behind it and the title screen appears over a
live view of it. Choose **New game**.

New to Linux? That's who the game is for. Read the [Player guide](docs/PLAYER_GUIDE.md). Stuck on a
mission? The game has three hints for every step, and there is a full
[Walkthrough](docs/WALKTHROUGH.md) (spoilers). Something not working? See
[Troubleshooting](docs/TROUBLESHOOTING.md).

### URL options

| Option | What it does |
| --- | --- |
| `?scene=title` | skip the boot log, open the title screen |
| `?scene=hideout` | skip the title, continue the last save, wherever it is (`&new`: new game, `&intro`: play the intro first) |
| `?scene=datacenter` | visit the Data Center without finishing the first act: nothing you do there is saved, and your saves aren't touched |
| `?scene=security` | the same for the Security Facility |
| `?scene=network` | the same for the Network District |
| `?scene=mainframe` | the same for the Mainframe |
| `?scene=terminal` | only the terminal: no 3D, works without WebGL (a practice machine, not saved) |
| `?scene=opsfloor` | a fixed view of the ops floor (**1/2/3** views, **B** benchmark, **T** terminal) |
| `?quality=low\|medium\|high` | force a quality preset |
| `?perf` | open the performance overlay at start (or press **F3**) |
| `?bench=<seconds>` | shorter or longer benchmark (default 30) |
| `?debug` | expose the scene and review helpers to the browser's developer tools |

---

## What's in the game

**The Underground Hideout (Act 1)**: six rooms and a corridor, modelled and light-baked in
Blender, explorable in first person: the stairwell, the ops floor, the generator bay, the
workshop, the bunks and kitchen, the blast hatch.

**The Abandoned Data Center (Act 2)**: a service entrance, a hall of eighty server racks
(nine still running), the operations room, the cooling plant and the tape archive; and, behind
armoured glass, the relay WARDEN keeps alive. It has its own light, sound and score, two machines to
log into, and things to read. It changes as you play: racks wake, screens come back, and at the end so do the lights.

**The NEXUS Security Facility (Act 3)**: a staff gate, a checkpoint under silent red alarm lamps, the watch
room with its camera wall, a ransacked records room, six holding cells, and the key room at the end. Two more machines,
and people's rights to find your way around.

**The Network District (Act 4)**: up in the open air for the first time. A street of neon signs, a noodle stall, a radio repair
shop, a telephone exchange and Junction 8, all in the rain. Three machines to sit down at and more behind them: go from one to the next with `ssh`,
send files with `scp`. At the end of the act, somebody switches the street lamps back on: you.

**The NEXUS Mainframe (Act 5)**: a white and gold tower with nobody in it, where a coffee machine still makes coffee for 214 people. Find the program that follows you, and end it. Find out why some programs come
back when they're ended. Change one word in a file with `nano`, and one line in a script, and give that script a place where it runs every day. Then go and ask WARDEN to stop.

**Twenty-five operations**, from "where am I?" to a program that has never been told when it may stop:

| # | Operation | You learn | The world changes |
| --- | --- | --- | --- |
| 1 | Cold Boot | `pwd`, `ls`, `cd`, `cat` | ECHO, the crew's AI, wakes up |
| 2 | Lights Out | absolute paths, `ls -l`, `man` | the power comes back, room by room |
| 3 | Dead Drop | hidden files, `ls -a`, `history` | the crew's live channel opens |
| 4 | Signal | `mkdir -p`, `touch`, `echo > file`, `rmdir` | the relay mast rises, the city map lights up |
| 5 | Way Out | reading and following logs | the blast hatch opens towards the Data Center |
| 6 | Night Shift | `find` by name and by type | the first dark racks wake up |
| 7 | Make Room | wildcards, `rm`, `rm -r`, `mv` | half the server hall comes back |
| 8 | Two Copies | `cp`, `cp -r` | the evidence leaves on a tape, in your pocket |
| 9 | No Badge | `grep`, pipes, `grep -r` | the video wall shows every door in the building |
| 10 | Cold Loop | all of it together | WARDEN loses its relay, and the hall its darkness |
| 11 | Nobody in Particular | `whoami`, `id`, owners and groups in `ls -l` | the gate takes you for staff |
| 12 | Eyes Down | `chmod`, `chgrp`, running a script | the cameras look at the floor |
| 13 | The Closed Folder | rights on folders, shared folders | the camera wall plays a recording |
| 14 | Borrowed Rights | `sudo -l`, `sudo -u`, `chown` | the cell locks let go |
| 15 | The Ring | all of it together | the alarm stops, and the red leaves the building |
| 16 | Who’s There | `hostname`, `ip -br addr`, `ping`, names in `/etc/hosts` | the sign over the exchange stops flickering |
| 17 | Chair to Chair | `ssh`, the prompt, `exit`, one command on another machine | a telephone rings at the junction |
| 18 | Eight Notes | `ip link` with `sudo`, `scp` | every radio on the shelf wakes up |
| 19 | The Right Key | private and public keys, `ssh -i`, `authorized_keys` | three lines of the junction open |
| 20 | The Way Back | all of it together, four machines deep: there, and back | the street lamps come on, and a door opens |
| 21 | The Escort | `ps aux`, `top`, `pkill`, `kill -9` | the eye over the door goes dark |
| 22 | It Comes Back | `systemctl`: `status`, `cat`, `stop`, `disable`, `enable` | the coffee machine stops, the tree gets its water |
| 23 | Reserved | `journalctl`, `nano`, settings and restarts | a dark row in the machine hall lights up |
| 24 | Ask Them In | a script: `read`, `if`, `while`, `chmod +x` | the first computer wakes up under its glass |
| 25 | Not Any More | all of it together | it gets quiet, and then it is morning |

**NeonOS**: a simulated Linux system written for the game: files, owners and permissions, a
bash-style shell (quotes, variables, wildcards, pipes, redirection, `&&` `||` `;`), Tab completion,
history, scripts with `if`, loops, functions and questions, background jobs, processes, services with a journal, a small `nano`, and 63 commands with manual pages.
Each act adds its own: 12 in the Hideout, five in the Data Center, seven for permissions, seven for networking, and 32 for the last act, 23 of which belong to the shell's language.
Its output was checked against the real programs, 1,809 recorded command lines (bash 5.2, coreutils 9.4, findutils 4.9, grep 3.11, sudo 1.9, iproute2 6.1, OpenSSH 9.6,
procps 4.0 and systemd 255) and 227 screens of nano 7.2. The differences that remain are listed in
[COMMANDS.md](docs/COMMANDS.md).

**Missions check what you did, never what you typed.** Any correct method passes. You cannot fail:
hints cost a little bonus XP, nothing else. Delete something a mission needs, and ECHO puts it back.

**ECHO teaches as you go.** A side panel in the terminal shows the current objective, a teaching
card with examples you can click, plain-words explanations after common mistakes, and three levels
of hint.

**The codex** keeps every command you've met (with its manual and your mastery), the story so
far, your record, twenty-five achievements, and a sandbox terminal for practice.

**Everything is made in code**: every sound and the music is synthesized while you play, and every
texture and screen is drawn in code. Third-party parts are three.js and two open fonts.

**Saves**: automatic after every objective, three slots, export and import as a file.

---

## Controls

| Key | Action |
| --- | --- |
| **Click** the view | capture the mouse to look around (if the browser blocks it: hold the left button and drag) |
| **I J K L** | look around without the mouse |
| **G** | map: the way through the five acts, the floor plan, what is in the room, and the way there |
| **W A S D** / arrows | move (the arrows can look around instead: settings) |
| **Shift** | sprint |
| **C** / Ctrl | crouch |
| **E** | use, read, open a door, throw a breaker; **hold E** to force a heavy door (or press once: settings) |
| **F** | flashlight on / off |
| **Esc** | pause menu (save & load, codex, settings, benchmark, quit to title); closes notes; leaves the terminal |
| **F3** | performance overlay |
| **M** | mute |

**In the terminal:** **Enter** run · **↑/↓** history · **Tab** complete (twice lists choices) ·
**Ctrl+C** stop what runs, or cancel the line · **Ctrl+L** clear · **Ctrl+U** delete to the start · **Ctrl+D** end of input, or log out like `exit` · **F2** to ECHO's hints and back · **Esc** leave.

**In menus:** **↑/↓** choose · **Enter** select · **Esc** back.

---

## System requirements

- **Browser:** a current Chrome or Chromium (tested). Firefox should work but is not tested yet.
  WebGL 2 is used when available; WebGL 1 works.
- **Target PC (what it's designed for):** 4 GB RAM, integrated graphics, Intel Core i5, Linux.
  The Low preset is built for it. Reports from real computers are welcome: pause menu → **Run benchmark** → **Copy report**.
- **Quality presets** (pause menu → Settings, or System check on the title):

| | Low | Medium | High |
| --- | --- | --- | --- |
| Resolution | 75 % | 100 % | 100 %, up to 1.5× on dense screens |
| Antialiasing | off | on | on |
| Bloom glow | off | off | on |
| Lightmaps and textures | half size | full | full |
| Particles · animated screens · sound voices | 200 · 4 · 16 | 600 · 8 · 24 | 1500 · 12 · 32 |

The look of the lighting is the same on every preset: it is baked.

---

## Safety: the terminal is simulated

The Linux terminal in the game is **NeonOS** (`src/sim/`), a simulation that runs entirely inside
the page. **It cannot run commands on your computer, read your files or reach the network.** A
lint rule and a unit test check this on every build. The game makes no requests outside its own
folder, and saves stay in your browser. Details: [SECURITY.md](SECURITY.md).

---

## Work on the source

Needs **Node.js 20.19 or newer**. Everything else installs with npm.

```bash
npm ci              # install the exact dependency versions
npm run dev         # development server at http://localhost:5173
npm run check       # type check, lint, unit tests, production build, browser smoke test
```

| Script | What it does |
| --- | --- |
| `npm run typecheck` | TypeScript, strict, app and tests |
| `npm run lint` | ESLint, including the NeonOS isolation rules |
| `npm test` | unit tests (Vitest) |
| `npm run build` | type check + production build into `dist/` |
| `npm run smoke` | drives `dist/` in a real Chrome: checks + screenshots in `tests/smoke/output/` (set `CHROME_PATH` if Chrome isn't at `/usr/bin/google-chrome`) |
| `npm run bake:hideout` | rebuild and rebake the Hideout in Blender (needs `pip install bpy`; about 38 min on 2 cores) |
| `npm run bake:datacenter` | the same for the Data Center (384 samples) |
| `npm run bake:security` | the same for the Security Facility (384 samples) |
| `npm run audio:review` | render every game sound offline to WAV and measure it (`tests/audio-output/`) |
| `npm run review:reactions` | before/after screenshots of the world reactions |
| `npm run fixtures` | re-record real bash/coreutils output for the NeonOS tests (Linux only) |
| `npm run fixtures:permissions`, `npm run fixtures:network` | the same for permissions and for the network tools (need root) |

How the code is organised, how to add a mission or a command, and how a release is checked:
the [Developer guide](docs/DEVELOPMENT.md).

**Tests:** 2422 unit tests and 472 browser checks. How the site is published: [Publishing](docs/DEPLOY.md).

---

## Documentation

| For players | |
| --- | --- |
| [Player guide](docs/PLAYER_GUIDE.md) | how to play, the terminal basics, the codex, saves, settings and comfort options |
| [Walkthrough](docs/WALKTHROUGH.md) | every operation solved, with alternatives (spoilers) |
| [Troubleshooting](docs/TROUBLESHOOTING.md) | black screen, slow, no mouse look, no sound, saves |
| [Commands](docs/COMMANDS.md) | what NeonOS supports, and where it differs from real Linux |

| For development | |
| --- | --- |
| [Developer guide](docs/DEVELOPMENT.md) | setup, structure, adding content, testing, releases |
| [Architecture](docs/ARCHITECTURE.md) | layers, rules, how the systems fit together |
| [Missions](docs/MISSIONS.md) | the full design of every operation |
| [Art bible](docs/ART_BIBLE.md) | the look: palette, type, lighting, UI style guide |

| Project | |
| --- | --- |
| [Roadmap](docs/ROADMAP.md) | what is done and what comes next |
| [Changelog](docs/CHANGELOG.md) | what changed in each version |
| [Known issues](docs/KNOWN_ISSUES.md) | honest limits of the current build |
| [Publishing](docs/DEPLOY.md) | GitHub Pages and the domain |
| [Credits](docs/CREDITS.md) | third-party parts and licences |
| [Security](SECURITY.md) | the safety model |

---

## Contributing

Bug reports, benchmark numbers from slow computers, clearer wording, new NeonOS options and code are all welcome. [CONTRIBUTING](CONTRIBUTING.md) says how,
and everyone follows the [code of conduct](CODE_OF_CONDUCT.md).

---

## Credits and licence

Made for this project: the game code, NeonOS, the Hideout, the Data Center and the Security Facility (modelled and baked by script), all
sound and music (synthesized), all textures and screens (drawn in code).

Third-party: **three.js** (MIT), **Chakra Petch** and **JetBrains Mono** (SIL Open Font License
1.1). Licence texts ship in `licenses/` inside every build. Only CC0, CC-BY, OFL and MIT-style
licences are allowed; see [CREDITS.md](docs/CREDITS.md).

**NEON PROTOCOL itself is open source under the [MIT licence](LICENSE):** use, change and share it, and keep the copyright notice.
