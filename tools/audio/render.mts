/**
 * Sound review tool: renders the game's own synthesized sounds offline to WAV files and
 * measures them, so they can be judged without speakers.
 *
 *   npx tsx tools/audio/render.mts [outDir] [soundName]
 *   (tools/audio/render-all.sh renders every sound, one process each: the offline audio
 *   library can crash when one process renders many contexts)
 *
 * For each sound: peak and RMS level (dBFS), the loudest 10 ms (a click shows up as a sharp
 * peak with no energy around it), the energy above 6 kHz (harshness), and whether it starts or
 * ends with a jump (an audible click). Uses the same code as the game (engine/audio.ts,
 * engine/ui-sound.ts, the Hideout soundscape) on an OfflineAudioContext.
 * Development tool only; not part of the game.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OfflineAudioContext } from 'node-web-audio-api';
import { AudioEngine } from '../../src/engine/audio.ts';
import type { RackMeta } from '../../src/world/locations/meta.ts';
import { UiSound } from '../../src/engine/ui-sound.ts';
import { HideoutSoundscape } from '../../src/world/locations/hideout/soundscape.ts';
import { DataCenterSoundscape } from '../../src/world/locations/datacenter/soundscape.ts';
import { SecuritySoundscape } from '../../src/world/locations/security/soundscape.ts';
import { NetworkSoundscape } from '../../src/world/locations/network/soundscape.ts';
import { MainframeSoundscape } from '../../src/world/locations/mainframe/soundscape.ts';
import { MORNING_EVENTS } from '../../src/world/locations/mainframe/reactions.ts';
import { LAMP_EVENTS as ND_LAMP_EVENTS } from '../../src/world/locations/network/reactions.ts';
import { FAULTY, neonLevel } from '../../src/world/locations/network/lights.ts';
import { RING_EVENTS as SF_RING_EVENTS } from '../../src/world/locations/security/reactions.ts';
import { RELAY_EVENTS } from '../../src/world/locations/datacenter/reactions.ts';
import type { LocationSoundscape } from '../../src/world/kit/soundscape-base.ts';

const OUT = process.argv[2] ?? 'tests/audio-output';
const ONLY = process.argv[3];
mkdirSync(OUT, { recursive: true });
const RATE = 44100;

type Scene = (ui: UiSound, sc: HideoutSoundscape, at: (t: number, f: () => void) => void, engine: AudioEngine) => void;

async function render(name: string, seconds: number, scene: Scene): Promise<void> {
  if (ONLY === 'list') {
    console.log(name);
    return;
  }
  if (ONLY && ONLY !== name) return;
  const ctx = new OfflineAudioContext({ numberOfChannels: 2, length: Math.ceil(seconds * RATE), sampleRate: RATE });
  const engine = new AudioEngine(32);
  engine.attach(ctx as unknown as AudioContext);
  engine.setVolumes({ master: 0.8, music: 0.6, ambience: 0.8, sfx: 0.8 });
  // Place the listener at the origin facing −z; positional sounds are put 1.5 m in front.
  engine.setListener({ x: 0, y: 1.6, z: 0 }, { x: 0, y: 0, z: -1 });
  const ui = new UiSound(engine);
  const sc = new HideoutSoundscape(engine, { markers: new Map(), lights: [], interactables: [] }, false);
  // Schedule actions at given times by suspending the offline render there.
  const used = new Set<number>();
  const at = (t: number, f: () => void) => {
    // Offline suspends must fall on 128-frame render blocks, one per block.
    let block = Math.round((t * RATE) / 128);
    while (used.has(block)) block++;
    used.add(block);
    void ctx.suspend((block * 128) / RATE).then(() => {
      f();
      void ctx.resume();
    });
  };
  scene(ui, sc, at, engine);
  const buf = await ctx.startRendering();
  const l = buf.getChannelData(0);
  const r = buf.getChannelData(1);
  const mono = new Float32Array(l.length);
  for (let i = 0; i < l.length; i++) mono[i] = (l[i]! + r[i]!) / 2;
  writeWav(join(OUT, `${name}.wav`), l, r);
  report(name, mono);
}

function db(v: number): string {
  return v > 0 ? `${(20 * Math.log10(v)).toFixed(1)}` : '-inf';
}

function report(name: string, x: Float32Array): void {
  let peak = 0;
  let sum = 0;
  let maxJump = 0;
  for (let i = 0; i < x.length; i++) {
    const a = Math.abs(x[i]!);
    peak = Math.max(peak, a);
    sum += x[i]! * x[i]!;
    if (i) maxJump = Math.max(maxJump, Math.abs(x[i]! - x[i - 1]!));
  }
  const rms = Math.sqrt(sum / x.length);
  // high-frequency share: energy of the first difference vs total (a cheap high-pass, ~>6 kHz dominant)
  let hf = 0;
  for (let i = 1; i < x.length; i++) hf += (x[i]! - x[i - 1]!) ** 2;
  const hfShare = sum > 0 ? hf / (4 * sum) : 0;
  // crest of the loudest 10 ms window vs its neighbours: a lone spike = a click
  const win = Math.floor(RATE * 0.01);
  let best = 0;
  for (let i = 0; i + win < x.length; i += win) {
    let e = 0;
    for (let k = i; k < i + win; k++) e += x[k]! * x[k]!;
    best = Math.max(best, Math.sqrt(e / win));
  }
  console.log(
    `${name.padEnd(22)} peak ${db(peak).padStart(6)} dBFS  rms ${db(rms).padStart(6)}  loudest10ms ${db(best).padStart(6)}  ` +
      `crest ${(peak / Math.max(1e-9, best)).toFixed(1).padStart(5)}  maxStep ${maxJump.toFixed(3)}  hf ${(hfShare * 100).toFixed(1)}%`,
  );
}

function writeWav(path: string, l: Float32Array, r: Float32Array): void {
  const n = l.length;
  const b = Buffer.alloc(44 + n * 4);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + n * 4, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(2, 22);
  b.writeUInt32LE(RATE, 24);
  b.writeUInt32LE(RATE * 4, 28);
  b.writeUInt16LE(4, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, l[i]!)) * 32767), 44 + i * 4);
    b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, r[i]!)) * 32767), 46 + i * 4);
  }
  writeFileSync(path, b);
}

const front = { x: 0, y: 1.6, z: -1.5 };

await render('ui-boot-ticks', 2, (ui, _s, at) => {
  for (let i = 0; i < 14; i++) at(0.1 + i * 0.11 + (i % 3) * 0.013, () => ui.tick());
});
await render('ui-connect', 2.2, (ui, _s, at) => at(0.1, () => ui.connect()));
await render('ui-confirm', 0.8, (ui, _s, at) => at(0.1, () => ui.confirm()));
await render('ui-achievement', 1.6, (ui, _s, at) => at(0.1, () => ui.achievement()));
await render('ui-error', 0.6, (ui, _s, at) => at(0.1, () => ui.error()));
await render('ui-terminal-keys', 1.6, (ui, _s, at) => {
  for (let i = 0; i < 12; i++) at(0.1 + i * 0.09, () => ui.key());
  at(1.3, () => ui.enter());
});
await render('door-press-open', 1.6, (_u, sc, at) => at(0.1, () => sc.doorSlide(front, true)));
await render('door-press-close', 1.6, (_u, sc, at) => at(0.1, () => sc.doorSlide(front, false)));
await render('door-heavy', 4.5, (_u, sc, at) => {
  for (let i = 0; i <= 24; i++) at(0.1 + i * 0.05, () => sc.doorStrain(front, i / 24));
  at(1.4, () => sc.doorGiveWay(front));
});
await render('beacon-click', 1.2, (_u, sc, at) => at(0.1, () => sc.beaconClick(front)));
await render('steps-concrete', 2, (_u, sc, at) => {
  for (let i = 0; i < 3; i++) at(0.1 + i * 0.58, () => sc.footstep(0, 0, 'walk', false));
});
await render('item-read', 0.8, (_u, sc, at) => at(0.1, () => sc.item('read', front)));
await render('item-locked', 1.0, (_u, sc, at) => at(0.1, () => sc.item('locked', front)));
// ---- world reactions (one-shots; the generator's running drone needs the full soundscape and is not rendered here)
await render('breaker-throw', 1.0, (_u, sc, at) => at(0.1, () => sc.breaker(front)));
await render('breaker-stuck', 0.6, (_u, sc, at) => at(0.1, () => sc.breakerStuck(front)));
await render('power-sequence', 7, (_u, sc, at) => {
  at(0.1, () => sc.breaker(front));
  for (const [name, t] of [['gen-spin', 0.3], ['gen-lit', 0.6], ['zone:stair', 2.4], ['zone:hatch', 3.0], ['zone:bunk', 3.6], ['zone:work', 4.2]] as const) at(0.1 + t, () => sc.powerEvent(name, front));
  at(4.5, () => sc.shutterRoll(front));
});
await render('shutter-roll', 2.4, (_u, sc, at) => at(0.1, () => sc.shutterRoll(front)));
await render('crew-ping', 1.2, (_u, sc, at) => at(0.1, () => sc.crewPing(front)));
await render('mast-rise', 4.2, (_u, sc, at) => at(0.1, () => sc.mastRise(front, front)));
await render('hatch-sequence', 4.5, (_u, sc, at) => {
  at(1.0, () => sc.hatchEvent('seal-break', front));
  at(1.2, () => sc.hatchEvent('door', front));
});
// ---- menus, the intro, the flashlight, the street above
await render('ui-menu-move', 0.6, (ui, _s, at) => {
  for (let i = 0; i < 4; i++) at(0.05 + i * 0.12, () => ui.move());
});
await render('ui-menu-back', 0.6, (ui, _s, at) => at(0.05, () => ui.back()));
await render('intro-broadcast', 2.2, (ui, _s, at) => at(0.1, () => ui.broadcast()));
await render('intro-static', 3.0, (ui, _s, at) => {
  at(0.1, () => ui.static(1));
  at(1.3, () => ui.static(0.25));
  at(2.3, () => ui.static(0));
});
await render('intro-wake', 2.2, (ui, _s, at) => at(0.1, () => ui.wake()));
await render('flashlight', 1.0, (_u, sc, at) => {
  at(0.1, () => sc.flashlight(true));
  at(0.6, () => sc.flashlight(false));
});
await render('train-pass', 9, (_u, sc, at) => at(0.2, () => sc.train()));

// ---- whole rooms, 20 s each, with music (the mix as the player hears it)
type V = { x: number; y: number; z: number };
type RoomSources = { markers?: Record<string, V>; interactables?: Record<string, [number, number, number]>; flicker?: boolean; powered?: boolean; ears?: V; build?: (e: AudioEngine) => LocationSoundscape };
async function renderRoom(name: string, zone: string, sources: RoomSources): Promise<void> {
  if (ONLY === 'list') {
    console.log(name);
    return;
  }
  if (ONLY && ONLY !== name) return;
  const seconds = 20;
  const ctx = new OfflineAudioContext({ numberOfChannels: 2, length: Math.ceil(seconds * RATE), sampleRate: RATE });
  const engine = new AudioEngine(16); // the Low preset's voice limit
  engine.attach(ctx as unknown as AudioContext);
  engine.setVolumes({ master: 0.8, music: 0.6, ambience: 0.8, sfx: 0.8 });
  engine.setListener(sources.ears ?? { x: 0, y: 1.6, z: 0 }, { x: 0, y: 0, z: -1 });
  const markers = new Map(Object.entries(sources.markers ?? {}));
  const interactables = Object.entries(sources.interactables ?? {}).map(([id, pos]) => ({ id, pos }));
  const lights = sources.flicker ? [{ name: 'emit_bulb_stair', kind: 'flicker' as const, phase: 0 }] : [];
  const sc = sources.build?.(engine) ?? new HideoutSoundscape(engine, { markers, lights, interactables }, false);
  sc.start();
  sc.setZone(zone, true);
  if (sources.powered && sc instanceof HideoutSoundscape) sc.restore({ powered: true });
  const used = new Set<number>();
  for (let t = 0.05; t < seconds; t += 0.05) {
    let block = Math.round((t * RATE) / 128);
    while (used.has(block)) block++;
    used.add(block);
    const when = t;
    void ctx.suspend((block * 128) / RATE).then(() => {
      sc.update(when);
      void ctx.resume();
    });
  }
  const buf = await ctx.startRendering();
  const l = buf.getChannelData(0);
  const r = buf.getChannelData(1);
  const mono = new Float32Array(l.length);
  for (let i = 0; i < l.length; i++) mono[i] = (l[i]! + r[i]!) / 2;
  writeWav(join(OUT, `${name}.wav`), l, r);
  report(name, mono);
}
await renderRoom('room-stairwell-rain', 'stair', { markers: { fx_flicker_stair: { x: 0.5, y: 3.8, z: -1 } }, interactables: { street_rubble: [0, 2.6, -3.5] }, flicker: true });
await renderRoom('room-ops-floor', 'ops', { markers: { fx_echo_core: { x: 2.5, y: 1.3, z: -2 }, fx_nexus_glow: { x: -1, y: 2.7, z: -4 }, fx_holo_table: { x: 0, y: 1.0, z: -1.5 } } });
await renderRoom('room-generator-powered', 'gen', { interactables: { transformer: [1.5, 1.2, -2] }, powered: true });
await renderRoom('room-bunks', 'bunk', { interactables: { noodles: [1.2, 1.2, -1] } });

// ---- the Data Center, with the real scene's positions, heard from five places
const dcMeta = JSON.parse(readFileSync('public/models/datacenter/datacenter-meta.json', 'utf8')) as { racks: RackMeta[]; interactables: { id: string; pos: [number, number, number] }[] };
const dcMarkers = new Map<string, V>([['fx_strip_flick', { x: 0, y: 3.55, z: -15.7 }], ['fx_core', { x: 0, y: 2.45, z: -29.8 }], ['fx_fan', { x: -13.385, y: 1.5, z: -14.6 }]]);
const dcSound = (e: AudioEngine) => new DataCenterSoundscape(e, { markers: dcMarkers, interactables: dcMeta.interactables, racks: dcMeta.racks }, false);
for (const [name, zone, x, z] of [['dc-room-entrance', 'dc_entry', 0, -2], ['dc-room-hall', 'dc_hall', 0, -14], ['dc-room-vault-glass', 'dc_hall', 0, -25], ['dc-room-operations', 'dc_noc', 11, -12.6], ['dc-room-cooling', 'dc_cool', -11.5, -13], ['dc-room-tapes', 'dc_tape', -10, -20]] as const) {
  await renderRoom(name, zone, { ears: { x, y: 1.6, z }, build: dcSound });
}
const dcShot = (name: string, seconds: number, f: (sc: DataCenterSoundscape) => void) =>
  render(name, seconds, (_u, _s, at, engine) => {
    const sc = dcSound(engine);
    at(0.1, () => f(sc));
  });
await dcShot('dc-steps-tile', 0.8, (sc) => sc.footstep(0, -14, 'walk', false));
await dcShot('dc-battery-alarm', 1.4, (sc) => sc.batteryAlarm(front));
await dcShot('dc-disk-seek', 1.0, (sc) => sc.diskSeek(front));
await dcShot('dc-pipe-knock', 2.4, (sc) => sc.pipeKnock(front));
await dcShot('dc-tape-drive', 1.4, (sc) => sc.tapeDrive(front));
await dcShot('dc-passage', 2.2, (sc) => sc.passage());
// ---- world reactions
await render('dc-racks-waking', 5, (_u, _s, at, engine) => {
  const sc = dcSound(engine);
  for (let i = 0; i < 26; i++) at(0.1 + i * 0.12, () => sc.rackWakes({ x: -4 + (i % 4) * 2.6, y: 1.2, z: -2 - Math.floor(i / 4) }));
});
await dcShot('dc-tape-out', 1.4, (sc) => sc.tapeOut(front));
await dcShot('dc-tape-taken', 1.8, (sc) => sc.tapeTaken(front));
await dcShot('dc-wall-on', 1.8, (sc) => sc.wallOn(front));
await dcShot('dc-valve', 3.6, (sc) => sc.valveTurns(front));
await render('dc-relay-sequence', 8, (_u, _s, at, engine) => {
  const sc = dcSound(engine);
  for (const [name, t] of [['taken', 0], ...RELAY_EVENTS] as const) at(0.1 + t, () => sc.relayEvent(name, front));
});
await renderRoom('dc-room-vault-ours', 'dc_hall', { ears: { x: 0, y: 1.6, z: -25 }, build: (e) => { const sc = dcSound(e); sc.restore('relay-ours'); return sc; } });
await renderRoom('dc-room-vault-failing', 'dc_hall', { ears: { x: 0, y: 1.6, z: -25 }, build: (e) => { const sc = dcSound(e); sc.restore('valve-closed'); return sc; } });

// ---- the Security Facility, with the real scene's positions
const sfMeta = JSON.parse(readFileSync('public/models/security/security-meta.json', 'utf8')) as { interactables: { id: string; pos: [number, number, number] }[] };
const glb = readFileSync('public/models/security/security.glb');
const sfNodes = (JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8')) as { nodes: { name: string; translation?: [number, number, number] }[] }).nodes;
const sfMarkers = new Map<string, V>(sfNodes.filter((n) => n.name.startsWith('fx_') && n.translation).map((n) => [n.name, { x: n.translation![0], y: n.translation![1], z: n.translation![2] }]));
const sfSound = (e: AudioEngine) => new SecuritySoundscape(e, { markers: sfMarkers, interactables: sfMeta.interactables }, false);
for (const [name, zone, x, z] of [['sf-room-gate', 'sf_gate', 0, -2], ['sf-room-checkpoint', 'sf_check', 0, -10], ['sf-room-cell-door', 'sf_check', 0, -15], ['sf-room-watch', 'sf_watch', 10, -10.5], ['sf-room-records', 'sf_records', -10, -11], ['sf-room-cells', 'sf_cells', 0, -20], ['sf-room-key-door', 'sf_cells', 0, -25]] as const) {
  await renderRoom(name, zone, { ears: { x, y: 1.6, z }, build: sfSound });
}
// after the act: no alarm, the chord resolved
await renderRoom('sf-room-checkpoint-after', 'sf_check', { ears: { x: 0, y: 1.6, z: -10 }, build: (e) => { const s = sfSound(e); s.restore('ring-ours'); s.restore('cameras-down'); return s; } });
await renderRoom('sf-room-key-after', 'sf_auth', { ears: { x: 0, y: 1.6, z: -28 }, build: (e) => { const s = sfSound(e); s.restore('ring-ours'); return s; } });
await renderRoom('sf-room-key', 'sf_auth', { ears: { x: 0, y: 1.6, z: -28 }, build: sfSound });
const sfShot = (name: string, seconds: number, f: (sc: SecuritySoundscape) => void) =>
  render(name, seconds, (_u, _s, at, engine) => {
    const sc = sfSound(engine);
    at(0.1, () => f(sc));
  });
await sfShot('sf-steps-polished', 0.8, (sc) => sc.footstep(0, -10, 'walk', false));
await sfShot('sf-camera-servo', 1.4, (sc) => sc.cameraServo(front));
await sfShot('sf-relay-tick', 0.8, (sc) => sc.relayTick(front));
await sfShot('sf-lift-knock', 2.4, (sc) => sc.liftKnock(front));
// the reactions
await sfShot('sf-badge-accepted', 1.6, (sc) => sc.badgeAccepted(front));
await sfShot('sf-cameras-tip', 2.4, (sc) => sc.camerasTip([front, front, front]));
await sfShot('sf-wall-plays', 2.4, (sc) => sc.wallPlays(front));
await render('sf-cells-release', 2.6, (_u, _s, at, engine) => {
  const sc = sfSound(engine);
  engine.setListener({ x: 0, y: 1.6, z: -20 }, { x: 0, y: 0, z: -1 });
  at(0.1, () => sc.cellsRelease());
});
await sfShot('sf-key-door', 2.8, (sc) => sc.keyDoor(front));
await render('sf-ring-taken', 9, (_u, _s, at, engine) => {
  const sc = sfSound(engine);
  at(0.1, () => sc.ringEvent('taken', front));
  for (const [name, t] of SF_RING_EVENTS) at(0.1 + t, () => sc.ringEvent(name, front));
});

// ---- the Network District: rain, neon, and the junction
const ndMeta = JSON.parse(readFileSync('public/models/network/network-meta.json', 'utf8')) as { interactables: { id: string; pos: [number, number, number] }[] };
const ndSound = (e: AudioEngine, ears = { x: 0, z: -12 }) => {
  const sc = new NetworkSoundscape(e, { markers: new Map(), interactables: ndMeta.interactables, signLevel: (id, t) => neonLevel(t, 1, FAULTY[id] ?? 0) });
  sc.ears = ears;
  return sc;
};
for (const [name, zone, x, z] of [['nd-room-lift', 'nd_lift', 0, -1.2], ['nd-room-street', 'nd_street', 0, -12], ['nd-room-stall', 'nd_street', -2.6, -7.7], ['nd-room-hotel-sign', 'nd_street', -2.8, -20.5], ['nd-room-exchange', 'nd_exchange', 7.5, -10], ['nd-room-shop', 'nd_shop', -8, -16], ['nd-room-junction', 'nd_junction', 0, -26.5]] as const) {
  await renderRoom(name, zone, { ears: { x, y: 1.6, z }, build: (e) => ndSound(e, { x, z }) });
}
const ndShot = (name: string, seconds: number, f: (sc: NetworkSoundscape) => void) =>
  render(name, seconds, (_u, _s, at, engine) => {
    const sc = ndSound(engine);
    at(0.1, () => f(sc));
  });
await ndShot('nd-steps-wet', 0.8, (sc) => sc.footstep(0, -12, 'walk', false));
await ndShot('nd-relays', 1.4, (sc) => sc.relays(front));
await ndShot('nd-far-voice', 5, (sc) => sc.farVoice(front));
await ndShot('nd-drip', 0.8, (sc) => sc.drip(front));
await ndShot('nd-far-train', 6.5, (sc) => sc.farTrain(front));
// ---- the act's reactions (M8c)
await ndShot('nd-sign-mends', 2.6, (sc) => sc.signMends(front));
await ndShot('nd-phone-rings', 6.5, (sc) => sc.phoneRings(front));
await ndShot('nd-radios-wake', 6, (sc) => sc.radiosWake(front));
await ndShot('nd-junction-opens', 4, (sc) => sc.junctionOpens(front));
await render('nd-lamps', 6.5, (_u, _s, at, engine) => {
  const sc = ndSound(engine);
  for (const [name, t] of ND_LAMP_EVENTS) at(0.1 + t, () => sc.lampEvent(name, front));
  at(3.4, () => sc.doorEight(front));
});
await ndShot('nd-good-morning', 8, (sc) => sc.goodMorning(front));

if (!ONLY) console.log(`wav files in ${OUT}`);

// ---- the Mainframe: the building's own note, and what was left running
const mfMeta = JSON.parse(readFileSync('public/models/mainframe/mainframe-meta.json', 'utf8')) as { interactables: { id: string; pos: [number, number, number] }[] };
const mfSound = (e: AudioEngine) => new MainframeSoundscape(e, { markers: new Map([['fx_core', { x: 0, y: 3.3, z: -43.2 }]]), interactables: mfMeta.interactables }, false);
for (const [name, zone, x, z] of [['mf-room-gate', 'mf_gate', 0, -1.2], ['mf-room-lobby', 'mf_lobby', 0, -9], ['mf-room-operations', 'mf_ops', -15, -12], ['mf-room-kitchen', 'mf_kitchen', 12, -8.4], ['mf-room-07', 'mf_room07', 11, -16.5], ['mf-room-hall', 'mf_hall', 0, -25], ['mf-room-glass', 'mf_hall', 0, -36.6], ['mf-room-core', 'mf_core', 0, -40]] as const) {
  await renderRoom(name, zone, { ears: { x, y: 1.6, z }, build: mfSound });
}
const mfShot = (name: string, seconds: number, f: (sc: MainframeSoundscape) => void) =>
  render(name, seconds, (_u, _s, at, engine) => {
    const sc = mfSound(engine);
    at(0.1, () => f(sc));
  });
await mfShot('mf-cup', 7, (sc) => sc.cup(front));
await mfShot('mf-chime', 4.5, (sc) => sc.chime(front));
await mfShot('mf-disk', 1.4, (sc) => sc.disk(front));
await mfShot('mf-cabinet', 0.6, (sc) => sc.cabinet(front));
await mfShot('mf-bell', 3.4, (sc) => sc.bell(front));
// ---- its five operations and the ending: as far away as the player usually stands
const off = (x: number, y: number, z: number) => ({ x, y, z });
await mfShot('mf-eye-shuts', 2.4, (sc) => sc.eyeShuts(off(0, 4.7, -6)));
await mfShot('mf-water-runs', 7, (sc) => sc.waterRuns(off(-4, 1.2, -6), off(4, 0.4, -5)));
await mfShot('mf-drip', 0.5, (sc) => sc.drip(off(0.5, 0.3, -2)));
await mfShot('mf-row-wakes', 6.5, (sc) => sc.rowWakes(off(0, 1.4, -6)));
await mfShot('mf-first-wakes', 4.6, (sc) => sc.firstWakes(off(0, 1.2, -5)));
await mfShot('mf-plug-in', 2, (sc) => sc.plugIn(off(0, 1, -1.2)));
await mfShot('mf-hush', 4, (sc) => sc.hush());
await mfShot('mf-core-door', 3, (sc) => sc.coreDoor(off(0, 1.2, -5)));
await mfShot('mf-wren', 1.8, (sc) => sc.wren(off(1, 2.6, -2)));
await render('mf-morning', 14, (_ui, _sc, at, engine) => {
  const sc = mfSound(engine);
  for (const [name, t] of MORNING_EVENTS) at(0.1 + t, () => sc.morningEvent(name, off(0, 3.3, -3)));
});
for (const [name, zone, x, z, flags] of [['mf-room-hush', 'mf_lobby', 0, -9, ['tree-watered', 'row-seven', 'warden-quiet']], ['mf-room-morning', 'mf_lobby', 0, -9, ['tree-watered', 'row-seven', 'warden-quiet', 'tower-morning']], ['mf-room-gate-morning', 'mf_gate', 0, -1.2, ['warden-quiet', 'tower-morning']], ['mf-room-core-morning', 'mf_core', 0, -40, ['warden-quiet', 'tower-morning']]] as const) {
  await renderRoom(name, zone, { ears: { x, y: 1.6, z }, build: (e: AudioEngine) => {
    const sc = mfSound(e);
    for (const f of flags) sc.restore(f);
    return sc;
  } });
}
