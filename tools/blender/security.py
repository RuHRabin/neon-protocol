"""
NEON PROTOCOL — the NEXUS Security Facility (M7b): six zones, baked, with gameplay metadata.

    python3 tools/blender/security.py [--samples 384] [--scale 1.0] [--out public/models/security]

Its own coordinate system: the player arrives at y = 0.95 through the door from the server hall,
walking north. Blender metres, X right, Y north, Z up:

    GATE     x[ -1.6,  1.6]  y[ 0.0,  5.5]  staff gate (from the Data Center)
    CHECK    x[ -6.5,  6.5]  y[ 5.9, 16.4]  checkpoint hall: turnstiles, the desk, NEXUS's emblem
    WATCH    x[  6.9, 12.9]  y[ 7.4, 14.4]  watch room, behind glass (east)
    RECORDS  x[-12.9, -6.9]  y[ 7.4, 14.4]  records room (west)
    CELLS    x[ -5.6,  5.6]  y[16.8, 26.0]  holding cells, three on each side of a corridor
    AUTH     x[ -4.0,  4.0]  y[26.4, 32.4]  the key room: seen past its door, opened by the story (M7c)

Light (ART_BIBLE section 3): thin, clean surfaces; white strips over the places people worked, and
the alarm's red washing down the walls from coves near the ceiling. Magenta only where NEXUS is.
The "calm" variant (M7c) is the same place once the ring of keys is ours: the alarm and everything of NEXUS's off,
and the same coves washing the walls in a quiet cyan.
"""
import argparse
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import bake_lib as L  # noqa: E402
from location_lib import Location, turn  # noqa: E402
from mathutils import Vector  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("--samples", type=int, default=384)
ap.add_argument("--scale", type=float, default=1.0, help="lightmap resolution multiplier (0.25 for quick tests)")
ap.add_argument("--out", default="public/models/security")
ap.add_argument("--export-only", action="store_true", help="reuse the lightmaps already in --out: only for changes to parts that are not baked")
args = ap.parse_args(sys.argv[1:])

L.reset_scene(args.samples)
rad = math.radians
rng = random.Random(31)
loc = Location("security", args.out, args.samples, args.scale, args.export_only)
st, collide, interact = loc.st, loc.collide, loc.interact

M = {
    "concrete_wall": L.material("concrete_wall", (0.085, 0.088, 0.095), 0.92),
    "concrete_ceiling": L.material("concrete_ceiling", (0.05, 0.052, 0.058), 0.95),
    "steel": L.material("steel", (0.09, 0.1, 0.115), 0.5),
    "steel_dark": L.material("steel_dark", (0.035, 0.038, 0.045), 0.55),
    "rubber": L.material("rubber", (0.02, 0.021, 0.024), 0.9),
    "paper": L.material("paper", (0.55, 0.52, 0.45), 0.9),
    "hazard": L.material("hazard", (0.45, 0.28, 0.02), 0.7),
    "tally": L.material("tally", (0.25, 0.26, 0.28), 0.9),
    "sec_panel": L.material("sec_panel", (0.36, 0.38, 0.41), 0.4),
    "sec_floor": L.material("sec_floor", (0.075, 0.08, 0.09), 0.3),
    "locker_front": L.material("locker_front", (0.13, 0.145, 0.165), 0.5),
}
COLD, RED, MAGENTA, AMBER, CYAN = "#dfe9ff", "#ff3a2a", "#ff2e88", "#ffb020", "#22e3ff"
E = {
    "emit_strip": L.material("emit_strip", (0, 0, 0), emission=L.srgb(COLD), strength=12),
    "emit_red": L.material("emit_red", (0, 0, 0), emission=L.srgb(RED), strength=6),
    "emit_cyan": L.material("emit_cyan", (0, 0, 0), emission=L.srgb(CYAN), strength=6),
    "emit_amber": L.material("emit_amber", (0, 0, 0), emission=L.srgb(AMBER), strength=8),
    "emit_magenta": L.material("emit_magenta", (0, 0, 0), emission=L.srgb(MAGENTA), strength=7),
}
S = {
    "screen_login": L.material("screen_login", (0, 0, 0), emission=L.srgb(CYAN), strength=2.2),
    "screen_nexus": L.material("screen_nexus", (0, 0, 0), emission=L.srgb(MAGENTA), strength=2.0),
    "screen_cctv": L.material("screen_cctv", (0, 0, 0), emission=L.srgb("#a9b8c8"), strength=1.4),
    "screen_dead": L.material("screen_dead", (0.01, 0.012, 0.015), 0.15),
    "sign_lit": L.material("sign_lit", (0, 0, 0), emission=L.srgb(COLD), strength=1.2),
    "sign_red": L.material("sign_red", (0, 0, 0), emission=L.srgb(RED), strength=1.6),
    "sign_print": L.material("sign_print", (0.3, 0.3, 0.3), 0.8),
}
GLASS = L.material("glass", (0.5, 0.6, 0.7), 0.05)
Z, X, Y = (0, 0, 1), (1, 0, 0), (0, 1, 0)
NX, NY = (-1, 0, 0), (0, -1, 0)
ALARM = []  # everything that belongs to the alarm: lamps and glowing coves


def alarm(o):
    ALARM.append(o)
    return o


def strip(name, x, y, z, watts, along="y", length=1.6):
    """A flush light panel: thin frame, glowing tube, its light."""
    rot = (0, 0, 0 if along == "y" else rad(90))
    st(L.box(f"frame_{name}", (0.26, length + 0.1, 0.04), (x, y, z + 0.02), M["steel_dark"], rot, 0.006))
    if watts:
        L.box(f"emit_strip_{name}", (0.14, length, 0.02), (x, y, z - 0.006), E["emit_strip"], rot, 0)
        L.empty(f"fx_strip_{name}", (x, y, z - 0.02))
        L.area_light(f"light_strip_{name}", (x, y, z - 0.035), rot, L.srgb(COLD), watts, (0.14, length))
    else:
        st(L.box(f"tube_dead_{name}", (0.14, length, 0.02), (x, y, z - 0.006), M["steel"], rot, 0))


def cove(name, a, b, z, n, watts):
    """A red alarm line along a wall from a to b at height z, washing down it. n: into the room."""
    ax, ay = a
    bx, by = b
    length = math.hypot(bx - ax, by - ay)
    cx, cy = (ax + bx) / 2, (ay + by) / 2
    rz = math.atan2(by - ay, bx - ax)
    st(L.box(f"cove_{name}", (length, 0.12, 0.1), (cx + n[0] * 0.06, cy + n[1] * 0.06, z + 0.07), M["steel_dark"], (0, 0, rz), 0.01))
    alarm(L.box(f"emit_red_cove_{name}", (length - 0.1, 0.05, 0.014), (cx + n[0] * 0.07, cy + n[1] * 0.07, z + 0.012), E["emit_red"], (0, 0, rz), 0))
    # tilted a little towards the wall, so the wash runs down it
    lamp = L.area_light(f"light_cove_{name}", (cx + n[0] * 0.2, cy + n[1] * 0.2, z), (0, 0, rz), L.srgb(RED), watts, (length, 0.06))
    alarm(lamp)


def beacon(name, x, y, z, watts):
    """The turning alarm lamps (the game pulses their glow)."""
    st(L.cylinder(f"beacon_base_{name}", 0.09, 0.04, (x, y, z + 0.08), M["steel_dark"], vertices=14))
    alarm(L.cylinder(f"emit_red_beacon_{name}", 0.06, 0.12, (x, y, z), E["emit_red"], vertices=12))
    L.empty(f"fx_beacon_{name}", (x, y, z))
    alarm(L.point_light(f"light_beacon_{name}", (x, y, z - 0.14), L.srgb(RED), watts, 0.08))


def camera_arm(name, x, y, z, dx, dy):
    """Wall bracket of a security camera; its head turns in the game (fx_cam_*)."""
    st(L.box(f"cam_plate_{name}", (0.12 if dx == 0 else 0.03, 0.12 if dy == 0 else 0.03, 0.16), (x, y, z), M["steel_dark"], bevel=0.01))
    st(L.box(f"cam_arm_{name}", (0.04 + abs(dx) * 0.26, 0.04 + abs(dy) * 0.26, 0.04), (x + dx * 0.14, y + dy * 0.14, z + 0.02), M["steel"], bevel=0.008))
    L.empty(f"fx_cam_{name}", (x + dx * 0.3, y + dy * 0.3, z - 0.06))


# =====================================================================================
# GATE — a white throat between two buildings
# =====================================================================================
loc.zone("sf_gate", "Staff gate", (-1.6, 1.6, 0.0, 5.5), 2.8, 512)
loc.shell(M["sec_floor"], M["sec_panel"], M["sec_panel"], {"N": [(-0.75, 0.75, 2.3)]})
st(L.box("back_door", (1.26, 0.06, 2.3), (0, 0.04, 1.15), M["steel"], bevel=0.015))
for sx in (-0.7, 0.7):
    st(L.box(f"back_jamb_{sx}", (0.12, 0.14, 2.42), (sx, 0.07, 1.21), M["steel_dark"], bevel=0.01))
st(L.box("back_lintel", (1.52, 0.14, 0.12), (0, 0.07, 2.42), M["steel_dark"], bevel=0.01))
st(L.box("back_stripe", (1.2, 0.012, 0.12), (0, 0.076, 1.5), M["hazard"], bevel=0))
interact("sf_exit", "info", (0, 0.15, 1.2), 0.75)
# the scanner: two thin frames, no guard
for k, y in enumerate((2.3, 3.5)):
    for s in (-1, 1):
        st(L.box(f"arch_{k}_{s}", (0.07, 0.34, 2.4), (s * 1.0, y, 1.2), M["sec_panel"], bevel=0.02))
        collide(s * 1.25, y, 0.6, 0.36)
        L.box(f"emit_magenta_arch_{k}_{s}", (0.008, 0.02, 2.0), (s * 0.962, y, 1.2), E["emit_magenta"], bevel=0)
    st(L.box(f"arch_top_{k}", (2.07, 0.34, 0.1), (0, y, 2.44), M["sec_panel"], bevel=0.02))
L.point_light("light_arch", (0, 2.9, 1.7), L.srgb(MAGENTA), 9, 0.3)
interact("sf_scanner", "info", (0.95, 2.35, 1.4), 0.5)
st(L.box("sf_notice", (0.012, 0.75, 1.05), (1.592, 4.6, 1.6), M["paper"], bevel=0))
interact("sf_notice", "read", (1.54, 4.6, 1.6), 0.5)
strip("gate_a", 0, 1.25, 2.76, 34, length=1.2)
strip("gate_b", 0, 4.6, 2.76, 46, length=1.2)
for s in (-1, 1):
    cove(f"gate_{s}", (s * 1.6, 0.3), (s * 1.6, 5.2), 2.6, (-s, 0), 20)
L.plane("sign_facility", (1.4, 0.3), (0, 5.475, 2.5), S["sign_lit"], (rad(90), 0, 0))
L.empty("spawn", (0, 0.95, 0))
DOOR_GATE = [
    L.box("door_sf_panel_e", (1.48, 0.07, 2.28), (0, 5.7, 1.14), M["sec_panel"], bevel=0.012),
    L.box("door_sf_line", (0.03, 0.09, 2.1), (0, 5.7, 1.14), M["steel_dark"], bevel=0),
    L.box("door_sf_grip_e", (0.05, 0.15, 0.5), (0.5, 5.7, 1.1), M["steel_dark"], bevel=0.01),
]
loc.doors.append({"id": "door_sf_gate", "objects": DOOR_GATE, "slide": (1.52, 0.0), "mode": "press", "collider": (0, 5.7, 1.5, 0.4)})
interact("door_sf_gate", "door", (0, 5.55, 1.2), 0.8)

# =====================================================================================
# CHECKPOINT HALL
# =====================================================================================
CX, CY0, CY1, CH = 6.5, 5.9, 16.4, 4.6
loc.zone("sf_check", "Checkpoint", (-CX, CX, CY0, CY1), CH, 1024)
loc.shell(M["sec_floor"], M["sec_panel"], M["concrete_ceiling"], {
    "S": [(-0.75, 0.75, 2.3)],
    "E": [(7.7, 8.7, 2.2), (9.4, 13.6, 2.3)],
    "W": [(12.5, 13.5, 2.2)],
    "N": [(-0.9, 0.9, 2.4)],
}, reveals=[("S", -0.75, 0.75, 2.3), ("E", 7.7, 8.7, 2.2), ("E", 9.4, 13.6, 2.3), ("W", 12.5, 13.5, 2.2), ("N", -0.9, 0.9, 2.4)])
# turnstiles across the hall: glass wings standing open since the staff left
TY = 9.05
for x in (-1.75, 0.0, 1.75):
    st(L.box(f"turn_{x}", (0.24, 1.1, 0.98), (x, TY, 0.49), M["sec_panel"], bevel=0.04))
    st(L.box(f"turn_cap_{x}", (0.26, 1.14, 0.04), (x, TY, 1.0), M["steel_dark"], bevel=0.01))
    alarm(L.box(f"emit_red_turn_{x}", (0.1, 0.03, 0.006), (x, TY - 0.45, 1.024), E["emit_red"], bevel=0))
    collide(x, TY, 0.26, 1.14)
for s in (-1, 1):
    x0, x1 = (1.87, 6.5) if s > 0 else (-6.5, -1.87)
    mid, w = (x0 + x1) / 2, x1 - x0
    loc.glass(L.quad(f"glass_fence_{s}", [(x0, TY, 0.08), (x1, TY, 0.08), (x1, TY, 1.02), (x0, TY, 1.02)], GLASS, NY))
    st(L.box(f"fence_top_{s}", (w, 0.05, 0.05), (mid, TY, 1.04), M["steel_dark"], bevel=0.005))
    st(L.box(f"fence_foot_{s}", (w, 0.07, 0.08), (mid, TY, 0.04), M["steel_dark"], bevel=0.005))
    for k in (0.33, 0.67):
        st(L.box(f"fence_post_{s}_{k}", (0.05, 0.05, 1.0), (x0 + w * k, TY, 0.52), M["steel_dark"], bevel=0.004))
    collide(mid, TY, w, 0.12)
interact("sf_turnstile", "info", (0.0, 8.5, 0.95), 0.5)
# the desk: three slabs around whoever sat here
DY = 12.3
for nm, size, p in (("front", (3.6, 0.5, 1.08), (0, DY, 0.54)), ("l", (0.5, 1.5, 1.08), (-1.55, DY + 0.95, 0.54)), ("r", (0.5, 1.5, 1.08), (1.55, DY + 0.95, 0.54))):
    st(L.box(f"desk_{nm}", size, p, M["sec_panel"], bevel=0.03))
    collide(p[0], p[1], size[0], size[1])
st(L.box("desk_top", (3.7, 0.62, 0.05), (0, DY, 1.105), M["steel_dark"], bevel=0.012))
for s in (-1, 1):
    st(L.box(f"desk_wing_{s}", (0.62, 1.5, 0.05), (s * 1.55, DY + 1.0, 1.105), M["steel_dark"], bevel=0.012))
L.box("emit_magenta_desk", (3.3, 0.008, 0.025), (0, DY - 0.254, 0.2), E["emit_magenta"], bevel=0)
st(L.box("desk_mon", (0.62, 0.05, 0.4), (0.55, DY + 0.06, 1.42), M["steel_dark"], (0, 0, 0), 0.012))
st(L.box("desk_monfoot", (0.2, 0.16, 0.12), (0.55, DY + 0.08, 1.18), M["steel_dark"], bevel=0.01))
L.plane("screen_login_gate", (0.56, 0.34), (0.55, DY + 0.09, 1.42), S["screen_login"], (rad(90), 0, rad(180)))
st(L.box("desk_kbd", (0.42, 0.15, 0.02), (0.55, DY + 0.2, 1.14), M["rubber"], bevel=0.004))
L.point_light("light_desk_screen", (0.55, DY + 0.5, 1.45), L.srgb(CYAN), 7, 0.2)
L.empty("fx_desk", (0.55, DY + 0.14, 1.42))
interact("sf_gate_terminal", "terminal", (0.55, DY + 0.2, 1.3), 0.6)
st(L.box("tray", (0.5, 0.34, 0.07), (-0.75, DY, 1.16), M["steel"], bevel=0.012))
for k, (dx, dy, s, m) in enumerate(((-0.12, 0.02, 0.1, "rubber"), (0.05, -0.06, 0.08, "paper"), (0.13, 0.07, 0.11, "steel_dark"), (-0.02, 0.09, 0.07, "hazard"))):
    st(L.box(f"tray_{k}", (s, s * 0.6, 0.03), (-0.75 + dx, DY + dy, 1.205), M[m], (0, 0, rad(rng.uniform(-60, 60))), 0.004))
interact("sf_tray", "info", (-0.75, DY - 0.1, 1.2), 0.4)


def chair(name, x, y, z, rot, light=True):
    m = turn((x, y, z), rot)
    e = m.to_euler()
    for nm, size, p in (("seat", (0.46, 0.46, 0.07), (0, 0, 0.46)), ("back", (0.06, 0.42, 0.5), (-0.24, 0, 0.78)), ("post", (0.06, 0.06, 0.4), (0, 0, 0.24)), ("base1", (0.56, 0.07, 0.05), (0, 0, 0.04)), ("base2", (0.07, 0.56, 0.05), (0, 0, 0.04))):
        st(L.box(f"{name}_{nm}", size, tuple(m @ Vector(p)), M["rubber"] if nm in ("seat", "back") else M["steel_dark"], tuple(e), 0.015))


chair("chair_desk", 0.35, DY + 1.25, 0, (0, 0, 35))
collide(0.35, DY + 1.25, 0.5, 0.5)
# NEXUS, above the door to the cells
EM = (0.0, 16.3, 3.42)
st(L.cylinder("emblem_plate", 0.98, 0.05, (0, 16.36, EM[2]), M["steel_dark"], (rad(90), rad(30), 0), vertices=6))
for k in range(6):
    a = rad(k * 60 + 30)
    r = 0.78
    L.box(f"emit_magenta_emblem_{k}", (0.055, 0.02, 0.9), (math.cos(a) * r, EM[1], EM[2] + math.sin(a) * r), E["emit_magenta"], (0, -a, 0), 0)
L.cylinder("emit_magenta_emblem_core", 0.2, 0.03, (0, EM[1], EM[2]), E["emit_magenta"], (rad(90), 0, 0), vertices=20)
L.empty("fx_emblem", (0, 16.1, EM[2]))
L.point_light("light_emblem", (0, 15.5, EM[2]), L.srgb(MAGENTA), 60, 0.4)
interact("sf_emblem", "info", (1.5, 16.2, 2.0), 0.5)
# staff board on the west wall, notice frames, benches
st(L.box("roster_frame", (0.05, 2.3, 1.4), (-6.47, 9.9 + 0.85, 1.75), M["steel_dark"], bevel=0.01))
loc.glass(L.plane("sign_roster", (2.16, 1.26), (-6.435, 10.75, 1.75), S["sign_print"], (rad(90), 0, rad(90))))
interact("sf_roster", "read", (-6.35, 10.75, 1.75), 0.9)
for k, (x, y) in enumerate(((-4.4, 6.45), (4.2, 15.9))):
    st(L.box(f"bench_{k}", (1.9, 0.5, 0.08), (x, y, 0.46), M["rubber"], bevel=0.02))
    st(L.box(f"bench_foot_{k}", (1.5, 0.3, 0.42), (x, y, 0.21), M["steel_dark"], bevel=0.01))
    collide(x, y, 1.9, 0.5)
# the lift to the street: shut, dead, and somebody else's problem until the next act
st(L.box("lift_frame", (2.0, 0.1, 2.5), (-4.4 + 0.0, 16.36, 1.25), M["steel_dark"], bevel=0.015))
for s in (-1, 1):
    st(L.box(f"lift_leaf_{s}", (0.8, 0.04, 2.25), (-4.4 + s * 0.405, 16.3, 1.13), M["steel"], bevel=0.008))
L.plane("sign_lift", (0.7, 0.2), (-4.4, 16.29, 2.38), S["sign_red"], (rad(90), 0, 0))
interact("sf_lift", "locked", (-4.4, 16.2, 1.3), 0.8)
# alarm panel by the watch room's door
st(L.box("alarm_panel", (0.06, 0.5, 0.7), (6.46, 6.8, 1.5), M["steel_dark"], bevel=0.015))
alarm(L.box("emit_red_panel", (0.008, 0.3, 0.05), (6.426, 6.8, 1.68), E["emit_red"], bevel=0))
L.box("emit_amber_panel", (0.008, 0.05, 0.05), (6.426, 6.7, 1.45), E["emit_amber"], bevel=0)
interact("sf_alarm", "info", (6.35, 6.8, 1.5), 0.45)
for x, y in ((-6.25, 6.15), (6.25, 6.15), (-6.25, 16.15), (6.25, 16.15)):
    st(L.box(f"pillar_{x}_{y}", (0.5, 0.5, CH), (x, y, CH / 2), M["sec_panel"], bevel=0.05))
    collide(x, y, 0.52, 0.52)
# ceiling: a dropped raft with the working lights in it, so the hall isn't a box
for x in (-3.1, 3.1):
    st(L.box(f"raft_{x}", (2.6, 8.6, 0.08), (x, 11.1, 3.92), M["sec_panel"], bevel=0.02))
    for y in (8.0, 14.2):
        L.cable(f"unlit_raft_{x}_{y}", [(x, y, 3.95), (x, y, 4.3), (x, y, CH)], 0.008, M["steel_dark"], 1)
strip("check_a", -3.1, 8.2, 3.86, 78, length=2.0)
strip("check_b", 3.1, 8.2, 3.86, 78, length=2.0)
strip("check_c", -3.1, 13.6, 3.86, 88, length=2.0)
strip("check_d", 3.1, 13.6, 3.86, 0, length=2.0)
strip("check_desk", 0, DY + 0.6, 3.5, 122, along="x", length=2.0)
for k in (-0.8, 0.8):
    L.cable(f"unlit_desklamp_{k}", [(k, DY + 0.6, 3.53), (k, DY + 0.6, 4.0), (k, DY + 0.6, CH)], 0.006, M["steel_dark"], 1)
cove("check_w", (-CX, 6.6), (-CX, 15.7), 4.25, X, 120)
cove("check_e", (CX, 6.6), (CX, 15.7), 4.25, NX, 120)
cove("check_n", (-5.9, CY1), (-1.4, CY1), 4.25, NY, 46)
cove("check_n2", (1.4, CY1), (5.9, CY1), 4.25, NY, 46)
beacon("check_l", -1.55, 16.25, 2.75, 26)
beacon("check_r", 1.55, 16.25, 2.75, 26)
camera_arm("check_a", -6.44, 7.6, 3.2, 1, 0)
camera_arm("check_b", 6.44, 15.1, 3.2, -1, 0)
for k in range(9):
    st(L.box(f"cpaper_{k}", (0.21, 0.3, 0.004), (rng.uniform(-5.4, 5.4), rng.uniform(6.6, 15.2), 0.004), M["paper"], (0, 0, rad(rng.uniform(0, 180))), 0))
L.point_light("light_check_fill", (0, 10.6, 3.0), L.srgb("#c9d4e8"), 28, 0.8)
L.point_light("light_check_fill2", (4.4, 14.2, 2.6), L.srgb("#e8a8a0"), 24, 0.6)
L.empty("fx_dust_check", (0, 11.0, 2.0))
L.camera("Cam_StyleFrame", (-3.6, 6.9, 1.55), (1.1, 14.8, 1.75), fov_deg=62)

# =====================================================================================
# WATCH ROOM
# =====================================================================================
loc.zone("sf_watch", "Watch room", (6.9, 12.9, 7.4, 14.4), 3.0, 512)
loc.shell(M["sec_floor"], M["sec_panel"], M["concrete_ceiling"], {"W": [(7.7, 8.7, 2.2), (9.4, 13.6, 2.3)]})
collide(6.7, 11.5, 0.4, 4.2)
st(L.box("watch_sill", (0.4, 4.2, 0.95), (6.7, 11.5, 0.475), M["sec_panel"], bevel=0.01))
for y in (10.8, 12.2):
    st(L.box(f"watch_mullion_{y}", (0.07, 0.05, 1.35), (6.7, y, 1.62), M["steel_dark"], bevel=0.005))
loc.glass(L.quad("glass_watch", [(6.7, 9.4, 0.95), (6.7, 13.6, 0.95), (6.7, 13.6, 2.3), (6.7, 9.4, 2.3)], GLASS, X))
# the wall of cameras
st(L.box("cctv_frame", (0.1, 4.9, 1.7), (12.83, 11.0, 1.8), M["steel_dark"], bevel=0.01))
KINDS = ["screen_cctv", "screen_cctv", "screen_dead", "screen_cctv", "screen_nexus", "screen_cctv", "screen_cctv", "screen_dead"]
for i, kind in enumerate(KINDS):
    c, r = i % 4, i // 4
    L.plane(f"{kind}_cw{i}", (1.12, 0.74), (12.77, 12.8 - c * 1.2, 2.2 - r * 0.8), S[kind], (rad(90), 0, rad(-90)))
collide(12.8, 11.0, 0.3, 4.9)
interact("sf_monitors", "read", (12.6, 11.0, 1.8), 1.4)
collide(11.1, 11.0, 0.85, 3.4)
st(L.box("watch_desk", (0.8, 3.4, 0.05), (11.1, 11.0, 0.76), M["steel_dark"], bevel=0.01))
for y in (9.4, 11.0, 12.6):
    st(L.box(f"watch_leg_{y}", (0.7, 0.05, 0.74), (11.1, y, 0.37), M["sec_panel"], bevel=0.005))
for j, y in enumerate((10.1, 11.9)):
    kind = "screen_login" if j == 0 else "screen_dead"
    st(L.box(f"watch_mon_{j}", (0.05, 0.62, 0.4), (11.3, y, 1.12), M["steel_dark"], bevel=0.012))
    st(L.box(f"watch_monfoot_{j}", (0.16, 0.2, 0.14), (11.32, y, 0.85), M["steel_dark"], bevel=0.01))
    L.plane(f"{kind}_watch{j}", (0.56, 0.34), (11.27, y, 1.12), S[kind], (rad(90), 0, rad(-90)))
    st(L.box(f"watch_kbd_{j}", (0.15, 0.42, 0.02), (10.9, y, 0.795), M["rubber"], bevel=0.004))
L.point_light("light_watch_screen", (10.95, 10.1, 1.2), L.srgb(CYAN), 7, 0.2)
L.empty("fx_watch_screen", (11.2, 10.1, 1.12))
interact("sf_watch_terminal", "terminal", (11.05, 10.1, 1.1), 0.6)
chair("chair_watch", 10.25, 10.3, 0, (0, 0, -20))
chair("chair_watch_b", 10.2, 12.4, 0, (0, 0, 150))
collide(10.25, 10.3, 0.5, 0.5)
collide(10.2, 12.4, 0.5, 0.5)
st(L.box("transfer_log", (0.24, 0.32, 0.02), (11.0, 11.0, 0.8), M["paper"], (0, 0, rad(-7)), 0.002))
interact("sf_transfers", "read", (11.0, 11.0, 0.82), 0.3)
st(L.cylinder("watch_mug", 0.04, 0.1, (10.95, 12.45, 0.835), M["paper"], vertices=12))
loc.panel("watch_lockers", (7.6, 13.92, 0), X, Z, 4.2, 2.1, M["locker_front"])
st(L.quad("watch_lockers_top", [(7.6, 13.92, 2.1), (11.8, 13.92, 2.1), (11.8, 14.4, 2.1), (7.6, 14.4, 2.1)], M["steel_dark"], Z))
st(L.quad("watch_lockers_w", [(7.6, 13.92, 0), (7.6, 14.4, 0), (7.6, 14.4, 2.1), (7.6, 13.92, 2.1)], M["steel_dark"], NX))
st(L.quad("watch_lockers_e", [(11.8, 13.92, 0), (11.8, 14.4, 0), (11.8, 14.4, 2.1), (11.8, 13.92, 2.1)], M["steel_dark"], X))
collide(9.7, 14.16, 4.2, 0.5)
interact("sf_lockers", "info", (9.4, 13.85, 1.4), 0.9)
st(L.box("coat_rail", (1.2, 0.04, 0.04), (9.6, 7.47, 1.85), M["steel_dark"], bevel=0.005))
for k in range(3):
    st(L.box(f"coat_{k}", (0.34, 0.12, 0.95), (9.2 + k * 0.4, 7.53, 1.35), M["rubber"], (0, 0, rad(rng.uniform(-6, 6))), 0.04))
interact("sf_coats", "info", (9.6, 7.6, 1.4), 0.6)
strip("watch_a", 9.6, 10.9, 2.96, 60, length=2.0)
cove("watch", (12.9, 7.8), (12.9, 14.0), 2.82, NX, 26)
L.point_light("light_watch_fill", (9.4, 9.2, 2.2), L.srgb("#b8c6de"), 12, 0.5)
L.empty("fx_dust_watch", (9.9, 10.9, 1.5))
DOOR_WATCH = [L.box("door_watch_panel", (0.07, 0.98, 2.18), (6.7, 8.2, 1.09), M["sec_panel"], bevel=0.012),
              L.box("door_watch_grip", (0.13, 0.05, 0.4), (6.7, 8.5, 1.05), M["steel_dark"], bevel=0.01),
              L.box("door_watch_band", (0.08, 0.9, 0.1), (6.7, 8.2, 1.62), M["steel_dark"], bevel=0)]
loc.doors.append({"id": "door_sf_watch", "objects": DOOR_WATCH, "slide": (0.0, -1.02), "mode": "press", "collider": (6.7, 8.2, 0.4, 1.0)})
interact("door_sf_watch", "door", (6.55, 8.2, 1.2), 0.7)

# =====================================================================================
# RECORDS ROOM
# =====================================================================================
loc.zone("sf_records", "Records room", (-12.9, -6.9, 7.4, 14.4), 3.0, 512)
loc.shell(M["sec_floor"], M["sec_panel"], M["concrete_ceiling"], {"E": [(12.5, 13.5, 2.2)]})
# filing lockers in three rows; one has been emptied onto the floor
for i, y in enumerate((8.6, 10.5)):
    x0, w, d = -12.5, 3.6, 0.5
    loc.panel(f"rec_{i}_s", (x0, y - d / 2, 0), X, Z, w, 2.1, M["locker_front"], 0.6 * i)
    loc.panel(f"rec_{i}_n", (x0 + w, y + d / 2, 0), NX, Z, w, 2.1, M["locker_front"], 1.2 + 0.6 * i)
    st(L.quad(f"rec_{i}_top", [(x0, y - d / 2, 2.1), (x0 + w, y - d / 2, 2.1), (x0 + w, y + d / 2, 2.1), (x0, y + d / 2, 2.1)], M["steel_dark"], Z))
    for nm, x, n in (("w", x0, NX), ("e", x0 + w, X)):
        st(L.quad(f"rec_{i}_{nm}", [(x, y - d / 2, 0), (x, y + d / 2, 0), (x, y + d / 2, 2.1), (x, y - d / 2, 2.1)], M["steel_dark"], n))
    collide(x0 + w / 2, y, w, d)
interact("sf_files", "read", (-9.7, 10.15, 1.4), 0.8)
st(L.box("rec_drawer", (0.5, 0.62, 0.3), (-10.6, 10.95, 1.05), M["steel"], bevel=0.01))
st(L.box("rec_drawer_paper", (0.42, 0.5, 0.05), (-10.6, 10.95, 1.21), M["paper"], bevel=0))
for k in range(16):
    st(L.box(f"rpaper_{k}", (0.21, 0.3, 0.004), (-10.4 + rng.uniform(-0.9, 1.3), 11.6 + rng.uniform(-0.4, 0.9), 0.003 + k * 0.0012), M["paper"], (0, 0, rad(rng.uniform(0, 180))), 0))
# reading table and shredder
collide(-11.9, 13.3, 1.6, 0.8)
st(L.box("rec_table", (1.6, 0.8, 0.05), (-11.9, 13.3, 0.76), M["steel_dark"], bevel=0.01))
for x in (-12.62, -11.18):
    st(L.box(f"rec_leg_{x}", (0.05, 0.7, 0.74), (x, 13.3, 0.37), M["sec_panel"], bevel=0.005))
st(L.box("rec_folder", (0.32, 0.24, 0.03), (-11.7, 13.2, 0.8), M["hazard"], (0, 0, rad(12)), 0.003))
interact("sf_folder", "read", (-11.7, 13.15, 0.82), 0.3)
st(L.box("shredder", (0.42, 0.34, 0.62), (-9.9, 14.1, 0.31), M["steel_dark"], bevel=0.02))
st(L.box("shredder_head", (0.46, 0.38, 0.12), (-9.9, 14.1, 0.68), M["rubber"], bevel=0.02))
L.box("emit_amber_shred", (0.03, 0.005, 0.02), (-9.75, 13.905, 0.7), E["emit_amber"], bevel=0)
for k in range(14):
    st(L.box(f"shred_{k}", (0.012, 0.22, 0.004), (-9.9 + rng.uniform(-0.35, 0.35), 13.7 + rng.uniform(-0.2, 0.15), 0.004 + k * 0.001), M["paper"], (0, 0, rad(rng.uniform(0, 180))), 0))
collide(-9.9, 14.1, 0.5, 0.45)
interact("sf_shredder", "info", (-9.9, 13.95, 0.7), 0.4)
strip("rec_a", -8.0, 11.0, 2.96, 62, length=2.0)
strip("rec_b", -11.4, 12.2, 2.96, 44, along="x", length=1.4)
cove("rec", (-12.9, 7.8), (-12.9, 14.0), 2.82, X, 24)
L.point_light("light_rec_fill", (-10.4, 9.5, 2.5), L.srgb("#c9b0b0"), 9, 0.4)
L.empty("fx_dust_rec", (-9.9, 11.4, 1.5))
DOOR_REC = [L.box("door_rec_panel", (0.07, 0.98, 2.18), (-6.7, 13.0, 1.09), M["sec_panel"], bevel=0.012),
            L.box("door_rec_grip", (0.13, 0.05, 0.4), (-6.7, 13.3, 1.05), M["steel_dark"], bevel=0.01),
            L.box("door_rec_band", (0.08, 0.9, 0.1), (-6.7, 13.0, 1.62), M["steel_dark"], bevel=0)]
loc.doors.append({"id": "door_sf_records", "objects": DOOR_REC, "slide": (0.0, -1.02), "mode": "press", "collider": (-6.7, 13.0, 0.4, 1.0)})
interact("door_sf_records", "door", (-6.55, 13.0, 1.2), 0.7)
L.plane("sign_records", (0.9, 0.22), (-6.47, 13.0, 2.42), S["sign_lit"], (rad(90), 0, rad(90)))
L.plane("sign_watch", (0.9, 0.22), (6.47, 8.2, 2.42), S["sign_lit"], (rad(90), 0, rad(-90)))

# =====================================================================================
# HOLDING CELLS
# =====================================================================================
KY0, KY1, KH = 16.8, 26.0, 3.0
loc.zone("sf_cells", "Holding cells", (-5.6, 5.6, KY0, KY1), KH, 1024)
loc.shell(M["sec_floor"], M["sec_panel"], M["concrete_ceiling"], {"S": [(-0.9, 0.9, 2.4)], "N": [(-1.4, 1.4, 2.6)]},
          reveals=[("N", -1.4, 1.4, 2.6)])
FX = 1.6  # cell fronts
SPANS = [(17.0, 19.8), (20.0, 22.8), (23.0, 25.8)]
OPEN = {(-1, 1), (1, 0)}  # these two cells stand open
for s in (-1, 1):
    # partitions between the cells, and short returns at both ends
    for k, y in enumerate((16.9, 19.9, 22.9, 25.9)):
        w = 5.6 - FX
        st(L.box(f"cellwall_{s}_{k}", (w, 0.2, KH), (s * (FX + w / 2), y, KH / 2), M["sec_panel"], bevel=0))
        collide(s * (FX + w / 2), y, w, 0.2)
    for k, (y0, y1) in enumerate(SPANS):
        n = f"{s}_{k}"
        is_open = (s, k) in OPEN
        # front: a fixed pane, a door pane (slid aside when open), a head rail
        st(L.box(f"cell_head_{n}", (0.1, y1 - y0, 0.5), (s * FX, (y0 + y1) / 2, KH - 0.25), M["sec_panel"], bevel=0.01))
        st(L.box(f"cell_foot_{n}", (0.1, y1 - y0 - (1.0 if is_open else 0), 0.08), (s * FX, (y0 + y1) / 2 + (0.5 if is_open else 0), 0.04), M["steel_dark"], bevel=0.005))
        for y in (y0 + 0.02, y0 + 1.0, y1 - 0.02):
            st(L.box(f"cell_post_{n}_{y:.2f}", (0.08, 0.05, 2.5), (s * FX, y, 1.25), M["steel_dark"], bevel=0.005))
        a = y0 + 1.0 if is_open else y0
        loc.glass(L.quad(f"glass_cell_{n}", [(s * FX, a, 0.08), (s * FX, y1, 0.08), (s * FX, y1, 2.5), (s * FX, a, 2.5)], GLASS, (-s, 0, 0)))
        collide(s * FX, (a + y1) / 2, 0.12, y1 - a)
        lamp = E["emit_cyan"] if is_open else E["emit_red"]
        o = L.box(f"emit_{'cyan' if is_open else 'red'}_cell_{n}", (0.012, 0.34, 0.05), (s * (FX - 0.056), y0 + 0.5, 2.64), lamp, bevel=0)
        if not is_open:
            alarm(o)
        # a bunk, a light too bright to sleep under
        st(L.box(f"bunk_{n}", (2.0, 0.8, 0.1), (s * 4.45, y1 - 0.45, 0.48), M["sec_panel"], bevel=0.02))
        st(L.box(f"bunk_mat_{n}", (1.9, 0.72, 0.1), (s * 4.45, y1 - 0.45, 0.58), M["rubber"], bevel=0.03))
        collide(s * 4.45, y1 - 0.45, 2.0, 0.8)
        st(L.box(f"cell_unit_{n}", (0.4, 0.45, 0.8), (s * 5.36, y0 + 0.35, 0.4), M["steel"], bevel=0.03))
        collide(s * 5.36, y0 + 0.35, 0.45, 0.5)
        strip(f"cell_{n}", s * 3.6, (y0 + y1) / 2, 2.96, 32 if is_open else 17, along="x", length=1.2)
# cell 2, west: somebody was here
loc.panel("cell_tally", (-5.592, 20.75, 1.05), Y, Z, 1.2, 0.7, M["tally"])
loc.glass(L.plane("sign_wall", (1.5, 0.75), (-3.9, 20.006, 1.5), S["sign_print"], (rad(90), 0, rad(180))))
interact("sf_wall", "read", (-3.9, 20.15, 1.5), 0.7)
st(L.box("cell_blanket", (0.7, 0.66, 0.08), (-3.95, 22.35, 0.67), M["paper"], (0, 0, rad(8)), 0.03))
interact("sf_bunk", "info", (-4.3, 22.2, 0.7), 0.7)
interact("sf_cell_open", "info", (2.6, 18.6, 1.3), 0.8)
interact("sf_cell_shut", "info", (1.7, 21.9, 1.4), 0.7)
for i, (s, k) in enumerate([(s, k) for k in range(3) for s in (-1, 1)]):
    y0, y1 = SPANS[k]
    loc.glass(L.plane(f"sign_cell_{i + 1}", (0.3, 0.3), (s * (FX - 0.056), y1 - 0.3, 2.76), S["sign_print"], (rad(90), 0, rad(90 if s < 0 else -90))))
strip("cor_a", 0, 18.6, 2.96, 50, length=1.6)
strip("cor_b", 0, 21.4, 2.96, 0, length=1.6)
strip("cor_c", 0, 24.2, 2.96, 50, length=1.6)
for s in (-1, 1):
    alarm(L.box(f"emit_red_corridor_{s}", (0.02, 8.6, 0.014), (s * 1.53, 21.4, 0.012), E["emit_red"], bevel=0))
    alarm(L.area_light(f"light_corridor_{s}", (s * 1.42, 21.4, 0.06), (0, rad(180), 0), L.srgb(RED), 22, (0.05, 8.4)))
camera_arm("cells", 1.2, 25.96, 2.75, 0, -1)
st(L.box("cell_trolley", (0.5, 0.8, 0.9), (1.15, 24.9, 0.45), M["steel"], bevel=0.02))
collide(1.15, 24.9, 0.5, 0.8)
L.empty("fx_dust_cells", (0, 21.4, 1.5))
DOOR_CELLS = [L.box("door_cells_panel", (1.78, 0.14, 2.38), (0, 16.6, 1.19), M["steel"], bevel=0.02),
              L.box("door_cells_bar", (1.5, 0.22, 0.1), (0, 16.6, 1.05), M["steel_dark"], bevel=0.01),
              L.box("door_cells_stripe", (1.7, 0.15, 0.14), (0, 16.6, 2.05), M["hazard"], bevel=0)]
loc.doors.append({"id": "door_sf_cells", "objects": DOOR_CELLS, "slide": (1.85, 0.0), "mode": "hold", "collider": (0, 16.6, 1.8, 0.4)})
interact("door_sf_cells", "door", (0, 16.4, 1.2), 0.9)

# =====================================================================================
# THE KEY ROOM — where NEXUS decides who is allowed to do what
# =====================================================================================
loc.cur = loc.zones["sf_cells"]
interact("sf_keydoor", "locked", (0, 25.95, 1.3), 1.0)
loc.zone("sf_auth", "Key room", (-4.0, 4.0, 26.4, 32.4), 4.2, 512)
loc.shell(M["sec_floor"], M["sec_panel"], M["concrete_ceiling"], {"S": [(-1.4, 1.4, 2.6)]})
for s in (-1, 1):  # side lights beside the door
    st(L.box(f"key_post_{s}", (0.1, 0.24, 2.6), (s * 0.72, 26.2, 1.3), M["steel_dark"], bevel=0.01))
    st(L.box(f"key_jamb_{s}", (0.06, 0.24, 2.6), (s * 1.37, 26.2, 1.3), M["steel_dark"], bevel=0.01))
    x0, x1 = sorted((s * 0.77, s * 1.34))
    loc.glass(L.quad(f"glass_key_{s}", [(x0, 26.2, 0.05), (x1, 26.2, 0.05), (x1, 26.2, 2.6), (x0, 26.2, 2.6)], GLASS, NY))
    collide(s * 1.05, 26.2, 0.7, 0.3)
DOOR_KEY = [L.box("door_key_panel", (1.32, 0.12, 2.56), (0, 26.2, 1.28), M["steel_dark"], bevel=0.02),
            L.box("door_key_slot", (0.5, 0.14, 0.05), (0, 26.2, 1.5), M["rubber"], bevel=0),
            L.box("door_key_band", (1.2, 0.13, 0.1), (0, 26.2, 2.2), M["steel"], bevel=0)]
loc.doors.append({"id": "door_sf_key", "objects": DOOR_KEY, "slide": (0.0, -0.0001), "mode": "press", "collider": (0, 26.2, 1.4, 0.3)})
# the column, and the ring of keys around it
KC = (0.0, 29.8)
st(L.cylinder("key_plinth", 1.25, 0.24, (*KC, 0.12), M["steel_dark"], vertices=24))
st(L.cylinder("key_column", 0.42, 3.9, (*KC, 2.15), M["steel_dark"], vertices=6))
st(L.cylinder("key_crown", 0.95, 0.16, (*KC, 3.55), M["steel"], vertices=24))
collide(*KC, 2.3, 2.3)
for k in range(12):
    a = rad(k * 30)
    x, y = KC[0] + math.cos(a) * 0.82, KC[1] + math.sin(a) * 0.82
    L.box(f"emit_magenta_key_{k}", (0.012, 0.16, 0.42), (x, y, 1.62 + 0.09 * math.sin(k * 2.1)), E["emit_magenta"], (0, 0, a), 0)
    L.cable(f"unlit_keywire_{k}", [(x, y, 1.85), (x, y, 2.7), (x, y, 3.5)], 0.004, M["steel_dark"], 1)
for k in range(6):
    a = rad(k * 60 + 30)
    L.box(f"emit_magenta_col_{k}", (0.012, 0.03, 3.2), (KC[0] + math.cos(a) * 0.372, KC[1] + math.sin(a) * 0.372, 2.1), E["emit_magenta"], (0, 0, a), 0)
L.empty("fx_keys", (KC[0], KC[1] - 0.9, 1.7))
for x, y, w in ((-1.9, 28.2, 34), (1.9, 28.2, 34), (0, 31.6, 40), (0, 28.3, 26)):
    L.point_light(f"light_keys_{x}_{y}", (x, y, 1.9), L.srgb(MAGENTA), w, 0.4)
st(L.box("auth_console", (1.1, 0.45, 0.95), (-2.6, 28.0, 0.475), M["sec_panel"], (0, 0, rad(40)), 0.03))
st(L.box("auth_mon", (0.6, 0.05, 0.4), (-2.66, 28.07, 1.2), M["steel_dark"], (0, 0, rad(40)), 0.012))
L.plane("screen_nexus_auth", (0.54, 0.34), (-2.642, 28.049, 1.2), S["screen_nexus"], (rad(90), 0, rad(40)))
collide(-2.6, 28.0, 1.1, 0.5, rad(40))
interact("sf_auth_console", "info", (-2.5, 27.85, 1.1), 0.6)
for s in (-1, 1):
    strip(f"auth_{s}", s * 2.9, 29.6, 4.1, 26, length=2.0)
L.empty("fx_dust_auth", (0, 29.4, 1.8))

# =====================================================================================
# CALM — after the act: no alarm, nothing magenta, the coves in a quiet cyan
# =====================================================================================
CALM = "#7fdcff"
before_ = ALARM + [o for o in bpy.data.objects if o.name.startswith(("emit_magenta", "screen_nexus", "sign_lift"))]
after_ = []
for o in list(bpy.data.objects):
    if o.type != "LIGHT":
        continue
    magenta = o.name.startswith(("light_keys", "light_arch", "light_emblem"))
    if not (magenta or o in ALARM or o.name == "light_check_fill2"):
        continue
    if o not in before_:
        before_.append(o)
    if o.name.startswith(("light_emblem", "light_beacon")):
        continue  # these simply go out
    twin = o.copy()
    twin.data = o.data.copy()
    twin.name = f"calm_{o.name}"
    twin.data.color = L.srgb("#c9d4e8" if o.name == "light_check_fill2" else CALM)
    twin.data.energy = o.data.energy * (1.0 if o.name == "light_check_fill2" else 0.6 if magenta else 0.42)
    twin.hide_render = True
    bpy.context.collection.objects.link(twin)
    after_.append(twin)
loc.variants = [(z, "calm", after_, before_) for z in ("sf_gate", "sf_check", "sf_watch", "sf_records", "sf_cells", "sf_auth")]

# =====================================================================================
loc.bake_all()
for d in loc.door_meta:  # the key room's door sinks into the floor
    if d["id"] == "door_sf_key":
        d["slide"] = [0.0, -2.62, 0.0]
loc.export(
    "Gameplay data for security.glb, in three.js coordinates (x right, y up, z = -Blender y). Generated by tools/blender/security.py.",
    bench=[
        ((0, 1.1, 1.65), (0, 6.0, 1.5)), ((0, 4.8, 1.65), (0, 14.0, 1.8)), ((-0.9, 7.2, 1.62), (1.4, 16.0, 2.2)), ((0.9, 9.1, 1.62), (6.0, 12.0, 1.5)),
        ((3.4, 10.6, 1.62), (-5.5, 12.0, 1.6)), ((3.4, 14.0, 1.62), (-3.0, 7.5, 1.7)), ((0.0, 15.2, 1.62), (0.0, 22.0, 1.5)), ((0, 17.6, 1.62), (0, 28.0, 1.7)),
        ((0, 21.4, 1.62), (-4.2, 21.6, 1.2)), ((-2.6, 20.6, 1.62), (-4.6, 21.6, 1.1)), ((0, 22.6, 1.62), (0, 29.8, 1.8)), ((0.0, 18.0, 1.62), (0, 10.0, 1.5)),
        ((-3.0, 14.9, 1.62), (-7.0, 13.0, 1.4)), ((-7.6, 13.0, 1.62), (-11.5, 11.8, 1.2)), ((-8.0, 9.4, 1.62), (-10.5, 12.6, 1.1)), ((-4.0, 13.0, 1.62), (5.0, 10.0, 1.6)),
        ((-0.9, 9.1, 1.62), (5.0, 8.2, 1.5)), ((5.6, 8.2, 1.62), (10.0, 10.0, 1.4)), ((8.0, 8.8, 1.62), (12.6, 11.2, 1.6)), ((9.0, 12.4, 1.62), (2.0, 11.0, 1.5)),
    ],
)
