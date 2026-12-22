"""
NEON PROTOCOL — building blocks for a whole baked location (M6b, taken from what hideout.py does).

A Location holds the zones (rooms), colliders, interactables, doors and rack data of one place,
bakes each zone's static geometry into its own lightmaps, and writes the files the game loads:

    <name>.glb            Static_<layer> meshes (UV0 metres, UV1 lightmap), Door_* meshes, glowing
                          parts (emit_*), screens and signs, fx_* markers, Cam_StyleFrame
    <name>-lm-<layer>.png baked light per layer and door (sRGB, half intensity) + -low.png at half size
    <name>-meta.json      gameplay data in three.js coordinates (x, y up, z = -Blender y)
    <name>-report.json    bake statistics

A zone may be split into several baked layers (the server hall's shell and its racks), so big
rooms keep enough lightmap pixels per metre without one oversized texture.
hideout.py came first and keeps its own copy of this code: it isn't changed without a new bake.
"""
import json
import math
import os
import time

import bpy
from mathutils import Matrix, Vector

import bake_lib as L

LIGHTMAP_SCALE = 0.5  # keep in sync with src/world/kit/materials.ts
WALL = 0.4  # thickness between zones


class Zone:
    def __init__(self, zid, label, rect, height, res):
        self.id, self.label, self.rect, self.height = zid, label, rect, height
        self.layers = {"": {"res": res, "objects": []}}


def v3(p):
    return [round(p[0], 4), round(p[2], 4), round(-p[1], 4)]


class Location:
    def __init__(self, name, out, samples, scale, export_only=False):
        self.name, self.out, self.samples, self.scale = name, os.path.abspath(out), samples, scale
        self.old_report = None
        if export_only:  # the baked geometry must be unchanged: UV layout repeats exactly for equal input
            with open(os.path.join(self.out, f"{name}-report.json")) as f:
                self.old_report = json.load(f)
            self.samples, self.scale = self.old_report["samples"], self.old_report["scale"]
        os.makedirs(self.out, exist_ok=True)
        self.t0 = time.time()
        self.zones, self.cur = {}, None
        self.colliders, self.interactables, self.doors, self.racks = [], [], [], []
        self.variants = []  # (layer key, variant name, objects switched on, objects switched off)
        self.own_uv = set()  # objects that already carry their UV0
        self.not_baked = []  # exported but invisible to the bake (glass)

    # ------------------------------------------------------------ zones and gameplay data
    def zone(self, zid, label, rect, height, res):
        self.cur = self.zones[zid] = Zone(zid, label, rect, height, res)
        return self.cur

    def layer(self, name, res):
        self.cur.layers[name] = {"res": res, "objects": []}

    def st(self, o, layer=""):
        self.cur.layers[layer]["objects"].append(o)
        return o

    def collide(self, cx, cy, sx, sy, angle=0.0, door=None):
        """2D obstacle (Blender floor plan): centre, full sizes, rotation about Z in radians."""
        self.colliders.append({"cx": cx, "cy": cy, "sx": sx, "sy": sy, "a": angle, "door": door})

    def interact(self, iid, kind, pos, radius):
        self.interactables.append({"id": iid, "kind": kind, "pos": pos, "radius": radius, "zone": self.cur.id})

    def glass(self, o):
        """A pane: drawn by the game, but it must not block light in the bake."""
        o.hide_render = True
        self.not_baked.append(o)
        return o

    # ------------------------------------------------------------ geometry
    def panel(self, name, origin, u, v, w, h, mat, u0=0.0, layer=""):
        """One-sided printed rectangle from its lower-left corner, along unit vectors u (right) and
        v (up), facing u × v. Its UV0 is in metres from the TOP-left corner, shifted by u0, so a
        texture drawn w × h metres large lands exactly on it (rack fronts, shelves of tapes)."""
        o, uu, vv = Vector(origin), Vector(u), Vector(v)
        pts = [o, o + uu * w, o + uu * w + vv * h, o + vv * h]
        me = bpy.data.meshes.new(name)
        me.from_pydata([tuple(p) for p in pts], [], [(0, 1, 2, 3)])
        me.update()
        layer_uv = me.uv_layers.new(name="UVMap")
        # glTF flips V (v = 1 - V): V = 1 at the top edge puts the texture's top there
        for loop, uv in zip(layer_uv.data, [(u0, 1 - h), (u0 + w, 1 - h), (u0 + w, 1), (u0, 1)]):
            loop.uv = uv
        obj = bpy.data.objects.new(name, me)
        bpy.context.collection.objects.link(obj)
        me.materials.append(mat)
        self.own_uv.add(name)
        return self.st(obj, layer)

    def shell(self, floor, wall_m, ceil, openings, reveals=(), hole=None):
        """Floor, ceiling and four inner walls of the current zone, with colliders on solid spans.
        openings: side -> [(c0, c1, top)] in absolute coordinates along the wall (x for S/N, y for
        W/E). hole: (x0, x1, y0, y1, depth), an open pit in the floor."""
        x0, x1, y0, y1 = self.cur.rect
        h, z, st = self.cur.height, self.cur.id, self.st
        if hole:
            hx0, hx1, hy0, hy1, d = hole
            for k, (a0, a1, b0, b1) in enumerate(((x0, x1, y0, hy0), (x0, x1, hy1, y1), (x0, hx0, hy0, hy1), (hx1, x1, hy0, hy1))):
                st(L.quad(f"{z}_floor{k}", [(a0, b0, 0), (a1, b0, 0), (a1, b1, 0), (a0, b1, 0)], floor, (0, 0, 1)))
            st(L.quad(f"{z}_pit", [(hx0, hy0, -d), (hx1, hy0, -d), (hx1, hy1, -d), (hx0, hy1, -d)], ceil, (0, 0, 1)))
            for k, (p, q, n) in enumerate((((hx0, hy0), (hx1, hy0), (0, 1, 0)), ((hx0, hy1), (hx1, hy1), (0, -1, 0)),
                                           ((hx0, hy0), (hx0, hy1), (1, 0, 0)), ((hx1, hy0), (hx1, hy1), (-1, 0, 0)))):
                st(L.quad(f"{z}_pitwall{k}", [(*p, -d), (*q, -d), (*q, 0), (*p, 0)], ceil, n))
        else:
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
                    self.collide(a[0] + mid, a[1] - n[1] * 0.15, e - s, 0.3)
                else:
                    self.collide(a[0] - n[0] * 0.15, a[1] + mid, 0.3, e - s)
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

    # ------------------------------------------------------------ bake
    def _res(self, n):
        return max(64, int(n * self.scale) // 8 * 8)

    def _bake(self, mesh, key, res):
        hi = os.path.join(self.out, f"{self.name}-lm-{key}.png")
        lo = os.path.join(self.out, f"{self.name}-lm-{key}-low.png")
        if self.old_report:
            if not (os.path.exists(hi) and os.path.exists(lo)):
                raise SystemExit(f"--export-only: {os.path.basename(hi)} is missing")
            self.bake_report[mesh.name] = self.old_report["lightmaps"][mesh.name]
            self.lightmaps[mesh.name] = {"high": os.path.basename(hi), "low": os.path.basename(lo)}
            return
        s, dn, stats = L.bake_lightmap(mesh, res, hi, scale=LIGHTMAP_SCALE, low_png=lo)
        self.bake_report[mesh.name] = {"res": res, "seconds": round(s, 1), "denoised": dn, **{k: round(v, 4) for k, v in stats.items()}}
        self.lightmaps[mesh.name] = {"high": os.path.basename(hi), "low": os.path.basename(lo)}
        print(f"BAKED {mesh.name} {res}px {s:.1f}s denoised={dn} mean={stats['mean']:.3f}", flush=True)

    def bake_all(self):
        self.lightmaps, self.uv_report, self.bake_report, self.door_meta = {}, {}, {}, []
        for z in self.zones.values():
            for lname, layer in z.layers.items():
                for o in layer["objects"]:
                    if o.name not in self.own_uv:
                        L.world_box_uv(o)
                key = f"{z.id}_{lname}" if lname else z.id
                mesh = L.join(layer["objects"], f"Static_{key}")
                culled = L.cull_hidden_faces(mesh, z.rect, z.height)
                L.add_lightmap_uv(mesh)
                self.uv_report[mesh.name] = {**L.check_lightmap_uvs(mesh), "hidden_faces_removed": culled}
                self._bake(mesh, key, self._res(layer["res"]))
        # ---- lighting variants (world reactions): same geometry, different lights
        self.lightmap_variants = {}
        for key, name, on, off in self.variants:
            mesh = bpy.data.objects[f"Static_{key}"]
            res = self.bake_report[mesh.name]["res"]
            hi = os.path.join(self.out, f"{self.name}-lm-{key}-{name}.png")
            lo = os.path.join(self.out, f"{self.name}-lm-{key}-{name}-low.png")
            self.lightmap_variants.setdefault(mesh.name, {})[name] = {"high": os.path.basename(hi), "low": os.path.basename(lo)}
            tag = f"{mesh.name}:{name}"
            if self.old_report and tag in self.old_report["lightmaps"] and os.path.exists(hi) and os.path.exists(lo):
                self.bake_report[tag] = self.old_report["lightmaps"][tag]
                continue
            for o in on:
                o.hide_render = False
            for o in off:
                o.hide_render = True
            s, dn, stats = L.bake_lightmap(mesh, res, hi, scale=LIGHTMAP_SCALE, low_png=lo)
            for o in on:
                o.hide_render = True
            for o in off:
                o.hide_render = False
            self.bake_report[tag] = {"res": res, "seconds": round(s, 1), "denoised": dn, **{k: round(v, 4) for k, v in stats.items()}}
            print(f"BAKED {tag} {res}px {s:.1f}s denoised={dn} mean={stats['mean']:.3f}", flush=True)
        for d in self.doors:
            for o in d["objects"]:
                L.world_box_uv(o)
            mesh = L.join(d["objects"], f"Door_{d['id'].split('_', 1)[1]}")
            L.add_lightmap_uv(mesh)
            self.uv_report[mesh.name] = L.check_lightmap_uvs(mesh)
            self._bake(mesh, d["id"], self._res(128))
            cx, cy, sx, sy = d["collider"]
            self.collide(cx, cy, sx, sy, 0.0, door=d["id"])
            self.door_meta.append({"id": d["id"], "mesh": mesh.name, "slide": [d["slide"][0], 0.0, -d["slide"][1]], "mode": d["mode"]})

    # ------------------------------------------------------------ export
    def export(self, about, bench):
        for o in bpy.data.objects:  # the game switches things itself: export everything
            o.hide_render = False
        bpy.ops.object.select_all(action="SELECT")
        glb = os.path.join(self.out, f"{self.name}.glb")
        bpy.ops.export_scene.gltf(
            filepath=glb, export_format="GLB", use_selection=False, export_cameras=True, export_lights=False,
            export_texcoords=True, export_normals=True, export_materials="EXPORT", export_apply=True, export_yup=True)
        spawn = bpy.data.objects["spawn"].location
        meta = {
            "_about": about,
            "spawn": {"pos": v3(spawn), "yaw": 0.0},
            "zones": [{"id": z.id, "label": z.label, "min": [z.rect[0], -z.rect[3]], "max": [z.rect[1], -z.rect[2]], "height": z.height} for z in self.zones.values()],
            "colliders": [{"c": [round(c["cx"], 4), round(-c["cy"], 4)], "h": [round(c["sx"] / 2, 4), round(c["sy"] / 2, 4)], "a": round(-c["a"], 5), **({"door": c["door"]} if c["door"] else {})} for c in self.colliders],
            "ramps": [],
            "interactables": [{"id": i["id"], "kind": i["kind"], "pos": v3(i["pos"]), "radius": i["radius"], "zone": i["zone"]} for i in self.interactables],
            "doors": self.door_meta,
            "lightmaps": self.lightmaps,
            "lightmapVariants": self.lightmap_variants,
            "racks": [{"pos": v3(r["pos"]), "facing": r["facing"], "state": r["state"]} for r in self.racks],
            "bench": {"positions": [v3(p) for p, _ in bench], "targets": [v3(t) for _, t in bench]},
        }
        with open(os.path.join(self.out, f"{self.name}-meta.json"), "w") as f:
            json.dump(meta, f, indent=1)

        def tris(objs):
            return sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs if o.type == "MESH")

        meshes = [o for o in bpy.data.objects if o.type == "MESH"]
        report = {
            "blender": bpy.app.version_string, "samples": self.samples, "scale": self.scale,
            "lightmaps": self.bake_report, "uv": self.uv_report,
            "triangles": {"static": tris([o for o in meshes if o.name.startswith("Static_")]),
                          "doors": tris([o for o in meshes if o.name.startswith("Door_")]),
                          "dynamic": tris([o for o in meshes if not o.name.startswith(("Static_", "Door_"))])},
            "colliders": len(self.colliders), "interactables": len(self.interactables), "zones": len(self.zones),
            "glb_bytes": os.path.getsize(glb),
            "total_seconds": self.old_report["total_seconds"] if self.old_report else round(time.time() - self.t0, 1),
        }
        with open(os.path.join(self.out, f"{self.name}-report.json"), "w") as f:
            json.dump(report, f, indent=2)
        print("REPORT " + json.dumps({k: report[k] for k in ("triangles", "colliders", "interactables", "glb_bytes", "total_seconds")}))


def turn(pos, rot_xyz):
    """Placement matrix: Euler degrees, then position."""
    m = Matrix.Rotation(math.radians(rot_xyz[2]), 4, "Z") @ Matrix.Rotation(math.radians(rot_xyz[1]), 4, "Y") @ Matrix.Rotation(math.radians(rot_xyz[0]), 4, "X")
    return Matrix.Translation(Vector(pos)) @ m
