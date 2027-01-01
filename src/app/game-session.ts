/**
 * One playthrough: which location the player is in, the ops terminal's machine, the operator's session on it, mission progress,
 * XP, commands learned and world flags. Built fresh or from a save; turns itself back into one.
 * No DOM and no three.js, so it is unit-tested directly.
 */
import { Session, Shell, runningClock, type Machine, type Move, type RunResult } from '../sim/index';
import { fixedClock, type Clock } from '../sim/machine';
import { buildMachine } from '../sim/image';
import { HIDEOUT_START, NULL_OPS } from '../content/hideout/null-ops';
import { ACTS, ALL_MISSIONS } from '../content/acts';
import { ensureFiles } from '../game/missions/files';
import { evaluate, newProgress, nextHint, parseProgress, repairMission, startMission } from '../game/missions/engine';
import type { MissionDef, MissionEvent, MissionProgress } from '../game/missions/types';
import { SAVE_VERSION, SaveError, type SaveData } from '../game/save';
import { commandsIn } from '../game/codex';
import { featsIn } from '../game/feats';
import { REGISTRY } from '../sim/index';

import { LATENCY, STATIONS } from '../content/stations';
import { Network } from '../sim/network/network';
import type { LocationId } from '../world/locations/location';
import { BUILD_LABEL } from './version';

const KNOWN_COMMANDS: ReadonlySet<string> = new Set(REGISTRY.keys());

/** A machine outside the Hideout, with the operator's login on it. */
export interface Station {
  machine: Machine;
  session: Session;
  shell: Shell;
}

/** What a step of a terminal did: the shell's result, progress in the mission, and what ECHO put back. */
export interface Moved {
  result: RunResult;
  events: MissionEvent[];
  echo: string | null;
}

export interface PlayerPlace {
  x: number;
  z: number;
  yaw: number;
}

export class GameSession {
  readonly missions = new Map<string, MissionProgress>();
  xp = 0;
  readonly learned = new Set<string>();
  readonly world = new Set<string>();
  playMs = 0;
  private sinceTick = 0;
  location: LocationId = 'hideout';
  /** Machines outside the Hideout used so far, by host name. Built on first use; saved from then on. */
  readonly stations = new Map<string, Station>();
  /** Where the player stood when this session was loaded (null for a new game). */
  place: PlayerPlace | null = null;
  doors: string[] = [];
  shell: Shell;
  /** Codex: successful uses per command, and the things read in the world. */
  readonly uses = new Map<string, number>();
  readonly read = new Set<string>();
  /** Achievements earned (app/achievements.ts), and the noticed things that earn one. */
  readonly earned = new Set<string>();
  readonly feats = new Set<string>();
  /** Rooms the player has been in (the map shows them). */
  readonly rooms = new Set<string>();

  /** The command that is being typed or running, by machine. */
  private readonly typed = new Map<string, string>();

  private constructor(
    readonly machine: Machine,
    readonly session: Session,
    readonly defs: readonly MissionDef[] = ALL_MISSIONS,
  ) {
    this.shell = new Shell(session);
    for (const d of defs) this.missions.set(d.id, newProgress(d));
  }

  static fresh(now: () => number = Date.now): GameSession {
    const machine = buildMachine(NULL_OPS, runningClock(HIDEOUT_START, now));
    return new GameSession(machine, new Session(machine, 1000));
  }

  /** Throws SaveError if any part is damaged; nothing half-loads. */
  static fromSave(s: SaveData, now: () => number = Date.now): GameSession {
    const ms = s.machines['null-ops'];
    if (!ms) throw new SaveError('The save has no ops-terminal machine.');
    // one clock for every machine: missions compare times across machines
    const machine = buildMachine(NULL_OPS, runningClock(Math.max(...Object.values(s.machines).map((m) => m.simNow)), now));
    try {
      machine.vfs.restore(ms.vfs);
    } catch {
      throw new SaveError('The save is damaged (the terminal’s filesystem).');
    }
    const session = new Session(machine, 1000);
    session.restore(ms.session);
    const g = new GameSession(machine, session);
    for (const d of g.defs) if (s.missions[d.id]) g.missions.set(d.id, parseProgress(d, s.missions[d.id]));
    g.xp = s.xp;
    g.location = s.location ?? 'hideout';
    for (const [host, m] of Object.entries(s.machines)) {
      if (host === 'null-ops' || !STATIONS[host]) continue;
      const st = g.buildStation(host, machine.clock);
      try {
        st.machine.vfs.restore(m.vfs);
      } catch {
        throw new SaveError(`The save is damaged (the filesystem of ${host}).`);
      }
      st.session.restore(m.session);
      if (m.services !== undefined && st.machine.services) {
        try {
          st.machine.services.restore(m.services);
        } catch {
          throw new SaveError(`The save is damaged (the services of ${host}).`);
        }
      }
      g.stations.set(host, st);
    }
    g.wire(s.machines);
    s.learned.forEach((c) => g.learned.add(c));
    s.world.forEach((w) => g.world.add(w));
    g.playMs = s.playMs;
    g.place = s.player;
    g.doors = s.doors;
    for (const [k, v] of Object.entries(s.codex?.uses ?? {})) g.uses.set(k, v);
    (s.codex?.read ?? []).forEach((r) => g.read.add(r));
    // a feat and its achievement have the same id
    for (const r of s.rooms ?? []) g.rooms.add(r);
    for (const a of s.achievements ?? []) {
      g.earned.add(a);
      g.feats.add(a);
    }
    return g;
  }

  /** A machine still exactly as its image is needs no place in the save: it is built again when needed. */
  private untouched(host: string, s: Station): boolean {
    const fresh = this.buildStation(host, fixedClock(s.machine.clock.now()));
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    if (!same(s.session.snapshot(), fresh.session.snapshot()) || !same(s.machine.vfs.snapshot(), fresh.machine.vfs.snapshot())) return false;
    if (!same(s.machine.services?.snapshot(), fresh.machine.services?.snapshot())) return false;
    if (!s.machine.net) return true;
    new Network(LATENCY).connect(fresh.machine, STATIONS[host]!.net!);
    return same(s.machine.net.snapshot(), fresh.machine.net!.snapshot());
  }

  toSave(player: PlayerPlace, doors: string[]): SaveData {
    const simNow = this.machine.clock.now();
    const touched = [...this.stations].filter(([host, s]) => !this.untouched(host, s));
    return {
      v: SAVE_VERSION,
      savedAt: new Date().toISOString(),
      build: BUILD_LABEL,
      playMs: Math.round(this.playMs),
      location: this.location,
      player: { x: round(player.x), z: round(player.z), yaw: round(player.yaw) },
      doors,
      xp: this.xp,
      learned: [...this.learned],
      world: [...this.world],
      missions: Object.fromEntries(this.missions),
      machines: Object.fromEntries(
        [['null-ops', this] as const, ...touched].map(([host, m]) => [host, { simNow, vfs: m.machine.vfs.snapshot(), session: m.session.snapshot(), ...(m.machine.services ? { services: m.machine.services.snapshot() } : {}), ...(m.machine.net ? { net: m.machine.net.snapshot() } : {}) }]),
      ),
      codex: { uses: Object.fromEntries(this.uses), read: [...this.read] },
      achievements: [...this.earned],
      rooms: [...this.rooms],
    };
  }

  /** The machine `host`, switched on the first time it is used. */
  station(host: string): Station {
    let s = this.stations.get(host);
    if (!s) {
      s = this.buildStation(host, this.machine.clock);
      this.stations.set(host, s);
      if (STATIONS[host]?.net) this.wire({});
    }
    return s;
  }

  /**
   * Plugs a place's machines into one network (the district's, the tower's), as soon as one of them is in use: the
   * missing ones are switched on, so there is somebody to answer. `saved`: their cards and roads as a save has them.
   */
  private wire(saved: Record<string, { net?: unknown }>): void {
    for (const grid of new Set(Object.values(STATIONS).map((s) => s.grid))) if (grid) this.wireGrid(grid, saved);
  }

  private wireGrid(grid: string, saved: Record<string, { net?: unknown }>): void {
    const hosts = Object.keys(STATIONS).filter((h) => STATIONS[h]!.grid === grid);
    if (!hosts.some((h) => this.stations.has(h)) || hosts.some((h) => this.stations.get(h)?.machine.net)) return;
    const net = new Network(LATENCY);
    for (const host of hosts) {
      let st = this.stations.get(host);
      if (!st) this.stations.set(host, (st = this.buildStation(host, this.machine.clock)));
      net.connect(st.machine, STATIONS[host]!.net!);
      const kept = saved[host]?.net;
      if (kept === undefined) continue;
      try {
        st.machine.net!.restore(kept);
      } catch {
        throw new SaveError(`The save is damaged (the network of ${host}).`);
      }
    }
  }

  /** File ages count back from the start of the story; then the machine runs on the game's one clock. */
  private buildStation(host: string, clock: Clock): Station {
    const image = STATIONS[host]?.image;
    if (!image) throw new Error(`no machine called ${host}`);
    let t: Clock = { now: () => HIDEOUT_START };
    const machine = buildMachine(image, { now: () => t.now() });
    t = clock;
    const session = new Session(machine, 1000);
    return { machine, session, shell: new Shell(session) };
  }

  /** Runs a line on any machine and checks the active mission. `echo`: what ECHO put back, if anything. */
  runOn(host: string, line: string): Moved {
    const result = this.on(host).shell.execute(line);
    this.count(line, result);
    return this.after(host, result);
  }

  /** One step of the terminal on `host`: a line, an answer to a question, or time going by. */
  moveOn(host: string, move: Move): Moved {
    const result = this.on(host).shell.move(move);
    if (move.do === 'run') this.typed.set(host, `${this.typed.get(host) ?? ''}${move.line}\n`);
    // a loop that is still busy: nobody has to look yet
    if (result.waiting?.kind === 'tick') return { result, events: [], echo: null };
    if (!result.waiting && !result.more) {
      this.count(this.typed.get(host) ?? '', result);
      this.typed.delete(host);
    }
    return this.after(host, result);
  }

  private after(host: string, result: RunResult): Moved {
    const a = this.active();
    // check first: a file that was moved to the right place is progress, not damage
    const events = this.check();
    const now = this.active();
    // a line that isn't finished may have a file in its hands
    const echo = !result.waiting && now && now.def === a?.def && (this.reaches(host, now.def.machine) || now.def.also?.includes(host)) ? repairMission(now.def, now.p, this.context(now.def)) : null;
    if (echo) this.feats.add('clumsy');
    if (this.on(host).shell.hops >= 3) this.feats.add('deep');
    return { result, events, echo };
  }

  /** Can a terminal on `host` change `machine`? The same one can, and so can any on the same network. */
  private reaches(host: string, machine: string): boolean {
    return host === machine || (!!STATIONS[host]?.grid && STATIONS[host]?.grid === STATIONS[machine]?.grid);
  }

  /** What a mission's checks and repairs look at. */
  private context(def: MissionDef) {
    const { machine, session } = this.on(def.machine);
    return { machine, session, world: this.world, at: (host: string) => (host === 'null-ops' ? this.machine : def.also?.includes(host) ? this.station(host).machine : (this.stations.get(host)?.machine ?? null)) };
  }

  private count(line: string, result: RunResult): void {
    for (const f of featsIn(line, result.exit)) this.feats.add(f);
    if (result.exit === 0) for (const c of commandsIn(line, KNOWN_COMMANDS)) this.uses.set(c, (this.uses.get(c) ?? 0) + 1);
  }

  /** Every command on the machines the player has used so far (the codex lists these). */
  commandNames(): string[] {
    const all = new Set(this.shell.commandNames());
    for (const s of this.stations.values()) for (const n of s.shell.commandNames()) all.add(n);
    return [...all];
  }

  def(id: string): MissionDef | undefined {
    return this.defs.find((d) => d.id === id);
  }

  /** The mission in progress, if any. */
  active(): { def: MissionDef; p: MissionProgress } | null {
    for (const d of this.defs) {
      const p = this.missions.get(d.id)!;
      if (p.status === 'active') return { def: d, p };
    }
    return null;
  }

  /** The next mission waiting to be briefed, if any. */
  nextAvailable(): MissionDef | null {
    for (const d of this.defs) {
      const p = this.missions.get(d.id)!;
      if (p.status === 'available') return d;
      if (p.status === 'active') return null;
    }
    return null;
  }

  start(id: string): void {
    const p = this.missions.get(id);
    const def = this.def(id);
    if (!p || !def || p.status !== 'available') return;
    const { machine } = this.on(def.machine);
    if (def.files) ensureFiles(machine, def.files);
    def.prepare?.(this.context(def));
    startMission(p, machine.clock.now());
  }

  /** A machine and the operator's login on it: the ops terminal, or one elsewhere. */
  on(host: string): Station {
    return host === 'null-ops' ? this : this.station(host);
  }

  /** Visits (?scene=datacenter and the others): the acts before that place are behind you, as far as the world shows it. */
  finishAct(act: number): void {
    for (const d of ACTS[act]!.missions) {
      const p = this.missions.get(d.id)!;
      p.status = 'complete';
      p.current = d.objectives.length;
      const c = this.context(d);
      if (d.files) ensureFiles(c.machine, d.files);
      d.prepare?.(c);
      d.applyOnComplete?.(c.machine, c.at);
      for (const o of d.objectives) if (o.sets) this.world.add(o.sets);
      if (d.worldReaction) this.world.add(d.worldReaction);
      d.learned.forEach((l) => this.learned.add(l.command));
    }
  }

  /** Runs a command line from the terminal and checks the active mission against the result. */
  run(line: string): { result: RunResult; events: MissionEvent[] } {
    return this.runOn('null-ops', line);
  }

  /** Checks the active mission; applies completion (machine changes, XP, learned, world flag). */
  check(): MissionEvent[] {
    const a = this.active();
    if (!a) return [];
    const ctx = this.context(a.def);
    const events = evaluate(a.def, a.p, ctx);
    for (const e of events) {
      if (e.type === 'objective') {
        const sets = a.def.objectives[e.index]!.sets;
        if (sets) this.world.add(sets);
        continue;
      }
      try {
        a.def.applyOnComplete?.(ctx.machine, ctx.at);
      } catch (err) {
        // what an ending changes on a machine is decoration: it must never stop the story
        console.error('[neon] mission ending', a.def.id, err);
      }
      this.xp += e.xp;
      a.def.learned.forEach((l) => this.learned.add(l.command));
      if (a.def.worldReaction) this.world.add(a.def.worldReaction);
    }
    return events;
  }

  /** An action in the world (throwing a breaker, opening the hatch): record it, then check. */
  setFlag(flag: string): MissionEvent[] {
    this.world.add(flag);
    const a = this.active();
    a?.def.onFlag?.(flag, this.context(a.def));
    return this.check();
  }

  /** Something read in the world (unlocks its codex entry). True if it was new. */
  recordRead(id: string): boolean {
    if (this.read.has(id)) return false;
    this.read.add(id);
    return true;
  }

  /** Missions finished, as a set of ids. */
  done(): Set<string> {
    return new Set([...this.missions.entries()].filter(([, p]) => p.status === 'complete').map(([id]) => id));
  }

  hint(): { level: number; text: string } | null {
    const a = this.active();
    return a ? nextHint(a.def, a.p) : null;
  }

  tick(realMs: number): void {
    this.playMs += realMs;
    // services and background jobs go on, whether somebody looks or not
    this.sinceTick += realMs;
    if (this.sinceTick >= 500) {
      this.sinceTick = 0;
      this.machine.tick();
      for (const s of this.stations.values()) s.machine.tick();
    }
    const a = this.active();
    if (a) a.p.playedMs += realMs;
  }
}

const round = (v: number) => Math.round(v * 1000) / 1000;
