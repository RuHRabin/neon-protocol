# Known issues and limits

## Performance

- **There is no benchmark from a wide range of computers yet.** The Low preset is made for 4 GB of memory and integrated graphics. The busiest moment
  of any place takes at most 143 draw calls and about 34,900 triangles on Medium.
- **Low has no antialiasing** and renders at 75 %: thin edges shimmer a little.
- **Changing the quality reloads the place.** Your position and open doors are kept.
- **Walking to another place loads it again** (a few MB). Only one is kept in memory.

## Browser

- **Chrome and Chromium are tested in full,** WebKit (the engine of Safari) in its main parts. Firefox should work and is not tested.
- **Play in one tab.** Two tabs write to the same save slot, and the last one wins.
- **On itch.io there is no offline play,** and its saves are not those of the website: export and import them.
- **Phones and tablets are not supported:** the game needs a keyboard. A mouse is optional.
- **No sound before the first click or key press.** Browsers forbid it.
- **After walking to another place, the browser may want one click** before the mouse looks around again.
- **Offline play was tested in Chrome only.** The browser may throw the offline copy away when the disk is full, and does so when the site's data is cleared.
- **Saves live in this browser.** Clearing site data deletes them; export a copy from the pause menu.
- **Embedded in another page's sandboxed frame,** the game needs the header `Access-Control-Allow-Origin: *`, and looks around by dragging.

## Accessibility

- **Nobody has tried it with a real screen reader yet.** Names, roles and announcements were checked with tools. Reports are very welcome.
- **The 3D world itself is not described.** The list on the map (G) names the things in a room; what the room looks like is not told.
- **Sounds have no captions.** No operation depends on hearing something.
- **Signs and screens in the 3D world don't grow** with the text size.

## The world

- **All light is baked.** Lamps that flicker or swell don't cast moving shadows; big changes of light are second bakes that are swapped in.
- **Surface textures are drawn in code,** not photographed.
- **Parts built while the game runs are unlit:** shutters, the relay mast, camera heads.
- **After the third act the doors keep a slight red tint.**
- **Characters appear as emblems and text.** There is no voice acting.
- **No jumping.** Collision is a floor plan.

- **Reflections are drawn, not computed:** streaks under signs and lamps on the wet road; lamps, walls and cabinets in the Mainframe's floor. You have no reflection.
- **Nobody is there in person.** Characters speak as text, also at the end.

## The terminal

- **Not every option exists.** What does is checked against bash 5.2, coreutils 9.4, findutils 4.9, grep 3.11, sudo 1.9,
  iproute2 6.1, OpenSSH 9.6, procps 4.0, systemd 255 and nano 7.2; the differences are in
  [COMMANDS](COMMANDS.md).
- **`rm` doesn't ask about write-protected files by itself,** only with `-i`.
- **No aliases, arrays, `!!`, `trap` or `printf`,** and no `sed`, `awk`, `head`, `tail`, `wc`, `sort` or `date` yet.
- **Processes and services are simulated.** They are on the Mainframe's machines and in the codex sandbox. Memory and load are plausible numbers.
- **The browser keeps Ctrl+W, Ctrl+T and Ctrl+N** for itself: in `nano`, search is F6.
- **Leaving a terminal ends what runs in it.** Background jobs go on until the page is closed, and are not saved.
- **At the end of the game you may do everything on one machine, and break it.** What the operation needs comes back, the rest doesn't.
- **Messages to everybody** (as from `wall`) go to the terminals on that machine, not to `ssh HOST COMMAND`.
- **sudo never asks for a password and gives no root shell.** Setuid is shown but has no effect.
- **Sorting puts capitals first** (`C.UTF-8`), as on servers.

- **The network is simulated:** `ping` shows its answers at once, `ssh` trusts new machines without asking and says
  so, and `ssh-keygen` makes no keys yet.

## Missions

- **An open `ssh` is not kept in a save.** What was done on the other machines is.
- **A finished operation can't be replayed on its own.** Start a new game in another slot.
- **ECHO only puts back what the current operation needs,** your logins included. Other files you delete stay deleted.
