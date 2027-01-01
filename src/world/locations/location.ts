/**
 * What the game needs from any location's 3D world. The Hideout and the Data Center both
 * provide it, so walking, doors, the HUD, the title view and the benchmark work in either.
 */
import type * as THREE from 'three';
import type { LocationMeta } from './meta';

export type LocationId = 'hideout' | 'datacenter' | 'security' | 'network' | 'mainframe';

export const LOCATION_IDS: readonly LocationId[] = ['hideout', 'datacenter', 'security', 'network', 'mainframe'];

export interface LocationWorld {
  readonly scene: THREE.Scene;
  /** The camera for the title view (position, orientation, field of view). */
  readonly styleFrame: { position: THREE.Vector3; quaternion: THREE.Quaternion; fov: number };
  readonly meta: LocationMeta;
  readonly stats: { screens: number; animatedScreens: number; sprites: number; dust: number };
  /** Effect markers from the glTF (fx_* empties), world positions. */
  readonly markers: Map<string, THREE.Vector3>;
  load(baseUrl: string, onProgress?: (fraction: number) => void): Promise<void>;
  /** Rooms drawn in the last frame, where a location leaves some out. */
  readonly drawn?: ReadonlySet<string>;
  /** High's bloom, where the usual one is too much (see engine/post.ts). */
  readonly glow?: { strength: number; from: number };
  /** Moves a door leaf: 0 shut … 1 open (eased by the caller). */
  setDoor(id: string, amount: number): void;
  /** Per frame. t = world time in seconds; eye = where the camera is, on the floor plan. */
  update(t: number, eye?: { x: number; z: number }): void;
  /** Uploads textures while the loading screen still covers the view. */
  warm?(renderer: THREE.WebGLRenderer): void;
  dispose(): void;
}
