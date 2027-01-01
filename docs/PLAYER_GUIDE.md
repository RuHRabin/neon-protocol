# Player guide

Everything you need to play NEON PROTOCOL, with no spoilers. You don't need to know anything
about Linux: the game teaches it. (Stuck on one step? The [Walkthrough](WALKTHROUGH.md) solves
every operation.)

## Contents

1. [Starting the game](#1-starting-the-game)
2. [The title screen](#2-the-title-screen)
3. [Walking around](#3-walking-around)
4. [Operations: how a mission works](#4-operations-how-a-mission-works)
5. [The terminal, for complete beginners](#5-the-terminal-for-complete-beginners)
6. [ECHO's panel, hints and XP](#6-echos-panel-hints-and-xp)
7. [The codex](#7-the-codex)
8. [Saving](#8-saving)
9. [Settings and comfort](#9-settings-and-comfort)
10. [Nothing here can harm your computer](#10-nothing-here-can-harm-your-computer)

---

## 1. Starting the game

Unzip the build, open a terminal in that folder and start a small web server:

```bash
python3 -m http.server 8080
```

Open **http://localhost:8080** in Chrome. (Opening `index.html` directly doesn't work: browsers
block games loaded from disk. The page tells you so if you try.)

The boot log runs; **press any key** to connect. The game world loads behind the boot screen,
then the title screen appears.

## 2. The title screen

The menu sits over a live view of the place your last save is in: the Hideout, the Data Center, the Security Facility, the Network District or the Mainframe.

| Item | |
| --- | --- |
| **Continue** | carry on from your last save, standing where you were |
| **New game** | start over. Your saves are kept: the new game goes into a free slot (or the oldest one that isn't your last). It asks first if you have a save. |
| **Load game** | pick one of the three save slots, or import a save file |
| **Codex** | your commands, the story so far, your record, the sandbox terminal |
| **Settings** | graphics, controls, comfort, sound, terminal text size |
| **System check** | how your computer runs the game, with a report you can copy |
| **Credits** | who made what, and the licences |

Use **↑/↓** and **Enter**, or the mouse. **Esc** goes back.

A new game begins with a short intro. Press **Space** (or click) to speed it up; after you have
seen it once, **Esc** skips it.

## 3. Walking around

**Click the view** first: the mouse then turns your head. If your browser won't let the game
capture the mouse (some embedded views don't), hold the **left button and drag** instead.

| Key | |
| --- | --- |
| W A S D / arrows | move |
| Shift | sprint |
| C or Ctrl | crouch |
| E | use, read, open; **hold E** on a heavy door to force it |
| F | flashlight |
| Esc | pause menu; closes a note |

When you look at something you can use, a prompt appears under the crosshair (for example
**[E] Read · Crew board**). Things only respond in the room you're standing in.

Read everything. Notes, boards and walls tell the story, and each one you read is added to your
codex.

### The Data Center

Once the blast hatch is open, walk through it to the end of the service corridor and press **E** on
the steel door. It leads to the Abandoned Data Center. The door you arrive by leads back, any time;
the game saves on both sides, and everything stays as you left it.

Two machines there still answer: the **storage server** on the trolley where the aisles cross, and
the **workstation** in the operations room (through the door on the right as you enter the hall). Both
have commands the Hideout's terminal doesn't: `cp`, `mv`, `rm`, `find` and `grep`. The second act's **five operations** start
there: three at the storage server, two at the workstation. If you're at the wrong one, ECHO tells you where to go.

`rm` really removes files on those machines, and there is no bin. Look first (`ls` the same pattern), then remove. You still
can't get stuck: if an operation needs something you deleted, ECHO brings it back and tells you.

Want to look around without playing the first act? Add `?scene=datacenter` to the address. Nothing you
do on such a visit is saved.

### The Security Facility

When the second act is won, the guarded door on the server hall's east side opens: press **E** on it. The third act's **five
operations** run on two machines: two at the **gate terminal** on the checkpoint desk, three at the **watch terminal** in the room behind the
window. These machines care who you are: every file has an owner and a group, and you are only `temp`. Being told "Permission denied" there is
normal and harmless. The last operation ends in the key room, at the far end of the cell block (heavy door behind the desk: hold **E**).

The red lamps swell slowly. If that bothers you, turn on **reduced motion** in the settings: they then shine steadily. When the act is won they go out for good.
`?scene=security` is a visit that skips the first two acts and saves nothing.

### The Network District

The lift at the checkpoint works once you have finished Act 3. It takes you up to **Cable Street**, in the rain: a noodle stall, a city kiosk, a radio repair
shop (west), the telephone exchange (east) and, through the arch at the end, **Junction 8**. The fourth act's **five operations** start at the
kiosk; Kestrel, and in the end somebody else, tells you which machine is next. What is new here: there is more than one machine, with wires between them.

- `ping -c 1 radio` asks the radio shop's computer whether it is there.
- `ssh radio` takes you there without walking. The name after the `@` in the prompt is the machine you are on; `exit` brings you back.
- `scp FILE radio:` sends a file. Walk over and look: it is really there.
- You can walk to a machine or reach it through the wires. Operations don't mind which.
- An open `ssh` isn't kept in a save. What you did on the other machines is.

### The NEXUS Mainframe

When the street lamps are on, the shutter behind the barrier at Junction 8 is up: press **E** at the barrier. It leads up into **Tower 1**, where WARDEN runs: a lobby, the operations room, the staff kitchen,
a hall of machines and, behind glass, the core. There is one more room, and it isn't on the plan.

**Five operations** wait there. The first is at the front desk, and ECHO says where the next one is. Two things are done by hand: look for the objective on the left of the screen.
At the core you will be allowed to do everything, as **root**. Commands there do what they say, and nobody asks twice.

After the last one the game ends, and goes on: **Stay a while** leaves you in the tower. Everything you have unlocked stays open. To see the ending again, say hello to the core.

A `WELCOME.txt` (or `README`) on each of its four machines says what else to try.

- `ps aux` shows everything that runs; `top` the busiest first (**q** leaves).
- `systemctl status coffee` asks after one service; `systemctl --failed` shows what isn't well, and `journalctl -u NAME` why.
- `cat rounds.sh` shows a script, `./rounds.sh` runs it. `nano FILE` opens an editor: **Ctrl+O** and **Enter** saves, **Ctrl+X** leaves.

`?scene=mainframe` is a visit that skips the acts before it and saves nothing.

## 4. Operations: how a mission works

1. **Go to the terminal** and press **E**: in the first act ECHO's console on the ops floor (the desk with the
   cyan screen and the glowing core), in the second one of the Data Center's two machines.
2. **Kestrel briefs you.** Read it, then press **Enter** to accept (or **Esc** for "not yet").
3. **The terminal opens** with ECHO's panel beside it. The current objective is at the top of the
   panel and in the corner of the screen when you walk around.
4. **Do the objectives.** Most happen in the terminal; a few need your hands in the world (the
   objective tells you). You can leave the terminal with **Esc** and come back any time.
5. **The debrief** shows your XP, your rank and what you learned. Then the place reacts.

The **operations board** on the ops floor's west wall lists the whole act; press **E** on it to see
your record.

You can't fail an operation and there is no timer. Take as long as you like.

## 5. The terminal, for complete beginners

The terminal is a conversation with a computer. You type a **command**, press **Enter**, and the
computer answers with text. The line where you type starts with a **prompt** that tells you who
you are, which machine you're on and **where** you are:

```
operator@null-ops:~$
```

`~` means your **home folder**. When you move, the prompt changes.

### The first four commands

| Command | Means | Try |
| --- | --- | --- |
| `pwd` | **p**rint **w**orking **d**irectory: where am I? | `pwd` |
| `ls` | **l**i**s**t what's here | `ls` |
| `cd` | **c**hange **d**irectory: go somewhere | `cd notes` |
| `cat` | show what's in a file | `cat README.txt` |

Folders are called **directories**. They sit inside each other like boxes, and a **path** says how
to get to one: `notes/day-1.txt` means "inside `notes`, the file `day-1.txt`".

- A path starting with `/` is **absolute**: it starts from the very top of the machine and works
  from anywhere (`/opt/echo`).
- Any other path is **relative**: it starts from where you are (`notes`).
- `..` means "the folder above this one"; `cd ..` goes up one level. `cd` on its own goes home.

### Habits that help

- **Tab** finishes a name for you. Type `cat REA` and press Tab.
- **↑** brings back the previous command, so you can fix a typo instead of retyping.
- **Upper and lower case matter.** `README.txt` and `readme.txt` are different names, and `LS`
  isn't a command at all.
- **Read the error.** "No such file or directory" means the name or the place is wrong; "Is a
  directory" means you tried to `cat` a folder. ECHO explains common errors in plain words.
- **`man` and `help`.** `man ls` shows the manual for `ls` (every option, with examples). `help`
  lists every command on this machine.

### When there is no prompt

Then something is running, or asking you something. The bar at the top names the keys that count.

- **A question** (`Who is there?`): type the answer and press Enter. A command like `cat` without a file waits for your lines, too: **Ctrl+D** says "that was all".
- **Ctrl+C** stops whatever runs, and gives you the prompt back.
- **`> ` instead of the prompt** means that the command isn't complete yet: a quote is open, or an `if` waits for its `fi`. Go on typing, or press Ctrl+C. ECHO says so when it happens.
- **nano and top fill the whole terminal.** Ctrl+X leaves nano, `q` leaves top.

The [Commands](COMMANDS.md) page lists everything NeonOS supports.

## 6. ECHO's panel, hints and XP

ECHO's panel, beside the terminal, shows:

- the operation's **objectives**, ticked off as you go;
- a **teaching card** for the current objective: the idea in a few lines, and examples. **Click an
  example** to type it into the terminal (it doesn't run until you press Enter);
- a **tip** after a common mistake, in plain words;
- the **hint** button.

Each objective has **three hints**: a nudge, then the idea, then the exact command. Each hint costs
10 **bonus** XP. You always keep the operation's base XP, and nothing else is ever lost.

XP builds your **rank**: Recruit, Operator (150), Runner (500), Specialist (1200), Ghost (2500),
Pathfinder (4500), Architect (7000).

**Missions check what you did, not what you typed.** If an objective says "go to a folder", any
way of getting there counts. If you find another correct method, it works.

## 7. The codex

Open it from the title, the pause menu (**Esc → Codex**) or the operations board.

| Page | |
| --- | --- |
| **Commands** | every command you've met: what it does, examples from its manual, the operation that taught it, and your **mastery**: Novice after 1 successful use, Practised after 5, Mastered after 15. Only lines that ran without an error count. |
| **Lore** | the story so far: entries unlock as you finish operations and read things in the places you visit |
| **Record** | rank, XP, time played, the operations and your hints, commands and lore found |
| **Achievements** | twenty-five extras, and how far you are with each. Some are secret. Nothing in the story depends on them |
| **Sandbox** | a practice copy of the ops terminal. Try anything; nothing in it is saved or affects your game. It also has every later act's commands early (type `help`), a folder `practice` with scripts and ideas (`cat practice/README.txt`), and a small practice network for `ip`, `ping`, `ssh` and `scp`: `cat /etc/hosts` names its machines, `ssh board` is a good start, and `exit` brings you back. **Esc** returns to the codex. |

## 8. Saving

- The game **saves itself** when you start an operation, after each objective, after a hint, when
  an operation is complete, when you go from one place to another, when you leave one of its
  terminals, when you quit to the title and when you close the page.
- There are **three slots** (Esc → Save & load). You can save into another slot, load one, or
  **export** a slot as a file, and **import** it later or on another computer.
- Saves live **in this browser**. Clearing the site's data deletes them, so export a copy now and
  then. In some private windows the browser blocks storage: the boot log says so, and the game then
  only keeps your progress until the page closes.

## 9. Settings and comfort

**Esc → Settings** (or **Settings** on the title). Changes apply at once and are remembered.

| Setting | Range |
| --- | --- |
| Quality | Low, Medium, High (applying reloads; you keep your place) |
| Field of view | 60–95° (default 72°) |
| Mouse sensitivity | 0.2–3× · Invert mouse Y |
| Arrow keys | walk, or look around |
| Hold E for heavy doors | on, or off: one press is enough |
| Text size | 100, 115, 130 or 150 %, for everything but the terminal |
| High contrast | brighter text on solid panels (your system's setting counts too) |
| Head-bob while walking | on / off |
| Motion effects | follow the system setting / reduced / full |
| Volumes | master, music, ambience, effects |
| Terminal text size | 12–28 px (also **A−/A+** in the terminal) |

**Reduced motion** (or your system's "reduce motion" setting) turns the glitch wipes into short
fades and switches off the typing animations, head and camera sway, light flicker, the intro's
static and drifting dust, without removing anything from the game.

All dialogue is text, typed at your pace; there is no voice acting, and no operation depends on hearing something.

### Without a mouse

Everything works from the keyboard:

- **I J K L** look around (up, left, down, right). In the settings the arrow keys can do that as well.
- **G** opens the **map**. The list on it names what you can use in this room, its doors, and the rooms you can walk to. Choose with **↑/↓** and **Enter**: you stand in front of it, and **E** uses it. Rooms behind a shut door appear once you've opened it.
- **F2** in a terminal goes to ECHO's panel: **Tab** through its examples and the hint, **Enter** to use one, **F2** or **Esc** back to the prompt.

### With a screen reader

Menus, briefings, notes and the terminal's output have names and are read out, and the list on the **map** takes the place of finding the way. It was built by the rules and checked with tools, and has not been tried with a real screen reader yet.
If something doesn't work for you, please tell us.

### The map

**G** (or the pause menu) shows where you are in the game and in the building: on top the five acts, with a dot for each operation you've done, and what comes next; on the left the floor plan with you as an arrow, shut doors in amber and a
diamond where the next operation is; on the right the list. Rooms you've neither seen nor can walk to aren't on the plan.

### Playing without a connection

Places you've visited are kept in the browser and work offline by themselves. **Settings → Offline play → Save the whole game** gets all the others (18 MB on Low, 36 MB on Medium and High). When there is a new version, it comes at your next visit with a
connection; what changed has to be saved again. Saves are on your computer in any case.

## 10. Nothing here can harm your computer

The terminal is **simulated**. It runs inside the game page, on pretend machines
(`null-ops` in the Hideout; `s9-store-03` and `s9-noc-01` in the Data Center; `s9-gate-01` and `s9-watch-01` in the Security Facility; `s9-kiosk`, `s9-radio`, `s9-exchange` and the machines behind them in the Network District; `nx-front`, `nx-ops`, `nx-07` and `nx-core` in the Mainframe). Commands you type there can't touch your real files, run programs on your computer, or
go on the internet. Experiment freely: the worst that can happen is a messy pretend folder. (The
codex's Sandbox is a clean copy for exactly that.)
