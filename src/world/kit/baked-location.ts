/**
 * Loads what tools/blender wrote for a location: manifest, meta file, glTF scene and lightmaps
 * (half-size ones on Low). Shared by every location (it was part of Hideout.load).
 */
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { QualityPreset } from '../../engine/quality';
import { fileUrl } from '../../engine/offline';
import { parseLocationMeta, pickFiles, type LocationMeta } from '../locations/meta';

export interface BakedLocation {
  meta: LocationMeta;
  gltf: GLTF;
  /** Base lightmap per baked object (Static_<zone> / Door_<id>). */
  lightmaps: Map<string, THREE.Texture>;
  /** Every bake of each object, by variant name ("base" included). The caller disposes them. */
  variants: Map<string, Map<string, THREE.Texture>>;
}

export async function loadBakedLocation(
  baseUrl: string,
  defaults: { scene: string; meta: string },
  preset: QualityPreset,
  onProgress?: (fraction: number) => void,
): Promise<BakedLocation> {
  // manifest.json names the files, so a host that can't serve .glb can point at a JSON copy.
  const files = { ...defaults };
  try {
    const res = await fetch(fileUrl(`${baseUrl}/manifest.json`));
    if (res.ok) Object.assign(files, pickFiles(await res.json()));
  } catch {
    /* no manifest: use the defaults */
  }
  const metaRes = await fetch(fileUrl(`${baseUrl}/${files.meta}`));
  if (!metaRes.ok) throw new Error(`could not load ${files.meta} (${metaRes.status})`);
  const meta = parseLocationMeta(await metaRes.json(), files.meta);

  type Entry = [mesh: string, variant: string, file: { high: string; low: string }];
  const entries: Entry[] = [
    ...Object.entries(meta.lightmaps).map(([mesh, f]): Entry => [mesh, 'base', f]),
    ...Object.entries(meta.lightmapVariants).flatMap(([mesh, vs]) => Object.entries(vs).map(([v, f]): Entry => [mesh, v, f])),
  ];
  const low = preset.id === 'low';
  const loader = new THREE.TextureLoader();
  let loaded = 0;
  const step = () => onProgress?.(0.6 + (0.4 * ++loaded) / entries.length);
  const [gltf, ...maps] = await Promise.all([
    new GLTFLoader().loadAsync(fileUrl(`${baseUrl}/${files.scene}`), (e) => e.total && onProgress?.((e.loaded / e.total) * 0.6)),
    ...entries.map(([, , f]) =>
      loader.loadAsync(fileUrl(`${baseUrl}/${low ? f.low : f.high}`)).then((t) => {
        step();
        return t;
      }),
    ),
  ]);
  const lightmaps = new Map<string, THREE.Texture>();
  const variants = new Map<string, Map<string, THREE.Texture>>();
  entries.forEach(([mesh, variant], i) => {
    const t = maps[i]!;
    t.flipY = false; // glTF UV convention
    t.channel = 1; // UV1 = the lightmap UVs
    t.colorSpace = THREE.SRGBColorSpace; // the bake encodes it with the sRGB curve
    if (variant === 'base') lightmaps.set(mesh, t);
    (variants.get(mesh) ?? variants.set(mesh, new Map()).get(mesh)!).set(variant, t);
  });
  return { meta, gltf, lightmaps, variants };
}
