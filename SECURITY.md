# Security and safety

NEON PROTOCOL teaches Linux through a terminal. This page explains why that terminal is safe, what
the game does and doesn't do with your computer, and how each promise is enforced.

## The terminal is simulated

The terminal runs **NeonOS** (`src/sim/`), a Linux-like system written in TypeScript that exists
only inside the game page. Its filesystem, users and permissions are data in memory; its commands
are functions that read and change that data.

- **It cannot run anything on your computer.** No command reaches a real shell or a real program.
- **It cannot read or change your files.** The "files" are the game's own data.
- **It cannot reach the network.** `ping`, `ssh` and `scp` work between machines that exist only inside the game; an address typed there is looked up in
  the game's own data and goes nowhere. NeonOS's ssh keys are made-up play keys.

**How this is enforced on every build:**

| Check | Where |
| --- | --- |
| ESLint forbids browser globals (`window`, `document`, `fetch`, `localStorage`, `XMLHttpRequest`, `WebSocket`, `navigator`) and imports from outside NeonOS in `src/sim/` | `eslint.config.js` |
| A unit test scans every NeonOS file for anything that could reach the real system (network, storage, `eval`, `new Function`, Node or OS modules) | `tests/unit/sim-isolation.test.ts` |
| Both checks were shown to fail on a deliberately planted violation | `docs/ARCHITECTURE.md` |

## What the game does with your computer

- **Network:** it loads its own files from the folder it is served from, and nothing else. No
  analytics, tracking, accounts, ads or remote fonts. The browser smoke test fails if any request
  leaves the game's folder.
- **A Content Security Policy** in the page tells the browser to refuse everything else: scripts and styles that aren't in the build, connections to other websites, forms. The build makes it (`tools/build/plugins.ts`), with hashes instead of exceptions.
- **Offline play:** a service worker (`tools/build/service-worker.js`) keeps the game's own files in the browser's store for this site, and serves nothing else.
- **Storage:** saves (three slots), settings and "intro seen" are kept in the browser's local
  storage for the game's address. Nothing is uploaded. Export and import are files you choose.
- **Mouse capture:** only after you click the view; **Esc** always releases it.
- **Sound:** only after a click or key press (the browser's rule).
- **Clipboard:** written only when you press **Copy report** (System check, benchmark).

## Untrusted data

- **Save files are validated before anything is replaced.** Size limit, version, every list and
  number, the filesystem snapshot and mission progress are checked; a damaged or hand-edited save is
  refused with a reason and nothing half-loads (`src/game/save.ts`, `vfs.restore`).
- **Text never becomes markup.** The UI helper sets text with `textContent`, never `innerHTML`, so
  nothing from a save, a command's output or a file name can inject HTML (`src/ui/dom.ts`).
- **Baked scene data is validated** before use: `hideout-meta.json` is parsed into typed data with
  safe file names only (`src/world/locations/hideout/meta.ts`).

## Known gaps

- **Other sites can show the game in a frame.** Forbidding that takes a header, which the host (GitHub Pages) can't send.
- The game has not had an external security review.

## Reporting a problem

Open an issue at https://github.com/ruhrabin/neon-protocol/issues if something looks like a way for the game to reach your real files, run
programs or contact the network. Include the version (shown on the title screen and in System check) and the steps to reproduce it.
