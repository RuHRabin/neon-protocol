"""
NEON PROTOCOL — the Underground Hideout (M3): six zones, baked, with gameplay metadata.

    python3 tools/blender/hideout.py [--samples 1024] [--scale 1.0] [--out public/models/hideout]

Zones (ART_BIBLE section 13), Blender coordinates (X right, Y forward/north, Z up, metres):

    HATCH   x[-6.8,-5.0]  y[ 4.6, 9.4]   blast hatch corridor (north of the ops floor)
    WORK    x[-13 ,-7.4]  y[ 0.2, 4.6]   workshop                       ┐ west of
    BUNK    x[-13 ,-7.4]  y[-6.0,-0.2]   bunks and kitchen              ┘ the ops floor
    OPS     x[-7.0, 5.0]  y[-5.0, 4.2]   ops floor (hub; the M1 style frame, unchanged)
    STAIR   x[-6.4,-3.6]  y[-11 ,-5.4]   maintenance stairwell (entry, south-west)
    GEN     x[ 0.2, 5.0]  y[-11.5,-5.4]  generator bay (south-east, behind a heavy door)

Walls between zones are 0.4 m thick: each zone builds its own single-sided inner panels and the
ops floor builds the door reveals. Outputs (in --out):

    hideout.glb                 Static_<zone> meshes (UV0 metres, UV1 lightmap), Door_* meshes,
                                glowing parts (emit_*), screens, fx_* markers, Cam_StyleFrame
    hideout-lm-<name>.png       baked light per zone/door (sRGB, half intensity) + -low.png at half size
    hideout-meta.json           colliders, stair ramps, interactables, zones, doors, spawn, benchmark
                                route — all in three.js coordinates (x, y up, z = -Blender y)
    hideout-report.json         bake statistics
"""
import argparse
import json
import math
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402
import bake_lib as L  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("--samples", type=int, default=1024)
ap.add_argument("--scale", type=float, default=1.0, help="lightmap resolution multiplier (0.25 for quick tests)")
ap.add_argument("--out", default="public/models/hideout")
ap.add_argument("--clamp", type=float, default=0.0, help="Cycles indirect clamp (0 = off)")
ap.add_argument("--keep-raw", action="store_true", help="also save each lightmap before denoising (diagnostics)")
ap.add_argument("--only", default="", help="comma-separated zone/door ids to bake (tests); others are skipped")
args = ap.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:])
OUT = os.path.abspath(args.out)
os.makedirs(OUT, exist_ok=True)
LIGHTMAP_SCALE = 0.5  # keep in sync with src/world/kit/materials.ts
WALL = 0.4  # thickness between zones

t_start = time.time()
L.reset_scene(args.samples, args.clamp)
rad = math.radians

# ---------------------------------------------------------------- materials (bake colours ≈ runtime albedo)
M = {
    "concrete_wall": L.material("concrete_wall", (0.085, 0.088, 0.095), 0.92),
    "concrete_floor": L.material("concrete_floor", (0.07, 0.072, 0.078), 0.75),
    "concrete_ceiling": L.material("concrete_ceiling", (0.05, 0.052, 0.058), 0.95),
    "steel": L.material("steel", (0.09, 0.1, 0.115), 0.5),
    "steel_dark": L.material("steel_dark", (0.035, 0.038, 0.045), 0.55),
    "rust": L.material("rust", (0.16, 0.08, 0.045), 0.8),
    "rubber": L.material("rubber", (0.02, 0.021, 0.024), 0.9),
    "wood": L.material("wood", (0.16, 0.11, 0.07), 0.8),
    "paper": L.material("paper", (0.55, 0.52, 0.45), 0.9),
    "tarp": L.material("tarp", (0.05, 0.065, 0.085), 0.85),
    "crate": L.material("crate", (0.12, 0.13, 0.1), 0.8),
    "hazard": L.material("hazard", (0.45, 0.28, 0.02), 0.7),
    "cork": L.material("cork", (0.22, 0.15, 0.09), 0.95),
    "notice": L.material("notice", (0.35, 0.1, 0.18), 0.9),
    "fabric": L.material("fabric", (0.12, 0.1, 0.08), 0.95),
    "water": L.material("water", (0.01, 0.015, 0.02), 0.05),
    "tally": L.material("tally", (0.07, 0.07, 0.075), 0.9),
}
E = {
    "emit_cyan": L.material("emit_cyan", (0, 0, 0), emission=L.srgb("#22e3ff"), strength=6),
    "emit_amber": L.material("emit_amber", (0, 0, 0), emission=L.srgb("#ffc870"), strength=12),
    "emit_magenta": L.material("emit_magenta", (0, 0, 0), emission=L.srgb("#ff2e88"), strength=8),
    "emit_red": L.material("emit_red", (0, 0, 0), emission=L.srgb("#ff3a2a"), strength=10),
    "emit_bulb": L.material("emit_bulb", (0, 0, 0), emission=L.srgb("#ffd9a0"), strength=40),
    "emit_thread": L.material("emit_thread", (0, 0, 0), emission=L.srgb("#ffb020"), strength=1.5),
    "emit_string": L.material("emit_string", (0, 0, 0), emission=L.srgb("#ffcf8a"), strength=20),
}
S = {
    "screen_code": L.material("screen_code", (0, 0, 0), emission=L.srgb("#1fbfd8"), strength=2.2),
    "screen_diag": L.material("screen_diag", (0, 0, 0), emission=L.srgb("#e0a030"), strength=1.6),
    "screen_nexus": L.material("screen_nexus", (0, 0, 0), emission=L.srgb("#ff2e88"), strength=2.0),
    "screen_echo": L.material("screen_echo", (0, 0, 0), emission=L.srgb("#22e3ff"), strength=2.6),
    "screen_dead": L.material("screen_dead", (0.01, 0.012, 0.015), 0.15),
    "screen_exit": L.material("screen_exit", (0, 0, 0), emission=L.srgb("#ffb020"), strength=3.0),
}


# ---------------------------------------------------------------- zones and gameplay metadata
class Zone:
    def __init__(self, zid, label, rect, height, res):
        self.id, self.label, self.rect, self.height, self.res = zid, label, rect, height, res
        self.static, self.dynamic = [], []


ZONES = {}
cur = None
COLLIDERS, RAMPS, INTERACT, DOORS = [], [], [], []


def zone(zid, label, rect, height, res):
    global cur
    cur = ZONES[zid] = Zone(zid, label, rect, height, res)
    return cur


def st(o):
    cur.static.append(o)
    return o


def dy(o):
    cur.dynamic.append(o)
    return o


def collide(cx, cy, sx, sy, angle=0.0, door=None):
    """2D obstacle (Blender floor plan): centre, full sizes, rotation about Z in radians."""
    COLLIDERS.append({"cx": cx, "cy": cy, "sx": sx, "sy": sy, "a": angle, "door": door})


def collide_obj(o, pad=0.05):
    """Collider from an object's footprint (its local X/Y extents, rotated with it)."""
    d = o.dimensions
    c = sum((o.matrix_world @ Vector(b) for b in o.bound_box), Vector()) / 8
    collide(c.x, c.y, d.x + pad, d.y + pad, o.rotation_euler.z)
    return o


def interact(iid, kind, pos, radius):
    INTERACT.append({"id": iid, "kind": kind, "pos": pos, "radius": radius, "zone": cur.id})


def shell(floor, wall_m, ceil, openings, reveals=()):
    """Floor, ceiling and four inner walls of the current zone, with colliders on solid wall spans.
    openings: side -> [(c0, c1, top)] in absolute coordinates along the wall (x for S/N, y for W/E)."""
    x0, x1, y0, y1 = cur.rect
    h = cur.height
    z = cur.id
    st(L.quad(f"{z}_floor", [(x0, y0, 0), (x1, y0, 0), (x1, y1, 0), (x0, y1, 0)], floor, (0, 0, 1)))
    st(L.quad(f"{z}_ceiling", [(x0, y0, h), (x1, y0, h), (x1, y1, h), (x0, y1, h)], ceil, (0, 0, -1)))
    sides = {
        "S": ((x0, y0), (x1, y0), (0, 1, 0), 0),
        "N": ((x0, y1), (x1, y1), (0, -1, 0), 0),
        "W": ((x0, y0), (x0, y1), (1, 0, 0), 1),
        "E": ((x1, y0), (x1, y1), (-1, 0, 0), 1),
    }
    for side, (a, b, n, axis) in sides.items():
        ops = [(c0 - a[axis], c1 - a[axis], top) for (c0, c1, top) in openings.get(side, [])]
        quads, solid = L.wall(f"{z}_wall{side}", a, b, 0, h, wall_m, n, ops)
        for q in quads:
            st(q)
        for s, e in solid:  # 0.3 m thick collider behind each solid span
            mid = (s + e) / 2
            if axis == 0:
                collide(a[0] + mid, a[1] - n[1] * 0.15, e - s, 0.3)
            else:
                collide(a[0] - n[0] * 0.15, a[1] + mid, 0.3, e - s)
    for (side, c0, c1, top) in reveals:
        a, b, n, axis = sides[side]
        out = (-n[0] * WALL, -n[1] * WALL)
        if axis == 0:
            y = a[1]
            for c, nx in ((c0, 1), (c1, -1)):
                st(L.quad(f"{z}_jamb{side}{c}", [(c, y, 0), (c, y + out[1], 0), (c, y + out[1], top), (c, y, top)], wall_m, (nx, 0, 0)))
            st(L.quad(f"{z}_soffit{side}{c0}", [(c0, y, top), (c1, y, top), (c1, y + out[1], top), (c0, y + out[1], top)], wall_m, (0, 0, -1)))
            st(L.quad(f"{z}_sill{side}{c0}", [(c0, y, 0.001), (c1, y, 0.001), (c1, y + out[1], 0.001), (c0, y + out[1], 0.001)], floor, (0, 0, 1)))
        else:
            x = a[0]
            for c, ny in ((c0, 1), (c1, -1)):
                st(L.quad(f"{z}_jamb{side}{c}", [(x, c, 0), (x + out[0], c, 0), (x + out[0], c, top), (x, c, top)], wall_m, (0, ny, 0)))
            st(L.quad(f"{z}_soffit{side}{c0}", [(x, c0, top), (x, c1, top), (x + out[0], c1, top), (x + out[0], c0, top)], wall_m, (0, 0, -1)))
            st(L.quad(f"{z}_sill{side}{c0}", [(x, c0, 0.001), (x, c1, 0.001), (x + out[0], c1, 0.001), (x + out[0], c0, 0.001)], floor, (0, 0, 1)))


def caged_lamp(name, x, y, z, ceiling, watts, colour="#ffb35a"):
    dy(L.cable(f"unlit_lamp_cord_{name}", [(x, y, ceiling - 0.02), (x + 0.02, y, (z + ceiling) / 2), (x, y, z + 0.18)], 0.008, M["rubber"], 2))
    st(L.cylinder(f"lamp_cap_{name}", 0.07, 0.08, (x, y, z + 0.14), M["steel_dark"], vertices=12))
    for k in range(4):
        a = rad(45 + k * 90)
        st(L.box(f"lamp_cage_{name}_{k}", (0.012, 0.012, 0.2), (x + math.cos(a) * 0.075, y + math.sin(a) * 0.075, z), M["steel_dark"], bevel=0))
    bulb = dy(L.cylinder(f"emit_bulb_{name}", 0.045, 0.11, (x, y, z), E["emit_bulb"], vertices=12))
    L.empty(f"fx_halo_{name}", (x, y, z))
    light = L.point_light(f"light_{name}", (x, y, z - 0.02), L.srgb(colour), watts, 0.06)
    return light, bulb


def set_on(objs, on):
    """Switch lights and glowing parts on/off for a bake (hidden objects neither render nor emit)."""
    for o in objs:
        o.hide_render = not on


# =====================================================================================
# OPS FLOOR (hub) — props as in the style frame
# =====================================================================================
zone("ops", "Ops floor", (-7.0, 5.0, -5.0, 4.2), 4.9, 1024)
OPEN_OPS = {
    "N": [(-6.8, -5.0, 2.8)],  # blast hatch corridor
    "S": [(-6.4, -3.6, 3.4), (1.2, 2.6, 2.5)],  # stairwell, generator bay door
    "W": [(-3.9, -2.7, 2.3), (0.8, 3.4, 3.2)],  # bunks door, workshop arch
}
shell(M["concrete_floor"], M["concrete_wall"], M["concrete_ceiling"], OPEN_OPS,
      reveals=[("N", -6.8, -5.0, 2.8), ("S", -6.4, -3.6, 3.4), ("S", 1.2, 2.6, 2.5), ("W", -3.9, -2.7, 2.3), ("W", 0.8, 3.4, 3.2)])
st(L.box("plinth_back", (10.0, 0.12, 0.25), (0.0, 4.14, 0.125), M["steel_dark"], bevel=0.01))
st(L.box("plinth_right", (0.12, 9.2, 0.25), (4.94, -0.4, 0.125), M["steel_dark"], bevel=0.01))
st(L.box("ledge_back", (12.0, 0.18, 0.1), (-1.0, 4.11, 3.55), M["steel"], bevel=0.01))
st(L.box("ledge_right", (0.18, 9.2, 0.1), (4.91, -0.4, 3.55), M["steel"], bevel=0.01))
for y in (-3.0, 0.4, 3.6):
    st(L.box(f"beam_{y}", (12.0, 0.55, 0.65), (-1, y, 4.58), M["concrete_ceiling"], bevel=0.04))
    st(L.box(f"corbel_{y}", (0.5, 0.7, 0.5), (4.75, y, 4.0), M["concrete_wall"], bevel=0.04))
for name, (x, y) in {"pillar_a": (-4.7, 0.3), "pillar_b": (-2.2, 2.7)}.items():
    collide_obj(st(L.box(name, (0.55, 0.55, 4.9), (x, y, 2.45), M["concrete_wall"], bevel=0.05)), pad=0.1)
    st(L.box(name + "_band", (0.6, 0.6, 0.35), (x, y, 1.0), M["hazard"], bevel=0.02))
    st(L.box(name + "_base", (0.7, 0.7, 0.18), (x, y, 0.09), M["steel_dark"], bevel=0.02))

EX, EY = 3.55, 2.95
rot = (0, 0, rad(-40))


def at(dx, dy_, z):
    a = rad(-40)
    return (EX + dx * math.cos(a) - dy_ * math.sin(a), EY + dx * math.sin(a) + dy_ * math.cos(a), z)


collide_obj(st(L.box("echo_base", (1.7, 0.8, 0.95), at(0, 0.1, 0.475), M["steel"], rot, 0.04)), pad=0.15)
st(L.box("echo_desk", (1.9, 0.75, 0.08), at(0, -0.2, 1.0), M["steel_dark"], (rad(-8), 0, rad(-40)), 0.02))
st(L.box("echo_keyboard", (0.9, 0.28, 0.04), at(0, -0.35, 1.06), M["rubber"], (rad(-8), 0, rad(-40)), 0.01))
collide_obj(st(L.box("echo_tower_l", (0.32, 0.6, 2.4), at(-1.05, 0.25, 1.2), M["steel"], rot, 0.03)))
collide_obj(st(L.box("echo_tower_r", (0.32, 0.6, 2.4), at(1.05, 0.25, 1.2), M["steel"], rot, 0.03)))
st(L.box("echo_crown", (2.5, 0.6, 0.22), at(0, 0.25, 2.5), M["steel_dark"], rot, 0.03))
for i, (dx, yaw) in enumerate(((-0.62, 14), (0, 0), (0.62, -14))):
    a = rad(-40 + yaw)
    st(L.box(f"echo_bezel_{i}", (0.62, 0.06, 0.42), at(dx, 0.02, 1.62), M["steel_dark"], (rad(8), 0, a), 0.015))
    dy(L.plane(f"screen_echo_{i}", (0.56, 0.36), at(dx, -0.015, 1.62), S["screen_echo"] if i == 1 else S["screen_code"], (rad(98), 0, a)))
CX, CY, _ = at(1.25, -0.2, 0)
collide(CX, CY, 0.75, 0.75)
st(L.cylinder("echo_core_base", 0.34, 0.3, (CX, CY, 0.15), M["steel_dark"], vertices=24))
st(L.cylinder("echo_core_cap", 0.34, 0.25, (CX, CY, 2.35), M["steel_dark"], vertices=24))
for k in range(5):
    dy(L.cylinder(f"emit_core_ring_{k}", 0.24, 0.05, (CX, CY, 0.55 + k * 0.38), E["emit_cyan"], vertices=24))
L.empty("fx_echo_core", (CX, CY, 1.3))
L.empty("fx_echo_holo", at(0, -0.9, 1.75))
for k in range(6):
    dy(L.box(f"emit_led_{k}", (0.03, 0.01, 0.03), at(-0.6 + k * 0.08, -0.31, 0.75), E["emit_amber" if k % 3 else "emit_cyan"], rot, 0))
interact("ops_terminal", "terminal", at(0, -0.45, 1.1), 0.75)

st(L.box("monwall_frame_top", (4.4, 0.12, 0.08), (0.1, 4.05, 3.25), M["steel"], bevel=0.01))
st(L.box("monwall_frame_mid", (4.4, 0.12, 0.08), (0.1, 4.05, 2.15), M["steel"], bevel=0.01))
st(L.box("monwall_frame_bot", (4.4, 0.12, 0.08), (0.1, 4.05, 1.1), M["steel"], bevel=0.01))
for x in (-2.05, 0.1, 2.25):
    st(L.box(f"monwall_post_{x}", (0.08, 0.12, 2.3), (x, 4.05, 2.2), M["steel"], bevel=0.01))
MONITORS = [
    (-1.45, 2.7, 0.95, 0.62, "screen_code"), (-0.45, 2.72, 0.8, 0.55, "screen_dead"),
    (0.65, 2.68, 1.0, 0.66, "screen_nexus"), (1.65, 2.74, 0.75, 0.5, "screen_diag"),
    (-1.5, 1.62, 0.85, 0.58, "screen_diag"), (-0.5, 1.6, 0.9, 0.6, "screen_code"),
    (0.6, 1.64, 0.72, 0.5, "screen_code"), (1.6, 1.6, 0.92, 0.62, "screen_dead"),
]
for i, (x, z, w, h, kind) in enumerate(MONITORS):
    tilt = rad((i * 37 % 7) - 3)
    st(L.box(f"mon_case_{i}", (w + 0.07, 0.14, h + 0.07), (x, 3.98, z), M["steel_dark"], (0, tilt, 0), 0.02))
    dy(L.plane(f"{kind}_{i}", (w, h), (x, 3.905, z), S[kind], (rad(90), tilt, 0)))
collide(0.1, 4.0, 4.4, 0.35)
L.empty("fx_nexus_glow", (0.65, 3.6, 2.68))
interact("monitor_wall", "read", (0.1, 3.7, 2.2), 1.6)
st(L.box("nexus_notice", (0.7, 0.01, 0.95), (-3.6, 4.19, 1.9), M["notice"], bevel=0))
interact("nexus_notice", "read", (-3.6, 4.1, 1.9), 0.55)

HX, HY = -0.55, 0.2
collide(HX, HY, 2.15, 2.15)
st(L.cylinder("holo_pedestal", 0.32, 0.85, (HX, HY, 0.425), M["steel_dark"], vertices=8))
st(L.cylinder("holo_top", 1.05, 0.12, (HX, HY, 0.92), M["steel"], vertices=32))
st(L.cylinder("holo_lip", 1.12, 0.05, (HX, HY, 0.99), M["steel_dark"], vertices=32))
dy(L.cylinder("emit_holo_ring", 0.92, 0.015, (HX, HY, 1.0), E["emit_cyan"], vertices=48))
L.empty("fx_holo_table", (HX, HY, 1.02))
interact("holo_table", "info", (HX, HY, 1.2), 1.1)
st(L.box("tarp", (3.2, 2.6, 0.02), (HX + 0.1, HY - 0.1, 0.01), M["tarp"], (0, 0, rad(7)), 0))
for k in range(4):
    a = rad(30 + k * 90)
    sx, sy = HX + math.cos(a) * 1.55, HY + math.sin(a) * 1.55
    st(L.cylinder(f"stool_{k}", 0.2, 0.5, (sx, sy, 0.25), M["steel"], vertices=10))
    collide(sx, sy, 0.45, 0.45)

collide(4.5, -1.1, 0.95, 3.5)  # desk
st(L.box("desk_top", (0.85, 3.4, 0.06), (4.5, -1.1, 0.78), M["wood"], bevel=0.01))
for y in (-2.65, 0.45):
    st(L.box(f"desk_leg_{y}", (0.75, 0.06, 0.75), (4.5, y, 0.375), M["steel_dark"], bevel=0.01))
st(L.box("desk_drawer", (0.75, 0.55, 0.45), (4.5, -2.25, 0.5), M["steel"], bevel=0.015))
for i, y in enumerate((-1.75, -0.95)):
    st(L.box(f"desk_mon_{i}", (0.06, 0.62, 0.42), (4.62, y, 1.12), M["steel_dark"], (0, 0, rad(-6 + 12 * i)), 0.015))
    st(L.box(f"desk_mon_stand_{i}", (0.18, 0.18, 0.12), (4.66, y, 0.87), M["steel_dark"], bevel=0.01))
    dy(L.plane(f"{'screen_diag' if i else 'screen_code'}_desk_{i}", (0.56, 0.36), (4.585, y, 1.12),
               S["screen_diag" if i else "screen_code"], (rad(90), 0, rad(-90 - 6 + 12 * i))))
for i, (y, r) in enumerate(((-0.4, 0.04), (-0.25, 0.035), (-2.0, 0.04))):
    st(L.cylinder(f"mug_{i}", r, 0.1, (4.3, y, 0.86), M["steel" if i == 1 else "crate"], vertices=10))
for i, (y, a) in enumerate(((-1.35, 12), (-1.25, -20), (0.0, 5))):
    st(L.box(f"paper_{i}", (0.22, 0.3, 0.004), (4.3, y, 0.812 + i * 0.002), M["paper"], (0, 0, rad(a)), 0))
st(L.box("toolbox", (0.3, 0.55, 0.22), (4.45, 0.2, 0.92), M["rust"], bevel=0.02))
st(L.cylinder("drone_body", 0.16, 0.08, (4.3, -0.6, 0.85), M["steel"], vertices=12))
for k in range(4):
    a = rad(45 + k * 90)
    st(L.box(f"drone_arm_{k}", (0.28, 0.03, 0.02), (4.3 + math.cos(a) * 0.15, -0.6 + math.sin(a) * 0.15, 0.86), M["steel_dark"], (0, 0, a), 0))
st(L.cylinder("desklamp_base", 0.08, 0.03, (4.6, -0.15, 0.825), M["steel_dark"], vertices=12))
st(L.box("desklamp_arm", (0.03, 0.03, 0.45), (4.6, -0.15, 1.05), M["steel_dark"], bevel=0))
st(L.cylinder("desklamp_shade", 0.1, 0.12, (4.48, -0.15, 1.25), M["steel"], (0, rad(65), 0), vertices=12, cap=False))
dy(L.cylinder("emit_bulb_desk", 0.035, 0.05, (4.44, -0.15, 1.22), E["emit_bulb"], (0, rad(65), 0), vertices=10))
L.empty("fx_halo_desklamp", (4.42, -0.15, 1.2))
st(L.box("crew_board_frame", (0.05, 2.3, 1.15), (4.97, -1.1, 2.05), M["wood"], bevel=0.01))
st(L.box("crew_board_cork", (0.03, 2.15, 1.0), (4.94, -1.1, 2.05), M["cork"], bevel=0))
NOTES = [(-2.0, 2.3), (-1.45, 2.45), (-0.8, 2.2), (-0.2, 2.4), (-1.7, 1.78), (-0.95, 1.75), (-0.35, 1.85)]
for i, (y, z) in enumerate(NOTES):
    st(L.box(f"crew_note_{i}", (0.006, 0.2, 0.15), (4.92, y, z), M["paper"], (rad((i * 13) % 9 - 4), 0, 0), 0))
st(L.box("crew_photo", (0.006, 0.24, 0.3), (4.92, -1.2, 2.05), M["paper"], (rad(3), 0, 0), 0))
for a, b in ((0, 1), (1, 5), (5, 2), (2, 3), (3, 6), (4, 5)):
    (y1, z1), (y2, z2) = NOTES[a], NOTES[b]
    dy(L.cable(f"emit_string_{a}{b}", [(4.905, y1, z1), (4.905, (y1 + y2) / 2, (z1 + z2) / 2 - 0.02), (4.905, y2, z2)], 0.004, E["emit_thread"], 2))
interact("crew_board", "read", (4.85, -1.1, 2.05), 1.0)
st(L.box("breaker_box", (0.25, 0.9, 1.2), (4.88, 2.55, 1.75), M["steel"], bevel=0.02))
st(L.box("breaker_door", (0.03, 0.82, 1.1), (4.745, 2.55, 1.75), M["rust"], bevel=0.01))
st(L.box("breaker_hazard", (0.02, 0.82, 0.08), (4.73, 2.55, 2.4), M["hazard"], bevel=0))
for k in range(3):
    dy(L.box(f"emit_breaker_led_{k}", (0.01, 0.03, 0.03), (4.725, 2.3 + k * 0.08, 2.18), E["emit_amber"], bevel=0))
interact("ops_breaker", "info", (4.75, 2.55, 1.75), 0.6)

for i, (x, y, s, a) in enumerate(((-4.4, 3.4, 0.9, 8), (-3.55, 3.55, 0.7, -12), (-4.25, 3.3, 0.6, 20))):
    o = st(L.box(f"crate_{i}", (s, s * 0.8, s * 0.7), (x, y, s * 0.35 + (0.63 if i == 2 else 0)), M["crate"], (0, 0, rad(a)), 0.03))
    if i < 2:
        collide_obj(o)
dy(L.cable("unlit_cable_floor_a", [at(-0.6, 0.45, 0.04), (2.2, 3.3, 0.05), (1.0, 3.8, 0.04), (0.1, 3.95, 0.05)], 0.045, M["rubber"]))
dy(L.cable("unlit_cable_floor_b", [at(-0.4, 0.45, 0.04), (2.0, 2.2, 0.05), (0.6, 1.1, 0.04), (HX + 0.3, HY + 0.3, 0.04)], 0.035, M["rubber"]))
dy(L.cable("unlit_cable_floor_c", [at(-0.5, 0.42, 0.03), (2.3, 2.4, 0.04), (0.9, 1.4, 0.03), (HX + 0.35, HY + 0.2, 0.03)], 0.025, M["rubber"]))
for k, z in enumerate((4.12, 4.02)):
    st(L.cylinder(f"conduit_{k}", 0.05 + 0.015 * k, 12.0, (-1, 3.95 - k * 0.14, z), M["steel_dark"], (0, rad(90), 0), vertices=10))
dy(L.cable("unlit_cable_drop_a", [(2.6, 3.9, 4.05), (2.9, 3.4, 3.1), at(-0.9, 0.3, 2.5)], 0.03, M["rubber"]))
dy(L.cable("unlit_cable_drop_b", [(3.0, 3.85, 4.0), (3.5, 3.3, 3.3), at(0.9, 0.3, 2.55)], 0.025, M["rubber"]))
dy(L.cable("unlit_cable_sag_fg", [(-3.9, -3.0, 4.25), (-2.2, -2.2, 3.55), (-0.5, -1.4, 4.2)], 0.035, M["rubber"]))
for name, (x, y, z) in {"over_desk": (3.75, -1.1, 3.15), "over_echo": (2.55, 2.35, 3.3), "over_crates": (-3.9, 2.8, 3.4)}.items():
    caged_lamp(name, x, y, z, 4.27, 280 if name != "over_crates" else 150)
L.point_light("light_desklamp", (4.4, -0.15, 1.16), L.srgb("#ffb35a"), 22, 0.04)
L.point_light("light_holo_fill", (HX, HY, 1.35), L.srgb("#22e3ff"), 30, 0.3)
L.point_light("light_echo_fill", at(0, -0.7, 1.6), L.srgb("#22e3ff"), 45, 0.4)
L.area_light("light_monwall_fill", (0.1, 3.6, 2.2), (rad(90), 0, 0), L.srgb("#3fc6e0"), 60, (4.0, 2.0))
# (v0.0.9: "light_open_side" removed. It was the stand-in for the ops floor's open west side;
#  a wall stands there and the light faced it from 20 cm, painting a hard blue rectangle
#  on the wall and lighting nothing in the room.)
L.empty("fx_dust_ops", (-1.0, -0.4, 2.2))
L.camera("Cam_StyleFrame", (-4.1, -4.4, 1.65), (3.3, 2.5, 1.45), fov_deg=60)

# =====================================================================================
# STAIRWELL (entry) — flooded steps up to the street, blocked by rubble
# =====================================================================================
zone("stair", "Maintenance stairwell", (-6.4, -3.6, -11.0, -5.4), 4.6, 512)
shell(M["concrete_floor"], M["concrete_wall"], M["concrete_ceiling"], {"N": [(-6.4, -3.6, 3.4)]})
STEP_H, STEPS, Y_STAIRS = 0.2, 10, -7.6
for k in range(STEPS):
    y = Y_STAIRS - k * 0.24 - 0.12
    st(L.box(f"step_{k}", (2.8, 0.24, (k + 1) * STEP_H), (-5.0, y, (k + 1) * STEP_H / 2), M["concrete_floor"], bevel=0.01))
y_top = Y_STAIRS - STEPS * 0.24
st(L.box("landing", (2.8, abs(-11.0 - y_top), STEPS * STEP_H), (-5.0, (y_top - 11.0) / 2, STEPS * STEP_H / 2), M["concrete_floor"], bevel=0))
RAMPS.append({"x0": -6.4, "x1": -3.6, "y0": Y_STAIRS, "y1": y_top, "h0": 0.0, "h1": STEPS * STEP_H})
RAMPS.append({"x0": -6.4, "x1": -3.6, "y0": y_top, "y1": -11.0, "h0": STEPS * STEP_H, "h1": STEPS * STEP_H})
for k, (dx, dy_, s, a) in enumerate(((-0.6, -0.15, 0.9, 20), (0.5, 0.05, 1.1, -14), (0.0, -0.45, 0.7, 40), (-0.9, 0.3, 0.6, 5), (0.9, -0.3, 0.5, 60))):
    st(L.box(f"rubble_{k}", (s, s * 0.8, s * 0.7), (-5.0 + dx, -10.45 + dy_, 2.0 + s * 0.3), M["concrete_wall"], (rad(a / 3), rad(a / 2), rad(a)), 0.05))
st(L.box("shutter", (2.6, 0.06, 2.2), (-5.0, -10.95, 3.0), M["rust"], (rad(12), 0, rad(3)), 0.01))
collide(-5.0, -10.3, 2.8, 1.4)  # rubble blocks the way up
interact("street_rubble", "info", (-5.0, -10.0, 2.6), 0.9)
st(L.box("handrail", (0.06, 2.6, 0.06), (-3.72, -8.8, 1.9), M["steel_dark"], (rad(40), 0, 0), 0))
st(L.quad("puddle", [(-6.3, -7.4, 0.01), (-3.7, -7.4, 0.01), (-3.7, -5.5, 0.01), (-6.3, -5.5, 0.01)], M["water"], (0, 0, 1)))
st(L.box("flood_line_w", (0.005, 5.5, 0.05), (-6.395, -8.2, 0.55), M["tarp"], bevel=0))
st(L.box("flood_line_e", (0.005, 5.5, 0.05), (-3.605, -8.2, 0.55), M["tarp"], bevel=0))
st(L.box("stair_notice", (0.01, 0.7, 0.95), (-6.39, -6.6, 1.7), M["notice"], bevel=0))
interact("stair_notice", "read", (-6.3, -6.6, 1.7), 0.55)
dy(L.plane("screen_exit_0", (0.6, 0.22), (-5.0, -10.9, 3.95), S["screen_exit"], (rad(90), 0, rad(180))))  # faces +Y, text not mirrored
st(L.box("exit_case", (0.68, 0.08, 0.28), (-5.0, -10.95, 3.95), M["steel_dark"], bevel=0.01))
dy(L.cable("unlit_stair_cord", [(-5.0, -8.6, 4.58), (-4.98, -8.6, 4.2), (-5.0, -8.6, 3.9)], 0.008, M["rubber"], 2))
dy(L.cylinder("emit_bulb_stair", 0.045, 0.11, (-5.0, -8.6, 3.82), E["emit_bulb"], vertices=12))
L.empty("fx_halo_stair", (-5.0, -8.6, 3.82))
L.empty("fx_flicker_stair", (-5.0, -8.6, 3.82))
L.point_light("light_stairwell", (-5.0, -8.6, 3.78), L.srgb("#ffb35a"), 210, 0.06)
L.point_light("light_exit", (-5.0, -10.7, 3.9), L.srgb("#ffb020"), 18, 0.2)
L.empty("spawn", (-5.0, -6.4, 0))

# =====================================================================================
# GENERATOR BAY — dark: the power is out (mission 2 brings it back)
# =====================================================================================
zone("gen", "Generator bay", (0.2, 5.0, -11.5, -5.4), 5.5, 512)
shell(M["concrete_floor"], M["concrete_wall"], M["concrete_ceiling"], {"N": [(1.2, 2.6, 2.5)]})
GX, GY = 2.7, -8.7
collide(GX, GY, 2.3, 1.9)
st(L.box("transformer", (1.9, 1.5, 2.3), (GX, GY, 1.15), M["steel"], bevel=0.04))
for k in range(7):
    st(L.box(f"fin_e_{k}", (0.22, 0.05, 1.9), (GX + 1.05, GY - 0.6 + k * 0.2, 1.1), M["steel_dark"], bevel=0.005))
    st(L.box(f"fin_w_{k}", (0.22, 0.05, 1.9), (GX - 1.05, GY - 0.6 + k * 0.2, 1.1), M["steel_dark"], bevel=0.005))
for k in range(3):
    st(L.cylinder(f"insulator_{k}", 0.09, 0.5, (GX - 0.5 + k * 0.5, GY, 2.55), M["paper"], vertices=10))
st(L.box("transformer_plate", (0.6, 0.01, 0.35), (GX, GY - 0.755, 1.7), M["hazard"], bevel=0))
for k, y in enumerate((-6.4, -7.5, -8.6, -9.7)):
    collide_obj(st(L.box(f"breaker_{k}", (0.3, 0.8, 1.4), (4.82, y, 1.4), M["steel"] if k % 2 else M["rust"], bevel=0.02)))
    st(L.box(f"breaker_label_{k}", (0.005, 0.3, 0.12), (4.665, y, 2.2), M["paper"], (rad(k * 3 - 4), 0, 0), 0))
dy(L.cable("unlit_bay_cable_a", [(GX + 0.6, GY + 0.75, 2.2), (3.8, -7.2, 4.6), (4.8, -6.4, 3.0)], 0.06, M["rubber"]))
dy(L.cable("unlit_bay_cable_b", [(GX - 0.6, GY - 0.75, 0.05), (1.6, -10.4, 0.05), (0.3, -10.8, 0.6)], 0.05, M["rubber"]))
dy(L.cable("unlit_bay_cable_burnt", [(GX + 0.2, GY + 0.75, 0.05), (2.9, -6.6, 0.06), (3.4, -6.0, 0.05)], 0.04, M["steel_dark"]))
collide(0.75, -7.6, 0.8, 0.9)
st(L.box("bay_console", (0.7, 0.6, 1.0), (0.75, -7.6, 0.5), M["steel_dark"], (0, 0, rad(-90)), 0.03))
dy(L.plane("screen_dead_bay", (0.5, 0.3), (1.115, -7.6, 1.2), S["screen_dead"], (rad(90), 0, rad(90))))  # faces +X, the room
interact("bay_terminal", "info", (1.0, -7.6, 1.1), 0.6)
interact("transformer", "info", (GX, GY + 0.9, 1.2), 1.4)
GEN_EMERGENCY = []  # red beacons: on while the power is out
for k, (x, y, z) in enumerate(((1.9, -5.6, 2.75), (GX, GY, 2.95), (4.85, -10.9, 3.4))):
    GEN_EMERGENCY.append(dy(L.cylinder(f"emit_beacon_{k}", 0.07, 0.12, (x, y, z), E["emit_red"], vertices=12)))
    L.empty(f"fx_beacon_{k}", (x, y, z))
    GEN_EMERGENCY.append(L.point_light(f"light_beacon_{k}", (x, y, z - 0.1), L.srgb("#ff3a2a"), 40, 0.05))
# work lamps: dark until Mission 2 restores the power (baked twice: off, and on = the "powered" variant)
GEN_POWERED = []
for k, (x, y) in enumerate(((1.7, -7.4), (3.6, -9.9))):
    GEN_POWERED.extend(caged_lamp(f"genlamp{k}", x, y, 4.3, 5.48, 260, "#ffd2a0"))
GEN_POWERED.append(L.point_light("light_gen_fill", (2.6, -8.6, 3.6), L.srgb("#9fb6d6"), 60, 0.6))
set_on(GEN_POWERED, False)
L.empty("fx_dust_gen", (2.6, -8.4, 2.4))
# faint cool spill from the ops floor through the doorway, so the transformer reads as a shape
L.point_light("light_gen_spill", (1.9, -5.9, 2.2), L.srgb("#6f8fb8"), 26, 0.4)

# heavy manual door between the ops floor and the generator bay (its own lightmap)
DOOR_GEN = [
    L.box("door_gen_panel", (1.38, 0.08, 2.48), (1.9, -5.2, 1.24), M["rust"], bevel=0.015),
    L.box("door_gen_bar", (1.3, 0.1, 0.1), (1.9, -5.2, 1.05), M["steel_dark"], bevel=0.01),
    L.box("door_gen_hazard", (1.3, 0.09, 0.14), (1.9, -5.2, 2.2), M["hazard"], bevel=0),
]
DOORS.append({"id": "door_gen", "objects": DOOR_GEN, "slide": (1.45, 0.0), "mode": "hold", "collider": (1.9, -5.2, 1.4, 0.4)})
interact("door_gen", "door", (1.9, -5.0, 1.2), 0.9)

# =====================================================================================
# WORKSHOP — Kestrel's bench
# =====================================================================================
zone("work", "Workshop", (-13.0, -7.4, 0.2, 4.6), 3.6, 512)
shell(M["concrete_floor"], M["concrete_wall"], M["concrete_ceiling"], {"E": [(0.8, 3.4, 3.2)]})
collide(-10.8, 4.15, 3.8, 0.95)
st(L.box("bench_top", (3.6, 0.8, 0.07), (-10.8, 4.15, 0.92), M["wood"], bevel=0.01))
for x in (-12.5, -9.1):
    st(L.box(f"bench_leg_{x}", (0.06, 0.7, 0.88), (x, 4.15, 0.44), M["steel_dark"], bevel=0.01))
st(L.box("bench_shelf", (3.6, 0.35, 0.04), (-10.8, 4.42, 1.75), M["steel"], bevel=0.005))
for k in range(8):
    st(L.box(f"parts_bin_{k}", (0.36, 0.3, 0.2), (-12.35 + k * 0.44, 4.42, 1.87), M["rust"] if k % 3 == 0 else M["crate"], bevel=0.01))
st(L.cylinder("drone2_body", 0.2, 0.1, (-10.8, 4.05, 1.0), M["steel"], vertices=14))
for k in range(4):
    a = rad(45 + k * 90)
    st(L.box(f"drone2_arm_{k}", (0.34, 0.035, 0.025), (-10.8 + math.cos(a) * 0.19, 4.05 + math.sin(a) * 0.19, 1.02), M["steel_dark"], (0, 0, a), 0))
    st(L.cylinder(f"drone2_rotor_{k}", 0.09, 0.01, (-10.8 + math.cos(a) * 0.36, 4.05 + math.sin(a) * 0.36, 1.05), M["rubber"], vertices=12))
st(L.box("magnifier_arm", (0.03, 0.03, 0.6), (-10.4, 4.4, 1.25), M["steel_dark"], (rad(-25), 0, 0), 0))
st(L.cylinder("magnifier_ring", 0.13, 0.03, (-10.6, 4.1, 1.45), M["steel"], (rad(15), 0, 0), vertices=20, cap=False))
dy(L.cylinder("emit_magnifier", 0.11, 0.005, (-10.6, 4.1, 1.47), E["emit_bulb"], (rad(15), 0, 0), vertices=20))
L.empty("fx_halo_magnifier", (-10.6, 4.1, 1.47))
L.point_light("light_magnifier", (-10.6, 4.05, 1.4), L.srgb("#ffd9a0"), 45, 0.1)
st(L.box("solder_station", (0.3, 0.22, 0.12), (-12.0, 4.0, 1.0), M["steel_dark"], bevel=0.01))
dy(L.box("emit_solder_tip", (0.02, 0.02, 0.02), (-11.9, 3.95, 1.1), E["emit_cyan"], bevel=0))
L.point_light("light_solder", (-11.9, 3.9, 1.15), L.srgb("#22e3ff"), 6, 0.02)
st(L.cylinder("noodle_cup", 0.05, 0.11, (-9.5, 4.0, 1.01), M["paper"], vertices=12))
for k in range(4):
    st(L.box(f"sketch_{k}", (0.24, 0.005, 0.32), (-12.3 + k * 0.5, 4.595, 2.35 + (k % 2) * 0.1), M["paper"], (0, rad(k * 4 - 6), 0), 0))
interact("drone", "info", (-10.8, 4.05, 1.1), 0.6)
interact("sketches", "read", (-11.55, 4.5, 2.4), 0.8)
collide(-12.65, 2.3, 0.6, 2.4)
st(L.box("shelving", (0.5, 2.2, 2.4), (-12.7, 2.3, 1.2), M["steel_dark"], bevel=0.02))
for k in range(4):
    st(L.box(f"shelf_crate_{k}", (0.4, 0.5, 0.35), (-12.7, 1.6 + (k % 2) * 1.1, 0.4 + (k // 2) * 1.2), M["crate"], bevel=0.02))
caged_lamp("workshop", -10.0, 2.4, 2.8, 3.58, 150)
L.empty("fx_dust_work", (-10.2, 2.4, 1.8))

# =====================================================================================
# BUNKS AND KITCHEN — the crew's lives
# =====================================================================================
zone("bunk", "Bunks and kitchen", (-13.0, -7.4, -6.0, -0.2), 3.2, 512)
shell(M["concrete_floor"], M["concrete_wall"], M["concrete_ceiling"], {"E": [(-3.9, -2.7, 2.3)]})
for k, y in enumerate((-1.2, -2.6)):
    # a sling of short fabric panels following the sag, with ropes to the wall hooks
    xa, xb, n = -12.6, -10.0, 8
    for i in range(n):
        t0, t1 = i / n, (i + 1) / n
        x0_, x1_ = xa + (xb - xa) * t0, xa + (xb - xa) * t1
        z0_, z1_ = 1.6 - 0.55 * math.sin(math.pi * t0), 1.6 - 0.55 * math.sin(math.pi * t1)
        st(L.box(f"hammock_{k}_{i}", (math.hypot(x1_ - x0_, z1_ - z0_) + 0.02, 0.75, 0.03), ((x0_ + x1_) / 2, y, (z0_ + z1_) / 2),
                 M["fabric"], (0, -math.atan2(z1_ - z0_, x1_ - x0_), 0), 0))
    dy(L.cable(f"unlit_hammock_rope_w{k}", [(-12.98, y, 1.85), (-12.8, y, 1.72), (-12.6, y, 1.6)], 0.012, M["rubber"], 2))
    dy(L.cable(f"unlit_hammock_rope_e{k}", [(-10.0, y, 1.6), (-9.8, y, 1.72), (-9.65, y, 1.85)], 0.012, M["rubber"], 2))
    st(L.cylinder(f"hammock_post_{k}", 0.05, 2.0, (-9.6, y, 1.0), M["steel_dark"], vertices=8))
    collide(-11.3, y, 3.4, 0.8)
st(L.box("rug", (2.6, 1.8, 0.015), (-10.6, -3.9, 0.008), M["tarp"], (0, 0, rad(-4)), 0))
collide(-10.2, -5.6, 4.6, 0.8)
st(L.box("counter", (4.4, 0.65, 0.92), (-10.2, -5.65, 0.46), M["steel"], bevel=0.02))
st(L.box("noodle_cooker", (0.45, 0.4, 0.3), (-9.9, -5.65, 1.07), M["steel_dark"], bevel=0.02))
st(L.cylinder("noodle_pot", 0.15, 0.18, (-9.9, -5.65, 1.31), M["steel"], vertices=16))
dy(L.box("emit_cooker_led", (0.03, 0.005, 0.02), (-9.75, -5.43, 1.1), E["emit_amber"], bevel=0))
st(L.cylinder("kettle", 0.09, 0.2, (-11.2, -5.6, 1.02), M["rust"], vertices=12))
interact("noodles", "info", (-9.9, -5.5, 1.2), 0.55)
for k in range(9):
    st(L.box(f"photo_{k}", (0.005, 0.18, 0.13), (-12.995, -4.6 + (k % 3) * 0.32, 1.45 + (k // 3) * 0.24), M["paper"], (rad((k * 17) % 11 - 5), 0, 0), 0))
interact("photo_wall", "read", (-12.9, -4.3, 1.7), 0.9)
collide(-9.0, -1.0, 0.7, 0.7)
st(L.box("guitar_body", (0.36, 0.1, 0.45), (-8.9, -0.7, 0.3), M["wood"], (rad(12), 0, rad(20)), 0.03))
st(L.box("guitar_neck", (0.06, 0.04, 0.6), (-8.86, -0.66, 0.78), M["wood"], (rad(12), 0, rad(20)), 0.005))
STRING = [(-12.9 + k * 0.62, -3.4 + math.sin(k * 0.9) * 0.4, 2.95 - 0.12 * math.sin(k * math.pi / 9)) for k in range(10)]
dy(L.cable("unlit_string_lights_cord", STRING, 0.006, M["rubber"], 4))
for k, (x, y, z) in enumerate(STRING[1:-1]):
    dy(L.cylinder(f"emit_stringbulb_{k}", 0.025, 0.05, (x, y, z - 0.04), E["emit_string"], vertices=8))
    if k % 2 == 0:
        L.point_light(f"light_string_{k}", (x, y, z - 0.08), L.srgb("#ffb35a"), 34, 0.03)
caged_lamp("kitchen", -10.4, -5.1, 2.45, 3.18, 90)
L.empty("fx_dust_bunk", (-10.2, -3.0, 1.6))
DOOR_BUNK = [
    L.box("door_bunk_panel", (0.07, 1.18, 2.28), (-7.2, -3.3, 1.14), M["steel"], bevel=0.015),
    L.box("door_bunk_stripe", (0.08, 1.1, 0.06), (-7.2, -3.3, 1.2), M["hazard"], bevel=0),
]
DOORS.append({"id": "door_bunk", "objects": DOOR_BUNK, "slide": (0.0, -1.25), "mode": "press", "collider": (-7.2, -3.3, 0.4, 1.2)})
interact("door_bunk", "door", (-7.05, -3.3, 1.2), 0.8)

# =====================================================================================
# BLAST HATCH — the act's goal; NEXUS's seal is the one place magenta leads
# =====================================================================================
zone("hatch", "Blast hatch", (-6.8, -5.0, 4.6, 9.4), 3.2, 512)
HD = 9.4
# the doorway in the north wall (opens onto the corridor towards the Data Center)
shell(M["concrete_floor"], M["concrete_wall"], M["concrete_ceiling"], {"S": [(-6.8, -5.0, 2.8)], "N": [(-6.6, -5.2, 2.6)]},
      reveals=[("N", -6.6, -5.2, 2.6)])
# steel frame around the doorway: two jambs and a lintel
for nm, (cx, w) in {"l": (-6.7, 0.2), "r": (-5.1, 0.2)}.items():
    st(L.box(f"hatch_jamb_{nm}", (w, 0.3, 2.9), (cx, HD - 0.15, 1.45), M["steel_dark"], bevel=0.02))
    collide(cx, HD - 0.3, w, 0.6)
st(L.box("hatch_lintel", (1.8, 0.3, 0.3), (-5.9, HD - 0.15, 2.75), M["steel_dark"], bevel=0.02))
# the hatch itself: a door that slides sideways into the east wall (Mission 5)
DOOR_HATCH = [L.box("door_hatch_slab", (1.4, 0.2, 2.5), (-5.9, HD - 0.32, 1.28), M["steel"], bevel=0.03)]
for k in range(5):
    DOOR_HATCH.append(L.box(f"door_hatch_rib_{k}", (1.3, 0.05, 0.06), (-5.9, HD - 0.44, 0.35 + k * 0.5), M["steel_dark"], bevel=0.005))
DOORS.append({"id": "door_hatch", "objects": DOOR_HATCH, "slide": (1.5, 0.0), "mode": "hold", "collider": (-5.9, HD - 0.32, 1.4, 0.4)})
HATCH_SEAL = [
    dy(L.cylinder("emit_seal_ring", 0.42, 0.02, (-5.9, HD - 0.45, 1.5), E["emit_magenta"], (rad(90), 0, 0), vertices=6, cap=False)),
    dy(L.cylinder("emit_seal_core", 0.1, 0.02, (-5.9, HD - 0.46, 1.5), E["emit_magenta"], (rad(90), 0, 0), vertices=24)),
]
L.empty("fx_seal", (-5.9, HD - 0.5, 1.5))
HATCH_SEAL.append(L.point_light("light_seal", (-5.9, HD - 1.0, 1.6), L.srgb("#ff2e88"), 26, 0.3))
st(L.box("keypad", (0.04, 0.22, 0.3), (-5.02, HD - 0.9, 1.4), M["steel_dark"], bevel=0.01))
dy(L.box("emit_keypad", (0.005, 0.16, 0.2), (-5.045, HD - 0.9, 1.4), E["emit_amber"], bevel=0))
interact("hatch", "locked", (-5.9, HD - 0.6, 1.3), 1.0)
interact("keypad", "info", (-5.1, HD - 0.9, 1.4), 0.35)
st(L.box("tally", (0.005, 0.6, 0.35), (-6.795, HD - 2.6, 1.5), M["tally"], bevel=0))
interact("tally", "read", (-6.7, HD - 2.6, 1.5), 0.45)
caged_lamp("hatch", -5.9, 6.6, 2.55, 3.18, 70)

# =====================================================================================
# BEYOND THE HATCH — a short service corridor towards the Data Center (the next act).
# Seen only once Mission 5 opens the hatch. The barrier went: the end door leads on. That
# changed only colliders and an interactable (edited in hideout-meta.json too), so no new bake.
# =====================================================================================
zone("beyond", "Service corridor", (-6.6, -5.2, 9.8, 14.0), 2.6, 256)
shell(M["concrete_floor"], M["concrete_wall"], M["concrete_ceiling"], {"S": [(-6.6, -5.2, 2.6)]})
for k in range(4):
    st(L.box(f"corridor_rib_{k}", (1.4, 0.12, 0.12), (-5.9, 10.4 + k * 0.9, 2.5), M["steel_dark"], bevel=0.01))
dy(L.cable("unlit_corridor_cable", [(-6.55, 9.8, 2.3), (-6.5, 11.9, 2.0), (-6.55, 14.0, 2.3)], 0.03, M["rubber"]))
st(L.quad("corridor_puddle", [(-6.4, 11.2, 0.01), (-5.4, 11.2, 0.01), (-5.4, 12.6, 0.01), (-6.4, 12.6, 0.01)], M["water"], (0, 0, 1)))
dy(L.plane("screen_dc_0", (0.9, 0.3), (-5.9, 13.95, 2.0), S["screen_exit"], (rad(90), 0, 0)))  # faces the player, coming from the south
st(L.box("dc_sign_case", (1.0, 0.06, 0.38), (-5.9, 13.99, 2.0), M["steel_dark"], bevel=0.01))
L.point_light("light_corridor_end", (-5.9, 13.4, 2.2), L.srgb("#5fd8ff"), 45, 0.3)
L.empty("fx_corridor_glow", (-5.9, 13.6, 1.8))
interact("way_out", "info", (-5.9, 13.9, 1.25), 0.75)  # the door to the Data Center (M6b; the game draws it)

# =====================================================================================
# UVs, join per zone, bake per zone and per door
# =====================================================================================
LOCAL_UV = {"nexus_notice", "stair_notice", "tally"}
lightmaps, uv_report, bake_report = {}, {}, {}


def res(n):
    return max(64, int(n * args.scale) // 8 * 8)


ONLY = set(filter(None, args.only.split(",")))
for z in ZONES.values():
    for o in z.static:
        L.world_box_uv(o, local=o.name in LOCAL_UV)
    mesh = L.join(z.static, f"Static_{z.id}")
    culled = L.cull_hidden_faces(mesh, z.rect, z.height)
    L.add_lightmap_uv(mesh)
    uv_report[mesh.name] = {**L.check_lightmap_uvs(mesh), "hidden_faces_removed": culled}
    hi = os.path.join(OUT, f"hideout-lm-{z.id}.png")
    lo = os.path.join(OUT, f"hideout-lm-{z.id}-low.png")
    if ONLY and z.id not in ONLY:
        continue
    s, dn, stats = L.bake_lightmap(mesh, res(z.res), hi, scale=LIGHTMAP_SCALE, low_png=lo,
                                   raw_png=hi.replace(".png", "-raw.png") if args.keep_raw else None)
    bake_report[mesh.name] = {"res": res(z.res), "seconds": round(s, 1), "denoised": dn, **{k: round(v, 4) for k, v in stats.items()}}
    lightmaps[mesh.name] = {"high": os.path.basename(hi), "low": os.path.basename(lo)}
    print(f"BAKED {mesh.name} {res(z.res)}px {s:.1f}s denoised={dn}", flush=True)

# ---- lighting variants (world reactions): same geometry, different lights
VARIANTS = [
    ("gen", "powered", GEN_POWERED, GEN_EMERGENCY),  # Mission 2: lamps on, beacons off
    ("hatch", "open", [], HATCH_SEAL + DOOR_HATCH),  # Mission 5: seal broken, door out of the way
]
lightmap_variants = {}
for zid, vname, turn_on, turn_off in VARIANTS:
    z = ZONES[zid]
    mesh = bpy.data.objects[f"Static_{zid}"]
    if ONLY and f"{zid}-{vname}" not in ONLY:
        continue
    set_on(turn_on, True)
    set_on(turn_off, False)
    hi = os.path.join(OUT, f"hideout-lm-{zid}-{vname}.png")
    lo = os.path.join(OUT, f"hideout-lm-{zid}-{vname}-low.png")
    s, dn, stats = L.bake_lightmap(mesh, res(z.res), hi, scale=LIGHTMAP_SCALE, low_png=lo)
    bake_report[f"{mesh.name}:{vname}"] = {"res": res(z.res), "seconds": round(s, 1), "denoised": dn}
    lightmap_variants.setdefault(mesh.name, {})[vname] = {"high": os.path.basename(hi), "low": os.path.basename(lo)}
    set_on(turn_on, False)
    set_on(turn_off, True)
    print(f"BAKED {mesh.name}:{vname} {res(z.res)}px {s:.1f}s denoised={dn}", flush=True)

# the hatch leaf once the seal is broken: same position, the seal's lights off
DOOR_VARIANTS = {"door_hatch": [("open", [], HATCH_SEAL)]}
door_meta = []
for d in DOORS:
    for o in d["objects"]:
        L.world_box_uv(o)
    mesh = L.join(d["objects"], f"Door_{d['id'].split('_', 1)[1]}")
    L.add_lightmap_uv(mesh)
    uv_report[mesh.name] = L.check_lightmap_uvs(mesh)
    hi = os.path.join(OUT, f"hideout-lm-{d['id']}.png")
    lo = os.path.join(OUT, f"hideout-lm-{d['id']}-low.png")
    if ONLY and d["id"] not in ONLY:
        cx, cy, sx, sy = d["collider"]
        collide(cx, cy, sx, sy, 0.0, door=d["id"])
        door_meta.append({"id": d["id"], "mesh": mesh.name, "slide": [d["slide"][0], 0.0, -d["slide"][1]], "mode": d["mode"]})
        continue
    s, dn, stats = L.bake_lightmap(mesh, res(128), hi, scale=LIGHTMAP_SCALE, low_png=lo)
    bake_report[mesh.name] = {"res": res(128), "seconds": round(s, 1), "denoised": dn}
    lightmaps[mesh.name] = {"high": os.path.basename(hi), "low": os.path.basename(lo)}
    print(f"BAKED {mesh.name} {res(128)}px {s:.1f}s denoised={dn}", flush=True)
    # door lighting variants: the hatch leaf without the seal's glow on it (Mission 5)
    for vname, turn_on, turn_off in DOOR_VARIANTS.get(d["id"], []):
        set_on(turn_on, True)
        set_on(turn_off, False)
        vhi = os.path.join(OUT, f"hideout-lm-{d['id']}-{vname}.png")
        vlo = os.path.join(OUT, f"hideout-lm-{d['id']}-{vname}-low.png")
        s, dn, stats = L.bake_lightmap(mesh, res(128), vhi, scale=LIGHTMAP_SCALE, low_png=vlo)
        bake_report[f"{mesh.name}:{vname}"] = {"res": res(128), "seconds": round(s, 1), "denoised": dn}
        lightmap_variants.setdefault(mesh.name, {})[vname] = {"high": os.path.basename(vhi), "low": os.path.basename(vlo)}
        set_on(turn_on, False)
        set_on(turn_off, True)
        print(f"BAKED {mesh.name}:{vname} {res(128)}px {s:.1f}s denoised={dn}", flush=True)
    cx, cy, sx, sy = d["collider"]
    collide(cx, cy, sx, sy, 0.0, door=d["id"])
    door_meta.append({"id": d["id"], "mesh": mesh.name, "slide": [d["slide"][0], 0.0, -d["slide"][1]], "mode": d["mode"]})

# exported glTF keeps every object (the game switches them). Only now: the doors above must bake
# with the generator lamps off, as the Hideout is before Mission 2.
set_on(GEN_POWERED, True)

# =====================================================================================
# export: glTF + gameplay metadata in three.js coordinates
# =====================================================================================
bpy.ops.object.select_all(action="SELECT")
glb = os.path.join(OUT, "hideout.glb")
bpy.ops.export_scene.gltf(
    filepath=glb, export_format="GLB", use_selection=False, export_cameras=True, export_lights=False,
    export_texcoords=True, export_normals=True, export_materials="EXPORT", export_apply=True, export_yup=True)


def v3(p):
    return [round(p[0], 4), round(p[2], 4), round(-p[1], 4)]


spawn = bpy.data.objects["spawn"].location
meta = {
    "_about": "Gameplay data for hideout.glb, in three.js coordinates (x right, y up, z = -Blender y). Generated by tools/blender/hideout.py.",
    "spawn": {"pos": v3(spawn), "yaw": 0.0},
    "zones": [{"id": z.id, "label": z.label, "min": [z.rect[0], -z.rect[3]], "max": [z.rect[1], -z.rect[2]], "height": z.height} for z in ZONES.values()],
    "colliders": [{"c": [round(c["cx"], 4), round(-c["cy"], 4)], "h": [round(c["sx"] / 2, 4), round(c["sy"] / 2, 4)], "a": round(-c["a"], 5), **({"door": c["door"]} if c["door"] else {})} for c in COLLIDERS],
    "ramps": [{"min": [r["x0"], -max(r["y0"], r["y1"])], "max": [r["x1"], -min(r["y0"], r["y1"])],
               "axis": "z", "from": -r["y0"], "to": -r["y1"], "h0": r["h0"], "h1": r["h1"]} for r in RAMPS],
    "interactables": [{"id": i["id"], "kind": i["kind"], "pos": v3(i["pos"]), "radius": i["radius"], "zone": i["zone"]} for i in INTERACT],
    "doors": door_meta,
    "lightmaps": lightmaps,
    "lightmapVariants": lightmap_variants,
    "bench": {
        "positions": [v3(p) for p in [(-5.0, -6.4, 1.65), (-5.0, -3.6, 1.65), (-2.6, -1.6, 1.62), (1.4, 1.4, 1.62), (1.9, -3.3, 1.6),
                                      (1.9, -6.6, 1.6), (2.8, -6.2, 1.7), (1.9, -3.6, 1.6), (-3.2, 1.9, 1.62), (-8.6, 2.1, 1.62),
                                      (-6.0, -1.6, 1.62), (-5.9, 3.2, 1.62), (-5.9, 7.2, 1.6)]],
        "targets": [v3(p) for p in [(-5.0, -2.0, 1.5), (-2.0, 0.0, 1.4), (3.5, 2.9, 1.5), (0.1, 4.0, 2.2), (1.9, -6.0, 1.4),
                                    (2.7, -8.7, 1.5), (4.8, -8.6, 1.5), (-1.0, 0.0, 1.4), (-6.5, 2.0, 1.5), (-10.8, 4.1, 1.1),
                                    (-5.9, 4.0, 1.4), (-5.9, 9.0, 1.5), (-5.9, 9.2, 1.5)]],
    },
}
with open(os.path.join(OUT, "hideout-meta.json"), "w") as f:
    json.dump(meta, f, indent=1)


def tri_count(objs):
    return sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs if o.type == "MESH")


meshes = [o for o in bpy.data.objects if o.type == "MESH"]
report = {
    "blender": bpy.app.version_string,
    "samples": args.samples, "scale": args.scale, "clamp_indirect": args.clamp,
    "lightmaps": bake_report, "uv": uv_report,
    "triangles": {"static": tri_count([o for o in meshes if o.name.startswith("Static_")]),
                  "doors": tri_count([o for o in meshes if o.name.startswith("Door_")]),
                  "dynamic": tri_count([o for o in meshes if not o.name.startswith(("Static_", "Door_"))])},
    "colliders": len(COLLIDERS), "interactables": len(INTERACT), "zones": len(ZONES),
    "glb_bytes": os.path.getsize(glb),
    "total_seconds": round(time.time() - t_start, 1),
}
with open(os.path.join(OUT, "hideout-report.json"), "w") as f:
    json.dump(report, f, indent=2)
print("REPORT " + json.dumps({k: report[k] for k in ("triangles", "colliders", "interactables", "glb_bytes", "total_seconds")}))
