"""
NEON PROTOCOL — the Abandoned Data Center (M6b): six zones, baked, with gameplay metadata.

    python3 tools/blender/datacenter.py [--samples 1024] [--scale 1.0] [--out public/models/datacenter]

Its own coordinate system (the Hideout is a separate scene): the player arrives at y = 0.9 in the
service corridor, walking north. Blender metres, X right, Y north, Z up:

    ENTRY  x[-1.5, 1.5]    y[ 0.0,  6.5]  service entrance (from the Hideout)
    HALL   x[-8.0, 8.0]    y[ 6.9, 25.9]  server hall: four rows of racks, the cold aisle in the middle
    NOC    x[ 8.4, 14.4]   y[ 8.9, 15.9]  operations room, behind glass (east)
    COOL   x[-14.4, -8.4]  y[ 8.9, 15.9]  cooling plant, behind a heavy door (west)
    TAPE   x[-14.4, -8.4]  y[17.9, 24.9]  tape archive (north-west, open arch)
    VAULT  x[-4.0, 4.0]    y[26.3, 32.3]  WARDEN's relay vault: seen through glass, not entered yet

Light (ART_BIBLE section 3): cold blue-white strips, half of them dead; blue spill from the few
racks still running; one amber lamp per hazard; magenta only where WARDEN is.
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
ap.add_argument("--samples", type=int, default=384, help="384 is clean here: the lights are long strips, not the Hideout's small hot bulbs")
ap.add_argument("--scale", type=float, default=1.0, help="lightmap resolution multiplier (0.25 for quick tests)")
ap.add_argument("--out", default="public/models/datacenter")
ap.add_argument("--export-only", action="store_true", help="reuse the lightmaps already in --out: only for changes to parts that are not baked")
args = ap.parse_args(sys.argv[1:])

L.reset_scene(args.samples)
rad = math.radians
rng = random.Random(9)
loc = Location("datacenter", args.out, args.samples, args.scale, args.export_only)
st, collide, interact = loc.st, loc.collide, loc.interact

# ---------------------------------------------------------------- materials (bake colours ≈ runtime albedo)
M = {
    "concrete_wall": L.material("concrete_wall", (0.085, 0.088, 0.095), 0.92),
    "concrete_floor": L.material("concrete_floor", (0.07, 0.072, 0.078), 0.75),
    "concrete_ceiling": L.material("concrete_ceiling", (0.05, 0.052, 0.058), 0.95),
    "steel": L.material("steel", (0.09, 0.1, 0.115), 0.5),
    "steel_dark": L.material("steel_dark", (0.035, 0.038, 0.045), 0.55),
    "rubber": L.material("rubber", (0.02, 0.021, 0.024), 0.9),
    "paper": L.material("paper", (0.55, 0.52, 0.45), 0.9),
    "crate": L.material("crate", (0.12, 0.13, 0.1), 0.8),
    "hazard": L.material("hazard", (0.45, 0.28, 0.02), 0.7),
    "water": L.material("water", (0.01, 0.015, 0.02), 0.05),
    "floor_tile": L.material("floor_tile", (0.2, 0.215, 0.235), 0.6),
    "panel_wall": L.material("panel_wall", (0.24, 0.26, 0.285), 0.55),
    "rack_front": L.material("rack_front", (0.035, 0.038, 0.045), 0.5),
    "rack_back": L.material("rack_back", (0.03, 0.032, 0.038), 0.7),
    "tape_shelf": L.material("tape_shelf", (0.08, 0.085, 0.09), 0.7),
    "cooler": L.material("cooler", (0.2, 0.215, 0.23), 0.6),
    "pipe_wrap": L.material("pipe_wrap", (0.28, 0.3, 0.32), 0.45),
    "whiteboard": L.material("whiteboard", (0.6, 0.62, 0.65), 0.4),
}
COLD, BLUE, MAGENTA, AMBER = "#cfe3ff", "#86adff", "#ff2e88", "#ffb020"
E = {
    "emit_strip": L.material("emit_strip", (0, 0, 0), emission=L.srgb(COLD), strength=14),
    "emit_blue": L.material("emit_blue", (0, 0, 0), emission=L.srgb(BLUE), strength=6),
    "emit_cyan": L.material("emit_cyan", (0, 0, 0), emission=L.srgb("#22e3ff"), strength=6),
    "emit_amber": L.material("emit_amber", (0, 0, 0), emission=L.srgb(AMBER), strength=10),
    "emit_magenta": L.material("emit_magenta", (0, 0, 0), emission=L.srgb(MAGENTA), strength=8),
}
S = {
    "screen_login": L.material("screen_login", (0, 0, 0), emission=L.srgb("#22e3ff"), strength=2.2),
    "screen_rackmap": L.material("screen_rackmap", (0, 0, 0), emission=L.srgb("#9cc4ff"), strength=2.0),
    "screen_nexus": L.material("screen_nexus", (0, 0, 0), emission=L.srgb(MAGENTA), strength=2.0),
    "screen_dead": L.material("screen_dead", (0.01, 0.012, 0.015), 0.15),
    "sign_lit": L.material("sign_lit", (0, 0, 0), emission=L.srgb("#cfe3ff"), strength=1.2),
    "sign_amber": L.material("sign_amber", (0, 0, 0), emission=L.srgb(AMBER), strength=2.0),
}
GLASS = L.material("glass", (0.5, 0.6, 0.7), 0.05)
Z, X, Y = (0, 0, 1), (1, 0, 0), (0, 1, 0)
NX, NY = (-1, 0, 0), (0, -1, 0)


LIT_LATER = []  # dead strips and other lights that come on when the relay is taken
LIT_BEFORE = []  # WARDEN's lights, which die then


def later(o):
    o.hide_render = True
    LIT_LATER.append(o)
    return o


def strip(name, x, y, z, watts, along="y", on=True, tilt=0.0, length=1.5, ceiling=None, restored=0):
    """A light batten: steel housing, glowing (or dead) tube underneath, and its light."""
    rot = (rad(tilt), 0, 0 if along == "y" else rad(90))
    st(L.box(f"batten_{name}", (0.22, length + 0.08, 0.07), (x, y, z + 0.05), M["steel_dark"], rot, 0.01))
    if ceiling is not None:
        for k in (-1, 1):
            d = k * length * 0.38
            p = (x, y + d) if along == "y" else (x + d, y)
            L.cable(f"unlit_batten_wire_{name}_{k}", [(*p, z + 0.08), (*p, (z + ceiling) / 2), (*p, ceiling)], 0.006, M["rubber"], 1)
    if on:
        L.box(f"emit_strip_{name}", (0.12, length, 0.03), (x, y, z), E["emit_strip"], rot, 0)
        L.empty(f"fx_strip_{name}", (x, y, z))
        L.area_light(f"light_strip_{name}", (x, y, z - 0.03), rot, L.srgb(COLD), watts, (0.12, length))
    else:
        st(L.box(f"tube_dead_{name}", (0.12, length, 0.03), (x, y, z), M["cooler"], rot, 0))
        if restored:  # the same tube, lit: drawn just over the dead one
            later(L.box(f"emit_strip_on_{name}", (0.126, length + 0.006, 0.036), (x, y, z), E["emit_strip"], rot, 0))
            L.empty(f"fx_on_{name}", (x, y, z))
            later(L.area_light(f"light_on_{name}", (x, y, z - 0.035), rot, L.srgb(COLD), restored, (0.12, length)))


# =====================================================================================
# ENTRY — where the city's concrete meets NEXUS's panels
# =====================================================================================
loc.zone("dc_entry", "Service entrance", (-1.5, 1.5, 0.0, 6.5), 2.9, 512)
loc.shell(M["concrete_floor"], M["concrete_wall"], M["concrete_ceiling"], {"N": [(-0.7, 0.7, 2.3)]})
# the way back: the steel door to the service corridor
st(L.box("back_door", (1.1, 0.06, 2.1), (0, 0.04, 1.05), M["steel"], bevel=0.015))
for sx in (-0.6, 0.6):
    st(L.box(f"back_jamb_{sx}", (0.1, 0.12, 2.2), (sx, 0.06, 1.1), M["steel_dark"], bevel=0.01))
st(L.box("back_lintel", (1.3, 0.12, 0.1), (0, 0.06, 2.2), M["steel_dark"], bevel=0.01))
st(L.box("back_bar", (0.9, 0.05, 0.06), (0, 0.1, 1.0), M["steel_dark"], bevel=0.01))
L.plane("sign_hideout", (0.7, 0.2), (0, 0.13, 2.42), S["sign_lit"], (rad(90), 0, rad(180)))
interact("dc_exit", "info", (0, 0.15, 1.2), 0.75)
# NEXUS cladding on the northern half
for side in (-1, 1):
    for k in range(3):
        st(L.box(f"clad_{side}_{k}", (0.05, 1.06, 2.5), (side * 1.475, 2.95 + k * 1.1, 1.35), M["panel_wall"], bevel=0.012))
    st(L.box(f"clad_foot_{side}", (0.07, 3.4, 0.1), (side * 1.465, 4.05, 0.05), M["steel_dark"], bevel=0.005))
# one panel has come off and leans against the wall
st(L.box("clad_fallen", (0.05, 1.06, 2.2), (-1.13, 1.55, 1.05), M["panel_wall"], (0, rad(-14), 0), 0.012))
collide(-1.2, 1.55, 0.6, 1.1)
# scanner arch
for side in (-1, 1):
    st(L.box(f"scan_post_{side}", (0.16, 0.4, 2.35), (side * 1.05, 4.6, 1.175), M["steel_dark"], bevel=0.03))
    collide(side * 1.2, 4.6, 0.5, 0.45)
    L.box(f"emit_magenta_scan_{side}", (0.01, 0.03, 1.5), (side * 0.965, 4.6, 1.2), E["emit_magenta"], bevel=0)
st(L.box("scan_top", (2.26, 0.4, 0.2), (0, 4.6, 2.42), M["steel_dark"], bevel=0.03))
L.plane("screen_nexus_scan", (0.62, 0.15), (0, 4.395, 2.42), S["screen_nexus"], (rad(90), 0, 0))
interact("dc_scanner", "info", (0.95, 4.5, 1.4), 0.5)
L.point_light("light_scan", (0, 4.5, 1.6), L.srgb(MAGENTA), 7, 0.3)
st(L.box("dc_rules", (0.01, 0.7, 0.95), (1.44, 3.0, 1.6), M["paper"], bevel=0))
interact("dc_rules", "read", (1.4, 3.0, 1.6), 0.5)
L.cable("unlit_entry_cable_a", [(1.4, 0.0, 2.6), (1.3, 1.6, 2.3), (1.4, 3.4, 2.65), (1.35, 6.4, 2.6)], 0.035, M["rubber"])
L.cable("unlit_entry_cable_b", [(1.3, 0.0, 2.7), (1.2, 1.4, 2.5), (1.32, 3.2, 2.72), (1.25, 6.4, 2.7)], 0.025, M["rubber"])
strip("entry_a", 0, 1.5, 2.74, 26, ceiling=None)
strip("entry_b", 0, 5.6, 2.74, 60, along="x", length=1.2)
st(L.box("entry_hazard", (1.4, 0.3, 0.004), (0, 6.33, 0.003), M["hazard"], bevel=0))
L.plane("sign_datacenter", (1.13, 0.26), (0, 6.47, 2.47), S["sign_lit"], (rad(90), 0, 0))
L.point_light("light_entry_fill", (0, 3.4, 2.0), L.srgb("#a4c2ee"), 6, 0.4)
L.empty("spawn", (0, 0.95, 0))
DOOR_ENTRY = [
    L.box("door_dc_panel", (1.38, 0.08, 2.28), (0, 6.7, 1.14), M["panel_wall"], bevel=0.015),
    L.box("door_dc_seam", (0.05, 0.1, 2.2), (0.35, 6.7, 1.12), M["steel_dark"], bevel=0.005),
    L.box("door_dc_grip", (0.06, 0.16, 0.5), (0.5, 6.7, 1.1), M["steel_dark"], bevel=0.01),
]
loc.doors.append({"id": "door_dc_entry", "objects": DOOR_ENTRY, "slide": (1.42, 0.0), "mode": "press", "collider": (0, 6.7, 1.4, 0.4)})
interact("door_dc_entry", "door", (0, 6.55, 1.2), 0.8)

# =====================================================================================
# SERVER HALL
# =====================================================================================
HX, HY0, HY1, HH = 8.0, 6.9, 25.9, 4.4
loc.zone("dc_hall", "Server hall", (-HX, HX, HY0, HY1), HH, 1024)
loc.layer("racks", 1024)
PIT = (-4.8, -3.6, 7.5, 8.1, 0.45)
OPEN_HALL = {
    "S": [(-0.7, 0.7, 2.3)],
    "E": [(9.3, 10.3, 2.2), (10.7, 15.1, 2.3)],  # NOC door and window
    "W": [(11.5, 12.9, 2.4), (20.2, 22.2, 2.7)],  # cooling plant door, tape archive arch
    "N": [(-3.0, 3.0, 3.2)],  # the vault's glass front
}
loc.shell(M["floor_tile"], M["concrete_wall"], M["concrete_ceiling"], OPEN_HALL, hole=PIT,
          reveals=[("S", -0.7, 0.7, 2.3), ("E", 9.3, 10.3, 2.2), ("E", 10.7, 15.1, 2.3), ("W", 11.5, 12.9, 2.4), ("W", 20.2, 22.2, 2.7), ("N", -3.0, 3.0, 3.2)])
ROWS = {"A": (-5.2, -1), "B": (-1.95, 1), "C": (1.95, -1), "D": (5.2, 1)}  # x centre, which way the fronts face
RUNS = [(9.4, 9), (16.6, 11)]
RW, RD, RH = 0.6, 1.1, 2.1
GAPS = {("A", 0, 4), ("B", 1, 5), ("C", 1, 2), ("D", 0, 6), ("D", 1, 8)}  # racks that were ripped out
LIVE = {("C", 0, 8), ("B", 0, 2), ("C", 0, 3), ("B", 1, 3), ("C", 1, 7), ("B", 1, 9), ("A", 1, 6), ("D", 0, 2), ("D", 1, 4)}
BATTERY = {("B", 0, 5), ("C", 0, 1), ("B", 0, 7), ("C", 1, 4), ("B", 1, 1), ("C", 1, 9), ("A", 0, 7), ("D", 1, 1), ("A", 1, 2)}


def rack_block(name, cx, face, y0, n, variant):
    """n racks side by side as five faces: printed front and back, top, and the two ends."""
    y1 = y0 + n * RW
    fx, bx = cx + face * RD / 2, cx - face * RD / 2
    u_front, u_back = (Y, NY) if face > 0 else (NY, Y)
    start = lambda u: y0 if u == Y else y1  # noqa: E731
    loc.panel(f"{name}_front", (fx, start(u_front), 0), u_front, Z, n * RW, RH, M["rack_front"], RW * variant, "racks")
    loc.panel(f"{name}_back", (bx, start(u_back), 0), u_back, Z, n * RW, RH, M["rack_back"], RW * variant, "racks")
    x0, x1 = min(fx, bx), max(fx, bx)
    st(L.quad(f"{name}_top", [(x0, y0, RH), (x1, y0, RH), (x1, y1, RH), (x0, y1, RH)], M["steel_dark"], Z), "racks")
    st(L.quad(f"{name}_endS", [(x0, y0, 0), (x1, y0, 0), (x1, y0, RH), (x0, y0, RH)], M["steel"], NY), "racks")
    st(L.quad(f"{name}_endN", [(x0, y1, 0), (x1, y1, 0), (x1, y1, RH), (x0, y1, RH)], M["steel"], Y), "racks")


for row, (cx, face) in ROWS.items():
    for ri, (ry, n) in enumerate(RUNS):
        gaps = [i for i in range(n) if (row, ri, i) in GAPS]
        begin = 0
        for g in gaps + [n]:
            if g > begin:
                rack_block(f"rack_{row}{ri}_{begin}", cx, face, ry + begin * RW, g - begin, rng.randrange(8))
            begin = g + 1
        collide(cx, ry + n * RW / 2, RD, n * RW)
        for i in range(n):
            if (row, ri, i) in GAPS:
                # an empty bay: cut cables hanging from the tray
                y = ry + (i + 0.5) * RW
                for k in range(3):
                    dx = (k - 1) * 0.22
                    L.cable(f"unlit_bay_{row}{ri}{i}_{k}", [(cx + dx, y, 3.0), (cx + dx + 0.05, y + 0.08, 2.0), (cx + dx * 1.3, y - 0.05, 0.9 + 0.35 * k)], 0.016, M["rubber"], 3)
                continue
            state = "live" if (row, ri, i) in LIVE else "battery" if (row, ri, i) in BATTERY else "dead"
            if True:  # dead ones too: they wake up as the act goes on
                loc.racks.append({"pos": (cx + face * RD / 2, ry + (i + 0.5) * RW, 0), "facing": face, "state": state})
            if state == "live":
                L.area_light(f"light_rack_{row}{ri}{i}", (cx + face * (RD / 2 + 0.06), ry + (i + 0.5) * RW, 1.15), (0, rad(-90 * face), 0), L.srgb(BLUE), 7, (1.6, 0.5))
        # the row's letter on both ends of every run
        for end, yy, rz in (("s", ry - 0.006, 0), ("n", ry + n * RW + 0.006, 180)):
            # print, not light: it must neither glow nor shade its panel in the bake
            loc.glass(L.plane(f"sign_row_{row.lower()}_{ri}{end}", (0.42, 0.42), (cx, yy, 1.62), S["screen_dead"], (rad(90), 0, rad(rz))))
        # top trunking and plinth lip
        st(L.box(f"trunk_{row}{ri}", (0.36, n * RW, 0.1), (cx, ry + n * RW / 2, 3.02), M["steel_dark"], bevel=0.01), "racks")
        for k in (0.15, 0.85):
            L.cable(f"unlit_trunk_hang_{row}{ri}_{k}", [(cx, ry + n * RW * k, 3.05), (cx, ry + n * RW * k, 3.7), (cx, ry + n * RW * k, HH)], 0.012, M["steel_dark"], 1)
        L.cable(f"unlit_trunk_sag_{row}{ri}", [(cx + 0.1, ry + 0.2, 2.98), (cx + 0.16, ry + n * RW * 0.4, 2.62), (cx + 0.08, ry + n * RW - 0.3, 2.97)], 0.03, M["rubber"], 5)

# servers pulled half out of their racks
for k, (row, ri, i, z, out) in enumerate((("B", 0, 1, 0.62, 0.42), ("C", 0, 4, 1.1, 0.3), ("C", 0, 6, 0.4, 0.5), ("B", 1, 0, 1.3, 0.35), ("C", 1, 5, 0.85, 0.46), ("B", 1, 7, 0.5, 0.3), ("D", 0, 3, 0.9, 0.4), ("A", 1, 8, 1.0, 0.45))):
    cx, face = ROWS[row]
    st(L.box(f"slide_{k}", (out, 0.46, 0.088), (cx + face * (RD / 2 + out / 2), RUNS[ri][0] + (i + 0.5) * RW, z), M["steel"], bevel=0.006), "racks")
# rack doors left hanging open
for k, (row, ri, i, a) in enumerate((("B", 0, 4, 62), ("C", 0, 0, 40), ("C", 1, 0, 75), ("B", 1, 8, 50), ("A", 1, 4, 65), ("D", 0, 7, 55))):
    cx, face = ROWS[row]
    hx, hy = cx + face * (RD / 2 + 0.012), RUNS[ri][0] + i * RW
    dx, dy = math.sin(rad(a)) * face, math.cos(rad(a))
    st(L.box(f"rackdoor_{k}", (0.6, 0.02, 2.0), (hx + dx * 0.3, hy + dy * 0.3, 1.04), M["steel_dark"], (0, 0, math.atan2(dy, dx)), 0.004), "racks")
    collide(hx + dx * 0.3, hy + dy * 0.3, 0.6, 0.08, math.atan2(dy, dx))


def loose_rack(name, pos, rot, variant):
    """A single rack in any position, with printed front and back."""
    m = turn(pos, rot)
    r3 = m.to_3x3()
    p = lambda x, y, z: m @ Vector((x, y, z))  # noqa: E731
    d = lambda v: r3 @ Vector(v)  # noqa: E731
    loc.panel(f"{name}_front", p(RD / 2, -RW / 2, 0), d(Y), d(Z), RW, RH, M["rack_front"], RW * variant, "racks")
    loc.panel(f"{name}_back", p(-RD / 2, RW / 2, 0), d(NY), d(Z), RW, RH, M["rack_back"], RW * variant, "racks")
    a, b = RD / 2, RW / 2
    for nm, pts, n in (("top", [(-a, -b, RH), (a, -b, RH), (a, b, RH), (-a, b, RH)], Z), ("s", [(-a, -b, 0), (a, -b, 0), (a, -b, RH), (-a, -b, RH)], NY),
                       ("n", [(-a, b, 0), (a, b, 0), (a, b, RH), (-a, b, RH)], Y), ("bottom", [(-a, -b, 0), (a, -b, 0), (a, b, 0), (-a, b, 0)], (0, 0, -1))):
        st(L.quad(f"{name}_{nm}", [tuple(p(*q)) for q in pts], M["steel_dark"], tuple(d(n))), "racks")


# the rack from row A's gap fell across the hot aisle and leans on row B
loose_rack("fallen", (-4.42, 12.1, 0.18), (0, 41, 4), 3)
collide(-3.6, 12.1, 2.1, 0.75)
for k in range(5):
    st(L.box(f"spill_{k}", (0.46, 0.6, 0.088), (-3.9 + rng.uniform(-0.5, 0.9), 10.9 - k * 0.28 + rng.uniform(-0.1, 0.1), 0.05 + 0.09 * (k % 2)), M["steel"], (0, 0, rad(rng.uniform(-60, 60))), 0.006))

# the open floor tile: cables under the raised floor, still lit blue
px0, px1, py0, py1, _ = PIT
collide((px0 + px1) / 2, (py0 + py1) / 2, px1 - px0, py1 - py0)
for k in range(4):
    y = py0 + 0.1 + k * 0.13
    L.cable(f"unlit_pit_{k}", [(px0, y, -0.32), ((px0 + px1) / 2, y + 0.05, -0.2 - 0.05 * (k % 2)), (px1, y - 0.03, -0.34)], 0.03, M["rubber"], 4)
L.box("emit_blue_pit", (0.9, 0.02, 0.02), (-4.2, 7.55, -0.38), E["emit_blue"], bevel=0)
L.area_light("light_pit", (-4.2, 7.8, -0.4), (rad(180), 0, 0), L.srgb(BLUE), 8, (1.0, 0.4))
st(L.box("tile_lifted", (0.6, 0.6, 0.035), (-3.28, 7.62, 0.3), M["floor_tile"], (0, rad(-72), 0), 0.004))
collide(-3.3, 7.62, 0.35, 0.65)
interact("dc_pit", "info", (-4.2, 7.8, 0.1), 0.8)

# crash cart with the storage server's console, at the crossing of the aisles
CX, CY = 1.78, 15.32
collide(CX, CY, 0.62, 0.86)
st(L.box("cart_top", (0.55, 0.8, 0.04), (CX, CY, 0.92), M["steel"], bevel=0.01))
st(L.box("cart_shelf", (0.5, 0.74, 0.03), (CX, CY, 0.3), M["steel_dark"], bevel=0.005))
for dx in (-0.24, 0.24):
    for dy in (-0.36, 0.36):
        st(L.box(f"cart_leg_{dx}_{dy}", (0.03, 0.03, 0.9), (CX + dx, CY + dy, 0.45), M["steel_dark"], bevel=0))
st(L.box("cart_monitor", (0.05, 0.66, 0.46), (CX + 0.14, CY, 1.32), M["steel_dark"], bevel=0.015))
st(L.box("cart_stand", (0.12, 0.2, 0.16), (CX + 0.16, CY, 1.01), M["steel_dark"], bevel=0.01))
L.plane("screen_login_store", (0.58, 0.38), (CX + 0.112, CY, 1.33), S["screen_login"], (rad(90), 0, rad(-90)))
st(L.box("cart_keyboard", (0.16, 0.46, 0.025), (CX - 0.13, CY, 0.955), M["rubber"], bevel=0.005))
st(L.box("cart_server", (0.44, 0.6, 0.18), (CX, CY, 0.41), M["steel"], bevel=0.01))
L.cable("unlit_cart_cable", [(CX + 0.2, CY - 0.2, 0.9), (CX + 0.3, CY - 0.45, 0.3), (CX + 0.25, CY - 0.55, 0.9)], 0.015, M["rubber"], 4)
L.point_light("light_cart", (CX - 0.25, CY, 1.35), L.srgb("#22e3ff"), 9, 0.2)
L.empty("fx_cart", (CX + 0.05, CY, 1.33))
interact("dc_store_terminal", "terminal", (CX - 0.05, CY, 1.2), 0.6)

# light: half the strips are dead
strip("aisle_a", 0, 8.5, 3.55, 165, ceiling=HH)
strip("aisle_b", 0, 11.6, 3.55, 0, on=False, ceiling=HH, restored=230)
strip("flick", 0, 15.7, 3.55, 200, ceiling=HH)
strip("aisle_d", 0, 19.0, 3.55, 0, on=False, ceiling=HH, restored=230)
strip("aisle_e", 0, 23.6, 3.55, 150, ceiling=HH)
strip("west_a", -6.95, 12.2, 3.55, 150, ceiling=HH)
strip("west_b", -6.95, 17.0, 3.55, 0, on=False, ceiling=HH, restored=200)
strip("west_c", -6.95, 21.2, 3.55, 150, ceiling=HH)
strip("east_a", 6.95, 9.7, 3.55, 150, ceiling=HH)
strip("east_b", 6.95, 14.4, 3.55, 0, on=False, ceiling=HH, restored=200)
strip("hang", 3.55, 19.4, 1.95, 90, tilt=-38)  # torn loose, hanging by its cable, still lit
L.cable("unlit_hang", [(3.55, 18.85, 2.45), (3.5, 18.8, 3.3), (3.55, 18.9, HH)], 0.012, M["rubber"], 3)
# the security door (the next act's way on), under an amber lamp
for y in (21.0, 22.4):
    st(L.box(f"sec_jamb_{y}", (0.3, 0.16, 2.6), (7.88, y, 1.3), M["steel_dark"], bevel=0.02))
st(L.box("sec_lintel", (0.3, 1.56, 0.24), (7.88, 21.7, 2.68), M["steel_dark"], bevel=0.02))
st(L.box("sec_leaf", (0.12, 1.26, 2.5), (7.93, 21.7, 1.27), M["steel"], bevel=0.02))
st(L.box("sec_stripe", (0.13, 1.2, 0.14), (7.92, 21.7, 1.5), M["hazard"], bevel=0))
L.plane("sign_security", (1.1, 0.26), (7.72, 21.7, 2.68), S["sign_amber"], (rad(90), 0, rad(-90)))
L.point_light("light_security", (7.0, 21.7, 3.0), L.srgb(AMBER), 75, 0.15)
# soft cold fill: what the strips would scatter through the haze. Without it the hot aisles and the
# ceiling bake to pure black (first test bake), and the bible wants shadow, not holes.
for x, y, w in ((-3.55, 14.9, 46), (-3.55, 10.0, 32), (-3.55, 20.5, 24), (3.55, 12.0, 26), (3.55, 22.6, 16), (6.9, 16.4, 42), (6.9, 24.4, 18), (-6.9, 16.6, 22), (0, 12.2, 26), (0, 19.6, 26), (-4.5, 7.9, 16)):
    L.point_light(f"light_fill_{x}_{y}", (x, y, 3.15), L.srgb("#a4c2ee"), w, 0.5)
interact("dc_security", "locked", (7.8, 21.7, 1.3), 0.9)
# ducts, pillars, hanging signs, clutter
st(L.cylinder("duct_main", 0.42, 16.0, (0, 24.95, 3.75), M["pipe_wrap"], (0, rad(90), 0), vertices=14))
for x in (-6.4, -2.2, 2.2, 6.4):
    st(L.cylinder(f"duct_ring_{x}", 0.45, 0.08, (x, 24.95, 3.75), M["steel_dark"], (0, rad(90), 0), vertices=14))
for x in (-7.72, 7.72):
    for y in (7.9, 17.0, 24.6):
        st(L.box(f"pillar_{x}_{y}", (0.5, 0.5, HH), (x, y, HH / 2), M["concrete_wall"], bevel=0.04))
        collide(x, y, 0.55, 0.55)
for nm, x in (("a", -3.55), ("b", 0.0), ("c", 3.55)):
    L.plane(f"sign_aisle_{nm}", (0.8, 0.34), (x, 9.12, 2.62), S["sign_lit"], (rad(90), 0, 0))
    st(L.box(f"aisle_sign_{nm}", (0.86, 0.04, 0.4), (x, 9.15, 2.62), M["steel_dark"], bevel=0.008))
    for k in (-1, 1):
        L.cable(f"unlit_sign_{nm}_{k}", [(x + k * 0.36, 9.15, 2.8), (x + k * 0.36, 9.15, 3.6), (x + k * 0.36, 9.15, HH)], 0.006, M["steel_dark"], 1)
for k, (x, y, s, a) in enumerate(((6.9, 7.6, 0.7, 12), (7.2, 23.9, 0.6, -9), (-6.6, 24.6, 0.75, 18), (-7.0, 7.9, 0.55, -20))):
    o = st(L.box(f"dcrate_{k}", (s, s * 0.8, s * 0.7), (x, y, s * 0.35), M["crate"], (0, 0, rad(a)), 0.02))
    collide(x, y, s, s * 0.8, rad(a))
for k in range(7):  # dropped drive sleds and papers down the cold aisle
    st(L.box(f"sled_{k}", (0.1, 0.15, 0.026), (rng.uniform(-1.1, 1.1), 9.5 + k * 1.9 + rng.uniform(-0.5, 0.5), 0.014), M["steel"], (0, 0, rad(rng.uniform(0, 180))), 0))
for k in range(4):
    st(L.box(f"hpaper_{k}", (0.21, 0.3, 0.004), (rng.uniform(-1.1, 1.1), 10.5 + k * 3.2, 0.004), M["paper"], (0, 0, rad(rng.uniform(0, 180))), 0))
interact("dc_racks", "info", (1.4, 13.0, 1.3), 0.7)
interact("dc_fallen", "info", (-3.5, 11.6, 0.9), 1.0)
L.empty("fx_dust_hall", (0, 16.4, 2.0))
L.empty("fx_mist_hall", (0, 17.5, 0.0))
L.camera("Cam_StyleFrame", (-0.75, 8.75, 1.5), (0.35, 16.0, 1.66), fov_deg=58)

# =====================================================================================
# OPERATIONS ROOM (NOC)
# =====================================================================================
loc.zone("dc_noc", "Operations room", (8.4, 14.4, 8.9, 15.9), 3.0, 512)
loc.shell(M["floor_tile"], M["panel_wall"], M["concrete_ceiling"], {"W": [(9.3, 10.3, 2.2), (10.7, 15.1, 2.3)]})
collide(8.2, 12.9, 0.4, 4.4)  # the window
st(L.box("noc_sill", (0.4, 4.4, 0.95), (8.2, 12.9, 0.475), M["steel_dark"], bevel=0.01))
for y in (12.17, 13.63):
    st(L.box(f"noc_mullion_{y}", (0.08, 0.06, 1.35), (8.2, y, 1.62), M["steel_dark"], bevel=0.005))
loc.glass(L.quad("glass_noc", [(8.2, 10.7, 0.95), (8.2, 15.1, 0.95), (8.2, 15.1, 2.3), (8.2, 10.7, 2.3)], GLASS, X))
# the video wall
st(L.box("vwall_frame", (0.12, 4.6, 1.9), (14.32, 12.6, 1.75), M["steel_dark"], bevel=0.01))
WALLSCREENS = ["screen_dead", "screen_rackmap", "screen_dead", "screen_nexus", "screen_dead", "screen_dead"]
for i, kind in enumerate(WALLSCREENS):
    c, r = i % 3, i // 3
    L.plane(f"{kind}_vw{i}", (1.4, 0.84), (14.25, 14.1 - c * 1.5, 2.22 - r * 0.92), S[kind], (rad(90), 0, rad(-90)))
collide(14.3, 12.6, 0.3, 4.6)
interact("dc_videowall", "read", (14.1, 12.6, 1.8), 1.4)
# desks
for i, y in enumerate((10.7, 12.6, 14.5)):
    collide(12.0, y, 0.85, 1.65)
    st(L.box(f"noc_desk_{i}", (0.8, 1.6, 0.05), (12.0, y, 0.76), M["panel_wall"], bevel=0.01))
    for dy in (-0.72, 0.72):
        st(L.box(f"noc_leg_{i}_{dy}", (0.7, 0.05, 0.74), (12.0, y + dy, 0.37), M["steel_dark"], bevel=0.005))
    for j, dy in enumerate((-0.36, 0.36)):
        kind = "screen_login" if (i, j) == (1, 1) else "screen_dead"
        st(L.box(f"noc_mon_{i}{j}", (0.05, 0.62, 0.4), (12.18, y + dy, 1.12), M["steel_dark"], bevel=0.012))
        st(L.box(f"noc_monfoot_{i}{j}", (0.16, 0.2, 0.14), (12.2, y + dy, 0.85), M["steel_dark"], bevel=0.01))
        L.plane(f"{kind}_noc{i}{j}", (0.56, 0.34), (12.15, y + dy, 1.12), S[kind], (rad(90), 0, rad(-90)))
    st(L.box(f"noc_kbd_{i}", (0.15, 0.42, 0.02), (11.78, y, 0.795), M["rubber"], bevel=0.004))
L.point_light("light_noc_screen", (11.9, 12.96, 1.2), L.srgb("#22e3ff"), 8, 0.2)
L.empty("fx_noc_screen", (12.1, 12.96, 1.12))
interact("dc_noc_terminal", "terminal", (11.95, 12.9, 1.1), 0.6)


def chair(name, x, y, z, rot):
    m = turn((x, y, z), rot)
    e = m.to_euler()
    for nm, size, p in (("seat", (0.46, 0.46, 0.07), (0, 0, 0.46)), ("back", (0.06, 0.42, 0.5), (-0.24, 0, 0.78)), ("post", (0.06, 0.06, 0.4), (0, 0, 0.24)), ("base1", (0.56, 0.07, 0.05), (0, 0, 0.04)), ("base2", (0.07, 0.56, 0.05), (0, 0, 0.04))):
        st(L.box(f"{name}_{nm}", size, tuple(m @ Vector(p)), M["rubber"] if nm in ("seat", "back") else M["steel_dark"], tuple(e), 0.015))


chair("chair_a", 11.15, 10.8, 0, (0, 0, -18))
chair("chair_c", 10.8, 14.2, 0.3, (88, 0, 40))  # knocked over
collide(11.15, 10.8, 0.5, 0.5)
collide(10.8, 14.0, 0.7, 0.7)
for i, (x, y, a) in enumerate(((11.85, 11.2, 14), (11.75, 14.75, -20), (11.9, 14.2, 3))):
    st(L.box(f"npaper_{i}", (0.21, 0.3, 0.004), (x, y, 0.79 + i * 0.001), M["paper"], (0, 0, rad(a)), 0))
st(L.box("dc_shiftlog", (0.24, 0.32, 0.02), (11.86, 12.15, 0.8), M["paper"], (0, 0, rad(8)), 0.002))
interact("dc_shiftlog", "read", (11.86, 12.15, 0.82), 0.3)
st(L.cylinder("noc_mug", 0.04, 0.1, (11.95, 13.55, 0.835), M["paper"], vertices=12))
st(L.box("dc_whiteboard", (1.9, 0.03, 1.1), (11.3, 15.87, 1.7), M["whiteboard"], bevel=0.005))
L.plane("sign_whiteboard", (1.8, 1.0), (11.3, 15.85, 1.7), S["screen_dead"], (rad(90), 0, 0))
interact("dc_whiteboard", "read", (11.3, 15.8, 1.7), 0.8)
for k in range(3):
    st(L.box(f"locker_{k}", (0.5, 0.42, 1.9), (13.0 + k * 0.52, 9.13, 0.95), M["steel"], bevel=0.012))
collide(13.5, 9.13, 1.6, 0.5)
st(L.box("coffee_table", (0.9, 0.45, 0.8), (10.4 + 0.6, 9.15, 0.4), M["steel_dark"], bevel=0.015))
st(L.box("coffee_machine", (0.3, 0.32, 0.42), (10.85, 9.13, 1.01), M["rubber"], bevel=0.02))
L.box("emit_amber_coffee", (0.03, 0.005, 0.02), (10.9, 9.295, 1.1), E["emit_amber"], bevel=0)
collide(11.0, 9.15, 0.95, 0.5)
interact("dc_coffee", "info", (10.85, 9.25, 1.05), 0.35)
strip("noc_a", 11.2, 12.6, 2.86, 85, length=1.8)
strip("noc_b", 13.3, 10.4, 2.86, 0, on=False)
L.point_light("light_noc_fill", (12.2, 11.4, 2.1), L.srgb("#a4c2ee"), 14, 0.5)
L.empty("fx_dust_noc", (11.4, 12.4, 1.5))
DOOR_NOC = [L.box("door_noc_panel", (0.07, 0.98, 2.18), (8.2, 9.8, 1.09), M["panel_wall"], bevel=0.012),
            L.box("door_noc_grip", (0.13, 0.05, 0.4), (8.2, 10.12, 1.05), M["steel_dark"], bevel=0.01),
            L.box("door_noc_band", (0.08, 0.9, 0.12), (8.2, 9.8, 1.7), M["steel_dark"], bevel=0)]
loc.doors.append({"id": "door_dc_noc", "objects": DOOR_NOC, "slide": (0.0, -1.02), "mode": "press", "collider": (8.2, 9.8, 0.4, 1.0)})
interact("door_dc_noc", "door", (8.05, 9.8, 1.2), 0.7)

# =====================================================================================
# COOLING PLANT
# =====================================================================================
loc.zone("dc_cool", "Cooling plant", (-14.4, -8.4, 8.9, 15.9), 4.4, 512)
loc.shell(M["concrete_floor"], M["concrete_wall"], M["concrete_ceiling"], {"E": [(11.5, 12.9, 2.4)]})
for i, y in enumerate((10.0, 12.3, 14.6)):
    collide(-13.85, y, 1.1, 1.75)
    st(L.box(f"crac_{i}", (0.95, 1.65, 2.2), (-13.9, y, 1.12), M["cooler"], bevel=0.03))
    st(L.box(f"crac_plinth_{i}", (1.0, 1.7, 0.1), (-13.9, y, 0.05), M["steel_dark"], bevel=0.005))
    st(L.box(f"crac_grille_{i}", (0.02, 1.4, 0.5), (-13.42, y, 0.5), M["steel_dark"], bevel=0))
    st(L.cylinder(f"crac_ring_{i}", 0.52, 0.06, (-13.41, y, 1.5), M["steel_dark"], (0, rad(90), 0), vertices=24, cap=False))
    st(L.cylinder(f"crac_disc_{i}", 0.5, 0.01, (-13.418, y, 1.5), M["rubber"], (0, rad(90), 0), vertices=24))
    for k in range(5):  # fan blades: the last unit's still turns (runtime)
        a = rad(k * 72 + i * 20)
        nm = f"spin_fan_{k}" if i == 2 else f"fan_{i}_{k}"
        b = L.box(nm, (0.012, 0.13, 0.42), (-13.385, y - math.sin(a) * 0.24, 1.5 + math.cos(a) * 0.24), M["steel_dark"], (a, 0, 0), 0)
        if i != 2:
            st(b)
    st(L.cylinder(f"crac_pipe_{i}", 0.09, 1.5, (-13.9, y, 2.95), M["pipe_wrap"], vertices=12))
L.empty("fx_fan", (-13.385, 14.6, 1.5))
for k, z in enumerate((3.65, 3.3)):
    st(L.cylinder(f"cool_main_{k}", 0.14, 7.0, (-13.9 + k * 0.42, 12.4, z), M["pipe_wrap"], (rad(90), 0, 0), vertices=14))
st(L.cylinder("cool_cross", 0.2, 5.4, (-11.1, 15.3, 3.6), M["pipe_wrap"], (0, rad(90), 0), vertices=14))
# pump skid
collide(-10.6, 15.1, 1.9, 1.1)
st(L.box("pump_base", (1.8, 0.95, 0.2), (-10.6, 15.15, 0.1), M["steel_dark"], bevel=0.02))
st(L.cylinder("pump_body", 0.32, 0.9, (-10.9, 15.15, 0.58), M["cooler"], (0, rad(90), 0), vertices=18))
st(L.cylinder("pump_head", 0.4, 0.22, (-10.3, 15.15, 0.62), M["steel"], (0, rad(90), 0), vertices=18))
st(L.cylinder("pump_riser", 0.11, 2.8, (-10.3, 15.15, 2.2), M["pipe_wrap"], vertices=12))
st(L.cylinder("valve_wheel", 0.2, 0.03, (-10.3, 14.95, 1.45), M["hazard"], (rad(90), 0, 0), vertices=16, cap=False))
st(L.cylinder("valve_hub", 0.05, 0.12, (-10.3, 14.98, 1.45), M["steel_dark"], (rad(90), 0, 0), vertices=10))
interact("dc_pump", "info", (-10.4, 14.8, 1.0), 0.7)
interact("dc_crac", "info", (-13.3, 14.6, 1.4), 0.8)
st(L.box("gauge_panel", (0.8, 0.05, 0.6), (-12.4, 8.93, 1.6), M["steel"], bevel=0.01))
for k in range(3):
    st(L.cylinder(f"gauge_{k}", 0.09, 0.03, (-12.65 + k * 0.25, 8.97, 1.68), M["paper"], (rad(90), 0, 0), vertices=16))
L.box("emit_amber_gauge", (0.06, 0.01, 0.03), (-12.4, 8.96, 1.42), E["emit_amber"], bevel=0)
interact("dc_gauges", "read", (-12.4, 9.0, 1.6), 0.5)
PUDDLE = [(-11.25 + math.cos(k / 18 * math.tau) * r * 1.0, 12.35 + math.sin(k / 18 * math.tau) * r * 1.35) for k, r in enumerate((1.2, 1.3, 1.15, 0.95, 1.05, 1.3, 1.42, 1.3, 1.05, 0.9, 1.0, 1.2, 1.3, 1.15, 0.95, 0.85, 0.95, 1.1))]
pm = bpy.data.meshes.new("cool_puddle")
pm.from_pydata([(*p, 0.008) for p in PUDDLE], [], [tuple(range(18))])
pm.materials.append(M["water"])
po = bpy.data.objects.new("cool_puddle", pm)
bpy.context.collection.objects.link(po)
st(po)
L.empty("fx_puddle", (-11.25, 12.35, 0.012))
for k, (x, y, s) in enumerate(((-9.0, 9.5, 0.7), (-9.1, 10.2, 0.5))):
    st(L.box(f"ccrate_{k}", (s, s * 0.8, s * 0.7), (x, y, s * 0.35), M["crate"], (0, 0, rad(8 - 20 * k)), 0.02))
    collide(x, y, s, s * 0.8)
strip("cool_a", -10.4, 12.2, 3.6, 135, along="x", ceiling=4.4)
strip("cool_b", -12.6, 9.9, 3.6, 0, on=False, ceiling=4.4)
L.cylinder("emit_amber_beacon_cool", 0.06, 0.12, (-12.4, 9.02, 2.25), E["emit_amber"], vertices=12)
L.empty("fx_amber_cool", (-12.4, 9.05, 2.25))
L.point_light("light_cool_fill", (-12.0, 12.6, 3.0), L.srgb("#8fb2e6"), 26, 0.5)
L.point_light("light_cool_amber", (-12.4, 9.25, 2.2), L.srgb(AMBER), 22, 0.06)
L.empty("fx_mist_cool", (-11.4, 12.4, 0.0))
L.empty("fx_dust_cool", (-11.4, 12.4, 2.0))
DOOR_COOL = [L.box("door_cool_panel", (0.09, 1.38, 2.38), (-8.2, 12.2, 1.19), M["cooler"], bevel=0.015),
             L.box("door_cool_bar", (0.14, 1.2, 0.09), (-8.2, 12.2, 1.05), M["steel_dark"], bevel=0.01),
             L.box("door_cool_hazard", (0.1, 1.3, 0.14), (-8.2, 12.2, 2.1), M["hazard"], bevel=0)]
loc.doors.append({"id": "door_dc_cool", "objects": DOOR_COOL, "slide": (0.0, -1.45), "mode": "hold", "collider": (-8.2, 12.2, 0.4, 1.4)})
interact("door_dc_cool", "door", (-8.05, 12.2, 1.2), 0.8)

# =====================================================================================
# TAPE ARCHIVE
# =====================================================================================
loc.zone("dc_tape", "Tape archive", (-14.4, -8.4, 17.9, 24.9), 3.3, 512)
loc.shell(M["floor_tile"], M["panel_wall"], M["concrete_ceiling"], {"E": [(20.2, 22.2, 2.7)]})
SH = 2.4  # shelf height
for nm, x0, y0, w, face in (("n", -13.9, 24.35, 4.8, NY), ("s", -13.9, 18.45, 4.8, Y)):
    # shelves full of tapes along both long walls: one printed front, a top and an end
    yb = 24.9 if face == NY else 17.9
    u, start = (X, x0) if face == NY else (NX, x0 + w)
    loc.panel(f"tapes_{nm}", (start, y0, 0), u, Z, w, SH, M["tape_shelf"])
    st(L.quad(f"tapes_top_{nm}", [(x0, min(y0, yb), SH), (x0 + w, min(y0, yb), SH), (x0 + w, max(y0, yb), SH), (x0, max(y0, yb), SH)], M["steel_dark"], Z))
    st(L.quad(f"tapes_end_{nm}", [(x0 + w, y0, 0), (x0 + w, yb, 0), (x0 + w, yb, SH), (x0 + w, y0, SH)], M["steel_dark"], X))
    collide(x0 + w / 2, (y0 + yb) / 2, w, abs(yb - y0))
# the robot that used to fetch them, stopped mid-reach
st(L.box("robot_rail", (4.8, 0.14, 0.08), (-11.5, 21.5, 0.04), M["steel_dark"], bevel=0.01))
st(L.box("robot_rail_top", (4.8, 0.1, 0.1), (-11.5, 21.5, 3.2), M["steel_dark"], bevel=0.01))
st(L.box("robot_mast", (0.18, 0.18, 3.1), (-12.3, 21.5, 1.6), M["steel"], bevel=0.02))
st(L.box("robot_carriage", (0.36, 0.34, 0.4), (-12.3, 21.5, 1.35), M["steel_dark"], bevel=0.03))
st(L.box("robot_arm_1", (0.12, 1.1, 0.12), (-12.3, 22.1, 1.42), M["steel"], (rad(16), 0, 0), 0.02))
st(L.box("robot_arm_2", (0.09, 0.8, 0.09), (-12.18, 22.95, 1.62), M["steel"], (rad(8), 0, rad(-12)), 0.015))
st(L.box("robot_grip", (0.24, 0.16, 0.1), (-12.08, 23.38, 1.68), M["steel_dark"], bevel=0.01))
L.box("emit_blue_robot", (0.05, 0.01, 0.02), (-12.3, 21.325, 1.45), E["emit_blue"], bevel=0)
collide(-12.3, 21.5, 0.5, 0.45)
collide(-12.25, 22.6, 0.4, 1.9)
interact("dc_robot", "info", (-12.3, 21.4, 1.4), 0.6)
interact("dc_tapes", "read", (-11.4, 24.3, 1.4), 1.1)
# reading desk with a tape drive
collide(-9.0, 18.9, 0.8, 1.3)
st(L.box("tdesk", (0.75, 1.3, 0.05), (-8.98, 18.9, 0.76), M["steel"], bevel=0.01))
st(L.box("tdesk_side", (0.7, 0.05, 0.74), (-8.98, 18.3, 0.37), M["steel_dark"], bevel=0.005))
st(L.box("tdesk_side2", (0.7, 0.05, 0.74), (-8.98, 19.5, 0.37), M["steel_dark"], bevel=0.005))
st(L.box("tape_drive", (0.4, 0.44, 0.2), (-8.9, 18.75, 0.89), M["steel_dark"], bevel=0.01))
L.box("emit_blue_drive", (0.005, 0.05, 0.015), (-9.105, 18.65, 0.93), E["emit_blue"], bevel=0)
for k in range(5):
    st(L.box(f"tape_loose_{k}", (0.11, 0.105, 0.022), (-9.05 + rng.uniform(-0.1, 0.1), 19.2 + rng.uniform(-0.1, 0.12), 0.796 + k * 0.023), M["rubber"], (0, 0, rad(rng.uniform(-30, 30))), 0))
interact("dc_drive", "info", (-9.0, 18.8, 0.95), 0.45)
for k in range(9):
    st(L.box(f"tape_floor_{k}", (0.11, 0.105, 0.022), (rng.uniform(-13.2, -9.6), rng.uniform(22.6, 24.0), 0.012), M["rubber"], (0, 0, rad(rng.uniform(0, 180))), 0))
strip("tape_a", -10.6, 21.3, 3.1, 80, along="x")
strip("tape_b", -13.2, 21.3, 3.1, 0, on=False, along="x")
L.point_light("light_tape_fill", (-12.0, 20.6, 2.2), L.srgb("#a4c2ee"), 14, 0.5)
L.empty("fx_dust_tape", (-11.4, 21.4, 1.6))
L.plane("sign_tape", (1.3, 0.26), (-7.97, 21.2, 2.92), S["sign_lit"], (rad(90), 0, rad(90)))

# =====================================================================================
# WARDEN'S RELAY VAULT — the one thing in the building with full power
# =====================================================================================
loc.zone("dc_vault", "Relay vault", (-4.0, 4.0, 26.3, 32.3), 4.4, 512)
loc.shell(M["floor_tile"], M["panel_wall"], M["concrete_ceiling"], {"S": [(-3.0, 3.0, 3.2)]})
collide(0, 26.1, 6.0, 0.5)
for x in (-2.97, -1.0, 1.0, 2.97):
    st(L.box(f"vault_mullion_{x}", (0.09, 0.14, 3.2), (x, 26.1, 1.6), M["steel_dark"], bevel=0.01))
st(L.box("vault_rail", (6.0, 0.14, 0.09), (0, 26.1, 2.3), M["steel_dark"], bevel=0.01))
st(L.box("vault_foot", (6.0, 0.2, 0.14), (0, 26.1, 0.07), M["steel_dark"], bevel=0.01))
loc.glass(L.quad("glass_vault", [(-3.0, 26.1, 0.1), (3.0, 26.1, 0.1), (3.0, 26.1, 3.2), (-3.0, 26.1, 3.2)], GLASS, NY))
for k in range(3):  # three black monoliths around the relay core
    x = (k - 1) * 1.5
    y = 30.4 - abs(k - 1) * 0.9
    a = -(k - 1) * 24
    st(L.box(f"mono_{k}", (0.95, 0.7, 2.9 + (0.5 if k == 1 else 0)), (x, y, 1.45 + (0.25 if k == 1 else 0)), M["steel_dark"], (0, 0, rad(a)), 0.03))
    for s in (-0.2, 0.2):
        px, py = x + math.cos(rad(a)) * s - math.sin(rad(-a)) * -0.0, y + math.sin(rad(a)) * s
        fx, fy = math.sin(rad(a)) * 0.358, -math.cos(rad(a)) * 0.358
        L.box(f"emit_magenta_mono_{k}_{s}", (0.022, 0.012, 2.5), (px + fx, py + fy, 1.5), E["emit_magenta"], (0, 0, rad(a)), 0)
for k in range(6):  # NEXUS's hexagon, from six thin bars
    a = rad(k * 60)
    L.box(f"emit_core_bar_{k}", (0.03, 0.02, 0.5), (math.cos(a) * 0.433, 30.0, 2.45 + math.sin(a) * 0.433), E["emit_magenta"], (0, -a, 0), 0)
L.cylinder("emit_core_heart", 0.13, 0.04, (0, 30.0, 2.45), E["emit_magenta"], (rad(90), 0, 0), vertices=24)
L.empty("fx_core", (0, 29.8, 2.45))
LIT_BEFORE.append(L.point_light("light_core", (0, 28.9, 2.4), L.srgb(MAGENTA), 120, 0.35))
LIT_BEFORE.append(L.point_light("light_core_low", (0, 28.0, 0.7), L.srgb(MAGENTA), 26, 0.4))
later(L.point_light("light_ours", (0, 28.9, 2.4), L.srgb("#22e3ff"), 95, 0.35))
later(L.point_light("light_ours_low", (0, 28.0, 0.7), L.srgb("#22e3ff"), 20, 0.4))
for k in range(6):
    x = -2.4 + k * 0.95
    L.cable(f"unlit_vault_cable_{k}", [(x, 32.2, 3.9), (x * 0.7, 31.2, 3.2 + 0.2 * (k % 2)), (x * 0.35, 30.6, 3.0)], 0.05, M["rubber"], 5)
    L.cable(f"unlit_vault_floor_{k}", [(x * 0.4, 30.3, 0.05), (x * 0.9, 28.6 + 0.2 * (k % 3), 0.05), (x * 1.25, 26.6, 0.05)], 0.035, M["rubber"], 5)
L.empty("fx_vault_glow", (0, 26.9, 1.7))
loc.cur = loc.zones["dc_hall"]  # used from the hall's side of the glass
interact("dc_vault", "locked", (0, 25.95, 1.5), 1.2)

# =====================================================================================
# WARDEN's glowing parts die with the relay; soft fill grows with the restored strips
LIT_BEFORE += [o for o in bpy.data.objects if o.name.startswith(("emit_magenta_mono", "emit_core"))]
for x, y, w in ((0, 12.2, 60), (0, 19.6, 60), (-3.55, 14.9, 60), (3.55, 14.9, 60), (6.9, 16.4, 50), (-6.9, 16.6, 50), (3.55, 22.6, 40), (-3.55, 21.0, 40)):
    later(L.point_light(f"light_on_fill_{x}_{y}", (x, y, 3.2), L.srgb("#c3d6f4"), w, 0.6))
loc.variants = [("dc_hall", "restored", LIT_LATER, LIT_BEFORE), ("dc_hall_racks", "restored", LIT_LATER, LIT_BEFORE), ("dc_vault", "restored", LIT_LATER, LIT_BEFORE)]
loc.bake_all()
loc.export(
    "Gameplay data for datacenter.glb, in three.js coordinates (x right, y up, z = -Blender y). Generated by tools/blender/datacenter.py.",
    bench=[
        ((0, 1.2, 1.65), (0, 6.0, 1.5)), ((0, 5.6, 1.65), (0, 14.0, 1.6)), ((0, 8.4, 1.62), (0.4, 25.0, 1.7)), ((-0.2, 13.0, 1.62), (0.6, 26.0, 1.8)),
        ((0, 15.7, 1.62), (6.0, 15.7, 1.4)), ((0, 20.0, 1.62), (0, 30.0, 2.2)), ((0, 24.4, 1.62), (0, 30.0, 2.3)), ((-3.5, 24.5, 1.62), (-7.0, 21.2, 1.5)),
        ((-6.8, 21.2, 1.62), (-12.5, 21.8, 1.4)), ((-10.2, 21.2, 1.62), (-12.6, 24.3, 1.5)), ((-6.9, 21.0, 1.62), (-6.9, 13.0, 1.5)), ((-6.9, 12.2, 1.62), (-13.6, 12.6, 1.5)),
        ((-9.8, 12.2, 1.62), (-13.6, 14.4, 1.5)), ((-6.9, 11.0, 1.62), (0, 8.0, 1.5)), ((-3.4, 8.5, 1.62), (6.0, 9.4, 1.5)), ((6.6, 9.8, 1.62), (12.0, 11.6, 1.4)),
        ((9.6, 9.8, 1.62), (13.8, 13.0, 1.6)), ((9.8, 12.4, 1.62), (2.0, 15.6, 1.5)),
    ],
)
