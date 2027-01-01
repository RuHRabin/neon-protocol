# Walkthrough

[The Hideout](#operation-1-cold-boot) · [The Data Center](#the-data-center-act) · [The Security Facility](#security-facility-1-nobody-in-particular) · [The Network District](#network-district-1-whos-there) · [The Mainframe](#mainframe-1-the-escort)

> **Spoilers.** This page solves every operation. Try the game's own hints first: each objective
> has three, and the third one gives the exact command. They only cost a little bonus XP.

In the first act, commands are typed in the ops terminal (E at ECHO's console on the ops floor); after that, at the
machines of each place. Lines
starting with `$` are what you type; leave the `$` out. Remember: **any correct method passes**.
These are just the shortest routes.

---

## Operation 1: Cold Boot

**Goal:** wake ECHO. **You learn:** `pwd`, `ls`, `cd`, `cat`.

1. **Read the README in your home folder.**
   ```
   $ ls
   $ cat README.txt
   ```
2. **Find where ECHO lives on this machine, and go there.** Kestrel's day-2 note says it.
   ```
   $ cd notes
   $ cat day-2.txt
   $ cd /opt/echo
   ```
3. **Find ECHO's core and read its wake log.**
   ```
   $ ls
   $ cd core
   $ cat wake.log
   ```

**Also works:** `cat /opt/echo/core/wake.log` from anywhere; standing deeper inside `/opt/echo`
for step 2. **Doesn't count:** `ls README.txt` (lists it, doesn't read it), `cat readme.txt`
(wrong case), `cat STATUS` instead of the wake log.

**Result:** ECHO's core flickers awake, its screen reads ACTIVE and its sigil appears over the
console. There's a message for you: `cat ~/from-echo.txt`.

---

## Operation 2: Lights Out

**Goal:** get the generator running. **You learn:** absolute paths, `ls -l`, `man`.

1. **Go to the generator controller's folder.** An absolute path works from anywhere:
   ```
   $ cd /srv/power
   ```
2. **Find the breaker that tripped during the Cascade, and read its log.** `ls -l` shows when each
   file last changed; only one log is from the night of the Cascade (2 Nov, 23:47).
   ```
   $ ls -l breakers
   $ cat breakers/C.log
   ```
   (`man ls` explains every column of `ls -l`.)
3. **Throw that breaker by hand.** Leave the terminal (**Esc**) and go to the generator bay: its
   heavy door is in the ops floor's south wall, east of the stairwell. (Once you're down the
   stairs, turn around: it's on your left.) **Hold E** to force it open. Inside, squeeze between
   the generator and the east wall: the four breaker cabinets are A to D from the door. Look at
   **breaker C** (the third, with the red light) and press **E**.

**Note:** the panel's trip lock won't release any lever until step 2 is done. Throwing C before
then just tells you to check the logs.

**Result:** the generator spins up, its lamps stutter on, the red beacons stop, the other rooms
come back one by one, and the **workshop shutter** rolls up.

---

## Operation 3: Dead Drop

**Goal:** find Kestrel's hidden message. **You learn:** hidden files, `ls -a`, `history`, `~`.

1. **Find Kestrel's hidden hand-off in your home folder, and read it.** Names that start with a dot
   are hidden from plain `ls`.
   ```
   $ cd
   $ ls -a
   $ cat .handoff/README
   ```
2. **Read Kestrel's saved session.**
   ```
   $ cat ~/.handoff/kestrel.history
   ```
3. **Go where Kestrel went.** Her session shows the steps: `/var/spool/relay`, then a hidden folder.
   ```
   $ cd /var/spool/relay
   $ ls -a
   $ cd .drop
   ```
4. **Read the drop.** The visible `notes.txt` is a decoy.
   ```
   $ ls -a
   $ cat .msg-1104
   ```

**Also works:** `cd /var/spool/relay/.drop` in one go. **Doesn't count:** `cat notes.txt` (the
decoy), `cd drop` (forgot the dot).

**Result:** a glowing LIVE note appears on the crew board. From now on Kestrel briefs you live.

---

## Operation 4: Signal

**Goal:** build the relay's folder tree so the crew can talk live. **You learn:** `mkdir -p`,
`touch`, `echo … > file`.

1. **Read the relay's sync spec.**
   ```
   $ cat /srv/relay/SPEC
   ```
2. **Build the outbox folders.** `-p` creates missing folders along the way.
   ```
   $ mkdir -p /srv/relay/outbox/ops /srv/relay/outbox/crew/kestrel /srv/relay/outbox/crew/operator
   ```
3. **Create the empty manifest.**
   ```
   $ touch /srv/relay/outbox/ops/manifest
   ```
4. **Say hello.**
   ```
   $ echo operator online > /srv/relay/outbox/crew/operator/hello
   ```

**Also works:** `cd /srv/relay` first and use short paths; one `mkdir` per folder; `>>` instead of
`>`; "Operator Online" in any case.

**Trap:** `mkdir …/manifest` makes a *folder* called manifest, which never counts as the file.
Remove it with `rmdir /srv/relay/outbox/ops/manifest` (it only removes empty folders), then `touch`
the file.

**Result:** the relay mast telescopes up to the ceiling port and the holo-table's city map lights
up with traffic. Kestrel replies: `cat /srv/relay/inbox/kestrel/hello`.

---

## Operation 5: Way Out

**Goal:** recover the blast hatch's override code and open the hatch. **You learn:** reading logs,
rotated logs, putting it all together.

1. **Find out how the hatch controller works.**
   ```
   $ cat /srv/hatch/README
   ```
   The code goes in the file `override` in that folder; NEXUS records codes in `/var/log/nexus`.
2. **Recover the override code that is still in force.** Read the newest log first:
   ```
   $ ls -l /var/log/nexus
   $ cat /var/log/nexus/seal.log
   ```
   Last night's rotation **failed**, so the previous code is still in force. It's in the previous
   log:
   ```
   $ cat /var/log/nexus/seal.log.1
   ```
3. **Give the code to the hatch controller.**
   ```
   $ echo 7319 > /srv/hatch/override
   ```
4. **Open the blast hatch.** Leave the terminal (**Esc**), go through the north passage of the ops
   floor to the hatch, and press **E** on it.

**Doesn't count:** `4471` (an expired code from `seal.log.2`); `code 7319` or `73190` (the file
must hold just the code); `/srv/hatch/overide` (spelling). If the file holds a wrong code, the
hatch says "override rejected".

**Result:** the NEXUS seal sputters out, the hatch grinds aside, and a cyan-lit corridor leads
towards the Data Center. **The act is complete.**

---

## After the act

The Hideout stays open. Practise in the terminal, finish reading the walls (codex → Lore shows
what you've missed), push commands to Mastered in the codex, or try things in the Sandbox. Keep
your save.

Then go on: walk through the hatch to the end of the service corridor and press **E** on the door.

---

# The Data Center act

The **storage server** is on the trolley in the server hall, where the aisles cross. The **workstation** is in the
operations room, through the door on the right as you enter the hall. If you delete something an operation needs, ECHO
puts it back and says so: you can't break an operation.

## Data Center 1: Night Shift

**At:** the storage server. **You learn:** `find`.

1. **Find Oren's message and read it.**
   ```
   $ find /srv -name "oren*"
   $ cat /srv/archive/2087/scans/box-14/oren-for-null-sector.txt
   ```
2. **Find Mira's folder and go there.** Several *files* are called relay-14 too; `-type d` keeps only folders.
   ```
   $ find /srv -type d -name "relay-14"
   $ cd /srv/archive/2088/misc/relay-14
   ```
3. **Read what she wrote.**
   ```
   $ cat INDEX
   ```

**Also works:** `grep -ri mira /srv/archive`. **Result:** a few more racks start around the server.

## Data Center 2: Make Room

**At:** the storage server. **You learn:** wildcards, `rm`, `rm -r`, `mv`.

1. ```
   $ cat /srv/inbox/NOTICE
   ```
2. **Look first, then remove the same pattern.**
   ```
   $ ls /srv/inbox/*.tmp
   $ rm /srv/inbox/*.tmp
   ```
3. ```
   $ rm -r /srv/inbox/cache
   ```
4. **The stolen log is the only file in the inbox that talks about a relay.** `mv` moves and renames in one go.
   ```
   $ grep -l relay /srv/inbox/*
   $ mv /srv/inbox/lunch-menu.txt /srv/archive/2088/misc/relay-14/relay-14.log
   ```

**Trap:** `rm *` takes the camera logs too. ECHO brings them back. **Doesn't count:** copying the log and leaving
`lunch-menu.txt` behind. **Result:** half the hall wakes up.

## Data Center 3: Two Copies

**At:** the storage server, then the tape archive. **You learn:** `cp`, `cp -r`.

```
$ cat /srv/tape/README
$ cp -r /srv/archive/2088/misc/relay-14 /srv/tape/out
$ cp /srv/archive/2087/scans/box-14/oren-for-null-sector.txt /srv/tape/out
$ echo relay 14 > /srv/tape/out/LABEL
```

Then leave the terminal (**Esc**), go through the wide arch on the hall's west side, towards the vault, and press **E** on
the tape drive, on the desk to the left.

**Doesn't count:** `mv` instead of `cp` (the original must stay); `cp` without `-r` (it skips folders).

## Data Center 4: No Badge

**At:** the workstation in the operations room. **You learn:** `grep`, pipes.

```
$ grep vault /var/log/doors/*.log
$ grep vault /var/log/doors/*.log | grep "badge ----"
$ grep vault /var/log/doors/*.log | grep "badge ----" > ~/visits.txt
$ grep -r mira /srv/plant
```

The second line shows five visits; the third saves them. **Doesn't count:** all the vault's lines (some have badges),
or every "badge ----" line (some are other doors). **Result:** the video wall comes back.

## Data Center 5: Cold Loop

**At:** the workstation, then on foot. Everything from the act.

1. ```
   $ cat /srv/plant/README
   ```
2. **Remove WARDEN's orders; the crew's stays.**
   ```
   $ ls /srv/plant/orders
   $ rm /srv/plant/orders/warden-*.order
   ```
3. **Which valve feeds the vault? Then order it closed.**
   ```
   $ grep -r "relay vault" /srv/plant/valves
   $ cp /srv/plant/templates/close.order /srv/plant/orders/valve-27.order
   ```
4. **Turn the wheel.** Leave the terminal and cross the hall to the cooling plant (heavy door on the west side: hold
   **E**). The wheel is on the coolant pump's pipe, to the right as you come in. Press **E**.
5. **Take the relay.** Walk up the middle aisle to the magenta light and press **E** at the glass.

**Wrong valve?** Remove that order (`rm`) or rename it (`mv`): only one valve order may be there.

**Result:** see for yourself. **The act is complete.** The guarded door on the hall's east side now leads to the Security Facility.

## Security Facility 1: Nobody in Particular

**At:** the terminal on the checkpoint desk. **You learn:** `id`, `ls -l`.

```
$ cat /srv/gate/desk/RULES
$ id > badge.txt
$ ls -l /srv/gate/logbook
$ cat /srv/gate/logbook/night-10.txt
```

In `ls -l` the first name is the owner and the second the group. One log has the group `staff`, and you are in it.

## Security Facility 2: Eyes Down

**At:** the same terminal. **You learn:** `chmod`, `chgrp`, running a script.

```
$ cat FROM-BELL.txt
$ chmod u+x cameras.sh
$ ./cameras.sh
$ chmod 600 route.txt
$ chgrp staff to-bell.txt
$ chmod 640 to-bell.txt
```

**Result:** go and look at a camera.

## Security Facility 3: The Closed Folder

**At:** the terminal in the watch room (door on the right of the checkpoint). **You learn:** rights on folders.

```
$ cat /srv/drop/for-whoever-is-next.txt
$ cat /srv/ives/what-i-saw.txt
$ cp /srv/ives/what-i-saw.txt /srv/shared
$ chmod 640 /srv/shared/what-i-saw.txt
```

`ls /srv/ives` is refused, and that is the point: with `x` and no `r` on a folder you can only open what you know by name.

## Security Facility 4: Borrowed Rights

**At:** the watch terminal. **You learn:** `sudo`, `chown`.

```
$ sudo -l
$ sudo -u halloran cat /home/halloran/the-order.txt
$ sudo chown temp /srv/evidence/cell-3.slip
$ cat /srv/evidence/cell-3.slip
```

**Refused?** Type the path exactly as `sudo -l` shows it, from the first `/`.

## Security Facility 5: The Ring

**At:** the watch terminal, then on foot.

1. ```
   $ cat /srv/keyroom/README
   $ ls -l /srv/keyroom/ring
   ```
2. **Three keys end in `rw-`: everyone may write them.** The complaint about key 07 is fine.
   ```
   $ chmod o-w /srv/keyroom/ring/*
   ```
3. ```
   $ sudo chown temp /srv/keyroom/ring/key-07
   ```
4. ```
   $ chmod u+x /srv/keyroom/open.sh
   $ /srv/keyroom/open.sh
   ```
5. **Take the ring.** Leave the terminal, go through the heavy door behind the checkpoint desk (hold **E**), to the end of the cell block and into the key
   room. The console is to the left of the ring. Press **E**.

**Result:** see for yourself. **The act is complete.**

## Network District 1: Who's There

**At:** the city kiosk in Cable Street (on the right, past the exchange). **You learn:** `hostname`, `ip`, `ping`.

```
$ cat fault/FORM.txt
$ hostname > fault/this-machine.txt
$ ip -br addr >> fault/this-machine.txt
$ cat /etc/hosts
$ ping -c 1 exchange
$ ping -c 1 radio
$ ping -c 1 noodles
$ ping -c 1 junction-8
$ ping -c 1 lamps
$ echo s9-lamps > fault/not-answering.txt
```

"Destination Host Unreachable" comes from the exchange: it looked for the lamps on its other side, and nobody was there.

## Network District 2: Chair to Chair

**At:** the kiosk again. **You learn:** `ssh`, `exit`.

```
$ ssh radio
$ cat for-you.txt
$ exit
$ ssh exchange
$ cat /srv/exchange/lost-property/0388.txt
$ echo s9-kiosk > /srv/exchange/lost-property/answer.txt
```

**Nothing happens after the last line?** Look at your prompt: the file has to be made on `s9-exchange`.

## Network District 3: Eight Notes

**At:** the computer in the radio shop. **You learn:** `ip link`, `scp`.

```
$ sudo ip link set eth1 up
$ scp old-set:eight-notes.txt .
$ cat eight-notes.txt
$ ssh exchange 'grep "up up down up down down up down" /srv/exchange/tones.txt'
$ echo K > who.txt
```

## Network District 4: The Right Key

**At:** the console in the telephone exchange. **You learn:** keys.

```
$ cat from-kestrel/LETTER.txt
$ chmod 600 from-kestrel/kestrel_key
$ scp -i from-kestrel/kestrel_key ~/.ssh/id_ed25519.pub kestrel@junction-8:
$ ssh -i from-kestrel/kestrel_key kestrel@junction-8
$ cat hello.txt
$ cat id_ed25519.pub >> .ssh/authorized_keys
$ exit
$ ssh kestrel@junction-8 hostname
$ rm -r from-kestrel
```

**Two arrows, not one:** `>` would empty the list first. **Still not done after `rm`?** There is another copy of the key somewhere.

## Network District 5: The Way Back

**At:** the kiosk, then on foot.

1. ```
   $ ssh exchange
   $ ssh kestrel@junction-8
   $ cat /srv/junction/lamps.txt
   ```
2. ```
   $ ssh lamps-back
   $ sudo ip link set eth0 up
   ```
3. **Now the lamps hear the street, and can't answer it.** They need a road for everything that isn't their own street.
   ```
   $ sudo ip route add default via 10.20.8.1
   ```
4. ```
   $ echo on > /srv/lamps/street
   $ echo open > /srv/lamps/door-8
   ```
5. **Go to Mira.** Leave the terminal and look up. Then under the arch, past the junction, through the door to the left of the barred window. Press **E** at the paper swan.

**"File exists" at step 3?** There is a wrong road already: `sudo ip route replace default via 10.20.8.1`.

**Result:** see for yourself. **The act is complete.** Don't leave without your noodles.

---

## Mainframe 1: The Escort

**At:** the front desk in the lobby (`nx-front`).

1. ```
   $ ps aux
   $ echo escort > busiest.txt
   ```
   `top` shows it at the top of the list (**q** leaves).
2. ```
   $ pkill escort
   $ pgrep -a escort
   ```
   It's still there: a program may ignore a request.
3. `$ pkill -9 escort`
4. `$ cat /srv/front/trail.txt`

**Result:** over the door to the machine hall, the eye goes dark.

## Mainframe 2: It Comes Back

**At:** the operations desk (`nx-ops`), left of the lobby.

1. ```
   $ pkill coffee.sh
   $ pgrep -a coffee
   ```
   A second later it's back, with another number.
2. `$ systemctl cat coffee` and look for `Restart=always`.
3. `$ sudo systemctl disable --now coffee`
4. `$ sudo systemctl enable --now watering`

**"watering" won't stay on?** The coffee machine is still taking the water: step 3 first.

**Result:** the coffee machine stops, and the tree in the lobby gets its half litre.

## Mainframe 3: Reserved

**At:** the console at the core (`nx-core`), at the far end of the machine hall; then the operations desk.

1. ```
   $ journalctl -u warden -p warning
   $ echo "row 7" > singer.txt
   ```
2. At the operations desk: `$ nano /srv/ops/rows.conf`. Arrow down to `row7=off`, **End**, **Backspace** three times, type `on`. **Ctrl+O**, **Enter**, **Ctrl+X**.
3. `$ sudo systemctl restart rows`
4. `$ cat /srv/ops/from-row-7.txt`

**Result:** row 7 lights up, in blue.

## Mainframe 4: Ask Them In

**At:** the old computer in Room 07 (`nx-07`). The door is in the staff kitchen, and the plan doesn't show it.

1. ```
   $ cd wren
   $ cat wren.sh
   ```
2. `$ ./wren.sh`, and then your name.
3. `$ nano door.sh`. In the line with "denied", change what stands between the quotes, for example to
   ```
       answer="come in, $name. it is raining."
   ```
   Whatever you write there, you will hear it again.
4. ```
   $ chmod +x door.sh
   $ ./door.sh
   ```

**Result:** the computer in the glass case in the lobby wakes up.

## Mainframe 5: Not Any More

**At:** Room 07, then on foot.

1. **Plug in the wire.** Leave the terminal. The boxes are in the same room. Press **E**.
2. ```
   $ ssh core
   $ sudo systemctl disable --now restarts
   ```
3. `$ sudo systemctl disable --now warden`. It takes about twelve seconds. Let it finish.
4. ```
   $ exit
   $ scp wren/door.sh core:/srv/wren/
   ```
   If you're in the folder `wren`, it's `scp door.sh core:/srv/wren/`.
5. ```
   $ ssh core
   $ sudo systemctl enable --now wren
   $ cat /srv/wren/answers.txt
   ```
6. **Go in.** Through the lobby and the machine hall to the glass, and through the door beside it. Press **E** at the core.

**WARDEN comes back after step 3?** Then `restarts` is still running, or will be tomorrow: `systemctl status restarts`.

**Result:** see for yourself.
