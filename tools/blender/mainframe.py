"""
NEON PROTOCOL — the NEXUS Mainframe (M9b): seven zones, baked, with gameplay metadata.

    python3 tools/blender/mainframe.py [--samples 384] [--scale 1.0] [--out public/models/mainframe]

Its own coordinate system: the player comes in from the east lane at y = 1 and walks north. Blender
metres, X right, Y north, Z up:

    GATE      x[ -2.2,  2.2]  y[ 0.0,  5.0]  the staff way in: wet concrete, then an arch of light
    LOBBY     x[ -8.0,  8.0]  y[ 5.4, 19.4]  6.5 m high: a desk, a museum piece, nobody
    OPS       x[-19.4, -8.4]  y[ 7.6, 18.6]  operations, nine desks, seen from the lobby through a long window (west)
    KITCHEN   x[  8.4, 14.4]  y[ 6.0, 12.2]  the staff kitchen, open to the lobby (east)
    ROOM 07   x[  8.4, 14.4]  y[12.6, 18.6]  behind the kitchen, on no plan: Kestrel's old office
    HALL      x[ -6.0,  6.0]  y[19.8, 37.8]  the machine hall: seven rows of cabinets on either side
    CORE      x[ -5.0,  5.0]  y[38.2, 48.2]  8 m high: where WARDEN is. Seen through glass, opened by the story

Light (ART_BIBLE section 3): sterile white-gold, hardly any haze. White walls, black polished stone, gold lines in the
floor that lead to the core. Magenta only where WARDEN is. The only warm lamp in the building is in Room 07.

What is black and polished mirrors its lamps: the game draws the glowing parts a second time below the floor, together
with the plain boxes named mirror_* (walls and columns in their average colour). Lines named fx_inlay_<path>_<n> are
the corners of the gold lines, for the light that runs along them.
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
ap.add_argument("--out", default="public/models/mainframe")
ap.add_argument("--export-only", action="store_true", help="reuse the lightmaps already in --out: only for changes to parts that are not baked")
args = ap.parse_args(sys.argv[1:])

L.reset_scene(args.samples)
rad = math.radians
rng = random.Random(7)
loc = Location("mainframe", args.out, args.samples, args.scale, args.export_only)
st, collide, interact = loc.st, loc.collide, loc.interact

M = {
    "marble": L.material("marble", (0.03, 0.03, 0.033), 0.15),
    "marble_floor": L.material("marble_floor", (0.03, 0.03, 0.033), 0.15),  # the one that mirrors
    "enamel": L.material("enamel", (0.6, 0.585, 0.55), 0.5),
    "gold": L.material("gold", (0.5, 0.33, 0.12), 0.35),
    "mf_ceiling": L.material("mf_ceiling", (0.06, 0.058, 0.055), 0.9),
    "mf_cabinet": L.material("mf_cabinet", (0.5, 0.49, 0.46), 0.5),
    "mf_cabinet_off": L.material("mf_cabinet_off", (0.5, 0.49, 0.46), 0.5),
    "row_end": L.material("row_end", (0.55, 0.54, 0.5), 0.5),
    "carpet": L.material("carpet", (0.07, 0.07, 0.078), 0.95),
    "concrete_wall": L.material("concrete_wall", (0.1, 0.103, 0.11), 0.92),
    "concrete_floor": L.material("concrete_floor", (0.09, 0.092, 0.1), 0.85),
    "concrete_ceiling": L.material("concrete_ceiling", (0.05, 0.052, 0.058), 0.95),
    "floor_tile": L.material("floor_tile", (0.2, 0.21, 0.23), 0.6),
    "steel": L.material("steel", (0.09, 0.1, 0.115), 0.5),
    "steel_dark": L.material("steel_dark", (0.035, 0.038, 0.045), 0.55),
    "rubber": L.material("rubber", (0.02, 0.021, 0.024), 0.9),
    "paper": L.material("paper", (0.55, 0.52, 0.45), 0.9),
    "wood": L.material("wood", (0.16, 0.095, 0.05), 0.75),
    "crate": L.material("crate", (0.16, 0.12, 0.08), 0.8),
    "fabric": L.material("fabric", (0.13, 0.05, 0.045), 0.95),
    "shutter": L.material("shutter", (0.13, 0.14, 0.155), 0.55),
    "hazard": L.material("hazard", (0.45, 0.28, 0.02), 0.7),
}
HEX = {"ivory": "#fff0d2", "gold": "#ffc062", "warm": "#ffb866", "amber": "#ffb020", "cyan": "#22e3ff", "green": "#46ffa0", "magenta": "#ff2e88"}
E = {k: L.material(f"emit_{k}", (0, 0, 0), emission=L.srgb(v), strength=7) for k, v in HEX.items()}
S = {"print": L.material("sign_print", (0.3, 0.3, 0.3), 0.8)}
SC = {
    "login": L.material("screen_login", (0, 0, 0), emission=L.srgb(HEX["cyan"]), strength=2.2),
    "nexus": L.material("screen_nexus", (0, 0, 0), emission=L.srgb(HEX["magenta"]), strength=1.2),
    "dead": L.material("screen_dead", (0.01, 0.012, 0.015), 0.15),
}
GLASS = L.material("glass", (0.5, 0.6, 0.7), 0.05)
MIRROR = {k: L.material(f"mirror_{k}", (0.3, 0.3, 0.3)) for k in ("wall", "white", "gold", "dark", "ceil", "rose")}
Z, X, Y, NX, NY = (0, 0, 1), (1, 0, 0), (0, 1, 0), (-1, 0, 0), (0, -1, 0)
SOUTH, NORTH, WEST, EAST = (rad(90), 0, 0), (rad(90), 0, rad(180)), (rad(90), 0, rad(-90)), (rad(90), 0, rad(90))
FACE = {SOUTH: NY, NORTH: Y, WEST: NX, EAST: X}


def strip(name, x, y, z, watts, along="y", length=1.6, color="ivory", width=0.12):
    """A flush lamp in a ceiling: frame, tube, its light, a marker for the halo."""
    rot = (0, 0, 0 if along == "y" else rad(90))
    st(L.box(f"frame_{name}", (width + 0.08, length + 0.08, 0.04), (x, y, z + 0.025), M["gold"], rot, 0.006))
    L.box(f"emit_{color}_{name}", (width, length, 0.02), (x, y, z), E[color], rot, 0)
    L.empty(f"fx_strip_{name}", (x, y, z - 0.03))
    if watts:
        L.area_light(f"light_{name}", (x, y, z - 0.03), rot, L.srgb(HEX[color]), watts, (width, length))


def printed(name, size, pos, rot):
    """Something to read on a wall: the game draws it (signs.ts). It must not light or shade the bake."""
    return loc.glass(L.plane(f"sign_{name}", size, pos, S["print"], rot))


def late(name, o):
    """Something that is only there once the story has got to it: the game shows it (mainframe.ts). Not baked."""
    o.name = f"late_{name}"
    return loc.glass(o)


def mirror(kind, size, pos):
    """A plain box that only exists in the floor's reflection."""
    o = L.box(f"mirror_{kind}_{len(bpy.data.objects)}", size, pos, MIRROR[kind], bevel=0)
    o.hide_render = True
    loc.not_baked.append(o)


def mirror_walls(x0, x1, y0, y1, h, kind="wall", north=None):
    """The four walls and the ceiling as the floor shows them."""
    for s, p, c in (((x1 - x0, 0.02, h), ((x0 + x1) / 2, y0 - 0.02, h / 2), kind), ((x1 - x0, 0.02, h), ((x0 + x1) / 2, y1 + 0.02, h / 2), north or kind),
                    ((0.02, y1 - y0, h), (x0 - 0.02, (y0 + y1) / 2, h / 2), kind), ((0.02, y1 - y0, h), (x1 + 0.02, (y0 + y1) / 2, h / 2), kind),
                    ((x1 - x0, y1 - y0, 0.02), ((x0 + x1) / 2, (y0 + y1) / 2, h + 0.05), "ceil")):
        mirror(c, s, p)


def inlay(path, pts, w=0.07):
    """A gold line let into the floor, mitred at its corners."""
    for i, p in enumerate(pts):
        L.empty(f"fx_inlay_{path}_{i:02d}", (p[0], p[1], 0))
    for i in range(len(pts) - 1):
        a, b = Vector((*pts[i], 0.004)), Vector((*pts[i + 1], 0.004))
        d = (b - a).normalized()
        n = Vector((-d.y, d.x, 0)) * (w / 2)
        st(L.quad(f"inlay_{path}_{i}", [tuple(a - n), tuple(b - n), tuple(b + n), tuple(a + n)], M["gold"], Z))


def ring(name, c, r, z, n, w, h, mat, phase=0.0):
    """A polygon of bars round c, in the floor plan."""
    side = 2 * r * math.tan(math.pi / n)
    out = []
    for k in range(n):
        a = phase + k * 2 * math.pi / n
        out.append(L.box(f"{name}_{k}", (w, side + w * 0.55, h), (c[0] + math.cos(a) * r, c[1] + math.sin(a) * r, z), mat, (0, 0, a), 0))
    return out


def chair(name, x, y, turned, mat="steel_dark"):
    m = turn((x, y, 0), (0, 0, turned))
    st(L.box(f"{name}_seat", (0.46, 0.46, 0.06), tuple(m @ Vector((0, 0, 0.48))), M[mat], (0, 0, rad(turned)), 0.02))
    st(L.box(f"{name}_back", (0.42, 0.05, 0.46), tuple(m @ Vector((0, -0.23, 0.84))), M[mat], (0, 0, rad(turned)), 0.02))
    st(L.cylinder(f"{name}_post", 0.03, 0.44, (x, y, 0.24), M["steel_dark"], vertices=6))
    st(L.cylinder(f"{name}_foot", 0.22, 0.03, (x, y, 0.016), M["steel_dark"], vertices=8))
    collide(x, y, 0.42, 0.42)


# =====================================================================================
# GATE — the last of the rain, and then no weather at all
# =====================================================================================
loc.zone("mf_gate", "Tower gate", (-2.2, 2.2, 0.0, 5.0), 3.2, 256)
loc.shell(M["concrete_floor"], M["concrete_wall"], M["concrete_ceiling"], {"N": [(-0.9, 0.9, 2.5)]})
loc.panel("gate_shutter", (1.3, 0.012, 0), NX, Z, 2.6, 2.7, M["shutter"])
st(L.box("gate_shutterbox", (2.9, 0.3, 0.34), (0, 0.15, 2.87), M["steel_dark"], bevel=0.02))
for s in (-1, 1):
    st(L.box(f"gate_rail_{s}", (0.1, 0.12, 2.7), (s * 1.36, 0.06, 1.35), M["steel_dark"], bevel=0.01))
    st(L.box(f"arch_{s}", (0.42, 1.1, 3.2), (s * 1.99, 3.55, 1.6), M["enamel"], bevel=0.01))
    st(L.box(f"arch_trim_{s}", (0.03, 1.12, 2.9), (s * 1.772, 3.55, 1.45), M["gold"], bevel=0))
    L.box(f"emit_ivory_arch_{s}", (0.014, 0.06, 2.6), (s * 1.75, 3.55, 1.42), E["ivory"], bevel=0)
    L.empty(f"fx_strip_arch_{s}", (s * 1.73, 3.55, 1.5))
    L.area_light(f"light_arch_{s}", (s * 1.7, 3.55, 1.42), (0, rad(90) * s, 0), L.srgb(HEX["ivory"]), 16, (2.6, 0.06))
    collide(s * 1.99, 3.55, 0.44, 1.12)
st(L.box("arch_top", (3.58, 1.1, 0.5), (0, 3.55, 2.95), M["enamel"], bevel=0.01))
printed("welcome", (1.9, 0.34), (0, 2.985, 2.92), SOUTH)
st(L.box("gate_lamp", (0.3, 0.14, 0.14), (-1.7, 0.08, 2.5), M["steel_dark"], bevel=0.02))
L.box("emit_amber_gate", (0.22, 0.03, 0.06), (-1.7, 0.16, 2.48), E["amber"], bevel=0)
L.empty("fx_glow_amber_1", (-1.7, 0.2, 2.48))
L.point_light("light_gate_amber", (-1.5, 0.45, 2.35), L.srgb(HEX["amber"]), 36, 0.15)
st(L.box("gate_bin", (0.45, 0.45, 0.7), (1.85, 1.2, 0.35), M["steel"], bevel=0.03))
collide(1.85, 1.2, 0.48, 0.48)
# one umbrella: they were told to take theirs
st(L.cylinder("gate_umbrella", 0.032, 0.95, (1.79, 1.26, 0.85), M["fabric"], (0.12, -0.17, 0), vertices=8))
st(L.cylinder("gate_umbrella_grip", 0.014, 0.16, (1.7, 1.2, 1.38), M["wood"], (0.12, -0.17, 0), vertices=6))
L.point_light("light_gate_corner", (1.0, 1.5, 2.9), L.srgb(HEX["ivory"]), 20, 0.3)
interact("mf_umbrellas", "info", (1.85, 1.3, 0.9), 0.4)
printed("order", (0.62, 0.84), (-2.188, 1.75, 1.55), EAST)
interact("mf_order", "read", (-2.1, 1.75, 1.5), 0.5)
interact("mf_exit", "info", (0, 0.2, 1.2), 0.9)
L.empty("spawn", (0, 1.05, 0))
DOOR_GATE = [L.box("door_gate_leaf", (1.78, 0.08, 2.48), (0, 5.2, 1.24), M["enamel"], bevel=0.01),
             L.box("door_gate_trim", (0.05, 0.1, 2.4), (0.72, 5.2, 1.24), M["gold"], bevel=0),
             L.box("door_gate_trim2", (0.05, 0.1, 2.4), (-0.72, 5.2, 1.24), M["gold"], bevel=0)]
loc.doors.append({"id": "door_mf_gate", "objects": DOOR_GATE, "slide": (1.84, 0.0), "mode": "press", "collider": (0, 5.2, 1.8, 0.4)})
interact("door_mf_gate", "door", (0, 5.05, 1.2), 0.8)

# =====================================================================================
# LOBBY
# =====================================================================================
LX, LY0, LY1, LH = 8.0, 5.4, 19.4, 6.5
OPS_DOOR, OPS_WIN = (9.0, 10.2, 2.4), (11.4, 17.8, 2.9)
KIT = (7.4, 9.4, 2.6)
loc.zone("mf_lobby", "Lobby", (-LX, LX, LY0, LY1), LH, 1024)
loc.shell(M["marble_floor"], M["enamel"], M["mf_ceiling"], {
    "S": [(-0.9, 0.9, 2.5)], "W": [OPS_DOOR, OPS_WIN], "E": [KIT], "N": [(-1.1, 1.1, 2.8)],
}, reveals=[("S", -0.9, 0.9, 2.5), ("W", *OPS_DOOR), ("W", *OPS_WIN), ("E", *KIT), ("N", -1.1, 1.1, 2.8)])
mirror_walls(-LX, LX, LY0, LY1, LH)
# skirting and a gold line at the height of a raised hand
for nm, size, pos in (("s1", (7.1, 0.03, 0.1), (-4.45, LY0 + 0.015, 0.05)), ("s2", (7.1, 0.03, 0.1), (4.45, LY0 + 0.015, 0.05)),
                      ("n1", (6.9, 0.03, 0.1), (-4.55, LY1 - 0.015, 0.05)), ("n2", (6.9, 0.03, 0.1), (4.55, LY1 - 0.015, 0.05)),
                      ("sl", (16, 0.025, 0.05), (0, LY0 + 0.0125, 3.3)), ("nl", (16, 0.025, 0.05), (0, LY1 - 0.0125, 3.3)),
                      ("wl", (0.025, 14, 0.05), (-LX + 0.0125, 12.4, 3.3)), ("el", (0.025, 14, 0.05), (LX - 0.0125, 12.4, 3.3)),
                      ("e1", (0.03, 10.0, 0.1), (LX - 0.015, 14.4, 0.05)), ("dw1", (0.06, 0.08, 2.8), (-1.13, LY1 - 0.03, 1.4)),
                      ("dw2", (0.06, 0.08, 2.8), (1.13, LY1 - 0.03, 1.4)), ("dw3", (2.32, 0.08, 0.06), (0, LY1 - 0.03, 2.83))):
    st(L.box(f"trim_{nm}", size, pos, M["gold"], bevel=0))
# the night outside, through a long high window over the way in
printed("night", (14.0, 2.2), (0, LY0 + 0.02, 4.7), NORTH)
for k in range(8):
    st(L.box(f"night_bar_{k}", (0.05, 0.09, 2.24), (-7.0 + k * 2.0, LY0 + 0.05, 4.7), M["gold"], bevel=0))
for z in (3.58, 5.82):
    st(L.box(f"night_sill_{z}", (14.1, 0.16, 0.06), (0, LY0 + 0.08, z), M["gold"], bevel=0))
interact("mf_night", "info", (0, LY0 + 0.3, 2.9), 1.2)
for s in (-1, 1):  # columns with a slot of light
    for k, y in enumerate((8.0, 11.9, 15.8)):
        st(L.box(f"col_{s}_{k}", (0.66, 0.66, LH), (s * 4.7, y, LH / 2), M["enamel"], bevel=0.02))
        st(L.box(f"col_foot_{s}_{k}", (0.74, 0.74, 0.16), (s * 4.7, y, 0.08), M["gold"], bevel=0.008))
        L.box(f"emit_ivory_col_{s}_{k}", (0.012, 0.05, 4.6), (s * (4.7 - 0.336), y, 3.3), E["ivory"], bevel=0)
        L.empty(f"fx_strip_col_{s}_{k}", (s * 4.35, y, 3.3))
        L.area_light(f"light_col_{s}_{k}", (s * 4.33, y, 3.3), (0, rad(90) * s, 0), L.srgb(HEX["ivory"]), 60, (4.6, 0.05))
        mirror("white", (0.66, 0.66, LH), (s * 4.7, y, LH / 2))
        collide(s * 4.7, y, 0.74, 0.74)
# the desk: an island of black stone
DY = 12.6
for nm, size, pos in (("front", (4.4, 0.5, 1.08), (0, DY, 0.54)), ("w", (0.5, 1.5, 1.08), (-1.95, DY + 1.0, 0.54)), ("e", (0.5, 1.5, 1.08), (1.95, DY + 1.0, 0.54))):
    st(L.box(f"desk_{nm}", size, pos, M["marble"], bevel=0.015))
    st(L.box(f"desk_band_{nm}", (size[0] + 0.02, size[1] + 0.02, 0.05), (pos[0], pos[1], 0.9), M["gold"], bevel=0))
    collide(pos[0], pos[1], size[0], size[1])
st(L.box("desk_inner", (3.4, 0.55, 0.05), (0, DY + 0.5, 0.76), M["enamel"], bevel=0.01))
collide(0, DY + 0.5, 3.4, 0.55)
L.box("emit_gold_desk", (4.1, 0.012, 0.03), (0, DY - 0.257, 0.2), E["gold"], bevel=0)
L.area_light("light_desk_kick", (0, DY - 0.34, 0.2), (rad(-90), 0, 0), L.srgb(HEX["gold"]), 9, (4.1, 0.05))
st(L.box("desk_mon", (0.62, 0.05, 0.4), (-0.75, DY + 0.42, 1.1), M["enamel"], bevel=0.012))
st(L.box("desk_monfoot", (0.2, 0.18, 0.14), (-0.75, DY + 0.4, 0.85), M["gold"], bevel=0.01))
L.plane("screen_login_front", (0.56, 0.34), (-0.75, DY + 0.448, 1.1), SC["login"], NORTH)
st(L.box("desk_kbd", (0.42, 0.15, 0.02), (-0.75, DY + 0.66, 0.795), M["steel_dark"], bevel=0.004))
interact("mf_front_terminal", "terminal", (-0.75, DY + 0.7, 1.1), 0.6)
chair("desk_chair", 0.2, DY + 1.45, 168)
st(L.cylinder("badge_bowl", 0.2, 0.09, (1.0, DY, 1.125), M["gold"], vertices=14))
for k in range(22):  # two hundred and fourteen of them
    a, r = rng.uniform(0, 6.28), rng.uniform(0, 0.15)
    st(L.box(f"badge_{k}", (0.085, 0.054, 0.006), (1.0 + math.cos(a) * r, DY + math.sin(a) * r, 1.18 + 0.05 * (0.15 - r) / 0.15 + k * 0.0016), M[("enamel", "paper")[k % 2]], (rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3), rng.uniform(0, 3)), 0))
interact("mf_badges", "info", (1.0, DY, 1.2), 0.45)
st(L.box("desk_bell", (0.1, 0.1, 0.05), (-0.2, DY, 1.105), M["gold"], bevel=0.02))
interact("mf_bell", "info", (-0.2, DY - 0.05, 1.12), 0.3)
# over it, a hexagon of light
for o in ring("emit_ivory_hex", (0, DY + 0.3), 1.75, 5.25, 6, 0.1, 0.05, E["ivory"]):
    pass
for o in ring("hex_frame", (0, DY + 0.3), 1.75, 5.32, 6, 0.16, 0.08, M["gold"]):
    st(o)
for k in range(6):
    a = k * math.pi / 3
    hx, hy = math.cos(a) * 1.75, DY + 0.3 + math.sin(a) * 1.75
    L.empty(f"fx_strip_hex_{k}", (hx, hy, 5.2))
    L.cable(f"unlit_hex_{k}", [(hx, hy, 5.35), (hx, hy, 5.9), (hx, hy, LH)], 0.008, M["rubber"], 1)
L.area_light("light_hex", (0, DY + 0.3, 5.2), (0, 0, 0), L.srgb(HEX["ivory"]), 420, (3.2, 3.2))
for s in (-1, 1):
    strip(f"lob_{s}", s * 6.5, 12.4, LH - 0.03, 260, length=9.0)
    strip(f"lob_in_{s}", s * 2.6, 7.4, LH - 0.03, 60, length=2.2)
# the emblem over the way to the machines: a hexagon, and one eye
for k in range(6):
    a = rad(30) + k * math.pi / 3
    st(L.box(f"emblem_{k}", (1.02, 0.1, 0.13), (math.cos(a) * 0.82, LY1 - 0.07, 4.75 + math.sin(a) * 0.82), M["gold"], (0, -(a + math.pi / 2), 0), 0.01))
o = L.cylinder("emit_magenta_emblem", 0.17, 0.05, (0, LY1 - 0.06, 4.75), E["magenta"], (rad(90), 0, 0), vertices=18)
L.empty("fx_glow_magenta_1", (0, LY1 - 0.15, 4.75))
L.point_light("light_emblem", (0, LY1 - 0.5, 4.75), L.srgb(HEX["magenta"]), 7, 0.2)
# the turnstiles stand open: they were told to, on the third
for s in (-1, 1):
    for x in (0.98, 2.36, 3.74):
        st(L.box(f"turn_{s}_{x}", (0.22, 1.25, 1.0), (s * x, 17.1, 0.5), M["enamel"], bevel=0.02))
        st(L.box(f"turn_top_{s}_{x}", (0.24, 1.27, 0.04), (s * x, 17.1, 1.02), M["gold"], bevel=0))
        L.box(f"emit_gold_turn_{s}_{x}", (0.1, 0.24, 0.012), (s * x, 16.75, 1.045), E["gold"], bevel=0)
        collide(s * x, 17.1, 0.26, 1.3)
    st(L.box(f"turn_rail_{s}", (4.1, 0.06, 0.06), (s * 5.95, 17.1, 1.0), M["gold"], bevel=0))
    for x in (5.2, 6.6):
        st(L.box(f"turn_post_{s}_{x}", (0.06, 0.06, 1.0), (s * x, 17.1, 0.5), M["gold"], bevel=0))
    loc.glass(L.quad(f"glass_turn_{s}", [(s * 3.9, 17.1, 0.08), (s * 7.98, 17.1, 0.08), (s * 7.98, 17.1, 0.97), (s * 3.9, 17.1, 0.97)], GLASS, NY))
    collide(s * 5.95, 17.1, 4.1, 0.1)
interact("mf_turnstiles", "info", (0.98, 16.7, 1.1), 0.5)
# the museum piece: the first computer, in a glass case
VX, VY = -6.4, 7.0
st(L.box("vit_plinth", (1.15, 0.9, 0.86), (VX, VY, 0.43), M["marble"], bevel=0.012))
st(L.box("vit_edge", (1.17, 0.92, 0.04), (VX, VY, 0.84), M["gold"], bevel=0))
collide(VX, VY, 1.2, 0.95)
st(L.box("old_case", (0.5, 0.42, 0.13), (VX, VY - 0.05, 0.935), M["paper"], bevel=0.012))
st(L.box("old_crt", (0.4, 0.38, 0.34), (VX, VY - 0.07, 1.175), M["paper"], bevel=0.025))
L.plane("screen_dead_old", (0.29, 0.22), (VX, VY + 0.123, 1.19), SC["dead"], NORTH)
printed("first", (0.28, 0.21), (VX, VY + 0.1245, 1.19), NORTH)  # what it says when it wakes up
L.box("emit_green_old", (0.014, 0.008, 0.01), (VX + 0.19, VY + 0.165, 0.925), E["green"], bevel=0)
st(L.box("old_keys", (0.44, 0.16, 0.03), (VX, VY + 0.3, 0.885), M["paper"], bevel=0.006))
VG = [(VX - 0.53, VY - 0.41), (VX + 0.53, VY - 0.41), (VX + 0.53, VY + 0.41), (VX - 0.53, VY + 0.41)]
for k in range(4):
    a, b = VG[k], VG[(k + 1) % 4]
    loc.glass(L.quad(f"glass_vit_{k}", [(*a, 0.86), (*b, 0.86), (*b, 1.5), (*a, 1.5)], GLASS, (NY, X, Y, NX)[k]))
    st(L.box(f"vit_post_{k}", (0.022, 0.022, 0.64), (*a, 1.18), M["gold"], bevel=0))
st(L.box("vit_lid", (1.08, 0.84, 0.025), (VX, VY, 1.51), M["gold"], bevel=0))
printed("plaque", (0.62, 0.3), (VX, VY + 0.461, 0.58), NORTH)
L.area_light("light_vit", (VX, VY + 0.1, 1.48), (0, 0, 0), L.srgb(HEX["warm"]), 9, (0.7, 0.4))
interact("mf_vitrine", "read", (VX, VY + 0.3, 1.1), 0.7)
# benches, and a tree that nobody has watered since the third
for s in (-1, 1):
    st(L.box(f"lbench_{s}", (0.62, 2.4, 0.34), (s * 6.7, 13.4, 0.17), M["marble"], bevel=0.012))
    st(L.box(f"lbench_pad_{s}", (0.6, 2.38, 0.1), (s * 6.7, 13.4, 0.39), M["enamel"], bevel=0.03))
    collide(s * 6.7, 13.4, 0.66, 2.45)
st(L.box("coat", (0.5, 0.75, 0.05), (6.7, 12.75, 0.465), M["fabric"], (0, rad(4), rad(12)), 0.02))
interact("mf_coat", "info", (6.6, 12.8, 0.6), 0.5)
TX, TY = 6.5, 15.6
st(L.box("tree_box", (0.95, 0.95, 0.55), (TX, TY, 0.275), M["marble"], bevel=0.012))
st(L.box("tree_soil", (0.8, 0.8, 0.02), (TX, TY, 0.555), M["rubber"], bevel=0))
collide(TX, TY, 1.0, 1.0)
st(L.cable("tree_trunk", [(TX, TY, 0.5), (TX + 0.05, TY, 1.3), (TX - 0.04, TY + 0.05, 2.3)], 0.045, M["wood"], 4))
for k in range(9):
    a, z = rng.uniform(0, 6.28), 1.25 + k * 0.13
    r = rng.uniform(0.45, 0.8)
    st(L.cable(f"tree_branch_{k}", [(TX + 0.02, TY, z), (TX + math.cos(a) * r * 0.5, TY + math.sin(a) * r * 0.5, z + 0.3), (TX + math.cos(a) * r, TY + math.sin(a) * r, z + 0.75)], 0.016, M["wood"], 2))
for k in range(16):  # leaves, on the floor
    a, r = rng.uniform(0, 6.28), rng.uniform(0.35, 1.25)
    st(L.box(f"leaf_{k}", (0.09, 0.05, 0.004), (TX + math.cos(a) * r, TY + math.sin(a) * r, 0.56 if r < 0.45 else 0.006), M["crate"], (0, 0, rng.uniform(0, 3)), 0))
interact("mf_tree", "info", (TX, TY - 0.3, 1.1), 0.7)
# who is on which floor, and the glass of the operations room
st(L.box("dir_frame", (0.05, 1.5, 1.9), (LX - 0.025, 11.4, 1.75), M["gold"], bevel=0))
printed("directory", (1.42, 1.82), (LX - 0.055, 11.4, 1.75), WEST)
interact("mf_directory", "read", (LX - 0.15, 11.4, 1.7), 0.8)
st(L.box("win_sill", (0.44, 6.4, 0.8), (-8.2, 14.6, 0.4), M["enamel"], bevel=0))
for k in range(5):
    st(L.box(f"win_bar_{k}", (0.07, 0.05, 2.1), (-8.2, 11.42 + k * 1.59, 1.85), M["gold"], bevel=0))
loc.glass(L.quad("glass_ops", [(-8.2, 11.4, 0.8), (-8.2, 17.8, 0.8), (-8.2, 17.8, 2.9), (-8.2, 11.4, 2.9)], GLASS, X))
collide(-8.2, 14.6, 0.44, 6.4)
# the lines in the floor
inlay("a", [(0, 0.4), (0, 9.4)])
inlay("b", [(0, 9.4), (-2.95, 10.9), (-2.95, 14.6), (0, 16.1)])
inlay("c", [(0, 9.4), (2.95, 10.9), (2.95, 14.6), (0, 16.1)])
inlay("d", [(-2.95, 10.9), (-5.6, 9.6), (-8.0, 9.6)])
mirror("dark", (4.4, 0.5, 1.08), (0, DY, 0.54))
L.camera("Cam_StyleFrame", (1.1, 6.2, 1.62), (-0.35, 18.0, 2.75), fov_deg=66)

# =====================================================================================
# OPERATIONS
# =====================================================================================
loc.zone("mf_ops", "Operations", (-19.4, -8.4, 7.6, 18.6), 3.6, 512)
loc.shell(M["carpet"], M["enamel"], M["mf_ceiling"], {"E": [OPS_DOOR, OPS_WIN]})
st(L.box("board_frame", (0.06, 6.3, 2.5), (-19.37, 13.1, 1.95), M["gold"], bevel=0.01))
BOARD = L.plane("sign_board", (6.16, 2.36), (-19.33, 13.1, 1.95), SC["nexus"], EAST)
L.area_light("light_board", (-19.0, 13.1, 1.9), (0, rad(-90), 0), L.srgb("#ffb7d0"), 40, (2.2, 6.0))
interact("mf_board", "read", (-19.2, 13.1, 1.7), 2.2)
SCREENS = {(0, 1): "login", (1, 0): "nexus", (1, 2): "nexus", (2, 1): "nexus"}
for r, x in enumerate((-16.6, -13.9, -11.2)):
    for c, y in enumerate((10.3, 13.1, 15.9)):
        st(L.box(f"ops_desk_{r}{c}", (0.8, 2.0, 0.05), (x, y, 0.75), M["enamel"], bevel=0.01))
        for s in (-1, 1):
            st(L.box(f"ops_leg_{r}{c}{s}", (0.7, 0.04, 0.73), (x, y + s * 0.95, 0.365), M["gold"], bevel=0))
        collide(x, y, 0.84, 2.04)
        st(L.box(f"ops_mon_{r}{c}", (0.05, 0.7, 0.44), (x - 0.22, y, 1.13), M["steel_dark"], bevel=0.012))
        st(L.box(f"ops_monfoot_{r}{c}", (0.18, 0.2, 0.14), (x - 0.22, y, 0.85), M["steel_dark"], bevel=0.01))
        kind = SCREENS.get((r, c), "dead")
        L.plane(f"screen_{kind}_ops{r}{c}", (0.64, 0.38), (x - 0.19, y, 1.13), SC[kind], EAST)
        st(L.box(f"ops_kbd_{r}{c}", (0.15, 0.42, 0.02), (x + 0.12, y, 0.785), M["steel_dark"], bevel=0.004))
        chair(f"ops_chair_{r}{c}", x + (0.62 if (r, c) != (1, 1) else 0.95), y + (0 if (r, c) != (1, 1) else 0.3), 90 if (r, c) != (1, 1) else 50)
interact("mf_ops_terminal", "terminal", (-16.4, 13.1, 1.1), 0.6)
st(L.cylinder("cake", 0.16, 0.1, (-13.75, 16.45, 0.825), M["paper"], vertices=16))  # somebody was going to be thirty
st(L.cylinder("cake_plate", 0.21, 0.012, (-13.75, 16.45, 0.78), M["gold"], vertices=16))
st(L.box("cake_gone", (0.1, 0.14, 0.11), (-13.64, 16.53, 0.826), M["enamel"], (0, 0, 0.5), 0))
for k in range(3):
    st(L.cylinder(f"candle_{k}", 0.006, 0.07, (-13.8 + k * 0.03, 16.42 - k * 0.03, 0.91), M[("hazard", "fabric", "hazard")[k]], vertices=6))
interact("mf_cake", "info", (-13.7, 16.4, 0.95), 0.45)
for k, (x, y) in enumerate(((-11.05, 9.6), (-13.75, 12.4), (-16.45, 15.3), (-11.05, 16.6), (-16.5, 9.6))):  # mugs, where they were put down
    st(L.cylinder(f"mug_{k}", 0.042, 0.095, (x, y, 0.823), M[("gold", "enamel", "fabric", "steel", "enamel")[k]], vertices=10))
st(L.box("note_ops", (0.21, 0.29, 0.003), (-11.0, 13.6, 0.778), M["paper"], (0, 0, 1.7), 0))
st(L.cylinder("note_pen", 0.006, 0.15, (-10.9, 13.72, 0.785), M["steel_dark"], (0, rad(90), 0.5), vertices=6))
interact("mf_note", "read", (-11.0, 13.6, 0.85), 0.4)
printed("clock", (0.62, 0.62), (-13.9, 18.588, 2.5), SOUTH)
interact("mf_clock", "info", (-13.9, 18.4, 2.2), 0.6)
st(L.box("cabinet_ops", (3.0, 0.45, 1.1), (-13.9, 7.85, 0.55), M["enamel"], bevel=0.01))
st(L.box("cabinet_ops_top", (3.04, 0.47, 0.03), (-13.9, 7.85, 1.115), M["gold"], bevel=0))
collide(-13.9, 7.85, 3.0, 0.5)
st(L.box("books_ops", (0.9, 0.24, 0.05), (-14.5, 7.85, 1.155), M["hazard"], (0, 0, 0.06), 0.004))
interact("mf_runbook", "read", (-14.5, 7.95, 1.25), 0.5)
for k, x in enumerate((-16.4, -12.6, -9.9)):
    strip(f"ops_{k}", x, 13.1, 3.57, 105, length=6.4)
DOOR_OPS = [L.box("door_ops_leaf", (0.07, 1.18, 2.38), (-8.2, 9.6, 1.19), M["enamel"], bevel=0.01),
            L.box("door_ops_grip", (0.15, 0.05, 1.1), (-8.2, 9.12, 1.15), M["gold"], bevel=0.008)]
loc.doors.append({"id": "door_mf_ops", "objects": DOOR_OPS, "slide": (0.0, -1.22), "mode": "press", "collider": (-8.2, 9.6, 0.4, 1.2)})
loc.cur = loc.zones["mf_lobby"]
interact("door_mf_ops", "door", (-8.0, 9.6, 1.2), 0.7)

# =====================================================================================
# THE KITCHEN — coffee for two hundred and fourteen
# =====================================================================================
ROOM07 = (10.4, 11.4, 2.2)
loc.zone("mf_kitchen", "Staff kitchen", (8.4, 14.4, 6.0, 12.2), 3.0, 512)
loc.shell(M["floor_tile"], M["enamel"], M["mf_ceiling"], {"W": [KIT], "N": [ROOM07]}, reveals=[("N", *ROOM07)])
st(L.box("kit_counter", (0.7, 5.0, 0.9), (14.05, 9.3, 0.45), M["enamel"], bevel=0.01))
st(L.box("kit_top", (0.74, 5.04, 0.04), (14.04, 9.3, 0.92), M["marble"], bevel=0.008))
collide(14.05, 9.3, 0.75, 5.05)
st(L.box("kit_shelf", (0.36, 3.6, 0.04), (14.22, 9.6, 1.95), M["gold"], bevel=0))
CMX, CMY = 14.05, 8.3
st(L.box("coffee", (0.55, 0.8, 0.62), (CMX, CMY, 1.25), M["enamel"], bevel=0.03))
st(L.box("coffee_hood", (0.6, 0.84, 0.08), (CMX - 0.02, CMY, 1.58), M["gold"], bevel=0.01))
st(L.box("coffee_gap", (0.2, 0.5, 0.3), (CMX - 0.19, CMY, 1.13), M["rubber"], bevel=0))
L.box("emit_amber_coffee", (0.008, 0.3, 0.07), (CMX - 0.279, CMY, 1.43), E["amber"], bevel=0)
L.empty("fx_glow_amber_2", (CMX - 0.33, CMY, 1.43))
L.point_light("light_coffee", (CMX - 0.6, CMY, 1.45), L.srgb(HEX["warm"]), 9, 0.15)
L.empty("fx_steam", (CMX - 0.2, CMY, 1.2))
interact("mf_coffee", "info", (CMX - 0.3, CMY, 1.3), 0.6)
cups = []
for x in (13.83, 14.0, 14.17):  # every one of them full, and cold
    cups += [(x, 9.05 + k * 0.155, 0.94) for k in range(17)]
TABLES = ((11.0, 7.1), (12.1, 9.9))
for t, (x, y) in enumerate(TABLES):
    st(L.cylinder(f"table_{t}", 0.48, 0.035, (x, y, 0.74), M["marble"], vertices=20))
    st(L.cylinder(f"table_post_{t}", 0.045, 0.72, (x, y, 0.37), M["gold"], vertices=8))
    st(L.cylinder(f"table_foot_{t}", 0.26, 0.025, (x, y, 0.013), M["gold"], vertices=12))
    collide(x, y, 0.8, 0.8)
    cups += [(x + (i - 2) * 0.16, y + (j - 2) * 0.16, 0.758) for i in range(5) for j in range(5) if (i - 2) ** 2 + (j - 2) ** 2 < 7]
    for k in range(3):
        a = rad(40 + 120 * k + 60 * t)
        sx, sy = x + math.cos(a) * 0.82, y + math.sin(a) * 0.82
        st(L.cylinder(f"kstool_{t}{k}", 0.17, 0.05, (sx, sy, 0.48), M["enamel"], vertices=12))
        st(L.cylinder(f"kstool_leg_{t}{k}", 0.03, 0.46, (sx, sy, 0.23), M["gold"], vertices=6))
        collide(sx, sy, 0.28, 0.28)
for k, (x, y, z) in enumerate(cups):
    st(L.cylinder(f"cup_{k}", 0.041, 0.1, (x, y, z + 0.05), M["paper"], vertices=7))
interact("mf_cups", "info", (12.1, 9.9, 0.9), 0.7)
st(L.box("fridge", (0.72, 0.75, 1.95), (14.02, 6.4, 0.975), M["enamel"], bevel=0.02))
st(L.box("fridge_grip", (0.03, 0.03, 0.9), (13.64, 6.68, 1.2), M["gold"], bevel=0))
collide(14.02, 6.4, 0.76, 0.78)
printed("fridge", (0.42, 0.5), (13.655, 6.35, 1.42), WEST)
interact("mf_fridge", "read", (13.6, 6.4, 1.4), 0.5)
printed("calendar", (0.62, 0.8), (10.0, 6.012, 1.65), NORTH)
interact("mf_calendar", "read", (10.0, 6.15, 1.6), 0.6)
strip("kit_a", 11.2, 9.1, 2.97, 75, length=3.6)
strip("kit_b", 13.5, 9.1, 2.97, 34, length=3.6)
DOOR_07 = [L.box("door_07_leaf", (0.98, 0.07, 2.18), (10.9, 12.4, 1.09), M["steel"], bevel=0.01),
           L.box("door_07_grip", (0.04, 0.14, 0.3), (10.55, 12.4, 1.05), M["steel_dark"], bevel=0.008)]
loc.doors.append({"id": "door_mf_07", "objects": DOOR_07, "slide": (1.02, 0.0), "mode": "press", "collider": (10.9, 12.4, 1.0, 0.4)})
printed("storage", (0.36, 0.2), (9.95, 12.188, 1.62), SOUTH)
interact("door_mf_07", "door", (10.9, 12.25, 1.2), 0.7)

# =====================================================================================
# ROOM 07 — somebody worked here, and could hear it from the kitchen
# =====================================================================================
loc.zone("mf_room07", "Room 07", (8.4, 14.4, 12.6, 18.6), 2.8, 512)
loc.shell(M["wood"], M["concrete_wall"], M["concrete_ceiling"], {"S": [ROOM07]})
st(L.box("desk07", (2.2, 0.8, 0.05), (11.6, 18.1, 0.74), M["wood"], bevel=0.01))
for s in (-1, 1):
    st(L.box(f"desk07_leg_{s}", (0.05, 0.7, 0.72), (11.6 + s * 1.05, 18.1, 0.36), M["steel_dark"], bevel=0.005))
collide(11.6, 18.15, 2.3, 0.9)
st(L.box("crt07", (0.5, 0.42, 0.42), (11.5, 18.28, 1.0), M["paper"], bevel=0.03))
st(L.box("crt07_case", (0.56, 0.46, 0.1), (11.5, 18.26, 0.81), M["paper"], bevel=0.01))
L.plane("screen_login_07", (0.4, 0.29), (11.5, 18.062, 1.02), SC["login"], SOUTH)
L.point_light("light_crt07", (11.5, 17.7, 1.1), L.srgb(HEX["cyan"]), 5, 0.15)
st(L.box("kbd07", (0.44, 0.17, 0.03), (11.5, 17.86, 0.78), M["paper"], bevel=0.005))
interact("mf_07_terminal", "terminal", (11.5, 17.9, 1.0), 0.6)
st(L.cylinder("lamp07_foot", 0.08, 0.02, (12.35, 18.2, 0.775), M["steel_dark"], vertices=12))
st(L.cylinder("lamp07_stem", 0.012, 0.42, (12.35, 18.2, 0.98), M["steel_dark"], vertices=6))
st(L.cylinder("lamp07_shade", 0.13, 0.12, (12.3, 18.1, 1.24), M["fabric"], vertices=14, cap=False))
L.cylinder("emit_warm_lamp07", 0.05, 0.06, (12.3, 18.1, 1.2), E["warm"], vertices=10)
L.empty("fx_glow_warm_1", (12.3, 18.08, 1.2))
L.point_light("light_lamp07", (12.3, 17.95, 1.16), L.srgb(HEX["warm"]), 130, 0.1)
L.point_light("light_fill07", (10.2, 15.2, 2.3), L.srgb("#e0b088"), 95, 0.5)
printed("photo", (0.2, 0.15), (10.85, 18.2, 0.86), (rad(78), 0, 0))
interact("mf_photo", "info", (10.85, 18.1, 0.9), 0.35)
chair("chair07", 11.5, 17.1, 8, "fabric")
printed("wrenplan", (2.3, 1.4), (14.37, 15.6, 1.6), WEST)
st(L.box("wb_frame", (0.03, 2.4, 1.5), (14.395, 15.6, 1.6), M["steel"], bevel=0.005))
interact("mf_whiteboard", "read", (14.25, 15.6, 1.6), 1.0)
printed("drawnwindow", (1.5, 1.15), (8.412, 15.2, 1.65), EAST)
interact("mf_drawnwindow", "info", (8.55, 15.2, 1.6), 0.8)
st(L.cylinder("kettle", 0.09, 0.2, (10.72, 17.95, 0.865), M["steel"], vertices=12))
for k, (x, y, z, s) in enumerate(((9.0, 13.3, 0, 0.62), (9.05, 13.35, 0.62, 0.5), (9.75, 13.15, 0, 0.5), (13.8, 13.2, 0, 0.7), (13.75, 13.25, 0.7, 0.55), (13.05, 13.1, 0, 0.5), (13.9, 17.9, 0, 0.6), (13.85, 17.85, 0.6, 0.5), (8.9, 17.9, 0, 0.6), (8.95, 17.2, 0, 0.45))):
    st(L.box(f"box07_{k}", (s, s * 0.9, s), (x, y, z + s / 2), M["crate"], (0, 0, rad(rng.uniform(-9, 9))), 0.01))
    if z == 0:
        collide(x, y, s, s * 0.9)
interact("mf_boxes", "info", (9.1, 13.4, 1.0), 0.6)
st(L.box("coat07_hook", (0.03, 0.16, 0.06), (14.37, 17.05, 1.75), M["steel"], bevel=0.005))
st(L.box("coat07", (0.14, 0.46, 1.05), (14.28, 17.05, 1.2), M["rubber"], bevel=0.05))
interact("mf_cardigan", "info", (14.2, 17.05, 1.3), 0.5)
st(L.box("rug07", (2.6, 1.8, 0.012), (11.4, 15.3, 0.006), M["fabric"], (0, 0, rad(4)), 0))

# =====================================================================================
# THE MACHINE HALL
# =====================================================================================
HX, HY0, HY1, HH = 6.0, 19.8, 37.8, 5.0
CORE_WIN = (-4.2, 4.2, 4.2)
loc.zone("mf_hall", "Machine hall", (-HX, HX, HY0, HY1), HH, 1024)
loc.shell(M["marble_floor"], M["enamel"], M["mf_ceiling"], {"S": [(-1.1, 1.1, 2.8)], "N": [CORE_WIN]}, reveals=[("N", *CORE_WIN)])
mirror_walls(-HX, HX, HY0, HY1, HH, north="rose")
ROWS, RD, RH, RX = [21.9 + k * 2.2 for k in range(7)], 0.84, 2.5, 1.8
for k, y in enumerate(ROWS):
    for s in (-1, 1):
        xa, xb = (RX, HX) if s > 0 else (-HX, -RX)
        w = xb - xa
        doors = M["mf_cabinet_off" if k == 6 and s < 0 else "mf_cabinet"]
        loc.panel(f"row_{k}{s}_s", (xa, y - RD / 2, 0), X, Z, w, RH, doors, 0.6 * (k % 3))
        loc.panel(f"row_{k}{s}_n", (xb, y + RD / 2, 0), NX, Z, w, RH, doors, 0.6 * (k % 2) + 0.6)
        st(L.quad(f"row_{k}{s}_top", [(xa, y - RD / 2, RH), (xb, y - RD / 2, RH), (xb, y + RD / 2, RH), (xa, y + RD / 2, RH)], M["steel_dark"], Z))
        # its end on the aisle: a number, a gold edge, and one line of light
        if s > 0:
            loc.panel(f"row_{k}{s}_end", (xa, y + RD / 2, 0), NY, Z, RD, RH, M["row_end"], k * RD)
        else:
            loc.panel(f"row_{k}{s}_end", (xb, y - RD / 2, 0), Y, Z, RD, RH, M["row_end"], k * RD)
        ex = s * RX
        for dy in (-RD / 2, RD / 2):
            st(L.box(f"row_edge_{k}{s}{dy}", (0.05, 0.035, RH), (ex - s * 0.005, y + dy, RH / 2), M["gold"], bevel=0))
        st(L.box(f"row_cap_{k}{s}", (0.05, RD + 0.03, 0.05), (ex - s * 0.005, y, RH), M["gold"], bevel=0))
        dark = k == 6 and s < 0
        if dark:  # row 7, left: everything in it is off but one lamp
            L.box("emit_amber_row7", (0.014, 0.04, 0.04), (ex - s * 0.02, y, 1.2), E["amber"], bevel=0)
            L.empty("fx_glow_amber_3", (ex + 0.05, y, 1.2))
        else:
            L.box(f"emit_ivory_row_{k}{s}", (0.014, 0.05, 1.5), (ex - s * 0.012, y, 1.35), E["ivory"], bevel=0)
            L.area_light(f"light_row_{k}{s}", (ex - s * 0.05, y, 1.35), (0, rad(90) * s, 0), L.srgb(HEX["ivory"]), 7, (1.5, 0.05))
            for f, fy in ((-1, y - RD / 2), (1, y + RD / 2)):  # a thin line along the top of each front
                L.box(f"emit_gold_front_{k}{s}{f}", (w - 0.5, 0.012, 0.018), ((xa + xb) / 2 + s * 0.1, fy + f * 0.008, RH - 0.1), E["gold"], bevel=0)
        collide((xa + xb) / 2, y, w, RD)
        mirror("white", (w, RD, RH), ((xa + xb) / 2, y, RH / 2))
        if k < 6:
            L.point_light(f"light_bay_{k}{s}", (s * 4.2, y + 1.1, 3.4), L.srgb(HEX["ivory"]), 22, 0.5)
interact("mf_row7", "info", (-1.8, ROWS[6], 1.3), 0.6)
interact("mf_cabinets", "info", (1.8, ROWS[1], 1.3), 0.6)
for s in (-1, 1):
    st(L.box(f"tray_{s}", (0.34, 17.4, 0.05), (s * 1.75, 28.8, 3.7), M["gold"], bevel=0.005))
    for k in range(4):
        L.cable(f"unlit_tray_{s}_{k}", [(s * (1.62 + k * 0.08), 20.2, 3.76), (s * (1.66 + k * 0.07), 29.0, 3.76), (s * (1.62 + k * 0.08), 37.4, 3.76)], 0.028, M["rubber"], 3)
    for y in (20.6, 24.7, 28.8, 32.9, 37.0):
        st(L.box(f"tray_rod_{s}_{y}", (0.02, 0.02, 1.25), (s * 1.75, y, 4.35), M["gold"], bevel=0))
for k in range(3):
    strip(f"hall_{k}", 0, 22.8 + k * 6.0, HH - 0.03, 190, length=4.6, width=0.2)
# the console in front of the glass
st(L.box("con_post", (0.5, 0.34, 0.98), (2.5, 37.25, 0.49), M["marble"], bevel=0.012))
st(L.box("con_top", (0.78, 0.5, 0.05), (2.5, 37.2, 1.02), M["gold"], (rad(14), 0, 0), 0.008))
st(L.box("con_mon", (0.66, 0.05, 0.42), (2.5, 37.34, 1.35), M["steel_dark"], bevel=0.012))
L.plane("screen_login_core", (0.6, 0.36), (2.5, 37.312, 1.35), SC["login"], SOUTH)
collide(2.5, 37.25, 0.8, 0.55)
interact("mf_core_terminal", "terminal", (2.5, 37.0, 1.25), 0.6)
DOOR_HALL = [L.box("door_hall_leaf", (2.18, 0.1, 2.78), (0, 19.6, 1.39), M["enamel"], bevel=0.01),
             *[L.box(f"door_hall_{nm}", size, pos, M["gold"], bevel=0) for nm, size, pos in (
                 ("l", (0.05, 0.12, 2.7), (-0.98, 19.6, 1.39)), ("r", (0.05, 0.12, 2.7), (0.98, 19.6, 1.39)), ("m", (1.96, 0.12, 0.05), (0, 19.6, 1.2)))]]
loc.doors.append({"id": "door_mf_hall", "objects": DOOR_HALL, "slide": (2.24, 0.0), "mode": "press", "collider": (0, 19.6, 2.2, 0.4)})
loc.cur = loc.zones["mf_lobby"]
interact("door_mf_hall", "door", (0, 19.35, 1.2), 1.0)
loc.cur = loc.zones["mf_hall"]
inlay("e", [(0, 16.1), (0, 40.4)])

# =====================================================================================
# THE CORE
# =====================================================================================
KX, KY0, KY1, KH = 5.0, 38.2, 48.2, 8.0
C = (0.0, 43.2)
loc.zone("mf_core", "The core", (-KX, KX, KY0, KY1), KH, 512)
loc.shell(M["marble_floor"], M["enamel"], M["mf_ceiling"], {"S": [CORE_WIN]})
mirror_walls(-KX, KX, KY0, KY1, KH, "rose")
for sx in (-1, 1):
    st(L.box(f"core_corner_{sx}", (3.4, 0.3, KH), (sx * 4.05, KY1 - 0.95, KH / 2), M["enamel"], (0, 0, -sx * rad(45)), 0))
    collide(sx * 4.05, KY1 - 0.95, 3.4, 0.3, -sx * rad(45))
for s in (-1, 1):
    for k, y in enumerate((39.9, 42.1, 44.3)):
        L.box(f"emit_ivory_fin_{s}{k}", (0.03, 0.06, 5.6), (s * (KX - 0.02), y, 3.6), E["ivory"], bevel=0)
        L.empty(f"fx_strip_fin_{s}{k}", (s * (KX - 0.06), y, 3.6))
        L.area_light(f"light_fin_{s}{k}", (s * (KX - 0.06), y, 3.6), (0, rad(90) * s, 0), L.srgb(HEX["ivory"]), 9, (5.6, 0.06))
for x in (-1.9, 1.9):
    L.box(f"emit_ivory_finb_{x}", (0.06, 0.03, 5.6), (x, KY1 - 0.02, 3.6), E["ivory"], bevel=0)
    L.area_light(f"light_finb_{x}", (x, KY1 - 0.06, 3.6), (0, rad(90), rad(90)), L.srgb(HEX["ivory"]), 8, (5.6, 0.06))
st(L.cylinder("core_base", 1.25, 1.1, (*C, 0.55), M["marble"], vertices=24))
st(L.cylinder("core_base_rim", 1.3, 0.08, (*C, 1.07), M["gold"], vertices=24, cap=False))
for o in ring("core_base_lip", C, 1.27, 1.11, 24, 0.07, 0.012, M["gold"]):
    st(o)
for nm, z in (("low", 1.108), ("high", 5.535)):  # where the light goes in and comes out
    L.cylinder(f"emit_magenta_core_{nm}", 0.5, 0.012, (*C, z), E["magenta"], vertices=24)
st(L.cylinder("core_base_foot", 1.34, 0.12, (*C, 0.06), M["gold"], vertices=24))
st(L.cylinder("core_head", 1.25, 2.4, (*C, 6.8), M["enamel"], vertices=24))
st(L.cylinder("core_head_rim", 1.3, 0.1, (*C, 5.6), M["gold"], vertices=24, cap=False))
st(L.cylinder("core_head_plate", 1.26, 0.04, (*C, 5.56), M["marble"], vertices=24))
for o in ring("core_head_lip", C, 1.27, 5.55, 24, 0.07, 0.012, M["gold"]):
    st(o)
st(L.cylinder("core_head_rim2", 1.3, 0.05, (*C, 6.6), M["gold"], vertices=24))
for k in range(6):
    a = rad(30 + k * 60)
    st(L.cylinder(f"core_rod_{k}", 0.028, 4.6, (C[0] + math.cos(a) * 1.16, C[1] + math.sin(a) * 1.16, 3.3), M["gold"], vertices=8))
L.empty("fx_core", (*C, 3.3))
L.point_light("light_core", (*C, 3.3), L.srgb("#ff30b4"), 220, 0.4)  # bluer than the lamp looks: the walls are warm
collide(*C, 2.5, 2.5)
collide(*C, 2.5, 2.5, rad(45))
mirror("dark", (2.1, 2.1, 1.1), (*C, 0.55))
mirror("white", (2.1, 2.1, 2.4), (*C, 6.8))
for o in ring("core_ring", C, 2.55, 0.004, 24, 0.07, 0.004, M["gold"]):
    st(o)
for k in range(24):
    a = k * math.pi / 12
    L.empty(f"fx_inlay_f_{k:02d}", (C[0] + math.sin(-a) * 2.56, C[1] - math.cos(a) * 2.56, 0))
L.empty("fx_inlay_f_24", (C[0], C[1] - 2.56, 0))
interact("mf_heart", "info", (0, 42.0, 1.6), 1.2)
# the glass between hall and core, and the door in it
GY = 38.0
for nm, x0, x1, z0, z1 in (("w", -4.2, -0.92, 0.1, 4.2), ("e", 0.92, 4.2, 0.1, 4.2), ("m", -0.92, 0.92, 2.56, 4.2)):
    loc.glass(L.quad(f"glass_core_{nm}", [(x0, GY, z0), (x1, GY, z0), (x1, GY, z1), (x0, GY, z1)], GLASS, NY))
for x in (-4.17, -2.55, -0.92, 0.92, 2.55, 4.17):
    st(L.box(f"core_post_{x}", (0.06, 0.1, 4.2), (x, GY, 2.1), M["gold"], bevel=0))
for s in (-1, 1):
    st(L.box(f"core_kerb_{s}", (3.28, 0.14, 0.1), (s * 2.56, GY, 0.05), M["gold"], bevel=0))
    collide(s * 2.56, GY, 3.3, 0.4)
st(L.box("core_transom", (8.4, 0.1, 0.06), (0, GY, 2.56), M["gold"], bevel=0))
printed("corelabel", (1.7, 0.3), (0, GY - 0.07, 2.78), SOUTH)
DOOR_CORE = [L.box(f"door_core_{nm}", size, pos, M["gold"], bevel=0) for nm, size, pos in (
    ("l", (0.09, 0.07, 2.5), (-0.84, GY, 1.25)), ("r", (0.09, 0.07, 2.5), (0.84, GY, 1.25)), ("b", (1.6, 0.07, 0.14), (0, GY, 0.07)),
    ("t", (1.6, 0.07, 0.09), (0, GY, 2.46)), ("lock", (0.3, 0.12, 0.34), (0.66, GY, 1.15)))]
loc.glass(L.quad("glass_doorcore", [(-0.8, GY, 0.14), (0.8, GY, 0.14), (0.8, GY, 2.42), (-0.8, GY, 2.42)], GLASS, NY))
loc.doors.append({"id": "door_mf_core", "objects": DOOR_CORE, "slide": (-1.74, 0.0), "mode": "hold", "collider": (0, GY, 1.8, 0.4)})
loc.cur = loc.zones["mf_hall"]
interact("mf_coredoor", "locked", (0.4, 37.75, 1.2), 0.6)
interact("mf_glass", "info", (-2.5, 37.7, 1.6), 1.1)

# =====================================================================================
# WHAT THE STORY ADDS, and the building in the morning (M9c)
# =====================================================================================
# the wire Kestrel never plugged in: behind the boxes in Room 07, up to a socket
late("wire_a", L.cable("w1", [(9.35, 12.95, 0.02), (8.9, 12.72, 0.5), (8.62, 12.66, 1.18)], 0.014, M["rubber"], 8))
late("wire_b", L.box("w2", (0.1, 0.03, 0.1), (8.62, 12.63, 1.2), M["rubber"], bevel=0))
late("led_07", L.box("w3", (0.018, 0.012, 0.018), (8.62, 12.655, 1.28), E["cyan"], bevel=0))
# row 7, left: its line of light and the thin ones over its doors
y7 = ROWS[6]
late("row7_strip", L.box("r1", (0.014, 0.05, 1.5), (-RX + 0.012, y7, 1.35), E["cyan"], bevel=0))
for f in (-1, 1):
    late(f"row7_front_{f}", L.box(f"r2{f}", (HX - RX - 0.5, 0.012, 0.018), (-(HX + RX) / 2 - 0.1, y7 + f * (RD / 2 + 0.008), RH - 0.1), E["cyan"], bevel=0))
# a second umbrella, still dripping; and the tree, which was only thirsty
late("umbrella_a", L.cylinder("u1", 0.034, 0.95, (1.93, 1.14, 0.85), M["rubber"], (-0.1, 0.14, 0), vertices=8))
late("umbrella_b", L.cylinder("u2", 0.014, 0.16, (2.0, 1.19, 1.38), M["rubber"], (-0.1, 0.14, 0), vertices=6))
for k, (dx, dy, z, a) in enumerate(((0.3, 0.12, 1.95, 0.4), (-0.22, 0.3, 2.2, 1.7), (0.1, -0.34, 2.35, 2.6), (-0.3, -0.14, 2.0, 3.6), (0.18, 0.28, 2.6, 0.9), (-0.08, 0.1, 2.75, 5.0), (0.34, -0.2, 2.5, 4.2))):
    late(f"leaf_{k}", L.box(f"lf{k}", (0.1, 0.055, 0.004), (TX + dx, TY + dy, z), M["rubber"], (0.5 - 0.15 * k, 0.35, a), 0))


def parts(*names):
    """Lamps and glowing things whose name begins like this; with a "." at the end: exactly this one."""
    return [o for o in bpy.data.objects if (o.type == "LIGHT" or o.name.startswith("emit_")) and any(o.name == n[:-1] if n.endswith(".") else o.name.startswith(n) for n in names)]


def morning(key, off, softer, k, on):
    """One room's second bake: some lamps out, some turned down (or up), and new light."""
    low = []
    for o in parts(*softer):
        c = o.copy()
        c.data = o.data.copy()
        c.data.energy *= k
        bpy.context.collection.objects.link(c)
        low.append(c)
    for o in low + on:
        o.hide_render = True
    gone = parts(*off, *softer)
    loc.variants.append((key, "morning", low + on, [o for o in gone if o not in low]))


SUN = L.srgb("#ffae6e")
sun = []
for i in range(7):  # the first light comes in low, through the long window over the door
    o = L.area_light(f"sun_{i}", (-6.0 + i * 2.0, LY0 + 0.12, 4.75), (rad(66), 0, rad(-14)), SUN, 430, (1.8, 2.0))
    o.data.spread = rad(38)
    sun.append(o)
sun.append(L.area_light("sky", (0, LY0 + 0.15, 4.7), (rad(80), 0, 0), L.srgb("#9fb6e8"), 150, (13.0, 2.0)))
warm = [L.point_light("core_warm", (*C, 3.3), L.srgb("#ffcf96"), 330, 0.5), L.area_light("core_floor", (*C, 1.25), (rad(180), 0, 0), L.srgb("#ffdcae"), 40, (1.0, 1.0))]
seven = L.area_light("seven", (-RX + 0.05, y7, 1.35), (0, rad(-90), 0), L.srgb("#bfeeff"), 7, (1.5, 0.05))
board = L.area_light("board_m", (-19.0, 13.1, 1.9), (0, rad(-90), 0), L.srgb("#cfeaff"), 40, (2.2, 6.0))
morning("mf_lobby", ("light_emblem", "emit_magenta_emblem"), ("light_hex", "light_lob", "light_col"), 0.3, sun)
morning("mf_ops", ("light_board",), (), 1, [board])
morning("mf_hall", ("light_core.", "emit_magenta_core"), ("light_row_", "light_bay", "light_hall"), 0.62, [*warm, seven])
morning("mf_core", ("light_core.", "emit_magenta_core"), ("light_fin",), 2.2, warm)

loc.bake_all()
loc.export(
    "Gameplay data for mainframe.glb, in three.js coordinates (x right, y up, z = -Blender y). Generated by tools/blender/mainframe.py.",
    bench=[
        ((0, 1.0, 1.62), (0, 8.0, 1.6)), ((0, 4.2, 1.62), (0, 14.0, 2.4)), ((1.1, 6.2, 1.62), (-0.35, 18.0, 2.75)), ((-4.0, 9.7, 1.62), (-6.4, 7.0, 1.2)),
        ((-6.4, 9.6, 1.62), (-14.0, 13.0, 1.4)), ((-9.6, 9.6, 1.62), (-19.0, 13.5, 1.9)), ((-15.3, 11.7, 1.62), (-19.0, 13.1, 1.8)), ((-9.4, 9.7, 1.62), (2.0, 13.0, 2.0)),
        ((-3.4, 11.0, 1.62), (5.0, 14.0, 2.2)), ((3.6, 9.6, 1.62), (13.0, 8.6, 1.3)), ((9.4, 8.6, 1.62), (14.0, 8.8, 1.2)), ((10.9, 11.5, 1.62), (11.5, 18.0, 1.1)),
        ((10.9, 13.6, 1.62), (13.6, 16.5, 1.4)), ((11.0, 16.3, 1.62), (10.9, 8.0, 1.4)), ((3.2, 15.4, 1.62), (0.0, 19.4, 2.6)), ((0.0, 17.2, 1.62), (0.0, 43.0, 2.6)),
        ((0.0, 21.0, 1.62), (0.0, 43.0, 2.8)), ((0.3, 28.6, 1.62), (-3.0, 30.4, 1.4)), ((0.0, 34.0, 1.62), (0.0, 43.2, 3.2)), ((-2.0, 36.8, 1.62), (1.0, 43.2, 3.6)),
        ((0.6, 36.6, 1.62), (0.0, 20.0, 2.4)), ((0.0, 23.0, 1.62), (0.0, 8.0, 3.2)),
    ],
)
