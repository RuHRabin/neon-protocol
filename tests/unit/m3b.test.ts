/**
 * M3b: audio decisions (voice limit, mixer levels, music progression), footstep timing,
 * and the Hideout's sound data against the real metadata.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { CHORDS, NEXT, VoiceLimiter, busLevels, midiToHz, nextChord, seeded } from '../../src/engine/audio-logic';
import { CollisionWorld } from '../../src/game/collision';
import { PlayerController, PLAYER } from '../../src/game/player';
import { DEFAULT_SETTINGS, parseSettings } from '../../src/engine/settings';
import { DRIPS, ROOM_TONE, SURFACES, surfaceAt } from '../../src/content/hideout/soundscape';
import { parseHideoutMeta, zoneAt } from '../../src/world/locations/hideout/meta';
import { PRESETS } from '../../src/engine/quality';

describe('VoiceLimiter', () => {
  it('caps simultaneous sounds and frees voices as they end', () => {
    const v = new VoiceLimiter(2);
    expect(v.request(0, 1)).toBe(true);
    expect(v.request(0, 1)).toBe(true);
    expect(v.request(0.5, 1)).toBe(false);
    expect(v.count(0.5)).toBe(2);
    expect(v.request(1.01, 1)).toBe(true); // the first two have ended
  });
  it('a more important sound takes the place of a less important one, never the reverse', () => {
    const v = new VoiceLimiter(1);
    expect(v.request(0, 5, 0.2)).toBe(true); // a drip
    expect(v.request(0, 1, 0.1)).toBe(false); // a quieter bubble: skipped
    expect(v.request(0, 1, 3)).toBe(true); // a door: plays
    expect(v.request(0, 1, 3)).toBe(false); // equal priority does not replace
  });
  it('the preset limits are the plan values (16 / 24 / 32)', () => {
    expect([PRESETS.low.maxVoices, PRESETS.medium.maxVoices, PRESETS.high.maxVoices]).toEqual([16, 24, 32]);
  });
});

describe('mixer levels', () => {
  it('follow the sliders on a perceptual curve; mute silences only the master', () => {
    const l = busLevels({ master: 1, music: 0.5, ambience: 1, sfx: 0 }, false);
    expect(l.master).toBe(1);
    expect(l.music).toBeCloseTo(0.25 * 0.55);
    expect(l.sfx).toBe(0);
    expect(l.ui).toBe(0);
    const m = busLevels({ master: 1, music: 1, ambience: 1, sfx: 1 }, true);
    expect(m.master).toBe(0);
    expect(m.music).toBeGreaterThan(0);
  });
  it('the ambience slider is a saved, clamped setting', () => {
    expect(DEFAULT_SETTINGS.ambience).toBe(0.8);
    expect(parseSettings({ ambience: 3 }).ambience).toBe(1);
    expect(parseSettings({ ambience: 'loud' }).ambience).toBe(0.8);
  });
});

describe('generative music', () => {
  it('every chord can follow, and every chord can find its way home', () => {
    expect(NEXT.length).toBe(CHORDS.length);
    for (const opts of NEXT) {
      for (const o of opts) {
        expect(o).toBeGreaterThanOrEqual(0);
        expect(o).toBeLessThan(CHORDS.length);
      }
    }
    for (let start = 0; start < CHORDS.length; start++) {
      const seen = new Set([start]);
      const q = [start];
      while (q.length) {
        for (const n of NEXT[q.shift()!]!) {
          if (!seen.has(n)) {
            seen.add(n);
            q.push(n);
          }
        }
      }
      expect(seen.has(0)).toBe(true);
    }
  });
  it('the walk is deterministic for a seed and uses most of the chords', () => {
    const walk = (seed: number) => {
      const r = seeded(seed);
      const out = [0];
      for (let i = 0; i < 40; i++) out.push(nextChord(out.at(-1)!, r));
      return out;
    };
    expect(walk(2089)).toEqual(walk(2089));
    expect(new Set(walk(2089)).size).toBeGreaterThanOrEqual(5);
  });
  it('tuning', () => {
    expect(midiToHz(69)).toBe(440);
    expect(midiToHz(57)).toBeCloseTo(220);
  });
});

describe('footsteps', () => {
  const open = new CollisionWorld([]);
  const run = (input: { forward: number; right: number; sprint: boolean; crouch: boolean }, seconds: number) => {
    const p = new PlayerController({ sensitivity: 1, invertY: false, headBob: true });
    for (let t = 0; t < seconds; t += 1 / 60) p.step(1 / 60, input, open);
    return p;
  };
  const still = { forward: 0, right: 0, sprint: false, crouch: false };
  it('walking is about 1.7 steps a second, sprinting faster, crouching slower, standing silent', () => {
    const walk = run({ ...still, forward: 1 }, 10).steps;
    const sprint = run({ ...still, forward: 1, sprint: true }, 10).steps;
    const crouch = run({ ...still, forward: 1, crouch: true }, 10).steps;
    expect(walk).toBeGreaterThanOrEqual(15);
    expect(walk).toBeLessThanOrEqual(19);
    expect(sprint).toBeGreaterThan(walk);
    expect(crouch).toBeLessThan(walk);
    expect(run(still, 10).steps).toBe(0);
  });
  it('each step lands at the bottom of the head-bob', () => {
    const p = new PlayerController({ sensitivity: 1, invertY: false, headBob: true });
    const fwd = { ...still, forward: 1 };
    for (let t = 0; t < 2; t += 1 / 120) p.step(1 / 120, fwd, open); // reach full bob
    const atSteps: number[] = [];
    const ys: number[] = [];
    let last = p.steps;
    for (let t = 0; t < 4; t += 1 / 240) {
      p.step(1 / 240, fwd, open);
      ys.push(p.eye()[1]);
      if (p.steps !== last) {
        last = p.steps;
        atSteps.push(p.eye()[1]);
      }
    }
    const low = Math.min(...ys);
    expect(atSteps.length).toBeGreaterThan(4);
    for (const y of atSteps) expect(y - low).toBeLessThan(PLAYER.bobAmplitude * 0.1);
  });
});

describe('Hideout sound data (real metadata)', () => {
  const meta = parseHideoutMeta(JSON.parse(readFileSync('public/models/hideout/hideout-meta.json', 'utf8')));
  it('every zone has a room tone', () => {
    for (const z of meta.zones) expect(ROOM_TONE[z.id], z.id).toBeTruthy();
    expect(ROOM_TONE.gen!.hum).toBe(0); // the power is out
  });
  it('surfaces and drips sit in the right rooms', () => {
    for (const s of SURFACES) {
      const cx = (s.min[0] + s.max[0]) / 2;
      const cz = (s.min[1] + s.max[1]) / 2;
      expect(zoneAt(meta.zones, cx, cz)?.id).toBe(s.surface === 'water' ? 'stair' : 'bunk');
    }
    for (const d of DRIPS) expect(surfaceAt(d[0], d[2])).toBe('water');
    expect(surfaceAt(0, 0)).toBe('concrete');
    expect(surfaceAt(meta.spawn.pos[0], meta.spawn.pos[2])).toBe('water'); // you arrive with wet feet
  });
});
