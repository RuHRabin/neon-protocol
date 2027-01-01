/**
 * The mission flow, in every location:
 *
 *   E at the ECHO console ─► briefing (Kestrel) ─► terminal + ECHO's panel ─► objectives…
 *        └ no mission waiting ──────────────────────┘                              │
 *                                         debrief ◄── mission complete ◄──────────┘
 *                                            └► back to the world, which reacts (ECHO wakes)
 *
 *   Some objectives are done in the world (throwing breaker C, opening the hatch). Their
 *   action is recorded as a game flag; if it completes the mission, the world reacts right
 *   away in front of the player and the debrief follows once the reaction has played.
 *
 * A mission belongs to one machine: its briefing plays at that machine's terminal.
 *
 * Owns the terminals (one per machine), ECHO's panels, the briefing and the debrief. The App owns the
 * state machine, the 3D world and saving; it is reached through FlowHost.
 */
import type { AppStateId } from './state';
import type { GameSession } from './game-session';
import type { UiSound } from '../engine/ui-sound';
import type { MissionEvent } from '../game/missions/types';
import { HINT_COST, shownHints } from '../game/missions/engine';
import { currentCard, reactiveTip, stallTip, NUDGE_AFTER } from '../game/tutorial';
import { TerminalView } from '../ui/terminal/terminal-view';
import { EchoPanel } from '../ui/terminal/echo-panel';
import { Briefing } from '../ui/briefing';
import { Debrief } from '../ui/debrief';
import { loginBanner } from '../content/hideout/null-ops';
import { STATION_TERMINALS, STATIONS } from '../content/stations';
import { ACTS, actOf, type Act } from '../content/acts';

export interface FlowHost {
  readonly state: AppStateId;
  go(state: AppStateId): void;
  /** Walking on/off (input, HUD, sound ducking) and the dimmed 3D view. */
  setWorldActive(on: boolean): void;
  autosave(reason: string): void;
  /** Plays a world reaction ("echo-awake"); animated when it happens now, instant when loading. */
  react(flag: string, animate: boolean): void;
  setObjective(o: { title: string; text: string; index: number; total: number } | null): void;
  toast(text: string, kind?: 'good' | 'info'): void;
  /** A long reaction is still playing: the debrief waits for its end (slow computers play it slower). */
  reacting?(): boolean;
  /** The whole act has just been completed (after the last debrief): the act-complete screen. */
  actComplete?(act: Act): void;
  /** A command on a terminal has ended. */
  ranCommand?(): void;
}

export interface FlowHooks {
  briefing: boolean;
  debrief: boolean;
  terminal: boolean;
  panelAwake: boolean;
  tip: string;
  /** The machine whose terminal is on screen, or null. */
  host: string | null;
  /** World actions taken, in order. */
  actions: string[];
}

/** World actions (interactable id → game flag). */
export const WORLD_ACTIONS: Readonly<Record<string, string>> = {
  breaker_c: 'breaker-c-reset', hatch: 'hatch-opened',
  dc_drive: 'tape-taken', dc_pump: 'valve-closed', dc_vault: 'relay-taken',
  sf_auth_console: 'ring-taken',
  nd_swan: 'swan-unfolded',
  mf_boxes: 'wire-in', mf_heart: 'came-in',
};

/** Where each machine's terminal stands, for "go there" lines. */
export const PLACE: Readonly<Record<string, string>> = {
  'null-ops': 'the ops console in the Hideout', 's9-store-03': 'the storage server in the server hall', 's9-noc-01': 'the workstation in the operations room',
  's9-gate-01': 'the desk in the checkpoint', 's9-watch-01': 'the desk in the watch room',
  's9-kiosk': 'the city kiosk in Cable Street', 's9-radio': 'the computer in the radio shop', 's9-exchange': 'the console in the telephone exchange',
  'nx-front': 'the front desk in the tower’s lobby', 'nx-ops': 'the caretaker’s desk in operations', 'nx-07': 'the old computer in Room 07', 'nx-core': 'the console at the core',
};
/** How long each reaction plays before the debrief comes up (seconds). */
const REACTION_SECONDS: Readonly<Record<string, number>> = { 'power-on': 6.5, 'hatch-open': 4.5, 'evidence-out': 2.5, 'relay-ours': 7, 'ring-ours': 7, 'good-morning': 6, 'tower-morning': 11.5 };

export class MissionFlow {
  private terminals = new Map<string, { view: TerminalView; panel: EchoPanel }>();
  /** The machine whose terminal is open, or was last. */
  private host_ = 'null-ops';
  private briefing: Briefing | null = null;
  private debrief: Debrief | null = null;
  private pendingReactions: string[] = [];
  private stuck = 0;
  /** Lines to print after the current command's own output. */
  private notices: string[] = [];
  private completeTimer = 0;
  private due = false;
  /** Something was run since the terminal opened. */
  private ran = false;
  readonly hooks: FlowHooks = { briefing: false, debrief: false, terminal: false, panelAwake: false, tip: '', host: null, actions: [] };

  constructor(
    private readonly hostEl: HTMLElement,
    private readonly game: GameSession,
    private readonly sound: UiSound,
    private readonly reduced: boolean,
    private readonly host: FlowHost,
    private termFont: number,
    private readonly onFontSize: (px: number) => void,
  ) {}

  /** Called once the world is loaded: restore reactions already earned, show the objective. */
  init(): void {
    for (const flag of this.game.world) this.host.react(flag, false);
    this.updateObjective();
  }

  /** A debrief is about to come up (the world is still reacting to the last objective). */
  get debriefDue(): boolean {
    return this.due;
  }

  get busy(): boolean {
    return !!(this.briefing || this.debrief);
  }

  private get terminal(): TerminalView | undefined {
    return this.terminals.get(this.host_)?.view;
  }

  private get panel(): EchoPanel | undefined {
    return this.terminals.get(this.host_)?.panel;
  }

  /** E on a terminal: ECHO's console, or one of the Data Center's. */
  useConsole(id = 'ops_terminal'): void {
    if (this.busy) return;
    this.host_ = STATION_TERMINALS[id]?.image.hostname ?? 'null-ops';
    const next = this.game.nextAvailable();
    if (next && next.machine === this.host_) this.showBriefing(next.id);
    else this.openTerminal('location');
  }

  /** Keys while a briefing or debrief is open. Returns true if used. */
  key(e: KeyboardEvent): boolean {
    if (this.briefing) return this.briefing.key(e);
    return false;
  }

  setFontSize(px: number): void {
    this.termFont = px;
    for (const t of this.terminals.values()) t.view.setFontSize(px);
  }

  // ---------------------------------------------------------------- briefing
  private showBriefing(id: string): void {
    const def = this.game.def(id);
    if (!def) return;
    this.host.setWorldActive(false);
    this.host.go('dialog');
    this.sound.transmission();
    this.briefing = new Briefing(this.hostEl, def, this.reduced, {
      tick: () => this.sound.tick(),
      onAccept: () => {
        this.closeBriefing();
        this.game.start(id);
        this.host.autosave('mission started');
        this.updateObjective();
        this.openTerminal('dialog');
      },
      onLater: () => {
        this.closeBriefing();
        this.host.go('location');
        this.host.setWorldActive(true);
      },
    });
    this.hooks.briefing = true;
  }

  private closeBriefing(): void {
    this.briefing?.dispose();
    this.briefing = null;
    this.hooks.briefing = false;
  }

  // ---------------------------------------------------------------- terminal
  private ensureTerminal(): TerminalView {
    if (this.terminal) return this.terminal;
    const host = this.host_;
    const { machine: m, shell } = this.game.on(host);
    const motd = m.vfs.readFile('/etc/motd', undefined, { peek: true });
    const dc = STATIONS[host];
    const panel = new EchoPanel({
      onHint: () => this.hint(),
      onExample: (cmd) => this.terminal?.insert(cmd),
    });
    const view = new TerminalView(this.hostEl, shell, {
      title: `${host} // ${dc?.title ?? 'ops terminal'}`,
      banner: dc ? dc.banner(host, motd) : loginBanner(motd),
      onExit: () => this.closeTerminal(),
      sound: { key: () => this.sound.key(), enter: () => this.sound.enter(), error: () => this.sound.error() },
      fontSize: this.termFont,
      onFontSize: (px) => this.onFontSize(px),
      drive: (move) => {
        const { result, events, echo } = this.game.moveOn(host, move);
        this.ran = true;
        this.onEvents(events);
        if (echo) this.notices.push(`// ECHO: ${echo}`);
        return result;
      },
      onStall: (why, line) => this.setTip(stallTip(why, line)),
      afterRun: (line, result) => {
        for (const n of this.notices.splice(0)) this.terminal?.notice(n);
        const stderr = result.events.filter((e) => e.stream === 'err').map((e) => e.text).join('');
        const tip = reactiveTip({ line, exit: result.exit, stderr, permissions: shell.commandNames().includes('chmod') });
        this.stuck++;
        let text = tip ?? '';
        if (!text && this.game.active() && this.stuck >= NUDGE_AFTER) text = 'Stuck? The hint button below costs a little bonus XP and never ends the operation.';
        this.setTip(text);
        this.host.ranCommand?.();
      },
      aside: panel.root,
    });
    this.terminals.set(host, { view, panel });
    return view;
  }

  private openTerminal(from: AppStateId): void {
    const t = this.ensureTerminal();
    if (from === 'location') this.host.setWorldActive(false);
    this.host.go('terminal');
    this.renderPanel();
    t.open();
    this.ran = false;
    this.hooks.terminal = true;
    this.hooks.host = this.host_;
  }

  closeTerminal(): void {
    if (!this.terminal?.isOpen || this.host.state !== 'terminal' || this.debrief) return;
    this.terminal.close();
    this.hooks.terminal = false;
    this.hooks.host = null;
    this.host.go('location');
    this.host.setWorldActive(true);
    this.playPendingReactions();
    // a Data Center machine keeps what was done on it, missions or not
    if (this.ran && this.host_ !== 'null-ops') this.host.autosave('terminal closed');
  }

  /** Runs a line as if typed (tests). */
  submit(line: string): void {
    this.terminal?.submit(line);
  }

  /** E on a world action (a breaker, the hatch). The world's own feedback is the controller's. */
  worldAction(id: string): void {
    const flag = WORLD_ACTIONS[id];
    if (!flag || this.busy) return;
    this.hooks.actions.push(id);
    const events = this.game.setFlag(flag);
    this.host.react(flag, true); // the action's own effect (the hatch and breaker show theirs elsewhere)
    for (const e of events) {
      const def = this.game.def(e.mission)!;
      if (e.type === 'objective') {
        this.sound.objective();
        const next = def.objectives[e.index + 1];
        this.host.toast(next ? `Objective complete — next: ${next.text}` : 'Objective complete', 'good');
      } else {
        // the world reacts now, in front of the player; the debrief follows when it has played
        if (def.worldReaction) this.host.react(def.worldReaction, true);
        this.host.toast(`Operation complete: ${def.title}  (+${e.xp} XP)`, 'good');
        this.debriefWhenFree(e.mission, (def.worldReaction ? REACTION_SECONDS[def.worldReaction] : undefined) ?? 2);
      }
    }
    this.host.autosave(events.some((e) => e.type === 'complete') ? 'operation complete' : events.length ? 'objective complete' : 'world action');
    this.updateObjective();
    this.renderPanel();
  }

  /** Shows a debrief after `seconds`, waiting while the game is paused or another dialog is open. */
  private debriefWhenFree(missionId: string, seconds: number): void {
    window.clearTimeout(this.completeTimer);
    this.due = true;
    const latest = performance.now() + (seconds + 20) * 1000;
    const attempt = () => {
      if (this.host.state !== 'location' || this.busy || (this.host.reacting?.() && performance.now() < latest)) {
        this.completeTimer = window.setTimeout(attempt, 500);
        return;
      }
      this.due = false;
      this.host.setWorldActive(false);
      this.showDebrief(missionId);
    };
    this.completeTimer = window.setTimeout(attempt, this.reduced ? Math.min(seconds, 4) * 1000 : seconds * 1000);
  }

  // ---------------------------------------------------------------- missions
  private onEvents(events: MissionEvent[]): void {
    for (const e of events) {
      if (e.type === 'objective') {
        this.stuck = 0;
        const def = this.game.def(e.mission)!;
        const done = def.objectives[e.index]!;
        const next = def.objectives[e.index + 1];
        if (done.sets) this.pendingReactions.push(done.sets);
        this.sound.objective();
        this.panel?.toast(`✓ ${done.text}`);
        this.terminal?.notice(next ? `// objective complete — next: ${next.text}` : '// objective complete');
      } else {
        const def = this.game.def(e.mission)!;
        this.notices.push(`// operation complete: ${def.title}  (+${e.xp} XP)`);
        if (def.worldReaction) this.pendingReactions.push(def.worldReaction);
        window.clearTimeout(this.completeTimer);
        // let the last output land, then the sting and the debrief
        this.completeTimer = window.setTimeout(() => this.showDebrief(e.mission), this.reduced ? 200 : 1400);
      }
    }
    if (events.length) {
      this.host.autosave(events.some((e) => e.type === 'complete') ? 'operation complete' : 'objective complete');
      this.updateObjective();
      this.renderPanel();
    }
  }

  private hint(): void {
    const h = this.game.hint();
    if (!h) return;
    this.sound.tick();
    this.stuck = 0;
    this.setTip('');
    this.renderPanel();
    this.host.autosave('hint');
    this.terminal?.focus(); // keep typing without clicking back into the terminal
  }

  private showDebrief(missionId: string): void {
    const def = this.game.def(missionId);
    const p = this.game.missions.get(missionId);
    if (!def || !p) return;
    this.sound.missionComplete();
    this.host.go('dialog');
    const act = actOf(missionId);
    const actDone = act.missions.at(-1)?.id === missionId;
    this.debrief = new Debrief(this.hostEl, def, p, this.game.xp, () => {
      if (!this.debrief) return; // Enter and click can both arrive
      this.debrief.dispose();
      this.debrief = null;
      this.hooks.debrief = false;
      // back to the world: the reaction plays in front of the player
      this.terminal?.close();
      this.hooks.terminal = false;
      this.hooks.host = null;
      this.host.go('location');
      this.host.setWorldActive(true);
      this.playPendingReactions();
      if (actDone) this.host.actComplete?.(act);
    }, { where: act.where, reduced: this.reduced, tick: () => this.sound.tick() });
    this.hooks.debrief = true;
  }

  private playPendingReactions(): void {
    for (const flag of this.pendingReactions.splice(0)) this.host.react(flag, true);
    this.renderPanel();
  }

  private updateObjective(): void {
    const a = this.game.active();
    if (!a) {
      this.host.setObjective(null);
      return;
    }
    const obj = a.def.objectives[a.p.current];
    this.host.setObjective(obj ? { title: a.def.title, text: obj.text, index: a.p.current, total: a.def.objectives.length } : null);
  }

  private setTip(text: string): void {
    this.hooks.tip = text;
    this.panel?.setTip(text, this.awake);
  }

  private get awake(): boolean {
    return this.game.world.has('echo-awake');
  }

  private renderPanel(): void {
    if (!this.panel) return;
    const a = this.game.active();
    this.hooks.panelAwake = this.awake;
    if (!a) {
      this.panel.render({ awake: this.awake, mission: null, card: null, hints: [], hintsLeft: 0, hintCost: HINT_COST, idle: this.idleLines() });
      return;
    }
    const obj = a.def.objectives[a.p.current];
    this.panel.render({
      awake: this.awake,
      mission: { act: a.def.machine === this.host_ || a.def.also?.includes(this.host_) ? a.def.act : `${a.def.act} · at ${PLACE[a.def.machine] ?? a.def.machine}`, title: a.def.title, objectives: a.def.objectives.map((o, i) => ({ text: o.text, state: i < a.p.current ? 'done' : i === a.p.current ? 'current' : 'todo' })) },
      card: currentCard(a.def, a.p),
      hints: shownHints(a.def, a.p),
      hintsLeft: obj ? 3 - (a.p.hints[obj.id] ?? 0) : 0,
      hintCost: HINT_COST,
      idle: [],
    });
  }

  /** ECHO's panel when no operation runs: what is next and where, then what this machine is good for. */
  private idleLines(): string[] {
    const next = this.game.nextAvailable();
    const hideoutDone = ACTS[0]!.missions.every((m) => this.game.missions.get(m.id)?.status === 'complete');
    const lines: string[] = [];
    if (!next) lines.push('Every operation is complete. WREN is at the door, and every machine you’ve used is yours to practise on.');
    else if (next.machine === this.host_) lines.push('No operation running.', `${next.briefing.from} has the next one ready: “${next.title}”. Leave the terminal (Esc) and use it again to hear it.`);
    else {
      if (this.host_ === 'null-ops' && hideoutDone && next.id === ACTS[1]!.missions[0]!.id) lines.push('The Hideout act is complete. The hatch is open.');
      if (this.game.location !== 'security' && next.id === ACTS[2]!.missions[0]!.id) lines.push('The door on the server hall\u2019s east side is open. It leads to the Security Facility.');
      if (this.game.location !== 'network' && next.id === ACTS[3]!.missions[0]!.id) lines.push('The lift at the checkpoint works. It goes up to the Network District.');
      if (this.game.location !== 'mainframe' && next.id === ACTS[4]!.missions[0]!.id) lines.push('The shutter behind the barrier at the junction is open. Behind it, a lane goes up to the towers.');
      lines.push(`${next.briefing.from} has the next operation ready: “${next.title}”. It starts at ${PLACE[next.machine] ?? next.machine}.`);
    }
    if (this.host_ === 'null-ops') lines.push(hideoutDone ? 'This terminal is yours to practise on. Everything you made is still here: ls /srv/relay/outbox' : 'Look around. Nothing here can break your own computer: this machine is simulated.');
    const here = STATIONS[this.host_];
    return [...lines, ...((next ? undefined : here?.after) ?? here?.echo ?? [])];
  }
}
