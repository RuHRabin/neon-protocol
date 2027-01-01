/**
 * How the Mainframe answers the act, as pure functions of time. The picture (mainframe.ts) and the sound
 * (soundscape.ts) read the same ones. `Infinity` is the finished state, used when a save loads.
 */
import { EIGHT_NOTES } from '../../../content/network/song';

/** WARDEN has stopped: the building holds its breath. Seconds until it is as dark as it gets. */
export const HUSH_SECONDS = 2.6;
/** What is left of the light then. */
export const REST = 0.2;
/** The lowest it gets, just before the morning. */
const LOWEST = 0.12;
/** Rooms whose first bake is full of WARDEN's own light. They get their second one as soon as that is out. */
const ITS_OWN: readonly string[] = ['mf_core', 'mf_hall'];

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (x: number) => x * x * (3 - 2 * x);

/** One room's light: how much of it, which of its two bakes, and how cold it looks (0..1). */
export interface RoomLight {
  level: number;
  morning: boolean;
  cold: number;
}

/** How far the hush has come, 0..1. */
export const hush = (e: number): number => (e < 0 ? 0 : smooth(clamp01(e / HUSH_SECONDS)));

/** A room while the building goes quiet. Its own two go out altogether for a moment, and that is when their bake changes. */
export function quietRoom(zone: string, q: number): RoomLight {
  if (!ITS_OWN.includes(zone)) return { level: 1 + (REST - 1) * q, morning: false, cold: 0.5 * q };
  if (q < 0.7) return { level: 1 - 0.96 * smooth(q / 0.7), morning: false, cold: 0 };
  return { level: 0.04 + (REST - 0.04) * smooth((q - 0.7) / 0.3), morning: true, cold: 1 };
}

/** The notes it sings when it wakes, this time as fast as on the radio. */
export const SONG_AT = 1.6;
export const NOTE_SECONDS = 0.42;

/** When each room's light comes back, in its second bake: from the core to the door. */
export const ROOMS: readonly (readonly [zone: string, at: number])[] = [['mf_core', 5.2], ['mf_hall', 6.2], ['mf_ops', 7.2], ['mf_lobby', 7.2], ['mf_kitchen', 7.6]];
const RISE = 2.4;

/** Steps of the finale with a sound or a note: seconds after the player walks up to the core. */
export const MORNING_EVENTS: readonly (readonly [name: string, at: number])[] = [
  ['eye', 0.01],
  ['song', SONG_AT],
  ['light:mf_core', 5.2],
  ['light:mf_hall', 6.2],
  ['light:mf_lobby', 7.2],
  ['done', 10.2],
];

/**
 * The finale: one fall and one rise for every room. The last of the light sinks while the eye opens, and comes back as
 * morning, room by room. `eye`, 0..1, follows the eight notes softly. Nothing flickers, so reduced motion needs no other version.
 */
export function morningState(e: number): { eye: number; rooms: Readonly<Record<string, RoomLight>> } {
  const low = REST + (LOWEST - REST) * smooth(clamp01(e / SONG_AT));
  const note = Math.floor((e - SONG_AT) / NOTE_SECONDS);
  const into = clamp01((e - SONG_AT - note * NOTE_SECONDS) / (NOTE_SECONDS * 0.6));
  const at = (i: number) => (i < 0 ? 0.55 : i >= EIGHT_NOTES.length ? 1 : EIGHT_NOTES[i]! ? 0.95 : 0.6);
  const sung = e < SONG_AT ? 0.55 * smooth(clamp01(e / SONG_AT)) : at(note - 1) + (at(note) - at(note - 1)) * smooth(into);
  const room = ([zone, t]: readonly [string, number]): [string, RoomLight] => {
    const up = e < t ? 0 : smooth(clamp01((e - t) / RISE));
    const its = ITS_OWN.includes(zone);
    return [zone, { level: low + (1 - low) * up, morning: its || e >= t, cold: (its ? 1 : 0.5) * (1 - up) }];
  };
  return { eye: e === Infinity ? 1 : sung, rooms: Object.fromEntries(ROOMS.map(room)) };
}
