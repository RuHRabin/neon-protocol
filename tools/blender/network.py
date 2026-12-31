"""
NEON PROTOCOL — the Network District (M8b): six zones, baked, with gameplay metadata.

    python3 tools/blender/network.py [--samples 384] [--scale 1.0] [--out public/models/network]

Its own coordinate system: the player arrives in the lift at y = 0.9 and walks north. Blender
metres, X right, Y north, Z up:

    LIFT      x[ -1.3,  1.3]  y[ 0.0,  2.6]  the lift from the Security Facility
    STREET    x[ -4.5,  4.5]  y[ 3.0, 23.0]  open to the sky: stall, info kiosk, shut shops
    EXCHANGE  x[  4.9, 12.9]  y[ 6.0, 14.0]  the telephone exchange (east)
    SHOP      x[-11.9, -4.9]  y[12.4, 19.4]  a radio repair shop, seen through its window (west)
    JUNCTION  x[ -7.0,  7.0]  y[23.4, 35.4]  junction 8: every cable of the district ends here; open to the sky
    DEN       x[ -3.5,  3.5]  y[35.8, 41.0]  somebody's room: seen through bars, opened at the end of the act

Light (ART_BIBLE section 3): the city's own. Every colour comes from a sign, a stall or a window,
and there is a lot of dark between them. Magenta only where NEXUS is: one billboard over the junction.
The game adds the rain, the wet streaks under the signs, and the haze.

The "lit" variant (M8c) is street and junction at the end of the act: four dead street lamps are on again,
and the billboard is no longer NEXUS's.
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
ap.add_argument("--out", default="public/models/network")
ap.add_argument("--export-only", action="store_true", help="reuse the lightmaps already in --out: only for changes to parts that are not baked")
args = ap.parse_args(sys.argv[1:])

L.reset_scene(args.samples)
rad = math.radians
rng = random.Random(8)
loc = Location("network", args.out, args.samples, args.scale, args.export_only)
st, collide, interact = loc.st, loc.collide, loc.interact

M = {
    "asphalt": L.material("asphalt", (0.05, 0.053, 0.06), 0.4),
    "brick": L.material("brick", (0.12, 0.085, 0.075), 0.9),
    "concrete_wall": L.material("concrete_wall", (0.1, 0.103, 0.11), 0.92),
    "concrete_floor": L.material("concrete_floor", (0.09, 0.092, 0.1), 0.85),
    "concrete_ceiling": L.material("concrete_ceiling", (0.05, 0.052, 0.058), 0.95),
    "panel_wall": L.material("panel_wall", (0.2, 0.215, 0.235), 0.6),
    "steel": L.material("steel", (0.09, 0.1, 0.115), 0.5),
    "steel_dark": L.material("steel_dark", (0.035, 0.038, 0.045), 0.55),
    "rubber": L.material("rubber", (0.02, 0.021, 0.024), 0.9),
    "paper": L.material("paper", (0.55, 0.52, 0.45), 0.9),
    "wood": L.material("wood", (0.16, 0.095, 0.05), 0.75),
    "crate": L.material("crate", (0.16, 0.12, 0.08), 0.8),
    "tarp": L.material("tarp", (0.05, 0.09, 0.1), 0.85),
    "fabric": L.material("fabric", (0.13, 0.05, 0.045), 0.95),
    "hazard": L.material("hazard", (0.45, 0.28, 0.02), 0.7),
    "cork": L.material("cork", (0.2, 0.12, 0.06), 0.95),
    "shutter": L.material("shutter", (0.13, 0.14, 0.155), 0.55),
    "frame_block": L.material("frame_block", (0.17, 0.165, 0.15), 0.7),
}
HEX = {"warm": "#ffc070", "amber": "#ffb020", "orange": "#ff7a2a", "green": "#46ffa0", "blue": "#4f8dff", "cyan": "#22e3ff", "cold": "#dfe9ff", "magenta": "#ff2e88", "red": "#ff3a2a"}
E = {k: L.material(f"emit_{k}", (0, 0, 0), emission=L.srgb(v), strength=7) for k, v in HEX.items()}
S = {k: L.material(f"sign_{k}", (0, 0, 0), emission=L.srgb(v), strength=2.6) for k, v in HEX.items()}
S["print"] = L.material("sign_print", (0.3, 0.3, 0.3), 0.8)
SC = {
    "login": L.material("screen_login", (0, 0, 0), emission=L.srgb(HEX["cyan"]), strength=2.2),
    "code": L.material("screen_code", (0, 0, 0), emission=L.srgb(HEX["green"]), strength=1.2),
    "nexus": L.material("screen_nexus", (0, 0, 0), emission=L.srgb(HEX["magenta"]), strength=2.0),
    "dead": L.material("screen_dead", (0.01, 0.012, 0.015), 0.15),
}
GLASS = L.material("glass", (0.5, 0.6, 0.7), 0.05)
Z, X, Y, NX, NY = (0, 0, 1), (1, 0, 0), (0, 1, 0), (-1, 0, 0), (0, -1, 0)
SOUTH, NORTH, WEST, EAST = (rad(90), 0, 0), (rad(90), 0, rad(180)), (rad(90), 0, rad(-90)), (rad(90), 0, rad(90))
count = {}


def glow(color, x, y, z, watts, radius=0.25, lit=None):
    """A lamp: its light in the bake, and a marker (fx_glow_<colour>_<n>) for the halo and the wet streak below it."""
    n = count[color] = count.get(color, 0) + 1
    L.empty(f"fx_glow_{color}_{n}", (x, y, z))
    if watts:
        L.point_light(f"light_{color}_{n}", lit or (x, y, z), L.srgb(HEX[color]), watts, radius)


def sign(name, color, size, pos, rot, watts, out=0.45):
    """A lit sign: the game writes on it (signs.ts). Its light stands a little in front."""
    L.plane(f"sign_{name}", size, pos, S[color], rot)
    face = {SOUTH: NY, NORTH: Y, WEST: NX, EAST: X}[rot]
    glow(color, pos[0] + face[0] * 0.05, pos[1] + face[1] * 0.05, pos[2], watts, 0.3, (pos[0] + face[0] * out, pos[1] + face[1] * out, pos[2] - 0.1))


def blade(name, color, w, h, x, y, z, watts):
    """A sign standing out from a wall, read from both ends of the street."""
    st(L.box(f"blade_{name}", (w + 0.1, 0.12, h + 0.1), (x, y, z), M["steel_dark"], bevel=0.02))
    for s, rot in ((-1, SOUTH), (1, NORTH)):
        L.plane(f"sign_{name}{'' if s < 0 else '_b'}", (w, h), (x, y + s * 0.068, z), S[color], rot)
        L.point_light(f"light_blade_{name}_{s}", (x, y + s * 0.6, z), L.srgb(HEX[color]), watts, 0.35)
    glow(color, x, y - 0.1, z, 0)


def open_sky():
    """Takes the ceiling off the current zone: the sky is the game's background."""
    objs = loc.cur.layers[""]["objects"]
    for o in list(objs):
        if o.name == f"{loc.cur.id}_ceiling":
            objs.remove(o)
            bpy.data.objects.remove(o)


def window(name, x, y, z, w, h, side, lit=None, watts=0):
    """A window in a facade. side: which way it looks (SOUTH…). lit: the colour of whoever is still up."""
    n = {SOUTH: NY, NORTH: Y, WEST: NX, EAST: X}[side]
    along = 0 if n[0] == 0 else 1
    size = lambda a, b, c: (a, b, c) if along == 0 else (b, a, c)
    st(L.box(f"win_{name}_frame", size(w + 0.16, 0.08, h + 0.16), (x + n[0] * 0.04, y + n[1] * 0.04, z), M["steel_dark"], bevel=0.01))
    st(L.box(f"win_{name}_sill", size(w + 0.3, 0.2, 0.06), (x + n[0] * 0.1, y + n[1] * 0.1, z - h / 2 - 0.1), M["concrete_wall"], bevel=0.01))
    if lit:
        L.plane(f"emit_{lit}_win_{name}", (w, h), (x + n[0] * 0.085, y + n[1] * 0.085, z), E[lit] if lit != "warm" else S["warm"], side)
        if watts:
            L.point_light(f"light_win_{name}", (x + n[0] * 0.6, y + n[1] * 0.6, z), L.srgb(HEX[lit]), watts, 0.4)
    else:
        L.plane(f"screen_dead_win_{name}", (w, h), (x + n[0] * 0.085, y + n[1] * 0.085, z), SC["dead"], side)


def strip(name, x, y, z, watts, along="y", length=1.4, color="cold"):
    rot = (0, 0, 0 if along == "y" else rad(90))
    st(L.box(f"frame_{name}", (0.2, length + 0.1, 0.05), (x, y, z + 0.03), M["steel_dark"], rot, 0.006))
    L.box(f"emit_{color}_{name}", (0.1, length, 0.02), (x, y, z - 0.006), E[color], rot, 0)
    L.empty(f"fx_strip_{name}", (x, y, z - 0.02))
    L.area_light(f"light_strip_{name}", (x, y, z - 0.035), rot, L.srgb(HEX[color]), watts, (0.1, length))


LATE = {"nd_street": [], "nd_junction": []}  # lights that are off until the end of the act


def late(o):
    """Glows only once the story switches it on: exported, not part of the first bake."""
    o.hide_render = True
    return o


def street_lamp(k, x, y, zone, on=False):
    """A lamp post with its arm over the road. Off: it can be lit later (emit_warm_late_lamp_*, fx_late_*)."""
    s = 1 if x > 0 else -1
    st(L.cylinder(f"lamp_{k}", 0.055, 4.4, (x, y, 2.2), M["steel_dark"], vertices=10))
    st(L.box(f"lamp_arm_{k}", (1.2, 0.07, 0.07), (x - s * 0.55, y, 4.36), M["steel_dark"], bevel=0.01))
    st(L.box(f"lamp_head_{k}", (0.6, 0.2, 0.09), (x - s * 1.1, y, 4.34), M["steel_dark"], bevel=0.02))
    collide(x, y, 0.16, 0.16)
    color = "cold" if on else "warm"
    head = L.box(f"emit_cold_lamp_{k}" if on else f"emit_warm_late_lamp_{k}", (0.5, 0.13, 0.02), (x - s * 1.1, y, 4.29), E[color], bevel=0)
    light = L.area_light(f"light_lamp_{k}", (x - s * 1.1, y, 4.26), (0, 0, 0), L.srgb(HEX[color]), 210 if on else 330, (0.5, 0.2))
    if on:
        glow("cold", x - s * 1.1, y, 4.27, 0)
    else:
        L.empty(f"fx_late_{k}", (x - s * 1.1, y, 4.27))
        LATE[zone] += [late(head), late(light)]


def pipe(name, x, y, z0, z1, r=0.05, mat="steel"):
    st(L.cylinder(f"pipe_{name}", r, z1 - z0, (x, y, (z0 + z1) / 2), M[mat], vertices=10))


def aircon(name, x, y, z, side):
    n = {WEST: NX, EAST: X}[side]
    st(L.box(f"ac_{name}", (0.4, 0.85, 0.6), (x + n[0] * 0.24, y, z), M["steel"], bevel=0.03))
    st(L.cylinder(f"ac_fan_{name}", 0.22, 0.02, (x + n[0] * 0.45, y, z), M["steel_dark"], (0, rad(90), 0), vertices=14))
    st(L.box(f"ac_foot_{name}", (0.45, 0.7, 0.04), (x + n[0] * 0.22, y, z - 0.33), M["steel_dark"], bevel=0))


# =====================================================================================
# LIFT
# =====================================================================================
loc.zone("nd_lift", "Lift", (-1.3, 1.3, 0.0, 2.6), 2.5, 256)
loc.shell(M["rubber"], M["panel_wall"], M["panel_wall"], {"N": [(-0.75, 0.75, 2.2)]}, reveals=[("N", -0.75, 0.75, 2.2)])
for s in (-1, 1):
    st(L.box(f"lift_rail_{s}", (0.05, 2.0, 0.05), (s * 1.24, 1.2, 0.95), M["steel"], bevel=0.015))
st(L.box("lift_panel", (0.05, 0.34, 0.7), (1.27, 2.1, 1.3), M["steel_dark"], bevel=0.01))
for k in range(3):
    L.box(f"emit_{'amber' if k == 2 else 'cold'}_lift_{k}", (0.01, 0.05, 0.05), (1.242, 2.1, 1.12 + k * 0.17), E["amber" if k == 2 else "cold"], bevel=0)
L.plane("sign_liftmirror", (1.7, 1.1), (0, 0.012, 1.55), S["print"], NORTH)
strip("lift", 0, 1.3, 2.46, 26, length=1.2)
interact("nd_exit", "info", (1.1, 2.0, 1.3), 0.7)
interact("nd_liftwall", "read", (0, 0.1, 1.5), 0.7)
L.empty("spawn", (0, 0.95, 0))
DOOR_LIFT = [L.box("door_nd_leaf", (1.48, 0.06, 2.18), (0, 2.8, 1.09), M["steel"], bevel=0.01),
             L.box("door_nd_line", (0.02, 0.08, 2.1), (0, 2.8, 1.09), M["steel_dark"], bevel=0),
             L.box("door_nd_stripe", (1.4, 0.075, 0.1), (0, 2.8, 1.5), M["hazard"], bevel=0)]
loc.doors.append({"id": "door_nd_lift", "objects": DOOR_LIFT, "slide": (1.52, 0.0), "mode": "press", "collider": (0, 2.8, 1.5, 0.4)})
interact("door_nd_lift", "door", (0, 2.65, 1.2), 0.8)

# =====================================================================================
# THE STREET
# =====================================================================================
SX, SY0, SY1, SH = 4.5, 3.0, 23.0, 9.0
loc.zone("nd_street", "Cable Street", (-SX, SX, SY0, SY1), SH, 1024)
loc.shell(M["asphalt"], M["brick"], M["concrete_ceiling"], {
    "S": [(-0.75, 0.75, 2.2)],
    "E": [(9.0, 10.0, 2.2)],
    "W": [(14.0, 15.0, 2.2), (15.7, 18.9, 2.4)],
    "N": [(-3.4, 3.4, 4.6)],
}, reveals=[("E", 9.0, 10.0, 2.2), ("W", 14.0, 15.0, 2.2), ("W", 15.7, 18.9, 2.4), ("N", -3.4, 3.4, 4.6)])
open_sky()
# kerbs and a gutter down each side
for s in (-1, 1):
    st(L.box(f"kerb_{s}", (0.18, 19.8, 0.1), (s * 3.15, 13.0, 0.05), M["concrete_wall"], bevel=0.02))
    st(L.box(f"gutter_{s}", (0.22, 19.8, 0.006), (s * 2.93, 13.0, 0.003), M["steel_dark"], bevel=0))
# the lift head: a concrete box with a cold lamp
st(L.box("lifthead", (2.6, 0.24, 3.1), (0, 3.12, 1.55 + 2.2), M["concrete_wall"], bevel=0.02))
for s in (-1, 1):
    st(L.box(f"lifthead_{s}", (0.55, 0.24, 2.3), (s * 1.03, 3.12, 1.15), M["concrete_wall"], bevel=0.02))
    collide(s * 1.03, 3.12, 0.55, 0.26)
sign("lift", "cold", (1.2, 0.3), (0, 3.25, 2.5), NORTH, 40)
# --- noodle stall, west: the only place that smells of anything
NY0, NY1 = 6.0, 9.4
st(L.box("stall_counter", (0.6, NY1 - NY0, 1.02), (-2.7 - 0.1, (NY0 + NY1) / 2, 0.51), M["wood"], bevel=0.02))
st(L.box("stall_top", (0.78, NY1 - NY0 + 0.1, 0.05), (-2.8, (NY0 + NY1) / 2, 1.05), M["steel"], bevel=0.01))
collide(-2.8, (NY0 + NY1) / 2, 0.7, NY1 - NY0)
st(L.box("stall_back", (0.5, NY1 - NY0, 0.9), (-4.22, (NY0 + NY1) / 2, 0.45), M["steel"], bevel=0.02))
collide(-3.8, NY0 - 0.05, 1.4, 0.12)
collide(-3.8, NY1 + 0.05, 1.4, 0.12)
for y in (NY0 - 0.05, NY1 + 0.05):
    st(L.box(f"stall_side_{y}", (1.4, 0.06, 2.3), (-3.8, y, 1.15), M["wood"], bevel=0.01))
    st(L.box(f"stall_post_{y}", (0.07, 0.07, 2.6), (-2.42, y, 1.3), M["steel_dark"], bevel=0.01))
st(L.box("stall_awning", (2.6, NY1 - NY0 + 0.7, 0.05), (-3.25, (NY0 + NY1) / 2, 2.62), M["fabric"], (0, rad(9), 0), 0.01))
for k in range(4):
    y = NY0 + 0.45 + k * 0.83
    st(L.cylinder(f"stool_{k}", 0.17, 0.06, (-2.0, y, 0.68), M["fabric"], vertices=14))
    st(L.cylinder(f"stool_leg_{k}", 0.03, 0.66, (-2.0, y, 0.33), M["steel"], vertices=8))
    collide(-2.0, y, 0.3, 0.3)
st(L.cylinder("pot", 0.24, 0.36, (-4.2, 7.0, 1.08), M["steel"], vertices=18))
st(L.cylinder("pot_b", 0.2, 0.26, (-4.2, 7.7, 1.03), M["steel_dark"], vertices=18))
L.empty("fx_steam", (-4.15, 7.0, 1.35))
for k in range(5):
    st(L.cylinder(f"bowl_{k}", 0.09, 0.06, (-2.75 + rng.uniform(-0.12, 0.12), 6.5 + k * 0.55, 1.105), M["paper"], vertices=12))
st(L.box("till", (0.3, 0.34, 0.24), (-2.86, 9.05, 1.2), M["steel_dark"], bevel=0.02))
L.plane("screen_code_till", (0.26, 0.16), (-2.86, 8.875, 1.23), SC["code"], SOUTH)
for y in (6.6, 7.7, 8.8):  # paper lamps under the awning
    st(L.box(f"lampcap_{y}", (0.16, 0.16, 0.03), (-2.75, y, 2.36), M["steel_dark"], bevel=0.005))
    L.cylinder(f"emit_warm_lamp_{y}", 0.1, 0.22, (-2.75, y, 2.22), E["warm"], vertices=12)
    glow("warm", -2.75, y, 2.22, 34, 0.12, (-2.75, y, 2.0))
sign("noodles", "orange", (2.6, 0.62), (-1.86, (NY0 + NY1) / 2, 2.95), EAST, 90)
st(L.box("noodles_frame", (0.08, 2.75, 0.76), (-1.92, (NY0 + NY1) / 2, 2.95), M["steel_dark"], bevel=0.02))
interact("nd_noodles", "info", (-2.6, 7.4, 1.15), 0.9)
interact("nd_menu", "read", (-2.7, 9.0, 1.3), 0.4)
# --- the radio shop's front, west
loc.glass(L.quad("glass_shop", [(-4.7, 15.7, 0.85), (-4.7, 18.9, 0.85), (-4.7, 18.9, 2.4), (-4.7, 15.7, 2.4)], GLASS, X))
st(L.box("shop_sill", (0.4, 3.2, 0.85), (-4.7, 17.3, 0.425), M["wood"], bevel=0.01))
for y in (16.75, 17.85):
    st(L.box(f"shop_mullion_{y}", (0.07, 0.05, 1.55), (-4.7, y, 1.62), M["wood"], bevel=0.005))
collide(-4.7, 17.3, 0.4, 3.2)
st(L.box("shop_awning", (1.1, 3.6, 0.04), (-4.0, 17.3, 2.75), M["tarp"], (0, rad(16), 0), 0.01))
st(L.box("radio_frame", (0.1, 3.3, 0.7), (-4.44, 16.6, 3.35), M["steel_dark"], bevel=0.02))
sign("radio", "green", (3.1, 0.56), (-4.38, 16.6, 3.35), EAST, 120)
interact("nd_shopwindow", "info", (-4.4, 17.3, 1.5), 0.9)
# --- the exchange's front, east
st(L.box("exch_porch", (0.7, 1.7, 0.08), (4.2, 9.5, 2.45), M["concrete_wall"], bevel=0.01))
blade("exchange", "blue", 0.55, 2.6, 4.02, 7.9, 4.2, 110)
st(L.box("exch_plate", (0.03, 0.5, 0.34), (4.485, 10.4, 1.6), M["steel"], bevel=0.005))
interact("nd_plate", "read", (4.4, 10.4, 1.6), 0.4)
# --- the city information kiosk, east side: the first machine
st(L.box("kiosk", (0.55, 0.95, 2.1), (3.75, 13.2, 1.05), M["steel"], bevel=0.05))
st(L.box("kiosk_hood", (0.8, 1.1, 0.07), (3.66, 13.2, 2.14), M["steel_dark"], bevel=0.02))
st(L.box("kiosk_shelf", (0.3, 0.8, 0.05), (3.36, 13.2, 1.0), M["steel_dark"], (0, rad(-14), 0), 0.01))
L.plane("screen_login_kiosk", (0.74, 0.46), (3.468, 13.2, 1.42), SC["login"], WEST)
L.plane("sign_info", (0.84, 0.2), (3.468, 13.2, 1.92), S["cyan"], WEST)
glow("cyan", 3.4, 13.2, 1.45, 26, 0.2, (3.05, 13.2, 1.45))
collide(3.72, 13.2, 0.62, 1.0)
interact("nd_kiosk_terminal", "terminal", (3.4, 13.2, 1.3), 0.6)
# --- vending machine, crates, a delivery cart that stopped where it was
st(L.box("vend", (0.75, 0.95, 1.95), (4.1, 5.3, 0.975), M["steel_dark"], bevel=0.03))
L.plane("sign_vend", (0.8, 1.5), (3.718, 5.3, 1.1), S["blue"], WEST)
glow("blue", 3.65, 5.3, 1.1, 46, 0.4, (3.3, 5.3, 1.1))
collide(4.1, 5.3, 0.8, 1.0)
interact("nd_vending", "info", (3.7, 5.3, 1.2), 0.6)
st(L.box("cart_body", (1.0, 1.7, 0.85), (2.1, 19.4, 0.72), M["shutter"], (0, 0, rad(12)), 0.08))
st(L.box("cart_lid", (0.92, 1.1, 0.06), (2.08, 19.5, 1.17), M["hazard"], (0, 0, rad(12)), 0.02))
for sx in (-0.42, 0.42):
    for sy in (-0.55, 0.55):
        p = turn((2.1, 19.4, 0), (0, 0, 12)) @ Vector((sx, sy, 0.17))
        st(L.cylinder(f"cart_wheel_{sx}_{sy}", 0.17, 0.1, tuple(p), M["rubber"], (0, rad(90), rad(12)), vertices=14))
L.box("emit_amber_cart", (0.3, 0.03, 0.05), (2.28, 18.58, 0.8), E["amber"], (0, 0, rad(12)), 0)
collide(2.1, 19.4, 1.1, 1.75, rad(12))
interact("nd_cart", "info", (2.1, 18.9, 0.9), 0.7)
for k, (x, y, s) in enumerate(((-3.95, 10.6, 0.7), (-3.95, 11.4, 0.55), (-3.9, 10.75, 0.45), (3.95, 21.9, 0.75), (3.3, 22.2, 0.55))):
    z = s / 2 if k != 2 else 0.7 + s / 2
    st(L.box(f"crate_{k}", (s, s, s), (x, y, z), M["crate"], (0, 0, rad(rng.uniform(-12, 12))), 0.02))
    if k != 2:
        collide(x, y, s, s)
# --- shut shops: roller shutters set into the walls
for k, (side, y, w, h) in enumerate(((1, 17.0, 2.6, 2.4), (1, 20.4, 2.2, 2.4), (-1, 21.2, 2.4, 2.4), (-1, 4.5, 1.6, 2.2), (-1, 12.3, 1.3, 2.2))):
    x = side * 4.47
    st(L.box(f"shutter_{k}", (0.06, w, h), (x, y, h / 2), M["shutter"], bevel=0.005))
    st(L.box(f"shutter_box_{k}", (0.3, w + 0.16, 0.32), (side * 4.35, y, h + 0.16), M["steel_dark"], bevel=0.02))
interact("nd_shutters", "read", (4.35, 17.0, 1.4), 0.8)
# --- notices, the drain, a bench at the end
st(L.box("board_frame", (0.05, 1.7, 1.2), (4.47, 15.1 - 0.35, 1.7), M["wood"], bevel=0.01))
loc.glass(L.plane("sign_notices", (1.56, 1.06), (4.435, 14.75, 1.7), S["print"], WEST))
interact("nd_board", "read", (4.35, 14.75, 1.7), 0.6)
st(L.cylinder("manhole", 0.42, 0.012, (0.9, 11.2, 0.006), M["steel"], vertices=22))
interact("nd_drain", "info", (0.9, 11.2, 0.1), 0.6)
st(L.box("bench", (0.45, 1.7, 0.07), (-3.9, 20.0 - 0.6, 0.46), M["wood"], bevel=0.015))
for y in (18.8, 20.0):
    st(L.box(f"bench_leg_{y}", (0.4, 0.07, 0.43), (-3.9, y, 0.215), M["steel_dark"], bevel=0.005))
collide(-3.9, 19.4, 0.5, 1.75)
# --- upper floors: windows (most of them dark), air conditioners, pipes, a balcony
for k, (x, y, z, lit, w) in enumerate((
        (-4.5, 5.2, 4.9, None, 0), (-4.5, 8.0, 5.0, "warm", 60), (-4.5, 11.4, 4.9, None, 0), (-4.5, 14.4, 5.6, None, 0), (-4.5, 18.4, 5.6, "warm", 46), (-4.5, 21.4, 5.2, None, 0),
        (4.5, 5.0, 4.4, None, 0), (4.5, 11.6, 5.0, None, 0), (4.5, 14.8, 5.0, "warm", 60), (4.5, 18.2, 4.8, None, 0), (4.5, 21.4, 5.0, None, 0),
        (-4.5, 6.6, 7.6, None, 0), (-4.5, 12.8, 7.7, None, 0), (4.5, 9.8, 7.6, None, 0), (4.5, 16.6, 7.6, "warm", 0))):
    window(str(k), x, y, z, 1.1, 1.3, EAST if x < 0 else WEST, lit, w)
for k, (x, y, z) in enumerate(((-4.5, 9.9, 4.6), (4.5, 13.2, 4.4), (4.5, 19.8, 4.3), (-4.5, 20.0, 4.7))):
    aircon(str(k), x, y, z, EAST if x < 0 else WEST)
for k, (x, y, z0, z1, r) in enumerate(((-4.4, 5.9 - 0.2, 0, 9, 0.06), (-4.4, 13.4, 0, 9, 0.05), (4.4, 11.1, 0, 9, 0.06), (4.4, 18.75, 0, 9, 0.05), (4.4, 6.4, 0, 3.6, 0.04))):
    pipe(str(k), x, y, z0, z1, r)
st(L.box("balcony", (1.0, 3.0, 0.12), (4.0, 14.8, 4.0), M["concrete_wall"], bevel=0.01))
for k in range(7):
    st(L.box(f"balcony_bar_{k}", (0.03, 0.03, 0.9), (3.54, 13.4 + k * 0.467, 4.5), M["steel_dark"], bevel=0))
st(L.box("balcony_rail", (0.05, 3.0, 0.05), (3.54, 14.8, 4.96), M["steel_dark"], bevel=0.005))
st(L.box("washing", (0.02, 1.1, 0.8), (3.5, 14.5, 4.55), M["tarp"], bevel=0))
blade("hotel", "red", 0.6, 2.8, -4.0, 20.7, 5.4, 90)
# street lamps: the one by the lift works
street_lamp(0, 3.45, 7.1, "nd_street", on=True)
street_lamp(1, -3.45, 12.4, "nd_street")
street_lamp(2, 3.45, 18.75, "nd_street")
interact("nd_lamp", "info", (-3.45, 12.4, 1.4), 0.4)
# cables from house to house
for k, (y, z, sag) in enumerate(((5.6, 6.6, 0.5), (10.4, 7.2, 0.7), (10.9, 6.2, 0.4), (15.6, 7.0, 0.6), (19.0, 6.4, 0.5), (22.2, 7.4, 0.6))):
    L.cable(f"unlit_wire_{k}", [(-4.5, y, z), (0, y + 0.3, z - sag), (4.5, y + rng.uniform(-0.8, 0.8), z + rng.uniform(-0.3, 0.3))], 0.018, M["rubber"], 6)
for y in (8.0, 17.0):
    L.point_light(f"light_haze_{y}", (0, y, 6.5), L.srgb("#7f95b8"), 170, 1.2)
L.empty("fx_haze_street", (0, 13, 2))
L.camera("Cam_StyleFrame", (0.7, 4.6, 1.6), (-0.7, 16.0, 2.75), fov_deg=66)

# =====================================================================================
# THE TELEPHONE EXCHANGE
# =====================================================================================
loc.zone("nd_exchange", "Telephone exchange", (4.9, 12.9, 6.0, 14.0), 3.2, 512)
loc.shell(M["concrete_floor"], M["concrete_wall"], M["concrete_ceiling"], {"W": [(9.0, 10.0, 2.2)]})
for i, y in enumerate((7.35, 11.35, 13.1)):  # distribution frames: every line in the district, by hand
    x0, w, d = 7.6, 4.8, 0.4
    loc.panel(f"mdf_{i}_s", (x0, y - d / 2, 0), X, Z, w, 2.1, M["frame_block"], 0.6 * i)
    loc.panel(f"mdf_{i}_n", (x0 + w, y + d / 2, 0), NX, Z, w, 2.1, M["frame_block"], 1.0 + 0.6 * i)
    st(L.quad(f"mdf_{i}_top", [(x0, y - d / 2, 2.1), (x0 + w, y - d / 2, 2.1), (x0 + w, y + d / 2, 2.1), (x0, y + d / 2, 2.1)], M["steel_dark"], Z))
    for nm, x, n in (("w", x0, NX), ("e", x0 + w, X)):
        st(L.quad(f"mdf_{i}_{nm}", [(x, y - d / 2, 0), (x, y + d / 2, 0), (x, y + d / 2, 2.1), (x, y - d / 2, 2.1)], M["steel_dark"], n))
    collide(x0 + w / 2, y, w, d)
interact("nd_frames", "info", (9.6, 7.6, 1.4), 1.0)
# the router's rack, by the east wall, with its console
st(L.box("rack", (0.8, 0.7, 2.0), (12.4, 9.6, 1.0), M["steel_dark"], bevel=0.02))
for k in range(5):
    st(L.box(f"rack_unit_{k}", (0.03, 0.6, 0.16), (11.99, 9.6, 0.6 + k * 0.27), M["steel"], bevel=0.005))
    for j in range(6):
        c = "green" if (k + j) % 4 else "amber"
        L.box(f"emit_{c}_led_{k}_{j}", (0.008, 0.02, 0.02), (11.97, 9.36 + j * 0.08, 0.64 + k * 0.27), E[c], bevel=0)
collide(12.4, 9.6, 0.85, 0.75)
glow("green", 11.9, 9.6, 1.2, 10, 0.2, (11.6, 9.6, 1.2))
interact("nd_rack", "info", (12.0, 9.6, 1.3), 0.6)
st(L.box("exch_desk", (0.75, 2.2, 0.05), (5.95 + 0.1, 12.2, 0.76), M["wood"], bevel=0.01))
for y in (11.2, 13.2):
    st(L.box(f"exch_leg_{y}", (0.65, 0.05, 0.74), (6.05, y, 0.37), M["steel_dark"], bevel=0.005))
collide(5.6, 12.2, 1.6, 2.2)
st(L.box("exch_mon", (0.05, 0.62, 0.42), (5.85, 12.0, 1.13), M["steel_dark"], bevel=0.012))
st(L.box("exch_monfoot", (0.18, 0.2, 0.14), (5.85, 12.0, 0.85), M["steel_dark"], bevel=0.01))
L.plane("screen_login_exchange", (0.56, 0.35), (5.88, 12.0, 1.13), SC["login"], EAST)
st(L.box("exch_kbd", (0.16, 0.42, 0.02), (6.2, 12.0, 0.795), M["rubber"], bevel=0.004))
glow("cyan", 5.95, 12.0, 1.13, 9, 0.2, (6.3, 12.0, 1.2))
interact("nd_exchange_terminal", "terminal", (6.15, 12.0, 1.1), 0.6)
st(L.box("logbook", (0.3, 0.22, 0.03), (6.1, 12.85, 0.8), M["hazard"], (0, 0, rad(14)), 0.004))
interact("nd_logbook", "read", (6.15, 12.85, 0.82), 0.3)
loc.glass(L.plane("sign_netmap", (2.3, 1.3), (6.45, 6.012, 1.75), S["print"], NORTH))
interact("nd_map", "read", (6.45, 6.15, 1.7), 0.9)
st(L.box("handset", (0.16, 0.34, 0.5), (4.98, 8.3, 1.5), M["rubber"], bevel=0.02))
interact("nd_phone", "info", (5.05, 8.3, 1.5), 0.4)
for k in range(5):  # trays of cable over the frames
    L.cable(f"unlit_tray_{k}", [(6.6 + k * 0.1, 7.35, 2.9), (6.7 + k * 0.1, 10.5, 2.75), (6.6 + k * 0.1, 13.4, 2.9)], 0.03, M["rubber"], 4)
strip("exch_a", 9.6, 9.4, 3.14, 165, along="x", length=2.0)
strip("exch_b", 6.4, 11.6, 3.14, 92, length=1.4)
strip("exch_c", 6.4, 7.6, 3.14, 60, length=1.0)
L.point_light("light_exch_fill", (9.5, 12.2, 2.6), L.srgb("#b8c6de"), 34, 0.5)
L.point_light("light_exch_fill2", (10.0, 6.5, 2.6), L.srgb("#b8c6de"), 14, 0.4)
DOOR_EXCH = [L.box("door_exch_panel", (0.07, 0.98, 2.18), (4.7, 9.5, 1.09), M["steel"], bevel=0.012),
             L.box("door_exch_grip", (0.15, 0.05, 0.4), (4.7, 9.15, 1.05), M["steel_dark"], bevel=0.01),
             L.box("door_exch_band", (0.08, 0.9, 0.12), (4.7, 9.5, 1.6), M["hazard"], bevel=0)]
loc.doors.append({"id": "door_nd_exchange", "objects": DOOR_EXCH, "slide": (0.0, 1.02), "mode": "press", "collider": (4.7, 9.5, 0.4, 1.0)})
interact("door_nd_exchange", "door", (4.55, 9.5, 1.2), 0.7)

# =====================================================================================
# THE RADIO SHOP
# =====================================================================================
loc.zone("nd_shop", "Radio shop", (-11.9, -4.9, 12.4, 19.4), 3.0, 512)
loc.shell(M["wood"], M["concrete_wall"], M["concrete_ceiling"], {"E": [(14.0, 15.0, 2.2), (15.7, 18.9, 2.4)]})


def radio(name, x, y, z, w, rot, lit=None):
    m = turn((x, y, z), (0, 0, rot))
    e = tuple(m.to_euler())
    st(L.box(f"{name}_case", (w, 0.2, w * 0.62), tuple(m @ Vector((0, 0, w * 0.31))), M[rng.choice(["wood", "steel", "shutter"])], e, 0.02))
    st(L.cylinder(f"{name}_speaker", w * 0.2, 0.012, tuple(m @ Vector((-w * 0.2, -0.105, w * 0.33))), M["rubber"], (rad(90), 0, rad(rot)), vertices=14))
    if lit:
        L.box(f"emit_{lit}_{name}", (w * 0.34, 0.006, 0.03), tuple(m @ Vector((w * 0.22, -0.103, w * 0.46))), E[lit], e, 0)
    else:
        late(L.box(f"emit_amber_late_dial_{name}", (w * 0.34, 0.006, 0.03), tuple(m @ Vector((w * 0.22, -0.103, w * 0.46))), E["amber"], e, 0))


for i, z in enumerate((0.55, 1.1, 1.65, 2.2)):  # shelves of radios along the west wall
    st(L.box(f"shelf_{i}", (0.4, 5.6, 0.04), (-11.68, 15.9, z), M["wood"], bevel=0.005))
    for k in range(6):
        if rng.random() < 0.85:
            radio(f"radio_{i}_{k}", -11.68, 13.6 + k * 0.92 + rng.uniform(-0.1, 0.1), z + 0.02, rng.uniform(0.42, 0.6), 90, {5: "amber", 9: "green", 14: "amber", 20: "amber"}.get(i * 6 + k))
for y in (13.1, 18.7):
    st(L.box(f"shelf_side_{y}", (0.42, 0.04, 2.4), (-11.68, y, 1.2), M["wood"], bevel=0.005))
collide(-11.68, 15.9, 0.45, 5.7)
interact("nd_radios", "info", (-11.4, 15.9, 1.4), 1.2)
st(L.box("bench_top", (0.9, 3.0, 0.06), (-8.6, 17.4, 0.9), M["wood"], bevel=0.01))  # the repair bench
for sx in (-0.35, 0.35):
    for y in (16.05, 18.75):
        st(L.box(f"bench_post_{sx}_{y}", (0.07, 0.07, 0.88), (-8.6 + sx, y, 0.44), M["steel_dark"], bevel=0.005))
collide(-8.6, 17.4, 0.95, 3.05)
st(L.box("shop_mon", (0.62, 0.05, 0.42), (-8.6, 16.5, 1.27), M["steel_dark"], (0, 0, 0), 0.012))
st(L.box("shop_monfoot", (0.2, 0.18, 0.14), (-8.6, 16.53, 0.99), M["steel_dark"], bevel=0.01))
L.plane("screen_login_shop", (0.56, 0.35), (-8.6, 16.47, 1.27), SC["login"], SOUTH)
st(L.box("shop_kbd", (0.42, 0.16, 0.02), (-8.6, 16.15, 0.94), M["rubber"], bevel=0.004))
glow("cyan", -8.6, 16.4, 1.27, 8, 0.2, (-8.6, 16.0, 1.35))
interact("nd_shop_terminal", "terminal", (-8.6, 16.2, 1.2), 0.6)
radio("radio_open", -8.55, 17.6, 0.93, 0.6, -20, "green")
st(L.box("solder", (0.12, 0.2, 0.1), (-8.4, 18.2, 0.98), M["hazard"], bevel=0.01))
for k in range(8):
    st(L.box(f"part_{k}", (0.05, 0.04, 0.025), (-8.6 + rng.uniform(-0.35, 0.35), 18.1 + rng.uniform(-0.2, 0.5), 0.945), M[rng.choice(["steel", "hazard", "rubber"])], (0, 0, rng.uniform(0, 3)), 0))
interact("nd_bench", "info", (-8.4, 17.7, 1.05), 0.6)
st(L.box("counter", (2.2, 0.55, 1.0), (-6.6, 12.95, 0.5), M["wood"], bevel=0.02))
collide(-6.6, 12.95, 2.2, 0.6)
st(L.box("receipt", (0.15, 0.24, 0.004), (-6.3, 13.0, 1.006), M["paper"], (0, 0, rad(9)), 0))
interact("nd_receipt", "read", (-6.3, 13.05, 1.02), 0.4)
st(L.box("cork", (1.5, 0.03, 0.9), (-9.6, 12.42, 1.65), M["cork"], bevel=0.005))
loc.glass(L.plane("sign_pinned", (1.4, 0.8), (-9.6, 12.445, 1.65), S["print"], NORTH))
interact("nd_pinned", "read", (-9.6, 12.6, 1.6), 0.7)
for k, (y, z) in enumerate(((16.1, 0.86), (17.2, 0.86), (18.3, 0.86))):  # in the window
    radio(f"radio_window_{k}", -5.15, y, z - 0.01, 0.5, 90, "amber" if k == 1 else None)
st(L.box("window_ledge", (0.5, 3.1, 0.05), (-5.17, 17.3, 0.83), M["wood"], bevel=0.005))
collide(-5.17, 17.3, 0.5, 3.1)
st(L.box("chair_seat", (0.42, 0.42, 0.05), (-8.5, 15.45, 0.5), M["fabric"], (0, 0, rad(18)), 0.02))
st(L.cylinder("chair_post", 0.03, 0.48, (-8.5, 15.45, 0.25), M["steel_dark"], vertices=8))
L.cylinder("emit_warm_shop", 0.09, 0.05, (-8.6, 17.3, 2.02), E["warm"], vertices=14)
st(L.cylinder("shade", 0.2, 0.14, (-8.6, 17.3, 2.1), M["steel_dark"], vertices=16, cap=False))
L.cable("unlit_shade", [(-8.6, 17.3, 2.15), (-8.6, 17.3, 2.6), (-8.6, 17.3, 3.0)], 0.008, M["rubber"], 1)
glow("warm", -8.6, 17.3, 2.0, 135, 0.12, (-8.6, 17.3, 1.96))
L.point_light("light_shop_b", (-6.5, 14.2, 2.5), L.srgb(HEX["warm"]), 120, 0.3)
L.point_light("light_shop_fill", (-10.2, 14.6, 2.4), L.srgb("#d8a070"), 85, 0.5)
DOOR_SHOP = [L.box("door_shop_panel", (0.06, 0.98, 2.18), (-4.7, 14.5, 1.09), M["wood"], bevel=0.012),
             L.box("door_shop_grip", (0.15, 0.04, 0.3), (-4.7, 14.85, 1.05), M["steel"], bevel=0.01)]
loc.doors.append({"id": "door_nd_shop", "objects": DOOR_SHOP, "slide": (0.0, -1.02), "mode": "press", "collider": (-4.7, 14.5, 0.4, 1.0)})
interact("door_nd_shop", "door", (-4.55, 14.5, 1.2), 0.7)

# =====================================================================================
# JUNCTION 8
# =====================================================================================
JX, JY0, JY1 = 7.0, 23.4, 35.4
loc.zone("nd_junction", "Junction 8", (-JX, JX, JY0, JY1), SH, 1024)
loc.shell(M["asphalt"], M["concrete_wall"], M["concrete_ceiling"], {
    "S": [(-3.4, 3.4, 4.6)],
    "N": [(-3.0, -2.0, 2.2), (-0.9, 0.9, 2.3)],
}, reveals=[("N", -0.9, 0.9, 2.3)])
open_sky()
C = (0.0, 29.0)
st(L.cylinder("junction_base", 1.75, 0.22, (*C, 0.11), M["concrete_wall"], vertices=8))
st(L.cylinder("junction", 0.95, 4.2, (*C, 2.3), M["steel"], vertices=8))
for z in (1.0, 2.55, 4.1):
    st(L.cylinder(f"junction_ring_{z}", 1.05, 0.14, (*C, z), M["steel_dark"], vertices=8))
collide(*C, 2.6, 2.6)
collide(*C, 2.6, 2.6, rad(45))
for k in range(8):  # one lamp for each of the eight lines
    a = rad(22.5 + k * 45)
    L.box(f"emit_{'amber' if k in (1, 2, 5) else 'cyan'}_port_{k}", (0.02, 0.09, 0.3), (C[0] + math.cos(a) * 0.9, C[1] + math.sin(a) * 0.9, 1.75), E["amber" if k in (1, 2, 5) else "cyan"], (0, 0, a), 0)
ang = rad(45)
for k, (dx, dy, rot) in enumerate(((0, -1, SOUTH), (0, 1, NORTH), (-1, 0, WEST), (1, 0, EAST))):
    L.plane(f"sign_eight_{k}", (1.0, 1.25), (C[0] + dx * 0.965, C[1] + dy * 0.965, 3.32), S["amber"], rot)
    glow("amber", C[0] + dx * 1.05, C[1] + dy * 1.05, 3.32, 70, 0.4, (C[0] + dx * 1.7, C[1] + dy * 1.7, 3.2))
interact("nd_junction", "info", (0, 27.6, 1.5), 1.1)
L.empty("fx_junction", (0, 29, 2))
for k in range(14):  # and the lines themselves, down from every roof
    a = rad(k * 360 / 14 + rng.uniform(-8, 8))
    ex, ey = C[0] + math.cos(a) * 9, C[1] + math.sin(a) * 8
    ex, ey = max(-6.95, min(6.95, ex)), max(23.45, min(35.35, ey))
    L.cable(f"unlit_line_{k}", [(C[0] + math.cos(a) * 0.5, C[1] + math.sin(a) * 0.5, 4.35), ((C[0] + ex) / 2, (C[1] + ey) / 2, 5.0 + rng.uniform(-0.4, 0.6)), (ex, ey, 7.2 + rng.uniform(-1, 1.2))], rng.choice((0.025, 0.035, 0.05)), M["rubber"], 7)
# the billboard: NEXUS is still speaking
st(L.box("ad_frame", (0.22, 5.2, 3.0), (6.86, 29.6, 5.1), M["steel_dark"], bevel=0.03))
AD = L.plane("sign_ad", (4.9, 2.7), (6.74, 29.6, 5.1), S["magenta"], WEST)
glow("magenta", 6.6, 29.6, 5.0, 230, 0.8, (5.6, 29.6, 4.7))
AD_AFTER = late(L.point_light("light_ad_after", (5.6, 29.6, 4.7), L.srgb("#bfe6ff"), 210, 0.8))
street_lamp(3, -4.7, 25.3, "nd_junction")
street_lamp(4, 4.2, 33.4, "nd_junction")
interact("nd_ad", "read", (6.6, 29.6, 2.6), 1.6)
# a phone box that still has power, benches, a dry fountain of umbrellas
st(L.box("booth_back", (1.0, 0.06, 2.4), (-5.6, 34.6, 1.2), M["steel_dark"], bevel=0.01))
for s in (-1, 1):
    st(L.box(f"booth_side_{s}", (0.06, 0.9, 2.4), (-5.6 + s * 0.5, 34.15, 1.2), M["steel_dark"], bevel=0.01))
    collide(-5.6 + s * 0.5, 34.15, 0.1, 0.9)
collide(-5.6, 34.6, 1.0, 0.12)
st(L.box("booth_top", (1.1, 1.0, 0.1), (-5.6, 34.15, 2.42), M["steel_dark"], bevel=0.02))
L.box("emit_green_booth", (0.8, 0.6, 0.02), (-5.6, 34.15, 2.36), E["green"], bevel=0)
glow("green", -5.6, 34.0, 2.3, 34, 0.3, (-5.6, 34.05, 2.1))
st(L.box("booth_phone", (0.3, 0.14, 0.5), (-5.6, 34.5, 1.35), M["rubber"], bevel=0.02))
interact("nd_booth", "info", (-5.6, 34.4, 1.4), 0.6)
for k, (x, y, w, d) in enumerate(((-5.9, 27.0, 0.45, 1.8), (4.2, 34.8, 1.8, 0.45))):
    st(L.box(f"jbench_{k}", (w, d, 0.07), (x, y, 0.46), M["wood"], bevel=0.015))
    st(L.box(f"jbench_foot_{k}", (w * 0.7, d * 0.7, 0.42), (x, y, 0.21), M["concrete_wall"], bevel=0.01))
    collide(x, y, w, d)
st(L.box("umbrella_bin", (0.5, 0.5, 0.75), (3.95, 24.0, 0.375), M["steel"], bevel=0.03))
collide(3.95, 24.0, 0.5, 0.5)
for k in range(6):
    st(L.cylinder(f"umbrella_{k}", 0.028, 1.0, (3.95 + rng.uniform(-0.13, 0.13), 24.0 + rng.uniform(-0.13, 0.13), 0.9), M[rng.choice(["fabric", "tarp", "rubber"])], (rng.uniform(-0.25, 0.25), rng.uniform(-0.25, 0.25), 0), vertices=6))
interact("nd_umbrellas", "info", (3.95, 24.1, 0.9), 0.5)
# a camera head on a pole, looking at the ground; crates; a barrier across the east lane
st(L.cylinder("campole", 0.05, 3.6, (5.6, 24.4, 1.8), M["steel_dark"], vertices=10))
st(L.box("campole_head", (0.14, 0.34, 0.14), (5.5, 24.55, 3.55), M["steel"], (rad(-55), 0, rad(30)), 0.02))
collide(5.6, 24.4, 0.15, 0.15)
interact("nd_camera", "info", (5.6, 24.5, 1.5), 0.5)
for y in (30.9, 32.1, 33.3):
    st(L.box(f"barrier_{y}", (0.12, 1.1, 0.35), (5.9, y, 0.85), M["hazard"], bevel=0.02))
    st(L.box(f"barrier_leg_{y}", (0.4, 0.08, 0.85), (5.9, y, 0.42), M["steel_dark"], bevel=0.01))
collide(5.9, 32.1, 0.4, 3.6)
loc.panel("gate_east", (6.985, 33.4, 0), NY, Z, 2.6, 2.9, M["shutter"])
interact("nd_barrier", "info", (5.8, 32.1, 1.1), 0.9)
for k, (x, y, z, side, lit, w) in enumerate((
        (-7.0, 26.0, 5.2, EAST, None, 0), (-7.0, 29.4, 5.2, EAST, "warm", 60), (-7.0, 32.8, 5.2, EAST, None, 0), (-7.0, 27.6, 7.8, EAST, None, 0), (-7.0, 31.0, 7.8, EAST, None, 0),
        (-4.8, 35.4, 5.0, SOUTH, None, 0), (-1.8, 35.4, 5.0, SOUTH, None, 0), (1.8, 35.4, 5.0, SOUTH, None, 0), (4.8, 35.4, 5.0, SOUTH, "warm", 50), (-3.3, 35.4, 7.6, SOUTH, None, 0), (3.3, 35.4, 7.6, SOUTH, None, 0),
        (5.2, 23.4, 5.2, NORTH, None, 0), (-5.2, 23.4, 5.2, NORTH, None, 0), (0, 23.4, 6.6, NORTH, None, 0))):
    window(f"j{k}", x, y, z, 1.1, 1.3, side, lit, w)
for k, (x, y) in enumerate(((-6.9, 24.6), (-6.9, 34.4), (6.9, 26.2), (5.9, 35.3), (-4.0, 35.3))):
    pipe(f"j{k}", x, y, 0, 9, 0.06)
aircon("j0", -7.0, 30.9, 4.6, EAST)
aircon("j1", 7.0, 25.4, 4.6, WEST)
# the last door, and the window beside it: bars, and a light behind them
DEN_DOOR = (-2.5, 35.6)
st(L.box("den_step", (1.2, 0.4, 0.1), (-2.5, 35.15, 0.05), M["concrete_wall"], bevel=0.02))
L.plane("sign_mark", (0.34, 0.3), (-2.5, 35.515, 1.62), S["print"], SOUTH)
st(L.box("den_sill", (1.8, 0.4, 0.95), (0, 35.6, 0.475), M["concrete_wall"], bevel=0.01))
loc.glass(L.quad("glass_den", [(-0.9, 35.62, 0.95), (0.9, 35.62, 0.95), (0.9, 35.62, 2.3), (-0.9, 35.62, 2.3)], GLASS, NY))
for k in range(6):
    st(L.cylinder(f"bar_{k}", 0.014, 1.36, (-0.75 + k * 0.3, 35.5, 1.62), M["steel_dark"], vertices=6))
collide(0, 35.6, 1.9, 0.4)
interact("nd_window", "info", (0, 35.3, 1.5), 0.8)
L.point_light("light_den_window", (0, 34.9, 1.6), L.srgb(HEX["cyan"]), 14, 0.3)
for y, x in ((26, 3.5), (33, -3)):
    L.point_light(f"light_haze_j{y}", (x, y, 6.6), L.srgb("#7f95b8"), 170, 1.2)
L.empty("fx_haze_junction", (0, 29.5, 2))

# =====================================================================================
# THE DEN — somebody lives here, and has been listening
# =====================================================================================
loc.zone("nd_den", "Behind the bars", (-3.5, 3.5, 35.8, 41.0), 2.8, 512)
loc.shell(M["wood"], M["brick"], M["concrete_ceiling"], {"S": [(-3.0, -2.0, 2.2), (-0.9, 0.9, 2.3)]})
st(L.box("den_desk", (2.6, 0.75, 0.05), (0.2, 40.45, 0.76), M["wood"], bevel=0.01))
for x in (-1.0, 1.4):
    st(L.box(f"den_leg_{x}", (0.05, 0.65, 0.74), (x, 40.45, 0.37), M["steel_dark"], bevel=0.005))
collide(0.2, 40.5, 2.7, 0.85)
for k, (x, z, kind) in enumerate(((-0.6, 1.14, "code"), (0.2, 1.14, "code"), (1.0, 1.14, "login"), (-0.2, 1.68, "dead"), (0.6, 1.68, "code"))):
    st(L.box(f"den_mon_{k}", (0.7, 0.05, 0.46), (x, 40.62, z), M["steel_dark"], bevel=0.012))
    L.plane(f"screen_{kind}_den{k}", (0.64, 0.4), (x, 40.59, z), SC[kind], SOUTH)
interact("nd_den_terminal", "info", (0.2, 40.5, 1.3), 0.7)
st(L.box("den_chair_seat", (0.46, 0.46, 0.06), (0.35, 39.45, 0.5), M["fabric"], (0, 0, rad(146)), 0.02))
st(L.box("den_chair_back", (0.42, 0.05, 0.4), tuple(turn((0.35, 39.45, 0), (0, 0, 146)) @ Vector((0, -0.24, 0.8))), M["fabric"], (0, 0, rad(146)), 0.02))
st(L.box("den_chair_spine", (0.05, 0.03, 0.4), tuple(turn((0.35, 39.45, 0), (0, 0, 146)) @ Vector((0, -0.24, 0.6))), M["steel_dark"], (0, 0, rad(146)), 0))
st(L.cylinder("den_chair_post", 0.03, 0.44, (0.35, 39.45, 0.26), M["steel_dark"], vertices=8))
for k in range(5):
    a = rad(k * 72 + 10)
    st(L.box(f"den_chair_foot_{k}", (0.26, 0.04, 0.03), (0.35 + math.cos(a) * 0.13, 39.45 + math.sin(a) * 0.13, 0.05), M["steel_dark"], (0, 0, a), 0))
collide(0.35, 39.45, 0.42, 0.42)
# the tenth swan, on the seat: a folded body, a neck, a wing
SWAN = turn((0.35, 39.47, 0.53), (0, 0, 20))
for nm, size, at, r in (("body", (0.2, 0.09, 0.07), (0, 0, 0.035), (0, 0, 20)), ("neck", (0.03, 0.03, 0.13), (0.1, 0, 0.1), (0, 18, 20)), ("wing", (0.13, 0.12, 0.015), (-0.03, 0, 0.09), (0, -24, 20))):
    st(L.box(f"swan10_{nm}", size, tuple(SWAN @ Vector(at)), M["paper"], tuple(rad(v) for v in r), 0.004))
interact("nd_swan", "info", (0.35, 39.47, 0.62), 0.45)
L.point_light("light_den_screens", (0.2, 39.9, 1.4), L.srgb(HEX["green"]), 22, 0.4)
L.point_light("light_den_screen2", (1.0, 39.9, 1.2), L.srgb(HEX["cyan"]), 12, 0.3)
st(L.box("mattress", (0.95, 2.0, 0.2), (-2.9, 39.5, 0.1), M["fabric"], bevel=0.05))
st(L.box("blanket", (0.9, 1.1, 0.07), (-2.88, 39.2, 0.23), M["tarp"], (0, 0, rad(6)), 0.03))
collide(-2.9, 39.5, 1.0, 2.0)
for k in range(9):  # paper swans on a string under the lamp
    st(L.box(f"swan_{k}", (0.1, 0.03, 0.06), (-1.6 + k * 0.4, 38.2 + math.sin(k) * 0.1, 2.25 - 0.12 * math.sin(k * math.pi / 8)), M["paper"], (0, rad(rng.uniform(-25, 25)), rad(rng.uniform(0, 180))), 0.005))
L.cable("unlit_swans", [(-2.1, 38.2, 2.42), (0, 38.2, 2.2), (2.1, 38.2, 2.42)], 0.004, M["rubber"], 6)
st(L.box("den_shelf", (0.35, 2.4, 0.04), (3.3, 38.4, 1.3), M["wood"], bevel=0.005))
for k in range(5):
    st(L.box(f"den_book_{k}", (0.22, 0.3, 0.05 + 0.03 * k), (3.3, 37.4 + k * 0.5, 1.36 + 0.015 * k), M[("paper", "crate", "steel", "hazard", "paper")[k]], bevel=0.004))
L.cylinder("emit_warm_den", 0.07, 0.12, (1.9, 37.8, 2.1), E["warm"], vertices=12)
glow("warm", 1.9, 37.8, 2.1, 85, 0.1, (1.9, 37.8, 1.95))
L.cable("unlit_denlamp", [(1.9, 37.8, 2.16), (1.9, 37.8, 2.5), (1.9, 37.8, 2.8)], 0.006, M["rubber"], 1)
L.point_light("light_den_fill", (-1.4, 37.6, 2.1), L.srgb("#c8a888"), 75, 0.4)
DOOR_DEN = [L.box("door_den_panel", (0.98, 0.08, 2.18), (*DEN_DOOR, 1.09), M["steel_dark"], bevel=0.012),
            L.box("door_den_band", (0.9, 0.1, 0.1), (*DEN_DOOR, 0.5), M["steel"], bevel=0),
            L.box("door_den_slot", (0.4, 0.1, 0.08), (*DEN_DOOR, 1.35), M["rubber"], bevel=0)]
loc.doors.append({"id": "door_nd_den", "objects": DOOR_DEN, "slide": (-1.02, 0.0), "mode": "hold", "collider": (*DEN_DOOR, 1.0, 0.4)})
loc.cur = loc.zones["nd_junction"]
interact("nd_door8", "locked", (-2.5, 35.3, 1.2), 0.7)

# the rest of the city, far behind the junction (not baked: the game paints it)
L.plane("sign_skyline", (64, 28), (0, 74, 19), S["print"], SOUTH)

# =====================================================================================
# LIT — the end of the act: the street lamps are back, and the billboard isn't NEXUS's any more
# =====================================================================================
AD_BEFORE = [AD, *(o for o in bpy.data.objects if o.name == "light_magenta_1")]
assert len(AD_BEFORE) == 2
loc.variants = [("nd_street", "lit", LATE["nd_street"] + LATE["nd_junction"] + [AD_AFTER], AD_BEFORE),
                ("nd_junction", "lit", LATE["nd_street"] + LATE["nd_junction"] + [AD_AFTER], AD_BEFORE)]

loc.bake_all()
loc.export(
    "Gameplay data for network.glb, in three.js coordinates (x right, y up, z = -Blender y). Generated by tools/blender/network.py.",
    bench=[
        ((0, 1.0, 1.62), (0, 8.0, 1.6)), ((0, 4.4, 1.62), (-0.6, 16.0, 2.4)), ((-0.9, 7.6, 1.62), (-3.4, 7.6, 1.3)), ((1.2, 9.5, 1.62), (9.0, 9.6, 1.4)),
        ((5.6, 9.6, 1.62), (11.8, 9.6, 1.2)), ((7.0, 10.3, 1.62), (6.0, 6.2, 1.7)), ((5.5, 9.5, 1.62), (0.0, 12.0, 1.8)), ((1.6, 12.6, 1.62), (3.6, 13.2, 1.4)),
        ((0.4, 14.5, 1.62), (-8.0, 15.4, 1.3)), ((-5.6, 14.5, 1.62), (-11.4, 15.8, 1.3)), ((-7.4, 14.4, 1.62), (-8.6, 17.0, 1.2)), ((-5.6, 14.6, 1.62), (2.0, 16.0, 2.0)),
        ((0.2, 18.0, 1.62), (0.0, 29.0, 3.0)), ((0.0, 23.2, 1.62), (0.5, 29.0, 3.2)), ((-2.6, 26.2, 1.62), (6.4, 29.6, 4.6)), ((-3.6, 31.0, 1.62), (0.0, 35.4, 1.7)),
        ((0.0, 33.6, 1.62), (0.4, 40.4, 1.2)), ((3.4, 32.0, 1.62), (-5.6, 34.0, 1.6)), ((3.2, 26.0, 1.62), (-1.0, 12.0, 3.2)), ((0.0, 21.0, 1.62), (0.0, 5.0, 2.8)),
    ],
)
