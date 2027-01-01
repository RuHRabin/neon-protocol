# Blender pipeline

The five places are built and lit by script. Blender runs as a Python module, without a window:

```bash
pip install bpy
npm run bake:hideout       # about 40 minutes on 2 CPU cores
npm run bake:datacenter    # about 30 minutes
npm run bake:security      # about 95 minutes with its second light
npm run bake:network       # about 33 minutes with its second light
npm run bake:mainframe     # about 130 minutes with its second light
```

| File | What it does |
| --- | --- |
| `bake_lib.py` | materials, shapes, lightmap layout, baking, denoising |
| `location_lib.py` | what every place needs: zones, walls with openings, colliders, doors, gameplay data, export |
| `hideout.py`, `datacenter.py`, `security.py`, `network.py`, `mainframe.py` | one place each |

- Results go to `public/models/<place>/`: the scene (`.glb`), lightmaps in two sizes, gameplay data (`-meta.json`), a report. They are part of the
  repository, so building the game never needs Blender.
- `--scale 0.5 --samples 24 --out /tmp/test` makes a quick test bake.
- `--export-only` (all but the Hideout) keeps existing lightmaps and renders only light variants that are missing.
- Blender's coordinates are x, y, z-up; the game's are x, y-up, z = −y.
- `EGL` warnings on a computer without a graphics card are harmless.
