# Troubleshooting

Find the symptom, try the fixes in order. If nothing helps, open the title screen's
**System check**, press **Copy report** and open an issue at
https://github.com/ruhrabin/neon-protocol/issues with the report and what you saw.

## The page shows "NO LINK TO GAME FILES" or stays black

- **On the website:** reload the page. If that doesn't help, clear the site's cached files and try again.
- **You opened `index.html` directly** (the address starts with `file://`). Browsers block game
  modules loaded from disk. Serve the folder instead:
  ```bash
  cd dist                 # the finished build
  python3 -m http.server 8080
  ```
  then open `http://localhost:8080`.
- **The folder is incomplete.** The `assets/` and `models/` folders must
  sit next to `index.html`.
- **Another program already uses port 8080.** Pick another number: `python3 -m http.server 8090`,
  then open `http://localhost:8090`.

## "NO GRAPHICS LINK" (WebGL unavailable)

The browser couldn't start WebGL.

1. Update the browser.
2. Turn on hardware acceleration (Chrome: Settings → System → "Use graphics acceleration when
   available"), then restart the browser.
3. Check `chrome://gpu` (Chrome) or `about:support` (Firefox) for what is blocked.
4. On Linux, update the Mesa graphics drivers.

The terminal doesn't need 3D: the error screen offers **Open the terminal anyway**, and
`?scene=terminal` opens it directly, so you can still practise Linux.

## The game is slow or stutters

- **The boot log or System check says SOFTWARE.** The browser is drawing without your graphics
  chip. Apply the WebGL fixes above; software rendering is many times slower.
- **Use the Low preset** (Esc → Settings → Quality → Low → Apply). It renders at 75 % resolution
  with half-size textures and fewer effects; the baked lighting looks the same.
- **Turn the flashlight off (F)** in lit rooms: it's the one real-time light.
- **Close other heavy tabs and programs.** On a 4 GB machine, memory matters.
- **Measure it:** Esc → **Run benchmark** flies a fixed route and gives a report to copy. **F3**
  shows live numbers.

## The mouse doesn't turn the view

- **Click the view first.** The browser only lets a page capture the mouse after a click.
- **Esc releases the mouse** (and pauses). Click again to capture it.
- **Some embedded views block mouse capture**. The game
  switches to **drag-to-look**: hold the left button and drag. The page on its own doesn't have this
  limit. System check → **Test mouse capture** tells you which applies.

## No sound

- **Click or press a key once.** Browsers keep sound off until the page gets a click or key press.
- **M** toggles mute; the System check shows **Sound: on/off**.
- Check the volumes (Esc → Settings → Audio) and that the browser tab isn't muted.

## My save is gone, or "could not be loaded"

- **Saves live in this browser** (its site storage for this address). A different browser, a
  different port (`:8080` vs `:8090`), clearing site data, or a private window all start with no
  saves. Export saves you want to keep (Esc → Save & load → Export) and import them where needed.
- **"Save storage blocked"** in the boot log: the browser refuses storage here (some private
  windows and embedded views). Progress lasts until the page closes.
- **"Save slot N could not be loaded"**: the save is damaged. The game keeps it untouched and starts
  a new game in another slot. If you exported it earlier, import that copy.
- **Importing a file is refused**: the file isn't a NEON PROTOCOL save, was changed by hand, or is
  from a newer version. Nothing is replaced when an import is refused.

## A mission seems stuck

- **Read the objective again** (top of ECHO's panel, and the corner of the screen when walking).
  Some objectives happen in the world, not the terminal: leave with **Esc** and go there.
- **In the Data Center, check you're at the right machine.** ECHO's panel names it: the storage server in the hall, or
  the workstation in the operations room.
- **Deleted something you needed?** ECHO puts it back after the command, and says so.
- **Use a hint.** The third hint gives the exact command.
- **Checks look at the machine's state.** If something exists with the wrong type (a *folder*
  called `manifest` instead of a file), fix the state: `rmdir` removes an empty folder.
- The [Walkthrough](WALKTHROUGH.md) solves every operation.

## The text is too small or too large

Esc → Settings → **Text size** for the menus and notes, **Terminal text size** (12–28 px), or **A−/A+** in the terminal's top bar. Browser
zoom (Ctrl + / Ctrl −) scales menus too.

## Motion makes me uncomfortable

Esc → Settings → **Motion effects → Reduced**, and switch **Head-bob** off. A wider **Field of
view** (up to 95°) helps some players.

## "The picture is gone"

The system has taken the graphics card away from the browser for a moment, mostly because memory ran low or a driver restarted. Wait a few seconds: the picture usually comes back. If not, press **Reload the game**; your progress is saved. If it happens
again, close other tabs and programs and choose **Low** in the settings.
