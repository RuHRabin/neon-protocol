# Developer guide

How to work on NEON PROTOCOL: setup, how the code is organised, the rules every change follows,
how to add content, how it is tested, and how a version is released. For the deeper picture of
each system, see [ARCHITECTURE.md](ARCHITECTURE.md).

## Contents

1. [Setup](#1-setup)
2. [Scripts](#2-scripts)
3. [How the code is organised](#3-how-the-code-is-organised)
4. [Rules every change follows](#4-rules-every-change-follows)
5. [Add a mission](#5-add-a-mission)
6. [Add a command to NeonOS](#6-add-a-command-to-neonos)
7. [Add something to look at or use](#7-add-something-to-look-at-or-use)
8. [Add a world reaction](#8-add-a-world-reaction)
9. [Change the Hideout's geometry or lighting](#9-change-the-hideouts-geometry-or-lighting)
10. [Sound](#10-sound)
11. [Testing](#11-testing)
12. [Releasing a version](#12-releasing-a-version)

---

## 1. Setup

- **Node.js 20.19 or newer** and npm. `npm ci` installs the exact versions from `package-lock.json`.
- **Chrome or Chromium** for the browser smoke test (`CHROME_PATH` if it isn't at
  `/usr/bin/google-chrome`).
- Optional: **Python 3 + `bpy`** (Blender as a Python module, `pip install bpy`) to rebake the
  Hideout; **Linux with bash and GNU coreutils** to re-record the NeonOS reference fixtures.

```bash
npm ci
npm run dev        # http://localhost:5173, reloads on save
```

Useful while developing: `?scene=hideout&debug` (straight into play, with
`window.__NEON_DEBUG__.teleport(x, z, yaw, pitch)`, `.setDoors(open)` and `.react(flag)` in the
console), `?scene=title`, `?scene=terminal`, `?quality=low`, **F3** for live numbers.
`window.__NEON__` holds read-only state for tests (app state, screen, missions, saves, audio).

## 2. Scripts

| Script | |
| --- | --- |
| `npm run typecheck` | `tsc --noEmit` for the app and for the tests (strict) |
| `npm run lint` | ESLint, including the NeonOS isolation rules |
| `npm test` | Vitest unit tests (`tests/unit/`) |
| `npm run build` | type check, then the production build into `dist/` |
| `npm run smoke` | serves `dist/` and drives it in Chrome: checks and screenshots (`tests/smoke/output/`) |
| `npm run check` | all of the above, in that order: run it before every release |
| `npm run bake:hideout` | rebuild and rebake the Hideout (about 38 min on 2 CPU cores) |
| `npm run bake:datacenter` | rebuild and rebake the Data Center (384 samples; about 29 min on 2 CPU cores) |
| `npm run bake:network` | rebuild and rebake the Network District (384 samples, with its second light; about 33 min on 2 CPU cores) |
| `npm run bake:mainframe` | rebuild and rebake the Mainframe (384 samples; about 140 min on 2 CPU cores shared with other work) |
| `npm run bake:security` | rebuild and rebake the Security Facility (384 samples; about 40 min on 2 CPU cores) |
| `npm run audio:review` | render every sound offline to WAV and measure it (`tests/audio-output/`) |
| `npm run review:reactions` | before/after screenshots of the world reactions (`tests/review-output/`) |
| `npm run fixtures` | re-record real bash/coreutils output for the NeonOS comparison tests |
| `npm run fixtures:permissions` | the same for permissions and sudo (Linux, needs root: builds a private root, see COMMANDS) |
| `npm run fixtures:network` | the same for `ip ping ssh scp` (Linux, needs root, iproute2, iputils-ping, openssh-client, openssh-server, hostname: builds a private network) |
| `npm run fixtures:scripts` | the same for bash's language |
| `npm run fixtures:processes` | the same for `ps top kill` (Linux, needs root, procps: runs in a private process namespace) |
| `npm run fixtures:services` | the same for `systemctl journalctl` (Linux, needs root and systemd: starts a private one) |
| `npm run fixtures:nano` | the same for nano, key by key (Python 3, `pip install pyte`, nano 7) |

## 3. How the code is organised

```
src/
  app/      the App: state machine, screens, saving, the mission flow, the first-person controller
  engine/   renderer, quality presets, GPU detection, input, settings, storage, audio engine, benchmark
  world/    three.js: materials, screens, holograms, the boot corridor, the Hideout and its reactions, the Data Center, the Security Facility
  ui/       DOM only: boot, title, intro, HUD, menus, terminal, briefing, debrief, codex, styles
  game/     pure logic: movement, collision, doors, picking, the mission engine, checks, saves, codex
  content/  data: every machine's files, missions, lore, texts, sound data
  sim/      NeonOS: filesystem, users, shell, commands. Depends on nothing.
tools/      Blender bake, audio review, screenshot and review scripts, fixture recorder
tests/      unit tests (Vitest), the browser smoke test, recorded fixtures
public/     baked models and lightmaps, licences, icons (copied into every build)
docs/       everything written about the project
```

Dependencies go one way: **app → engine / world / ui / game / content → sim**. `sim` imports
nothing from the game, the browser or the operating system. `game` and `content` are pure (no DOM,
no three.js), which is what makes most of the game unit-testable. Details and the exact allowances:
[ARCHITECTURE.md](ARCHITECTURE.md).

## 4. Rules every change follows

1. **NeonOS never touches the real system.** No browser APIs, network, `eval`/`new Function`,
   Node or OS modules in `src/sim/`. ESLint and `tests/unit/sim-isolation.test.ts` enforce it.
2. **Missions check state, never input.** An objective's `check` looks at the simulated machine
   (files, folders, where the operator stands, what was read since the mission started) or at a
   world flag. It never inspects the command line typed.
3. **Text goes in with `textContent`.** The `h()` helper never uses `innerHTML`; nothing from a
   save, a command's output or the player can become markup.
4. **Assets: CC0, CC-BY, OFL, MIT-style only.** No paid, subscription, NonCommercial,
   NoDerivatives or unclear licences. Every external file is logged in `assets-src/manifest.json`
   and [CREDITS.md](CREDITS.md).
5. **Low quality never loses gameplay, story or UI.** Presets change resolution and effects only.
6. **Never replace working code silently.** Every changed file is named, with its reason, in
   [CHANGELOG.md](CHANGELOG.md).
7. **Be exact about what was verified.** Automated tests, screenshots in software rendering and tests on a real computer are three
   different things. No claim about speed without a benchmark from real hardware.
8. **Placeholders are documented.** Anything interim or unfinished goes in
   [KNOWN_ISSUES.md](KNOWN_ISSUES.md).

## 5. Add a mission

A mission is data: one `MissionDef` in `src/content/<act>/missions/` (see `signal.ts` for a
compact example, `two-copies.ts` for one with its own files, repairs and a step in the world).

1. **Write the files it needs** as `ImageEntry` items in the same module (path, type, content,
   owner, mode, `ageMinutes` before the story's start time) and add them to the `entries` of
   `src/content/hideout/null-ops.ts`. From Act 2 on, list them in the mission's own `files` instead: they are put on its
   `machine` when it starts, only where missing.
   If the player has `rm` or `mv` there, add **`repair`**: put back what the current objective still needs (`ensureFiles`) and return
   ECHO's line about it, or null. Test `rm -r` on everything the mission touches.
2. **Write the `MissionDef`:**
   - `briefing` (from, lines, `live` once the crew can talk live), `objectives`, `xp`, `learned`,
     `debrief`, `teach` (one card per objective id);
   - each objective: `text` (in the fiction), `check`, and exactly three `hints` (a nudge, the idea,
     `Type:  <the exact command>`);
   - optional `applyOnComplete(machine)` (files that appear when it's done) and `worldReaction`.
3. **Build checks from `src/game/missions/checks.ts`:** `wasReadSinceStart`, `standsIn`,
   `fileExists`, `dirExists`, `fileContains`, `hasMode`, `worldFlag`, combined with `all(...)`.
4. **Register it** in `missions/index.ts` (order = play order). A new act also goes in `src/content/acts.ts`.
   An objective that changes the world before the mission ends uses `sets: 'flag-name'`.
5. **Test it** like `tests/unit/m5.test.ts`: the intended path, following only the level-3 hints,
   alternative correct methods, and wrong attempts that must not count.
6. **Document it** in [MISSIONS.md](MISSIONS.md) and [WALKTHROUGH.md](WALKTHROUGH.md).

An objective done **in the world** (a breaker, a hatch) checks `worldFlag('…')`. Add the
interactable (section 7) with kind `action` only while that objective is current, and map its id
to the flag in `WORLD_ACTIONS` (`src/app/mission-flow.ts`).

## 6. Add a command to NeonOS

1. **Implement a `CommandSpec`** in `src/sim/commands/` (`name`, `builtin`, `summary`, `usage`,
   `act`, `run(ctx)` returning the exit status). One that has to wait is a generator (`*run(ctx): Run`): `yield* ctx.input.line()` reads a line, `yield { kind: 'sleep', until }` waits;
   `sleep` in `processes.ts` and `nano` in `screens.ts` are short examples. Parse options with `getopt`, report errors with the
   exact GNU wording (`STRERROR`, curly quotes as coreutils prints them in `C.UTF-8`), print with
   `ctx.out` / `ctx.err`.
2. **Write its man page** in `src/sim/commands/manpages.ts`: only the options NeonOS supports; the
   codex shows its description and examples.
3. **Register it** in `ALL` (`src/sim/commands/index.ts`). **Install it** on the machines that
   should have it: a program (not a builtin) runs only on machines whose image lists it in
   `commands`, and gets a `/usr/bin` entry there so `ls /usr/bin` stays honest. The Hideout's
   ops terminal lists `BINARIES` in `null-ops.ts`; don't add later acts' commands there (that is
   what keeps `rm` away from Hideout mission files).
4. **Compare with the real tool:** add cases to the fixture generator (`tools/fixtures/`), run
   `npm run fixtures` on Linux, and make `tests/unit/neonos-fixtures.test.ts` pass. Anything that
   deliberately differs goes in [COMMANDS.md](COMMANDS.md) with the reason.
   - Anything about owners, other users or sudo goes in `perms-cases.json` instead (`as`: which user types it; the files, users
     and rules are in `perms-tree.json`) and is recorded with `npm run fixtures:permissions`. Absolute paths are fine there.
   - Anything about several machines goes in `net-cases.json` (`as`: the user; `pty`: in a real terminal; `input`: what is typed) and is recorded with
     `npm run fixtures:network`; the machines are in `net-tree.json`.
   - Anything about the shell's language goes in `gen-scripts.mjs`; processes, services and nano have generators of their own.
   - Cases run real commands in a temporary folder: **only relative paths** (the generator refuses
     `/…` and `../../..`).
   - Mark a case `unordered: true` when real output follows disk order (`find`, `grep -r`, `rm -rv`
     of a folder with several entries): its lines are compared as a set.
   - The generator needs the real GNU tools on `PATH` for `bash --norc` (Ubuntu's `findutils` and
     `grep` packages); an interactive shell may wrap `find`/`grep` in functions, which a clean
     `bash -c` doesn't see.
   - Recordings carry the time they were made: re-recording changes the dates in `ls -l` cases, and
     nothing else should change. Check the diff.

## 7. Add something to look at or use

- **Part of the baked scene:** add it in `tools/blender/hideout.py` with `interact(id, kind, pos,
  radius)` and rebake (section 9). Kinds: `terminal`, `door`, `locked`, `info`, `read`.
- **Built at runtime** (no rebake): add it to `EXTRA_INTERACTABLES` in
  `src/content/hideout/interaction-states.ts`; its position goes in
  `src/world/locations/hideout/layout.ts`.
- **Its words:** label, verb and text in `src/content/hideout/interactables.ts`. If they change as
  the act goes on, add a case to `describeInteractable()` (return `null` to hide it).
- **Read items** unlock a codex entry when listed in `src/content/hideout/lore.ts`.
- **An achievement** is one entry in `src/content/achievements.ts`: a title, a text, and how far the player is. Never change an id: saves have them.

## 8. Add a world reaction

1. The mission's `worldReaction` names a flag (for example `'relay-online'`).
2. `ExploreController.react(flag, animate)` (`src/app/explore.ts`) shows it: animated when it
   happens, instant when a save loads.
3. Draw it in `src/world/locations/hideout/hideout.ts` (a `setX(animate)` method and its update).
   Long reactions get a **pure timeline** in `reactions.ts`: the renderer reads its levels and the
   controller turns its named events into sounds and doors, so light and sound can't drift apart.
   `e = Infinity` must equal the loaded state (unit-tested).
4. Sounds in `soundscape.ts`; check them with `npm run audio:review` (section 10).
5. Add the reaction to `tools/review/reactions.mjs` and look at before/after screenshots.

## 9. Change the Hideout's geometry or lighting

The whole Hideout is built by script: `tools/blender/hideout.py` (helpers in `bake_lib.py`).

```bash
python3 tools/blender/hideout.py --scale 0.25 --samples 8 --out /tmp/quick   # quick test bake (minutes)
npm run bake:hideout                                                          # full bake into public/models/hideout (about 38 min)
```

- Coordinates in the script are Blender's (x, y, z up); the game's are three.js (x, z = −y, y up).
- `--only <zone|door|zone-variant>` bakes single objects for testing (the full output comes from a
  full run). Lighting variants (`VARIANTS`, `DOOR_VARIANTS`) bake the same geometry under
  different lights; the game swaps them.
- After a bake, check the numbers in `hideout-report.json`, look at screenshots on Low and High, and
  record the run in `tools/blender/README.md`.

### The Data Center, and new locations

`tools/blender/datacenter.py` builds the Data Center on `location_lib.py`, which holds what every
location needs (zones, colliders, printed panels, doors, bake, export). Use it for new locations.

- `--export-only` rewrites the glTF and gameplay data and keeps the lightmaps: only for parts that
  aren't baked (screens, signs, markers, interactables). If anything in a baked layer changed, bake.
- A zone can have extra baked **layers** (`loc.layer('racks', 1024)`): the hall's shell and racks have
  a lightmap each.
- Glowing things light the room in the bake. A printed sign must be `loc.glass(...)` (left out of the
  bake) or it lights the wall behind it.

To add a location to the game:

1. A world class with the `LocationWorld` interface (`src/world/locations/location.ts`); load the bake
   with `loadBakedLocation()`. A soundscape that extends `LocationSoundscape`.
2. Its texts, machines and sound data in `src/content/<location>/`.
3. An entry in `LOCATIONS` and the doors that lead there in `PASSAGES` (`src/app/locations.ts`).
4. Its id in `LocationId` and `LOCATION_IDS`, its machines in `src/content/stations.ts`, and its id in the save's `location` check (`src/game/save.ts`).
5. Copy the metadata tests in `tests/unit/m6b.test.ts` or `m7b.test.ts`: every room reachable, every item usable,
   nothing leaking outside, both arrivals on free floor.

## 10. Sound

All sound is synthesized: `src/engine/audio.ts` (mixer, buses, limiter, reverb, voice limit),
`src/engine/ui-sound.ts` (interface and intro), `src/world/locations/hideout/soundscape.ts` (rooms,
world, music). There are no audio files.

Every new or changed sound gets a render in `tools/audio/render.mts`. Run `npm run audio:review`
and check the numbers: no clipping, max step under 0.05, highs under
10 %. Rooms should stay within a few dB of each other. Measured is not the same as listened to:
say which one was done.

## 11. Testing

| Layer | Where | What it covers |
| --- | --- | --- |
| Unit | `tests/unit/*.test.ts` | NeonOS (including 1,809 command lines recorded from the real tools), isolation, every mission (correct, alternative and wrong solutions), engine, saves, codex, collision, movement, doors, reactions, interactable states, audio logic |
| Browser smoke | `tests/smoke/smoke.mjs` | the production build in Chrome: boot, title, intro, every preset, reduced motion, blocked storage, the first-person walk-through, the whole act played through the UI, saves and reloads, no console errors, no outside requests |
| Review tools | `tools/review/`, `tools/screenshot.mjs`, `tools/audio/` | screenshots and recordings for a person to judge |
| Real hardware | pause menu → Run benchmark | the only source of real frame rates |

Without a graphics card (on most build servers) Chrome renders WebGL in software: screenshots made there show how things look,
and frame rates measured there mean nothing for real hardware.

### itch.io

`npm run build:itch` makes `dist-itch/`. Zip what is in it (`cd dist-itch && zip -r ../neon-protocol-itch.zip .`): `index.html` has to be at the top of the archive. It leaves out the pages for search engines and offline play, and checks itch.io's
limits (1,000 files, 500 MB, 200 MB for one file).

## 12. Releasing a version

1. `npm run check` passes (type check, lint, unit tests, build, browser test).
2. New or changed visuals are looked at in screenshots; new or changed sounds are measured.
3. [CHANGELOG.md](CHANGELOG.md), [KNOWN_ISSUES.md](KNOWN_ISSUES.md) and any guide the change touches are updated.
4. The version is raised in `package.json` and `src/app/version.ts`.
5. A push to `main` publishes the game ([DEPLOY.md](DEPLOY.md)).
