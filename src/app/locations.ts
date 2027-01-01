/**
 * The game's locations: everything ExploreController needs to know about each one, and how
 * the player gets from one to the other. Only one location is in memory at a time.
 */
import type { AudioEngine } from '../engine/audio';
import type { QualityPreset } from '../engine/quality';
import type { Obb } from '../game/collision';
import type { LocationSoundscape } from '../world/kit/soundscape-base';
import type { LocationId, LocationWorld } from '../world/locations/location';
import type { InteractableMeta } from '../world/locations/meta';
import { Hideout } from '../world/locations/hideout/hideout';
import { HideoutSoundscape } from '../world/locations/hideout/soundscape';
import { MAST, SHUTTER } from '../world/locations/hideout/layout';
import { DataCenter } from '../world/locations/datacenter/datacenter';
import { DataCenterSoundscape } from '../world/locations/datacenter/soundscape';
import { SecurityFacility } from '../world/locations/security/security';
import { SecuritySoundscape } from '../world/locations/security/soundscape';
import { NetworkDistrict } from '../world/locations/network/network';
import { NetworkSoundscape } from '../world/locations/network/soundscape';
import { Mainframe } from '../world/locations/mainframe/mainframe';
import { MainframeSoundscape } from '../world/locations/mainframe/soundscape';
import { MF_INTERACTABLES, MF_ZONE_LABELS } from '../content/mainframe/interactables';
import { ND_INTERACTABLES, ND_ZONE_LABELS } from '../content/network/interactables';
import { SF_INTERACTABLES, SF_ZONE_LABELS } from '../content/security/interactables';
import { INTERACTABLES, ZONE_LABELS, type InteractableText } from '../content/hideout/interactables';
import { EXTRA_INTERACTABLES } from '../content/hideout/interaction-states';
import { DC_INTERACTABLES, DC_ZONE_LABELS } from '../content/datacenter/interactables';

export interface LocationKit {
  id: LocationId;
  name: string;
  baseUrl: string;
  world(preset: QualityPreset, reducedMotion: boolean): LocationWorld;
  sound(audio: AudioEngine, world: LocationWorld, reducedMotion: boolean): LocationSoundscape;
  zoneLabels: Readonly<Record<string, string>>;
  text(id: string): InteractableText | null;
  /** Parts built at runtime, not in the bake. */
  colliders: Obb[];
  interactables: InteractableMeta[];
  /** Doors only the story opens (hold doors without a leaf in the bake). */
  doors: string[];
  /** Where the player stands when arriving from another location. */
  arrival: { x: number; z: number; yaw: number };
  /** Where they stand when they come by another door than the usual one. */
  arrivalFrom?: Partial<Record<LocationId, { x: number; z: number; yaw: number }>>;
}

export const LOCATIONS: Readonly<Record<LocationId, LocationKit>> = {
  hideout: {
    id: 'hideout',
    name: 'Underground Hideout',
    baseUrl: './models/hideout',
    world: (preset, reduced) => new Hideout(preset, reduced),
    sound: (audio, world, reduced) =>
      new HideoutSoundscape(audio, { markers: world.markers, lights: world instanceof Hideout ? world.animatedLights : [], interactables: world.meta.interactables }, reduced),
    zoneLabels: ZONE_LABELS,
    text: (id) => INTERACTABLES[id] ?? null,
    colliders: [
      { c: [SHUTTER.x, (SHUTTER.z0 + SHUTTER.z1) / 2], h: [0.12, (SHUTTER.z1 - SHUTTER.z0) / 2], a: 0, door: 'shutter_work' },
      { c: [MAST.x, MAST.z], h: [MAST.radius, MAST.radius], a: 0 },
    ],
    interactables: EXTRA_INTERACTABLES,
    doors: ['shutter_work'],
    arrival: { x: -5.9, z: -13.1, yaw: Math.PI }, // at the corridor's end, facing back towards the hatch
  },
  datacenter: {
    id: 'datacenter',
    name: 'Abandoned Data Center',
    baseUrl: './models/datacenter',
    world: (preset, reduced) => new DataCenter(preset, reduced),
    sound: (audio, world, reduced) => new DataCenterSoundscape(audio, { markers: world.markers, interactables: world.meta.interactables, racks: world.meta.racks }, reduced),
    zoneLabels: DC_ZONE_LABELS,
    text: (id) => DC_INTERACTABLES[id] ?? null,
    colliders: [],
    interactables: [],
    doors: [],
    arrival: { x: 0, z: -0.95, yaw: 0 },
    arrivalFrom: { security: { x: 6.7, z: -21.7, yaw: Math.PI / 2 } }, // by the hall's east door, facing the racks
  },
  security: {
    id: 'security',
    name: 'NEXUS Security Facility',
    baseUrl: './models/security',
    world: (preset, reduced) => new SecurityFacility(preset, reduced),
    sound: (audio, world, reduced) => new SecuritySoundscape(audio, { markers: world.markers, interactables: world.meta.interactables }, reduced),
    zoneLabels: SF_ZONE_LABELS,
    text: (id) => SF_INTERACTABLES[id] ?? null,
    colliders: [],
    interactables: [],
    doors: [],
    arrival: { x: 0, z: -0.95, yaw: 0 },
    arrivalFrom: { network: { x: -4.4, z: -15.1, yaw: Math.PI } }, // out of the lift, facing the checkpoint
  },
  network: {
    id: 'network',
    name: 'Network District',
    baseUrl: './models/network',
    world: (preset, reduced) => new NetworkDistrict(preset, reduced),
    sound: (audio, world) => new NetworkSoundscape(audio, { markers: world.markers, interactables: world.meta.interactables, signLevel: (id, t) => (world instanceof NetworkDistrict ? world.signLevel(id, t) : 1) }),
    zoneLabels: ND_ZONE_LABELS,
    text: (id) => ND_INTERACTABLES[id] ?? null,
    colliders: [],
    interactables: [],
    doors: [],
    arrival: { x: 0, z: -0.95, yaw: 0 },
    arrivalFrom: { mainframe: { x: 5.2, z: -32.1, yaw: Math.PI / 2 } }, // at the junction, the shutter behind you
  },
  mainframe: {
    id: 'mainframe',
    name: 'NEXUS Mainframe',
    baseUrl: './models/mainframe',
    world: (preset, reduced) => new Mainframe(preset, reduced),
    sound: (audio, world, reduced) => new MainframeSoundscape(audio, { markers: world.markers, interactables: world.meta.interactables }, reduced),
    zoneLabels: MF_ZONE_LABELS,
    text: (id) => MF_INTERACTABLES[id] ?? null,
    colliders: [],
    interactables: [],
    doors: [],
    arrival: { x: 0, z: -1.05, yaw: 0 },
  },
};

/** World actions that lead to another location (interactable id → where). */
export const PASSAGES: Readonly<Record<string, LocationId>> = { way_out: 'datacenter', dc_exit: 'hideout', dc_security: 'security', sf_exit: 'datacenter', sf_lift: 'network', nd_exit: 'security', nd_barrier: 'mainframe', mf_exit: 'network' };
