"""
NEON PROTOCOL — shared helpers for headless Blender scene building and lightmap baking.

Coordinates are Blender's: X right, Y forward (depth), Z up, 1 unit = 1 metre.
glTF export converts to three.js's Y-up automatically.

Conventions the game relies on (see src/world/locations/):
  * Static, lightmapped geometry is joined into ONE mesh named "Static". Its material
    names (concrete_wall, steel, ...) are swapped for runtime materials by name.
    UV0 = world-scale texture UVs in metres; UV1 = non-overlapping lightmap UVs.
  * Objects named "emit_*" glow and are not lightmapped.
  * Objects named "screen_*" are planes with 0..1 UVs that get live canvas textures.
  * Empties named "fx_*" mark runtime effects (halos, hologram, dust volume).
  * The camera named "Cam_StyleFrame" defines the reference composition.
"""
import math
import os
import time

import bpy  # must come first: bmesh and mathutils load through it when Blender runs as a module
import bmesh
from mathutils import Vector

# ---------------------------------------------------------------- scene / materials


def reset_scene(samples: int, clamp_indirect: float = 0.0) -> bpy.types.Scene:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False  # bakes are denoised separately (denoise_image)
    # Clamping rare, very bright indirect bounces removes the blotches a denoiser would
    # otherwise smear across the lightmap (0 = off). Costs a little bounce brightness.
    scene.cycles.sample_clamp_indirect = clamp_indirect
    scene.unit_settings.system = "METRIC"
    return scene


_materials: dict = {}


def material(name: str, color=(0.5, 0.5, 0.5), roughness=0.8, emission=None, strength=0.0, metallic=0.0):
    """One named material. Colour/emission matter for the bake (bounce colour, light spill)."""
    if name in _materials:
        return _materials[name]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = strength
    _materials[name] = mat
    return mat


def srgb(hex_color: str):
    """'#22e3ff' -> linear RGB tuple for Blender."""
    h = hex_color.lstrip("#")
    out = []
    for i in range(0, 6, 2):
        c = int(h[i:i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return tuple(out)


# ---------------------------------------------------------------- geometry helpers


def _finish(obj, mat, name):
    obj.name = name
    obj.data.name = name
    if mat is not None:
        obj.data.materials.clear()
        obj.data.materials.append(mat)
    return obj


def box(name, size, location, mat, rotation=(0, 0, 0), bevel=0.02):
    """Bevelled box. size = (x, y, z) full extents in metres."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=location, rotation=rotation)
    obj = bpy.context.object
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel > 0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = min(bevel, min(size) * 0.45)
        mod.segments = 2
        mod.limit_method = "ANGLE"
        bpy.ops.object.modifier_apply(modifier=mod.name)
    return _finish(obj, mat, name)


def cylinder(name, radius, depth, location, mat, rotation=(0, 0, 0), vertices=16, cap=True):
    bpy.ops.mesh.primitive_cylinder_add(
        radius=radius, depth=depth, location=location, rotation=rotation, vertices=vertices,
        end_fill_type="NGON" if cap else "NOTHING")
    return _finish(bpy.context.object, mat, name)


def plane(name, size, location, mat, rotation=(0, 0, 0)):
    """Plane of size (x, y). Keeps 0..1 UVs (used for screens and decals)."""
    bpy.ops.mesh.primitive_plane_add(size=1, location=location, rotation=rotation)
    obj = bpy.context.object
    obj.scale = (size[0], size[1], 1)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return _finish(obj, mat, name)


def cable(name, points, radius, mat, resolution=6):
    """A sagging cable/hose through world-space points, as a mesh."""
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = radius
    curve.bevel_resolution = 1
    curve.resolution_u = resolution
    spline = curve.splines.new("BEZIER")
    spline.bezier_points.add(len(points) - 1)
    for bp, p in zip(spline.bezier_points, points):
        bp.co = p
        bp.handle_left_type = bp.handle_right_type = "AUTO"
    obj = bpy.data.objects.new(name, curve)
    bpy.context.collection.objects.link(obj)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target="MESH")
    obj = bpy.context.object
    return _finish(obj, mat, name)


def empty(name, location, size=0.2):
    obj = bpy.data.objects.new(name, None)
    obj.empty_display_size = size
    obj.location = location
    bpy.context.collection.objects.link(obj)
    return obj


def point_light(name, location, color, watts, radius=0.08):
    data = bpy.data.lights.new(name, "POINT")
    data.energy = watts
    data.color = color
    data.shadow_soft_size = radius
    obj = bpy.data.objects.new(name, data)
    obj.location = location
    bpy.context.collection.objects.link(obj)
    return obj


def area_light(name, location, rotation, color, watts, size):
    data = bpy.data.lights.new(name, "AREA")
    data.energy = watts
    data.color = color
    data.shape = "RECTANGLE"
    data.size, data.size_y = size
    obj = bpy.data.objects.new(name, data)
    obj.location = location
    obj.rotation_euler = rotation
    bpy.context.collection.objects.link(obj)
    return obj


def camera(name, location, target, fov_deg=68):
    data = bpy.data.cameras.new(name)
    data.angle_y = math.radians(fov_deg)
    data.sensor_fit = "VERTICAL"
    obj = bpy.data.objects.new(name, data)
    obj.location = location
    direction = Vector(target) - Vector(location)
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    bpy.context.collection.objects.link(obj)
    bpy.context.scene.camera = obj
    return obj


# ---------------------------------------------------------------- UVs


def world_box_uv(obj, layer_name="UVMap", local=False):
    """UV0 in metres: each face projected along its dominant normal axis (tri-planar style).
    Lets runtime textures tile at real-world scale with texture.repeat = 1 / texture_width_m.
    local=True measures from the object's own lowest corner, so a printed sign or poster
    starts exactly at its texture's origin instead of at an arbitrary world offset."""
    me = obj.data
    if layer_name not in me.uv_layers:
        me.uv_layers.new(name=layer_name)
    bm = bmesh.new()
    bm.from_mesh(me)
    uv = bm.loops.layers.uv[layer_name]
    mw = obj.matrix_world
    origin = Vector((0, 0, 0))
    if local:
        corners = [mw @ v.co for v in bm.verts]
        origin = Vector((min(c.x for c in corners), min(c.y for c in corners), min(c.z for c in corners)))
    for f in bm.faces:
        n = (mw.to_3x3() @ f.normal).normalized()
        ax = max(range(3), key=lambda i: abs(n[i]))
        for loop in f.loops:
            p = (mw @ loop.vert.co) - origin
            if ax == 0:
                loop[uv].uv = (p.y * (1 if n.x > 0 else -1), p.z)
            elif ax == 1:
                loop[uv].uv = (p.x * (-1 if n.y > 0 else 1), p.z)
            else:
                loop[uv].uv = (p.x, p.y)
    bm.to_mesh(me)
    bm.free()


def join(objects, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    obj = bpy.context.object
    obj.name = name
    obj.data.name = name
    return obj


def cull_hidden_faces(obj, rect, height, eps=0.03):
    """Delete prop faces nobody can see, so they take no lightmap space: bottoms resting on the
    floor, tops pressed against the ceiling, and backs pressed against a wall. The room's own
    floor, ceiling and wall panels face inward and are never matched. Returns faces removed."""
    import bmesh
    x0, x1, y0, y1 = rect
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    dead = []
    for f in bm.faces:
        n = f.normal
        c = f.calc_center_median()
        if (n.z < -0.9 and c.z < eps) or (n.z > 0.9 and c.z > height - eps) \
                or (n.y > 0.9 and abs(c.y - y1) < eps) or (n.y < -0.9 and abs(c.y - y0) < eps) \
                or (n.x > 0.9 and abs(c.x - x1) < eps) or (n.x < -0.9 and abs(c.x - x0) < eps):
            dead.append(f)
    bmesh.ops.delete(bm, geom=dead, context="FACES")
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    return len(dead)


def add_lightmap_uv(obj, margin=0.004):
    me = obj.data
    if "Lightmap" not in me.uv_layers:
        me.uv_layers.new(name="Lightmap")
    me.uv_layers.active = me.uv_layers["Lightmap"]
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=margin, scale_to_bounds=False)
    # Repack tighter: more lightmap pixels per metre for the same texture size.
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=True, margin=margin, shape_method="CONCAVE")
    bpy.ops.object.mode_set(mode="OBJECT")
    me.uv_layers.active = me.uv_layers["UVMap"]  # UV0 stays the render/texture set


def check_lightmap_uvs(obj):
    """Fail loudly if a lightmapped mesh lacks UV0/UV1 or UV1 leaves the 0..1 square."""
    me = obj.data
    names = [l.name for l in me.uv_layers]
    if names[:2] != ["UVMap", "Lightmap"]:
        raise SystemExit(f"UV CHECK FAILED on {obj.name}: layers are {names}, need ['UVMap', 'Lightmap']")
    lm = me.uv_layers["Lightmap"].data
    bad = sum(1 for d in lm if not (-1e-4 <= d.uv.x <= 1.0001 and -1e-4 <= d.uv.y <= 1.0001))
    if bad:
        raise SystemExit(f"UV CHECK FAILED on {obj.name}: {bad} lightmap UVs outside 0..1")
    # Fraction of the lightmap square covered by UV islands (shoelace area per polygon).
    covered = 0.0
    for poly in me.polygons:
        pts = [lm[i].uv for i in poly.loop_indices]
        covered += abs(sum(pts[i].x * pts[i - 1].y - pts[i - 1].x * pts[i].y for i in range(len(pts)))) / 2
    return {"loops": len(lm), "coverage": round(covered, 3)}


# ---------------------------------------------------------------- bake + denoise


def bake_lightmap(obj, res, out_png, scale=0.5, margin=8, low_png=None, raw_png=None):
    """Bake diffuse light (direct + indirect, no albedo) into UV1, denoise, scale and save.

    scale: stored value = light * scale, so 8-bit PNG keeps headroom above 1.0.
    The runtime multiplies back (lightMapIntensity = PI / scale; see ops-floor.ts).
    Returns (bake_seconds, denoised, stats).
    """
    me = obj.data
    me.uv_layers.active = me.uv_layers["Lightmap"]
    img = bpy.data.images.new("LightmapRaw", width=res, height=res, float_buffer=True)
    for mat in me.materials:
        node = mat.node_tree.nodes.new("ShaderNodeTexImage")
        node.image = img
        mat.node_tree.nodes.active = node
    scene = bpy.context.scene
    bake = scene.render.bake
    bake.use_pass_direct = True
    bake.use_pass_indirect = True
    bake.use_pass_color = False
    bake.margin = margin
    bake.margin_type = "EXTEND"
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    t0 = time.time()
    bpy.ops.object.bake(type="DIFFUSE")
    bake_seconds = time.time() - t0

    if raw_png:  # diagnostics: the bake before denoising, same encoding
        import numpy as _np
        _r = _np.empty(res * res * 4, dtype=_np.float32)
        img.pixels.foreach_get(_r)
        _r = _r.reshape(-1, 4)
        _l = _np.clip(_r[:, :3] * scale, 0.0, 1.0)
        _r[:, :3] = _np.where(_l <= 0.0031308, _l * 12.92, 1.055 * _np.power(_l, 1 / 2.4) - 0.055)
        _r[:, 3] = 1.0
        _o = bpy.data.images.new("LightmapRawOut", width=res, height=res, float_buffer=False)
        _o.pixels.foreach_set(_r.ravel())
        _o.filepath_raw = raw_png
        _o.file_format = "PNG"
        _o.save()
    denoised = denoise_image(img)
    src = denoised if denoised is not None else img

    import numpy as np
    px = np.empty(res * res * 4, dtype=np.float32)
    src.pixels.foreach_get(px)
    px = px.reshape(-1, 4)
    raw_mean = float(px[:, :3].mean())
    raw_peak = float(px[:, :3].max())
    lin = np.clip(px[:, :3] * scale, 0.0, 1.0)
    # Encode with the sRGB curve: 8-bit linear would band badly in dark scenes.
    # The runtime loads this texture with colorSpace = SRGBColorSpace, which decodes it exactly.
    px[:, :3] = np.where(lin <= 0.0031308, lin * 12.92, 1.055 * np.power(lin, 1 / 2.4) - 0.055)
    px[:, 3] = 1.0
    # A byte image's .pixels are stored as given (no colour conversion), so the values above land in the PNG as-is.
    out = bpy.data.images.new("LightmapOut", width=res, height=res, float_buffer=False)
    out.pixels.foreach_set(px.ravel())
    out.filepath_raw = out_png
    out.file_format = "PNG"
    out.save()
    if low_png:
        # half-size copy for the Low preset: average 2x2 blocks in linear light, then encode
        half = lin.reshape(res // 2, 2, res // 2, 2, 3).mean(axis=(1, 3)).reshape(-1, 3)
        enc = np.where(half <= 0.0031308, half * 12.92, 1.055 * np.power(half, 1 / 2.4) - 0.055)
        pxl = np.concatenate([enc, np.ones((enc.shape[0], 1), np.float32)], axis=1).astype(np.float32)
        small = bpy.data.images.new("LightmapLow", width=res // 2, height=res // 2, float_buffer=False)
        small.pixels.foreach_set(pxl.ravel())
        small.filepath_raw = low_png
        small.file_format = "PNG"
        small.save()
    clipped = float((lin >= 0.999).any(axis=1).mean())
    me.uv_layers.active = me.uv_layers["UVMap"]
    # remove the temporary bake nodes so they are not exported
    for mat in me.materials:
        for n in [n for n in mat.node_tree.nodes if n.bl_idname == "ShaderNodeTexImage" and n.image is img]:
            mat.node_tree.nodes.remove(n)
    return bake_seconds, denoised is not None, {"mean": raw_mean, "peak": raw_peak, "clipped_fraction": clipped}


def denoise_image(img):
    """Run Blender's compositor Denoise node (OpenImageDenoise) over a float image.
    Returns the denoised image, or None if the compositor path fails (caller keeps the raw bake)."""
    try:
        scene = bpy.data.scenes.new("DenoisePass")
        scene.render.engine = "BLENDER_WORKBENCH"  # nothing to render; the compositor does the work
        scene.render.resolution_x, scene.render.resolution_y = img.size
        scene.render.resolution_percentage = 100
        scene.render.image_settings.file_format = "OPEN_EXR"
        scene.render.image_settings.color_depth = "32"
        tree = bpy.data.node_groups.new("DenoiseTree", "CompositorNodeTree")
        scene.compositing_node_group = tree
        n_img = tree.nodes.new("CompositorNodeImage")
        n_img.image = img
        n_dn = tree.nodes.new("CompositorNodeDenoise")
        n_dn.inputs["HDR"].default_value = True
        out = tree.nodes.new("NodeGroupOutput")
        tree.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
        tree.links.new(n_img.outputs["Image"], n_dn.inputs["Image"])
        tree.links.new(n_dn.outputs["Image"], out.inputs[0])
        cam_data = bpy.data.cameras.new("DenoiseCam")
        cam = bpy.data.objects.new("DenoiseCam", cam_data)
        scene.collection.objects.link(cam)
        scene.camera = cam
        path = os.path.join(bpy.app.tempdir or "/tmp", "np_denoised.exr")
        scene.render.filepath = path
        bpy.ops.render.render(write_still=True, scene=scene.name)
        result = bpy.data.images.load(path, check_existing=False)
        result.colorspace_settings.name = "Linear Rec.709" if "Linear Rec.709" in [i.name for i in bpy.types.ColorManagedInputColorspaceSettings.bl_rna.properties["name"].enum_items] else result.colorspace_settings.name
        if tuple(result.size) != tuple(img.size):
            raise RuntimeError(f"denoise output size {tuple(result.size)} != {tuple(img.size)}")
        result.pixels[0]  # force the pixels into memory before the helper scene goes away
        # Remove the helper scene and camera so they never end up in an export.
        bpy.data.objects.remove(cam)
        bpy.data.cameras.remove(cam_data)
        bpy.data.scenes.remove(scene)
        bpy.data.node_groups.remove(tree)
        return result
    except Exception as e:  # report, keep going with the raw bake
        print(f"DENOISE FAILED: {type(e).__name__}: {e}")
        return None


# ---------------------------------------------------------------- panels (single-sided shell)


def quad(name, corners, mat, normal):
    """One-sided quad from 4 corners; vertex order is fixed so the face points along `normal`."""
    from mathutils import Vector as V
    c = [V(p) for p in corners]
    n = (c[1] - c[0]).cross(c[2] - c[0])
    if n.dot(V(normal)) < 0:
        c = list(reversed(c))
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(p) for p in c], [], [(0, 1, 2, 3)])
    me.update()
    obj = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(obj)
    if mat is not None:
        me.materials.append(mat)
    return obj


def wall(name, a, b, z0, z1, mat, normal, openings=()):
    """A wall from point a to b (2D, on the floor plan) between heights z0..z1, facing `normal`.
    openings: (start, end, top) distances along a→b; each leaves a gap with a lintel above it.
    Returns (quads, solid_spans) where solid_spans are (start, end) distances along the wall."""
    from mathutils import Vector as V
    A, B = V((a[0], a[1], 0)), V((b[0], b[1], 0))
    length = (B - A).length
    d = (B - A) / length
    cuts = sorted(openings)
    quads, solid = [], []
    pos = 0.0
    for i, (s, e, top) in enumerate(cuts):
        if s > pos + 1e-4:
            solid.append((pos, s))
        if top < z1 - 1e-4:
            p, q = A + d * s, A + d * e
            quads.append(quad(f"{name}_lintel{i}", [(p.x, p.y, top), (q.x, q.y, top), (q.x, q.y, z1), (p.x, p.y, z1)], mat, normal))
        pos = e
    if pos < length - 1e-4:
        solid.append((pos, length))
    for i, (s, e) in enumerate(solid):
        p, q = A + d * s, A + d * e
        quads.append(quad(f"{name}_{i}", [(p.x, p.y, z0), (q.x, q.y, z0), (q.x, q.y, z1), (p.x, p.y, z1)], mat, normal))
    return quads, solid
