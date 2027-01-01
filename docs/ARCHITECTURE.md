# Architecture

Five layers with one-way dependencies .

| Layer | Folder | Depends on | What is in it |
| --- | --- | --- | --- |
| App shell | `src/app/` | everything below | State machine, event bus, boot flow, system report |
| Engine | `src/engine/` | three.js | Renderer, quality presets, GPU detection, frame stats, safe storage, mouse-capture test, input, settings, audio engine + mixer, UI sounds, bloom output (High), benchmark |
| World | `src/world/` | engine, three.js | Palette, textures, materials by name, live screens, hologram shader; boot corridor; the Hideout (seven zones) and its world reactions; the Data Center (six zones); the Security Facility (six zones) |
| UI | `src/ui/` | DOM only | Design tokens, base styles, boot screen, title screen, intro, codex, system check, credits, act complete, transitions, style-frame overlay, HUD, pause menu, terminal |
| Game | `src/game/` | sim (types only for missions) | Movement, collision, doors, interaction picking; mission engine, state checks, tutorial runner, saves |
| Content | `src/content/` | sim (data only); game (mission types and state checks); world (pure layout data and meta types only) | Machine images (`null-ops`; the Data Center's `s9-store-03` and `s9-noc-01`; the Security Facility's `s9-gate-01` and `s9-watch-01`; all but the first in one table, `stations.ts`); missions; interactable texts and their state rules |
| NeonOS | `src/sim/` | nothing | Filesystem, users, shell and scripts, processes and services, a network between machines, 63 commands, per-machine installed programs, completion |

## Rules

- **NeonOS isolation.** `src/sim/` may not import three.js, other layers or Node/OS modules, and
  may not use browser globals, `fetch`, `eval` or `new Function`. Enforced twice: ESLint
  (`eslint.config.js`) and `tests/unit/sim-isolation.test.ts`. Both were verified to fail on a
  deliberately planted violation.
- **Presets change cost, not content.** `src/engine/quality.ts` is the single source of preset
  values. Nothing gameplay-, story-, UI- or audio-related may branch on the preset, except the
  number of sounds playing at once.
- **Text from the outside world goes through `textContent`** (`src/ui/dom.ts`), never `innerHTML`.
- **Every frame loop pauses when the tab is hidden.**

## App states

`boot → title → location ⇄ terminal`, `location ⇄ paused`, `paused/location → title`.
Illegal transitions throw (tested). The app reaches `title` when the player connects.

## Boot flow

1. Fonts load (max 1.5 s wait), renderer starts with the saved/URL preset, GPU is detected.
2. If no preset was chosen, `recommendPreset()` picks one from the GPU and memory hints.
3. The boot corridor renders behind the HTML boot screen; the boot log reports GPU, preset, storage.
4. Any key/click connects: UI sounds unlock, state goes to `title`, diagnostics panel opens.

## NeonOS

```
Shell.execute(line) ─► parser (lexer → tree) ─► executor ─► expansion (~, $VAR, split, wildcards)
   ▲      │                                          │                 │
   │      └─ waiting: time, a line, a screen …       ▼                 ▼
   └─ answer() · wake() · interrupt()        command registry      Vfs (inodes, modes, owners)
                                             (ls, cd, cat …)            ▲
                                                     └── CommandContext ┘  (stdin/stdout/stderr, session)
```

- **Everything that runs is a generator.** `Run<T> = Generator<Wait, T, Reply>` (`shell/wait.ts`). A command that can't go on yields what it waits for: `sleep` (until a moment), `line` (from the
  keyboard), `screen` (a program that fills the terminal), `login` (another session), `until` (a condition), or `tick` (nothing: long work lets the page breathe). `Shell` hands that to its
  caller as `RunResult.waiting` and goes on with `answer()`, `wake()` or `interrupt()`; Ctrl+C is `generator.return()`. A command that never waits just returns a number.
- **The terminal** (`ui/terminal/terminal-view.ts`) turns each kind of waiting into timers, an input line or a `ScreenView`. `Shell.move()` is the one door for all of it, so `GameSession.moveOn()`
  can look at missions after each step. Without `prompt: true` (tests, checks) an unfinished line is an error and a loop that never ends is given up.
- **Processes.** `proc/processes.ts`: a list per machine. Some only stand in it; scripts in the background and services have a `task`, a generator that `Machine.tick()` moves on up to the machine's
  present time. A task that is behind lives in its own hour while it catches up (`Machine.now()`), so its journal has the right times.
- **Services.** `service/services.ts` reads unit files from the machine's own filesystem, starts their programs as processes, brings them back (`Restart=`), stops trying after too many starts, and writes the
  journal. Its snapshot is part of a save (`MachineSave.services`): what is enabled, what runs, what failed, and the newest lines.
- **Full-screen programs.** A `ScreenApp` (`screen/screen.ts`) gets keys and gives lines and a cursor. It knows nothing of the browser; `nano` and `top` are tested without one.
- **Whose commands are listed.** Builtins of the last act work everywhere and are only offered (`help`, Tab, the codex) on machines with one of its programs: `shownOn()` in `commands/index.ts`.

- **Machine** = hostname + `Vfs` + `UserDb` + simulated clock. **Session** = one login (user,
  cwd, environment, history, `$?`). **Shell** = what the terminal talks to.
- Output comes back as an ordered list of stdout/stderr events plus effects (`clear`), so the UI
  shows exactly what a real terminal would.
- Permission checks follow Linux (owner/group/other bits, search permission on every directory
  walked; root bypasses read/write).
- Game content is data: `src/content/<location>/*.ts` exports `MachineImage`s that
  `buildMachine()` turns into machines.
- **Installed programs.** A `MachineImage` lists its programs (`commands`); builtins are on
  every machine. `registryFor(machine)` filters the command registry, so running, `help`, `man`
  and Tab completion only see what is installed. The Hideout's ops terminal lists its seven
  `/usr/bin` programs, so the Data Center's `rm` can't touch a Hideout mission file; a machine with
  no list (the codex sandbox, tests) has every command.
- **Moving files.** `Vfs.rename()` moves the inode itself (contents, owner and times travel
  with it, as in rename(2)); `Vfs.unlink()` removes a file. `cp` builds new files with the copier as
  owner. `mv` of the folder the shell stands in updates the session's working directory.
- **Permissions.** `Vfs.chmod()/chown()` follow chmod(2) and chown(2); the sticky bit guards `unlink`, `rmdir` and `rename`;
  a setgid folder hands its group on. `sim/commands/modes.ts` reads modes for both `chmod` and `find -perm`.
- **Running as someone else.** `Session.child()` is a child process's view (own variables, same place, maybe another user). The
  executor's `launch()` starts a command, a program by path or a script; `sudo` checks `Machine.sudoers` (from the image, not the save)
  and calls it through `ctx.exec` with a child session. Scripts and sudo can nest 12 deep, then stop.
- **The network.** `sim/network/network.ts` holds cables ("segments"), interfaces, addresses and routes as plain data; `Network.connect(machine, spec)`
  gives a machine a `NetStack`. `send()` carries one packet from machine to machine, `roundTrip()` needs the way back too, `dial()` opens a port. No browser or
  Node network API is involved, and lint still forbids them. `NetStack.snapshot()/restore()` turn it into plain JSON.
- **The district's network.** `STATIONS[host].net` holds a machine's cards and roads. The first use of one of them makes `GameSession` build them all and
  plug them into one `Network`. A save keeps each used machine's `NetStack.snapshot()`; one that doesn't fit is refused like any other damage.
- **Missions over several machines.** `MissionContext.at(host)` gives a check any machine of the network, so it doesn't matter where a command was typed. `prepare`
  sets the others up when a mission starts. After every command on any networked terminal `repair` runs, logins included: nobody can lock themselves out. All machines share one clock.
- **Who answered.** `NetStack.heard` remembers which addresses answered and when, like a neighbour table. That is how "ask everybody" is checked without looking at what was typed.
- **Rain and reflections.** `network/weather.ts`: rain is one mesh of lines and one of splashes that move with the player, moved in the vertex shader;
  `lights.ts` says where it falls (pure, shared with the sound). A reflection is a flat streak on the road at the point where a mirror would show the lamp, one mesh for all.
- **A message to everybody.** `machine.wall(from, text)` queues a broadcast; every shell whose prompt is on that machine prints what is new with its next output, or with its next look at the background.
- **Programs that argue.** A `Program` of a service sees `state.stopping`. One that is `deaf` to TERM is woken by it all the same (`proc.refused`), says what it has to say with `sleep`s between, and returns. systemd waits
  for it, up to the unit's patience. WARDEN and the escort work like that.
- **Groups of joined machines.** `StationInfo.grid` names the network a machine is on; `GameSession` wires each grid by itself. `reaches()` and repairs go by grid, or by `MissionDef.also`.
- **The tower's light.** Each room has its own materials for baked surfaces and lamps, so `applyLight()` can turn a room down, tint it and swap its bake. When, is in `reactions.ts` (pure): a room only changes its bake
  while it is dark. Parts with a mind of their own (the eye, the coffee lamp) have their own material; parts that come later are named `late_*` in the scene.
- **The ending** is a screen over the running world, like the act-complete screen; it reads the player's line from the core's `answers.txt`.
- **The Mainframe's floor.** `mainframe/floor.ts`: no planar reflection. Glowing parts and plain stand-in boxes (`mirror_<kind>_*` in the bake) are merged per room and drawn upside down below the floor, darker
  with their height; the floor's material is transparent by viewing angle (`polish()`), drawn after everything solid (`renderOrder` −20) and before glass and halos.
- **Light along a line.** `fx_inlay_<path>_<n>` markers are the corners of gold lines in the floor. `lights.ts` joins paths that touch and counts metres along them (pure); one additive mesh and one shader move the light.
- **The core and the hum.** `coreNote(t)` and `coreGlow(t)` in `mainframe/lights.ts` are the one clock for the eye's brightness and the building's note, so that picture and sound agree.
- **Machines that were running before you came.** `services.running` in an image starts a unit in the past without a word; what it said until now is written by hand in `services.journal`, and belongs to run 1, the same as the unit.
- **Moving between machines.** `Shell` keeps a stack of sessions. `ssh` without a command waits for a `login` (`shell/wait.ts`); the rest of its line goes on when that session ends.
  `Shell.session` is where the prompt is, `Shell.base` the terminal's own machine: **saves must use `base`**. Before each line the shell checks that every connection still has its way.
- **Patterns.** `sim/commands/patterns.ts` translates find's wildcards and grep's POSIX basic
  and extended regular expressions (with GNU extensions) into JavaScript regular expressions.
- Missions check the machine's state through the `Vfs`, never the typed command. Every read
  stamps a file's access time, so "this file was read" is a fact about the machine, true whatever
  command did the reading.
- `Vfs.snapshot()/restore()` and `Session.snapshot()/restore()` turn a machine into plain JSON for
  save files; `restore` refuses damaged data (missing children, cycles, bad names) and changes nothing.

## Baked scenes

Blender scripts in `tools/blender/` build each location and bake its light. The game relies on
these export conventions (documented in `bake_lib.py`):

| Name in glTF | Meaning | Runtime treatment |
| --- | --- | --- |
| `Static_<zone>` (one mesh per zone, many materials) | lightmapped geometry; UV0 in metres, UV1 lightmap | `MeshLambertMaterial` + albedo + that zone's lightmap, by material name |
| `Door_<id>` | door leaves, each with its own small lightmap | as above; moved by the door state |
| `emit_*` | glowing parts | unlit `MeshBasicMaterial` in the palette colour; static ones merged per zone and colour (one draw call each) |
| material `screen_<kind>` | screen planes with 0..1 UVs | live canvas texture (`code`, `diag`, `nexus`, `echo`, `dead`) |
| `fx_*` empties | effect positions | halos, hologram, dust volume, benchmark path |
| `Cam_StyleFrame` | the reference composition | starting camera |

Lightmaps are stored at half intensity, sRGB-encoded; the runtime uses
`lightMapIntensity = π / 0.5` (unit-tested in `tests/unit/m1.test.ts`).

## The Hideout in first person

```
hideout.glb ─► Hideout (world)        hideout-meta.json ─► parseHideoutMeta (validated)
                 │ scene, doors                │ colliders, ramps, interactables, zones, spawn, bench
                 ▼                             ▼
            ExploreController (app) ◄── Input (keys, mouse) ──► PlayerController ◄─► CollisionWorld
                 │  ▲                                              (game, pure)       (game, pure)
                 │  └── Door ×2, pickTarget (game, pure)
                 ▼
               Hud, PauseMenu (ui)          App: state machine (location ⇄ paused, location ⇄ terminal)
```

- **Everything gameplay-related comes from the bake.** `hideout.py` writes colliders (oriented
  boxes from wall spans and prop footprints), stair ramps, interactable spheres, zones, doors,
  spawn and the benchmark route, in three.js coordinates. Changing the level means re-running
  the script; nothing is placed by hand in TypeScript.
- **Pure logic.** Movement, collision, doors and picking have no three.js or DOM imports and
  are unit-tested; `tests/unit/m3.test.ts` also flood-fills the real collision data to prove
  every room is reachable from the spawn, that closed doors seal their rooms, and that every
  usable item has a free standing spot within reach.
- **Interaction stays in the room.** Walls are not ray-tested; only items in the player's
  current room (and doors, from either side) can be picked, so nothing is usable through a wall.
- **Settings** (`engine/settings.ts`) are validated and clamped on load; a damaged save falls
  back to defaults. A quality change stores a resume point (position, facing, open doors).

## Missions and saving

```
 ECHO console (E) ─► MissionFlow ─► Briefing ─► TerminalView + EchoPanel ─► Debrief ─► world reaction
                        │                 run(line) │ afterRun(tips)
                        ▼                           ▼
                   GameSession ──► Shell (NeonOS) ──► machine state
                        │  evaluate(def, progress, machine) ─► objective / complete events
                        └► toSave() ─► game/save.ts ─► browser storage (3 slots) · export/import file
```

- **Data, not code paths:** a mission is a `MissionDef` in `src/content/`: briefing, objectives
  (each a `check(ctx)` over the machine), three hints each, teaching cards, XP, debrief, what
  completion changes on the machine (`applyOnComplete`) and in the world (`worldReaction`).
- **Engine** (`game/missions/engine.ts`, pure): advances through every satisfied objective in
  order, never crashes on a broken check, counts hints against the bonus, validates saved progress.
- **Tutorial runner** (`game/tutorial.ts`, pure): the card for the current objective; plain-words
  explanations for common errors (it may read the command and its output; objectives may not).
- **GameSession** (`app/game-session.ts`): one playthrough — machine, session, progress, XP,
  learned commands, world flags, play time — built fresh or from a save, turned back into one.
- **MissionFlow** (`app/mission-flow.ts`): console → briefing → terminal → debrief → reaction;
  autosaves through the App.
- **Saves** (`game/save.ts`): versioned JSON (about 7 KB with one machine; budget 256 KB; machines nobody has touched are left out),
  three slots plus "last used", export/import. Every part is validated before anything is
  replaced; a damaged slot is kept untouched and a new game starts in another slot.
- **App states:** `dialog` (briefing or debrief) added: `location ⇄ dialog`, `dialog → terminal`,
  `terminal → dialog`.

## World objectives and reactions

```
 E on breaker C / the hatch ─► ExploreController (kind "action") ─► MissionFlow.worldAction(id)
                                                                     │ GameSession.setFlag(flag)
                                                                     ▼ evaluate(…, world flags)
     interaction-states.ts ◄─ WorldView (flags, active objective)    complete ─► react now ─► debrief later
            │ texts, kinds, hidden                                             │
            ▼                                                                  ▼
     ExploreController ◄─ onEvent(power|hatch, step) ◄─ Hideout.update ◄─ reactions.ts (pure timelines)
            └► soundscape (breaker, spin-up, relays, shutter, seal, hatch) · doors the story opens
```

- **World flags are game state, not input.** A world action records a flag (`breaker-c-reset`,
  `hatch-opened`); objectives check flags with `worldFlag()` like any other state. The world
  offers the action only when it is the current objective (the panel's trip lock, the hatch
  controller), so it can't run ahead of the terminal.
- **One timeline, two consumers:** `reactions.ts` gives the light levels at any moment of a
  reaction and its named steps; `Hideout` applies the levels (lightmap intensity per baked object,
  bake swaps, glows and halos per room) and fires the steps, which the controller turns into
  sounds and door movements. `e = Infinity` is the finished state used on load, so a loaded save
  and a just-finished reaction look the same (unit-tested).
- **Lightmap variants:** `hideout-meta.json` lists alternative bakes per object
  (`Static_gen: powered`, `Static_hatch: open`, `Door_hatch: open`); they load with the others.
- **Interactable texts by state** (`content/hideout/interaction-states.ts`, pure): what each thing
  says and whether it can be used, from a `WorldView` the App builds; null hides it (an open hatch).

## Title, intro, codex

```
 boot log ─► connect ─► Hideout loads behind the boot screen ─► wipe ─► TitleScreen (live view: explore.setTitleView)
                                                                          │ Continue ─► wipe ─► location
                                                                          │ New game ─► Intro (state "intro") ─► location + flashlight
                                                                          │ Codex · Settings/Load (PauseMenu, title mode) · System check · Credits
 pause ─► Quit to title (autosave, no reload) ─────────────────────────────┘
```

- **One world, two views.** The title doesn't load anything of its own: it is the Hideout of the
  last save with the camera on the style frame. Continue only switches the camera back.
- **Screens over the world** (codex, sandbox, credits, system check, act complete, intro) handle
  their own keys and stop them reaching the game; the App's `modalOpen()` keeps game keys out
  while one is open, and Esc closes the top one even if the focus slipped outside it.
- **The map** is `places()` plus `journey()`: the plan is drawn from the zones, doors and things of the location's own data. Known rooms are those in `GameSession.rooms`, those that can be walked to, and all of a place whose act is done.
- **Offline play.** The build writes `sw.js` with the version of every file. `fileUrl()` puts that version in a model's address; the service worker serves such addresses from the store first, and the page from the network first. The running
  game stores its files, then the page, then deletes older ones (`keep()`), so the store always holds one complete version.
- **Security policy.** `tools/build/plugins.ts` hashes what is written into the pages. Style and event attributes are blocked: set styles through `element.style` or classes.
- **Dialogs** have `role="dialog"` and `aria-modal="true"`: `ui/modal.ts` finds the open one and keeps Tab inside. The look that settings change for every screen is on the root element (`App.applyLook()`): `--np-ui`
  (text size), `np-contrast`, `np-reduced`, `np-full`.
- **"Go to"** asks `ExploreController.places()`: `game/reach.ts` floods the floor with the player's own collision (shut doors are walls), then looks for a spot from which the crosshair would pick the thing.
- **Codex data is pure** (`app/codex-data.ts`, `game/codex.ts`, `content/hideout/lore.ts`): command
  uses (successful lines only, counted in `GameSession.run`), things read (`onRead`), and the
  missions give everything it shows; it is saved in the save's optional `codex` part.
- **Achievements** are questions about a `GameSession` (`content/achievements.ts`), asked by `collect()` after each command, before each save and when something is looked at. What is earned goes into the save's list and stays.
  What no save shows (a pipeline of three, a look at a cake) is a *feat*, noted under the achievement's id.
- **Transitions** (`ui/transition.ts`) run the swap while the screen is fully covered, so no cut is
  seen; 480 ms of animation (300 ms with reduced motion), plus any loading done in the swap.
- **Flashlight:** a SpotLight on the camera, added at load and kept at intensity 0 when off: adding
  or removing a light would change every lit material's shader and stall the frame.

## Two locations

```
 way_out / dc_exit (E) ─► App.travel(to) ─► autosave ─► wipe ─► old ExploreController.dispose()
                                                               releaseSurfaceTextures()
                                                               loadLocation(to): LOCATIONS[to] ─► new ExploreController
                                                          wipe ─► autosave
```

- **One location in memory.** The old world's geometry, lightmaps, surface textures and sound are
  released before the new one loads (checked in the smoke test: nothing is left on the graphics card).
- **A `LocationKit`** (`app/locations.ts`) gives `ExploreController` the world class, the soundscape,
  texts, room names and runtime parts. Walking, doors, HUD, title view and benchmark are shared; the
  world reactions are each location's own (`react(flag, animate)`), and a flag the location doesn't know does nothing.
- **Shared pieces** taken out of the Hideout: `kit/baked-location.ts` (loading a bake),
  `kit/soundscape-base.ts` (room tone, steps, doors, music player), `locations/meta.ts` (metadata).
- **Machines:** `GameSession.stations` holds every machine outside the Hideout (`content/stations.ts`), built the first time a
  terminal is used and saved from then on. Their file ages count from the start of the story and
  their clocks agree with `null-ops`. `MissionFlow` keeps one terminal and ECHO panel for each.
- **Saves** gained an optional `location`; older saves load in the Hideout. The list of open doors
  covers all locations (ids never clash).
- **Two ways in**: `arrivalFrom` in a `LocationKit` says where the player stands when coming by another door than the usual one.
- **Rooms drawn** (`datacenter/visibility.ts` and `security/visibility.ts`, pure): what is behind a shut solid door is not drawn.
  The rules come from the floor plan by hand: a new door or window means a new rule there.
- **A visit** (`?scene=datacenter`, `?scene=security`) borrows a fresh game with the earlier acts done; nothing is ever saved.
- **The alarm** (`security/lights.ts`, pure): one swell drives the lamps, their halos, the breathing of the red rooms' lightmaps and the
  sound. Glowing parts are merged per kind and room, so a pulsing kind is one material.

## Acts, and missions on any machine

- **`content/acts.ts`** lists the acts: missions in order, names, and what the ending says. `ALL_MISSIONS` is their
  sequence; the operations board, the codex and the act-complete screen read the act from there. An act ends with the debrief of its
  last mission.
- **`MissionDef.machine`** is where a mission runs. `GameSession.check()` evaluates it on that machine only, after a
  command there or a world action.
- **`files`** are installed when the mission starts and **`repair`** runs after every command: both use `ensureFiles()`
  (`game/missions/files.ts`), which creates only what is missing and never overwrites the player's work. Saves therefore need
  nothing new, and an older save gets Act 2's files the moment it needs them.
- **`Objective.sets`** raises a world flag when an objective completes in the middle of a mission (the tape is ready, the valve
  unlocks). World flags are the only thing the 3D world learns from missions.
- **Security Facility reactions** (`security/reactions.ts`, pure and unit-tested): the six seconds in which the ring goes dark and the building
  comes back without its alarm. `SecurityFacility.react()` keeps the flags; every glowing colour is a function of the ring's state, the alarm's swell and
  the flags, evaluated each frame. All six rooms have a `calm` bake, swapped in at the darkest moment.
- **Permissions in missions:** checks read owner, group and mode from the machine (`security/missions/story-files.ts`); `keepText` puts back a file's words
  but never its mode, because the modes are the player's work. The sudo rules are part of the machine's image, so an old save gets them too.
- **Data Center reactions** (`datacenter/reactions.ts`, pure and unit-tested): which racks wake in which order, and the relay's
  six-second timeline (light level, which bake, strips, colours). `datacenter.ts` draws it, `soundscape.ts` plays its
  events. The brighter bake is swapped in while the light is at its lowest, so no jump is seen. The debrief waits for the
  timeline to finish, however slow the computer.
- **Halos in one draw call** (`kit/halo-batch.ts`): the ceiling strips' halos of a room are one mesh whose corners are placed
  in the shader. Same picture (compared pixel by pixel), about ten draw calls fewer.

## Audio

```
                 ┌ music bus ──────┐
 sources ─► bus ─┼ ambience bus ───┼─► master ─► limiter ─► speakers
 (panned)        ├ sfx bus ────────┤      ▲
                 └ ui bus ─────────┘      │
          └─ reverb sends ─► convolver ───┘   (generated concrete-room impulse)
```

- **Everything is synthesized** (oscillators, filtered noise, a generated impulse response):
  no audio files, nothing to license, nothing to download.
- `engine/audio.ts` owns the context, buses, reverb, panners, noise buffers and one-shot helpers;
  `engine/audio-logic.ts` holds the pure parts (voice limit, slider → gain curve, the music's
  chord walk), unit-tested. `engine/ui-sound.ts` is the interface-sound layer on the `ui` bus.
- `world/locations/hideout/soundscape.ts` is the Hideout's sound design; its data (room tones,
  floor surfaces, drip points) is in `content/hideout/soundscape.ts`. Sounds tied to visuals
  (the flickering bulb, the red beacons, ECHO's breathing core) use the same timing functions
  as the lights, so they stay in sync.
- **Footsteps come from the controller** (`PlayerController.steps`), which counts one step per
  head-bob dip, so feet and camera always agree.
- **Presets** change only the voice limit (16 / 24 / 32 one-shots at once); low-priority sounds
  (drips, bubbles) give way first. Panning is equal-power, not HRTF, on every preset.
- Audio starts only after a click or key press (browser rule), is suspended when the tab is
  hidden, and ducks (ambience and music lower) while paused or in the terminal.

## Test hooks

`window.__NEON__` exposes read-only status (`ready`, `state`, `frames`, `preset`, `gpu`, `errors`,
`frame` once a scene is loaded, `terminalOpen`, `paused`, and `explore`: room, position, facing,
target, door states, look mode, and `audio`: started, room, footsteps, chords, bus gains, sounds
played/skipped) for the smoke test. With `?debug`, `window.__NEON_DEBUG__`
exposes the scene and camera, and in first person `teleport()` and `setDoors()` for review
scripts. Nothing in the game reads them.
