/**
 * Application root: owns the event bus, state machine, renderer and the current screen:
 * the boot screen, then the title screen over a live view of the player's location, the intro
 * for a new game, and first-person play in the Hideout or the Data Center (one in memory at a time); or the ops-floor style frame (?scene=opsfloor).
 *
 * URL options: ?scene=title skips the boot log; ?scene=hideout goes straight into play, wherever
 * the save is; ?scene=datacenter visits the Data Center without touching any save;
 * (&new: a new game, &intro: play the intro first); ?scene=terminal opens only the terminal.
 */
import { EventBus } from './events';
import { StateMachine, type AppStateId } from './state';
import { BUILD_LABEL } from './version';
import { formatReport, type SystemReport } from './report';
import { createRenderer, type RendererHandle } from '../engine/renderer';
import { detectGpu, shortRenderer, type GpuInfo } from '../engine/gpu';
import { FrameStats } from '../engine/frame-stats';
import { PRESETS, isPresetId, recommendPreset, type QualityPresetId } from '../engine/quality';
import { readSetting, storageAvailable, writeSetting } from '../engine/storage';
import { testPointerLock, type PointerLockResult } from '../engine/pointer-lock';
import { UiSound } from '../engine/ui-sound';
import { AudioEngine } from '../engine/audio';
import { BootCorridor } from '../world/boot-corridor';
import { BootScreen, type LogLine } from '../ui/boot-screen';
import { SystemCheck, type DiagRow } from '../ui/system-check';
import { TitleScreen } from '../ui/title-screen';
import { Codex, type CodexTab } from '../ui/codex';
import { Credits } from '../ui/credits';
import { Epilogue } from '../ui/epilogue';
import { epilogue } from '../content/epilogue';
import { saidToWarden } from '../content/mainframe/missions/not-any-more';
import { Intro } from '../ui/intro';
import { ActComplete } from '../ui/act-complete';
import { transition } from '../ui/transition';
import { h, wait } from '../ui/dom';
import { collect } from './achievements';
import { SIGHTS } from '../content/achievements';
import { offline } from '../engine/offline';
import { journey } from './journey';
import { GoTo } from '../ui/goto';
import { tabInside } from '../ui/modal';
import { AchievementNotice } from '../ui/achievement-notice';
import { buildCodexData, LORE } from './codex-data';
import { LOCATIONS, PASSAGES } from './locations';
import { describeDataCenter } from '../content/datacenter/interactables';
import { describeNetwork } from '../content/network/interactables';
import { describeMainframe } from '../content/mainframe/interactables';
import { describeSecurity } from '../content/security/interactables';
import { releaseSurfaceTextures } from '../world/kit/surface-textures';
import type { LocationId } from '../world/locations/location';
import { StyleFrameController } from './style-frame';
import { ExploreController, type ExploreHooks, type ResumePoint } from './explore';
import { GameSession } from './game-session';
import { ACTS, ALL_MISSIONS, type Act } from '../content/acts';
import { MissionFlow, type FlowHooks } from './mission-flow';
import { describeInteractable, type WorldView } from '../content/hideout/interaction-states';
import { SLOTS, lastSlot, parseSave, readSlot, summaries, writeSlot, exportName, SaveError, type Slot, type SaveStore } from '../game/save';
import { removeSetting } from '../engine/storage';
import { loadSettings, saveSettings, wantsReducedMotion, type Settings } from '../engine/settings';
import { PauseMenu } from '../ui/pause-menu';
import { Shell, Session, runningClock } from '../sim/index';
import { buildMachine } from '../sim/image';
import { connectPractice, practiceImage } from '../content/practice';
import { HIDEOUT_START, NULL_OPS, loginBanner } from '../content/hideout/null-ops';
import { TerminalView } from '../ui/terminal/terminal-view';

/** Read-only hooks for the automated smoke test (tests/smoke). */
export interface TestHooks {
  ready: boolean;
  state: string;
  frames: number;
  preset: QualityPresetId;
  gpu: GpuInfo | null;
  errors: string[];
  /** Set once the style frame has loaded. */
  frame?: { screens: number; animatedScreens: number; sprites: number; dust: number; bloom: boolean };
  /** Whether the NeonOS terminal is open. */
  terminalOpen?: boolean;
  /** First-person state. */
  explore?: ExploreHooks;
  /** Whether the pause menu is open. */
  paused?: boolean;
  /** The screen over the world: title, intro, codex, sandbox, credits, system, act; null: none. */
  screen?: string | null;
  /** Locations and travel. */
  travel?: { busy: boolean; trips: number; visit: boolean; left: { textures: number; geometries: number } | null };
  /** Missions and saving. */
  game?: {
    slot: number;
    xp: number;
    missions: Record<string, { status: string; current: number }>;
    lastSave: { reason: string; bytes: number } | null;
    loadNote: string;
    flow?: FlowHooks;
  };
}

declare global {
  interface Window {
    __NEON__?: TestHooks;
  }
}

export class App {
  readonly bus = new EventBus();
  readonly fsm = new StateMachine('boot');
  private handle: RendererHandle | null = null;
  private corridor: BootCorridor | null = null;
  private boot: BootScreen | null = null;
  private styleFrame: StyleFrameController | null = null;
  private explore: ExploreController | null = null;
  private pauseMenu: PauseMenu | null = null;
  // screens
  private title: TitleScreen | null = null;
  private titleMenu: PauseMenu | null = null;
  private systemCheck: SystemCheck | null = null;
  private codex: Codex | null = null;
  private goTo: GoTo | null = null;
  private offlineStarted: Promise<void> | null = null;
  private achievements: AchievementNotice | null = null;
  private codexFrom: 'title' | 'pause' | 'location' = 'title';
  private credits: Credits | null = null;
  private sandbox: TerminalView | null = null;
  /** True from a Continue / New game press until the title shows again: further presses are ignored. */
  private leavingTitle = false;
  private actScreen: ActComplete | null = null;
  private ending: Epilogue | null = null;
  /** The world loaded for the title shows a game with no save yet (a new game can start in place). */
  private freshWorld = false;
  private settings: Settings = loadSettings();
  private loadingEl: HTMLElement | null = null;
  private game: GameSession | null = null;
  private flow: MissionFlow | null = null;
  /** True while one location is being swapped for another. */
  private travelling = false;
  /** ?scene=datacenter: looking around with a borrowed game. Nothing is saved. */
  private visit: Exclude<LocationId, 'hideout'> | null = null;
  private slot: Slot = 1;
  /** Set before a reload that loads other data (load, import): the page-close save must not overwrite it. */
  private leaving = false;
  private readonly saves: SaveStore = { get: (k) => readSetting(k), set: (k, v) => writeSetting(k, v), remove: (k) => removeSetting(k) };
  /** When the pause menu opened: the Esc that released the mouse must not also close it. */
  private pausedAt = 0;
  private terminal: TerminalView | null = null;
  private gpu: GpuInfo | null = null;
  private stats = new FrameStats(240);
  /** Created in start() once the preset (and so the voice limit) is known. */
  private audio = new AudioEngine(PRESETS.low.maxVoices);
  private sound = new UiSound(this.audio);
  private preset: QualityPresetId = 'low';
  private presetSource: SystemReport['presetSource'] = 'auto';
  private pointerResult: PointerLockResult | 'not tested' = 'not tested';
  private perfEl: HTMLElement | null = null;
  private startTime = 0;
  private lastFrame = 0;
  private running = false;
  private systemReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  private systemContrast = window.matchMedia?.('(prefers-contrast: more)').matches ?? false;
  private reducedMotion = wantsReducedMotion(this.settings, this.systemReduced);
  /** ?freeze=<seconds> pins the backdrop to one moment, for comparable screenshots. */
  private freezeAt = Number(new URLSearchParams(location.search).get('freeze') ?? NaN);
  readonly hooks: TestHooks = { ready: false, state: 'boot', frames: 0, preset: 'low', gpu: null, errors: [] };

  constructor(private readonly host: HTMLElement) {
    window.__NEON__ = this.hooks;
    this.fsm.onTransition((from, to) => {
      this.hooks.state = to;
      this.bus.emit('app:state', { from, to });
    });
  }

  async start(): Promise<void> {
    const canvas = h('canvas', { id: 'scene', 'aria-hidden': 'true' });
    this.host.append(canvas, h('div', { class: 'np-screenfx', 'aria-hidden': 'true' }));

    this.audio.setVolumes(this.settings);
    this.sound.setMuted(readSetting('muted') === '1');
    this.applyLook();
    window.addEventListener('keydown', tabInside);
    this.preset = this.pickInitialPreset();

    // Canvas textures use the game fonts, so wait for them (max 1.5 s).
    await Promise.race([
      Promise.all([document.fonts.load('700 32px "Chakra Petch"'), document.fonts.load('500 16px "JetBrains Mono"')]),
      new Promise((r) => setTimeout(r, 1500)),
    ]).catch(() => undefined);

    // ?scene=terminal opens only the NeonOS terminal: no 3D, so it works without WebGL too.
    if (new URLSearchParams(location.search).get('scene') === 'terminal') {
      window.addEventListener('keydown', (e) => this.onKey(e));
      this.fsm.go('title');
      this.fsm.go('location');
      this.openTerminal(false);
      this.hooks.ready = true;
      return;
    }

    try {
      this.handle = createRenderer(canvas, PRESETS[this.preset]);
    } catch (err) {
      this.showFatal(err);
      return;
    }
    this.gpu = detectGpu(this.handle.renderer.getContext());
    this.hooks.gpu = this.gpu;
    if (this.presetSource === 'auto') {
      this.preset = recommendPreset({ software: this.gpu.software, integrated: this.gpu.integrated, deviceMemoryGb: this.deviceMemory() ?? undefined, cpuCores: navigator.hardwareConcurrency || undefined });
      this.handle.applyPreset(PRESETS[this.preset]);
    }
    this.hooks.preset = this.preset;

    window.addEventListener('resize', () => this.onResize());
    this.watchGraphics(canvas);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.pause();
        this.audio.suspend();
      } else {
        this.resume();
        this.audio.resume();
      }
    });
    window.addEventListener('keydown', (e) => this.onKey(e));
    if (new URLSearchParams(location.search).has('perf')) this.togglePerf();

    // ?scene=hideout skips the boot screen and starts in first person;
    // ?scene=opsfloor opens the style frame (art review, screenshots).
    const params = new URLSearchParams(location.search);
    const scene = params.get('scene');
    if (scene === 'opsfloor' || scene === 'hideout' || scene === 'datacenter' || scene === 'security' || scene === 'network' || scene === 'mainframe') {
      this.visit = scene === 'datacenter' || scene === 'security' || scene === 'network' || scene === 'mainframe' ? scene : null;
      this.fsm.go('title');
      this.startTime = performance.now();
      this.hooks.ready = true;
      await (scene === 'opsfloor' ? this.enterStyleFrame() : this.enterHideout(false, params.has('intro')));
      return;
    }
    if (scene === 'title') {
      // straight to the title screen (after a quality change made there, and for tests)
      this.fsm.go('title');
      this.startTime = performance.now();
      this.resume();
      this.hooks.ready = true;
      const firstGesture = () => this.sound.unlock();
      window.addEventListener('pointerdown', firstGesture, { once: true });
      window.addEventListener('keydown', firstGesture, { once: true });
      await this.openTitle(null);
      return;
    }

    this.corridor = new BootCorridor(PRESETS[this.preset], this.reducedMotion);
    this.onResize();
    window.addEventListener('pointermove', (e) => {
      this.corridor?.setPointer((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1);
    });

    this.boot = new BootScreen(this.host, BUILD_LABEL, this.reducedMotion);

    this.startTime = performance.now();
    this.resume();
    this.hooks.ready = true;

    // Browsers allow sound only after a click or key press. Turn it on at the first one, so the
    // rest of the boot log ticks audibly instead of the sound waiting for "connect".
    const firstGesture = () => {
      this.sound.unlock();
      window.removeEventListener('pointerdown', firstGesture);
      window.removeEventListener('keydown', firstGesture);
    };
    window.addEventListener('pointerdown', firstGesture);
    window.addEventListener('keydown', firstGesture);

    await this.boot.runLog(this.bootLines(), () => this.sound.tick());
    this.boot.showPrompt(() => void this.onConnect());
  }

  // ---------------------------------------------------------------- loop
  private frame = (now: number) => {
    if (!this.running || !this.handle) return;
    requestAnimationFrame(this.frame);
    const dt = Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    this.stats.tick(now);
    const t = Number.isFinite(this.freezeAt) ? this.freezeAt : (now - this.startTime) / 1000;
    const step = Number.isFinite(this.freezeAt) ? 1 / 60 : dt;
    if (this.explore?.ready) {
      const st = this.fsm.state;
      if (this.game && (st === 'location' || st === 'terminal' || st === 'dialog')) this.game.tick(dt * 1000);
      this.explore.frame(now, t, step);
    } else if (this.styleFrame) {
      this.styleFrame.frame(now, t, step);
    } else if (this.corridor) {
      this.corridor.update(t, step);
      this.handle.renderer.render(this.corridor.scene, this.corridor.camera);
    } else {
      return;
    }
    this.hooks.frames++;
    if (this.perfEl && this.hooks.frames % 15 === 0) this.updatePerf();
  };

  private resume(): void {
    if (this.running || !this.handle) return;
    this.running = true;
    this.lastFrame = performance.now();
    this.stats.reset();
    requestAnimationFrame(this.frame);
  }

  private pause(): void {
    this.running = false;
  }

  private onResize(): void {
    this.handle?.resize();
    this.corridor?.setAspect(window.innerWidth / Math.max(1, window.innerHeight));
    this.styleFrame?.resize();
    this.explore?.resize();
  }

  // ---------------------------------------------------------------- boot flow
  private bootLines(): LogLine[] {
    const g = this.gpu;
    const lines: LogLine[] = [
      { level: 'info', text: 'NeonOS relay kernel — Null Sector build' },
      { level: 'ok', text: 'Mounted /dev/hideout (read-only)' },
      { level: g?.webgl2 ? 'ok' : 'warn', text: `Graphics: ${shortRenderer(g?.renderer ?? 'unknown')}` },
    ];
    if (g?.software) lines.push({ level: 'warn', text: 'Software rendering — GPU acceleration is off' });
    lines.push({ level: 'ok', text: `Quality preset: ${PRESETS[this.preset].label.toUpperCase()} (${this.presetSource})` });
    lines.push(storageAvailable() ? { level: 'ok', text: 'Save storage available' } : { level: 'warn', text: 'Save storage blocked — progress will not persist' });
    lines.push({ level: 'info', text: 'Awaiting operator…' });
    return lines;
  }

  private async onConnect(): Promise<void> {
    this.sound.unlock();
    this.sound.connect();
    this.fsm.go('title');
    this.boot?.connect();
    this.bus.emit('boot:connected', {});
    await this.openTitle((f) => this.boot?.setLinkProgress(f));
  }

  // ---------------------------------------------------------------- title screen
  /** Loads the player's location as the last save left it, then shows the title menu over it. */
  private async openTitle(progress: ((f: number) => void) | null): Promise<void> {
    if (!progress) this.showLoading();
    const ok = await this.prepareGame(false, progress ?? ((f) => this.setLoading(f)));
    if (!ok) {
      const msg = 'Could not load the game world. Check the console (F12) and reload.';
      this.boot?.setLinkProgress(0, msg);
      this.setLoading(0, msg);
      return;
    }
    await transition(this.host, this.reducedMotion, () => {
      this.hideLoading();
      this.boot?.dispose();
      this.boot = null;
      this.corridor?.dispose();
      this.corridor = null;
      this.host.querySelector('.np-screenfx')?.classList.add('is-play');
      this.explore?.setTitleView(true);
      this.showTitle();
    });
  }

  private showTitle(): void {
    if (!this.title) {
      this.title = new TitleScreen(this.host, BUILD_LABEL, {
        onContinue: () => {
          if (this.leavingTitle) return; // a second press while the wipe runs
          this.leavingTitle = true;
          this.sound.confirm();
          void transition(this.host, this.reducedMotion, () => {
            this.title?.hide();
            this.beginPlay();
          });
        },
        onNewGame: () => {
          // The focused button keeps the keyboard during the wipe: a second Space or Enter used to
          // start the intro twice ("Illegal state transition: intro -> intro").
          if (this.leavingTitle) return;
          this.leavingTitle = true;
          this.sound.confirm();
          if (this.freshWorld) {
            void transition(this.host, this.reducedMotion, () => this.title?.hide()).then(() => this.playIntro());
          } else {
            this.autosave('title');
            this.reloadIntoHideout({ new: '1', intro: '1' });
          }
        },
        onLoad: () => this.openTitleMenu('saves'),
        onCodex: () => this.openCodex('commands', 'title'),
        onSettings: () => this.openTitleMenu('settings'),
        onSystemCheck: () => this.openSystemCheck(),
        onCredits: () => this.openCredits(),
        onMove: () => this.sound.move(),
      });
    }
    const sums = summaries(this.saves, (id) => ALL_MISSIONS.find((m) => m.id === id)?.title ?? id);
    const last = lastSlot(this.saves);
    const sum = last ? sums[last - 1] : null;
    const usable = sum && sum.label !== 'Damaged save' && !this.freshWorld;
    this.title.setSave(
      usable ? { line: `Slot ${last} · ${sum.label} · ${sum.xp} XP · ${Math.max(1, Math.round(sum.playMs / 60000))} min` } : null,
      sums.filter(Boolean).length,
    );
    this.title.show();
    this.leavingTitle = false;
    this.hooks.screen = 'title';
  }

  /** Title → play: hand the view to the player where the save left them. */
  private beginPlay(): void {
    if (!this.explore) return;
    this.fsm.go('location');
    this.hooks.screen = null;
    this.explore.setTitleView(false);
    this.explore.setActive(true); // a click on the view then captures the mouse (engine/input.ts)
    if (this.hooks.game?.loadNote) this.explore.toast(this.hooks.game.loadNote);
    else if (this.game?.place) this.explore.toast(`Continuing from save slot ${this.slot}`);
    this.celebrate();
  }

  /** The new-game intro, then the stairwell in first person with the flashlight on. */
  private async playIntro(): Promise<void> {
    if (!this.explore || this.fsm.state === 'intro') return;
    this.fsm.go('intro');
    this.hooks.screen = 'intro';
    this.explore.setTitleView(false);
    const seen = readSetting('introSeen') === '1';
    const intro = new Intro(this.host, this.reducedMotion, seen, {
      tick: () => this.sound.tick(),
      broadcast: () => this.sound.broadcast(),
      static: (level) => this.sound.static(level),
      transmission: () => this.sound.transmission(),
      wake: () => this.sound.wake(),
    });
    await intro.play();
    writeSetting('introSeen', '1');
    this.fsm.go('location');
    this.explore.setActive(true);
    this.explore.setFlashlight(true);
    intro.root.classList.add('is-leaving'); // the black lifts on the stairwell
    await wait(this.reducedMotion ? 160 : 900);
    intro.dispose();
    this.hooks.screen = null;
  }

  /** Settings and Load game from the title: the pause menu's pages, in title mode. */
  private openTitleMenu(tab: 'settings' | 'saves'): void {
    this.titleMenu?.dispose(); // like the pause menu: made anew each time
    this.titleMenu = new PauseMenu(
      this.host,
      this.settings,
      this.preset,
      {
        onResume: () => {
          this.titleMenu?.close();
          this.sound.back();
          this.title?.focus();
          this.hooks.screen = 'title';
        },
        onChange: (s) => this.applySettings(s),
        offline: this.offlineActions(),
        onQuality: (id) => {
          writeSetting('quality', id);
          this.reloadTo({ scene: 'title' });
        },
        onBenchmark: () => undefined,
        onQuit: () => undefined,
        slots: () => {
          const sums = summaries(this.saves, (id) => ALL_MISSIONS.find((m) => m.id === id)?.title ?? id);
          return SLOTS.map((slot, i) => ({ slot, summary: sums[i] ?? null, current: false }));
        },
        onSaveTo: () => undefined,
        onLoad: (slot) => {
          writeSetting('save:last', String(slot));
          this.reloadIntoHideout();
        },
        onExport: (slot) => this.exportSlot(slot as Slot),
        onImport: (file) => this.importSave(file),
        onNewGame: () => undefined,
        onMove: () => this.sound.move(),
      },
      'title',
    );
    this.sound.confirm();
    this.titleMenu.openAt(tab);
    this.hooks.screen = tab === 'saves' ? 'load' : 'settings';
  }

  private openSystemCheck(): void {
    if (!this.systemCheck) {
      this.systemCheck = new SystemCheck(this.host, BUILD_LABEL, {
        onTestPointer: (btn) => void this.runPointerTest(btn),
        onCycleQuality: () => this.cycleQuality(),
        onToggleSound: () => this.toggleSound(),
        onCopyReport: () => void this.copyReport(),
        onClose: () => {
          this.systemCheck?.close();
          this.sound.back();
          this.title?.focus();
          this.hooks.screen = 'title';
        },
        onMove: () => this.sound.move(),
      });
    }
    this.sound.confirm();
    this.systemCheck.setQualityLabel(PRESETS[this.preset].label);
    this.systemCheck.setSoundLabel(this.sound.muted);
    this.refreshDiagnostics();
    this.systemCheck.open();
    this.hooks.screen = 'system';
  }

  private openCredits(): void {
    if (!this.credits) {
      this.credits = new Credits(this.host, BUILD_LABEL, () => {
        this.credits?.close();
        this.sound.back();
        (this.ending ?? this.title)?.focus();
        this.hooks.screen = this.ending ? 'ending' : 'title';
      });
    }
    this.sound.confirm();
    this.credits.open();
    this.hooks.screen = 'credits';
  }

  private offlineActions() {
    const low = this.preset === 'low';
    return { possible: offline.possible, state: () => offline.state(low), save: (f: (done: number, total: number) => void) => offline.save(low, f), remove: () => offline.remove() };
  }

  // ---------------------------------------------------------------- go to
  /** What is here and where one can walk, as a list (G). */
  private openGoTo(): void {
    if (!this.game || !this.explore?.ready || this.fsm.state !== 'location' || this.explore.hooks.readerOpen || this.explore.hooks.benchmark) return;
    const way = journey(this.game!);
    const wasHere = ACTS.find((a) => a.id === this.game!.location)!.missions.every((m) => this.game!.done().has(m.id)); // older saves don't say which rooms
    const places = this.explore.places((room) => wasHere || this.game!.rooms.has(room), way.goal?.place === this.game!.location ? way.goal.terminal : null);
    this.explore.setActive(false);
    this.dimWorld(true);
    this.goTo ??= new GoTo(this.host, {
      onPick: (id) => {
        this.closeGoTo();
        this.explore?.goTo(id);
      },
      onClose: () => {
        this.sound.back();
        this.closeGoTo();
      },
      onMove: () => this.sound.move(),
    });
    this.goTo.open({ ...places, way });
    this.sound.confirm();
    this.hooks.screen = 'goto';
  }

  private closeGoTo(): void {
    if (!this.goTo?.isOpen) return;
    this.goTo.close();
    this.dimWorld(false);
    this.explore?.setActive(true);
    this.hooks.screen = null;
  }

  // ---------------------------------------------------------------- codex
  private openCodex(tab: CodexTab, from: 'title' | 'pause' | 'location'): void {
    if (!this.game) return;
    if (from === 'location') {
      if (this.fsm.state !== 'location') return;
      this.explore?.setActive(false);
      this.dimWorld(true);
    }
    if (!this.codex) {
      this.codex = new Codex(this.host, { onClose: () => this.closeCodex(), onSandbox: () => this.openSandbox(), onMove: () => this.sound.move() });
    }
    this.codexFrom = from;
    this.sound.confirm();
    this.codex.open(buildCodexData(this.game), tab);
    this.hooks.screen = 'codex';
  }

  private closeCodex(): void {
    if (!this.codex?.isOpen) return;
    this.codex.close();
    this.sound.back();
    if (this.codexFrom === 'location') {
      this.dimWorld(false);
      this.explore?.setActive(true);
      this.hooks.screen = null;
    } else if (this.codexFrom === 'pause') {
      this.pauseMenu?.open();
      this.hooks.screen = null;
    } else {
      this.title?.focus();
      this.hooks.screen = 'title';
    }
  }

  /** The codex's sandbox: a fresh copy of the ops terminal for practice. Never saved. */
  private openSandbox(): void {
    if (this.sandbox) return;
    this.codex?.close();
    const clock = runningClock(HIDEOUT_START, () => Date.now());
    const machine = buildMachine(practiceImage(NULL_OPS), clock);
    connectPractice(machine, clock); // a few machines of its own to ping and ssh to
    const shell = new Shell(new Session(machine, 1000));
    this.sandbox = new TerminalView(this.host, shell, {
      title: 'sandbox // practice copy of the ops terminal',
      banner:
        'SANDBOX: a fresh copy of the ops terminal for practice.\nTry anything. Nothing here is saved, and nothing changes your game.\n' +
        'Every command works here, later acts\u2019 too. Type "help" for the list.\n' +
        'practice/ has scripts, and ideas for ps, top, systemctl and journalctl: "cat practice/README.txt".\n' +
        'There is a small network as well, for ip, ping, ssh and scp: "cat /etc/hosts" names its machines.\nPress Esc to go back to the codex.\n',
      onExit: () => this.closeSandbox(),
      sound: { key: () => this.sound.key(), enter: () => this.sound.enter(), error: () => this.sound.error() },
      fontSize: this.settings.termFont,
      onFontSize: (px) => {
        this.settings = { ...this.settings, termFont: px };
        saveSettings(this.settings);
      },
      afterRun: () => this.notice('practice'),
    });
    this.sound.connect();
    this.sandbox.open();
    this.hooks.screen = 'sandbox';
  }

  private closeSandbox(): void {
    const t = this.sandbox;
    if (!t) return;
    t.close();
    t.root.remove();
    this.sandbox = null;
    if (this.game) this.codex?.open(buildCodexData(this.game), 'commands');
    this.hooks.screen = 'codex';
  }

  /** After the last act's: how the game ends. Told by the window in the lobby. Saying hello to the core shows it `again`. */
  private showEnding(again = false): void {
    if (!this.game || this.ending) return;
    this.explore?.setActive(false);
    const before = this.explore?.stand;
    this.explore?.standAt(0.9, -17.4, Math.PI + 0.42, 0.15);
    this.explore?.watch(true);
    const close = () => {
      this.ending?.dispose();
      this.ending = null;
      this.hooks.screen = null;
      this.explore?.watch(false);
      if (again && before) this.explore?.standAt(...before);
      this.explore?.setActive(true);
    };
    const core = this.game.stations.get('nx-core')?.machine;
    this.ending = new Epilogue(this.host, epilogue(saidToWarden(core)), buildCodexData(this.game).record, {
      onContinue: () => {
        close();
        this.sound.back();
      },
      onCodex: () => {
        close();
        this.openCodex('record', 'location');
      },
      onCredits: () => this.openCredits(),
      onTurn: () => this.sound.tick(),
      onMove: () => this.sound.move(),
    });
    this.hooks.screen = 'ending';
  }

  /** After an act's last debrief: the act-complete screen, or the ending. */
  private showActComplete(act: Act): void {
    if (act === ACTS.at(-1)) return this.showEnding();
    if (!this.game || this.actScreen) return;
    this.explore?.setActive(false);
    this.dimWorld(true);
    this.sound.missionComplete();
    const close = () => {
      this.actScreen?.dispose();
      this.actScreen = null;
      this.hooks.screen = null;
    };
    this.actScreen = new ActComplete(this.host, act, buildCodexData(this.game).record, {
      onContinue: () => {
        close();
        this.sound.back();
        this.dimWorld(false);
        this.explore?.setActive(true);
      },
      onCodex: () => {
        close();
        this.dimWorld(false);
        this.explore?.setActive(true);
        this.openCodex('record', 'location');
      },
      onMove: () => this.sound.move(),
    });
    this.hooks.screen = 'act';
  }

  /** Esc when the focus is outside the open screen (a click on the backdrop): close it anyway. */
  private closeTopModal(): void {
    if (this.sandbox || this.actScreen || (this.ending && !this.credits?.isOpen) || this.fsm.state === 'intro') return; // they handle Esc themselves
    if (this.goTo?.isOpen) this.closeGoTo();
    else if (this.codex?.isOpen) this.closeCodex();
    else if (this.credits?.isOpen) {
      this.credits.close();
      this.sound.back();
      (this.ending ?? this.title)?.focus();
      this.hooks.screen = this.ending ? 'ending' : 'title';
    } else if (this.systemCheck?.isOpen) {
      this.systemCheck.close();
      this.sound.back();
      this.title?.focus();
      this.hooks.screen = 'title';
    }
  }

  /** A codex, sandbox, credits, system check, act-complete screen or the intro has the keyboard. */
  private modalOpen(): boolean {
    return !!(this.goTo?.isOpen || this.codex?.isOpen || this.sandbox || this.credits?.isOpen || this.systemCheck?.isOpen || this.actScreen || this.ending || this.fsm.state === 'intro');
  }

  /** Redraws the ops floor's operations board from the game. */
  private refreshOpsBoard(): void {
    if (!this.game || !this.explore?.ready) return;
    const r = buildCodexData(this.game).record;
    // the board follows the act you are in: the next one's list once this one is done
    const act = ACTS.find((a) => r.missions.some((m) => m.actId === a.id && m.status !== 'complete')) ?? ACTS.at(-1)!;
    this.explore.setOpsBoard(r.missions.filter((m) => m.actId === act.id).map((m) => ({ title: m.title, status: m.status })), r.rank, r.xp, act.name);
  }

  private refreshDiagnostics(): void {
    if (!this.systemCheck) return;
    const r = this.collectReport();
    const rows: DiagRow[] = [
      {
        id: 'gpu',
        label: 'Graphics',
        chip: r.software ? { kind: 'bad', text: 'SOFTWARE' } : { kind: 'ok', text: r.webgl2 ? 'WEBGL 2' : 'WEBGL 1' },
        value: shortRenderer(r.renderer),
      },
      { id: 'preset', label: 'Quality preset', chip: { kind: 'ok', text: r.preset.toUpperCase() }, value: r.presetSource === 'auto' ? 'chosen automatically' : `from ${r.presetSource}` },
      {
        id: 'fps',
        label: 'Frame rate',
        chip: r.avgFps >= 30 ? { kind: 'ok', text: 'SMOOTH' } : r.avgFps >= 20 ? { kind: 'warn', text: 'LOW' } : { kind: 'bad', text: 'SLOW' },
        value: `${r.avgFps.toFixed(0)} fps average for the view behind this menu — not a benchmark (pause menu → Run benchmark)`,
      },
      {
        id: 'storage',
        label: 'Save storage',
        chip: r.storage ? { kind: 'ok', text: 'OK' } : { kind: 'warn', text: 'BLOCKED' },
        value: r.storage ? 'progress can be saved in this browser' : 'progress would be lost on reload',
      },
      {
        id: 'pointer',
        label: 'Mouse capture',
        chip:
          r.pointerLock === 'locked' ? { kind: 'ok', text: 'OK' } : r.pointerLock === 'not tested' ? { kind: 'wait', text: 'UNTESTED' } : { kind: 'bad', text: 'BLOCKED' },
        value: r.pointerLock === 'not tested' ? 'press “Test mouse capture”' : r.pointerLock === 'locked' ? 'first-person look will work here' : 'first-person look needs the local build here',
      },
    ];
    this.systemCheck.setRows(rows);
  }

  private async runPointerTest(btn: HTMLButtonElement): Promise<void> {
    this.sound.confirm();
    btn.disabled = true;
    this.systemCheck?.setStatus('Requesting mouse capture… press Esc if your cursor disappears.');
    this.pointerResult = await testPointerLock(document.body);
    btn.disabled = false;
    this.systemCheck?.setStatus(
      this.pointerResult === 'locked' ? 'Mouse capture works in this view.' : 'Mouse capture is blocked in this view. The downloaded build will be needed for first-person play.',
    );
    this.refreshDiagnostics();
  }

  private leaveBoot(): void {
    if (this.fsm.state === 'boot') this.fsm.go('title');
    this.fsm.go('location');
    this.boot?.dispose();
    this.boot = null;
    this.corridor?.dispose();
    this.corridor = null;
  }

  /** ?scene=hideout: straight into play (the new-game intro first with &intro). */
  private async enterHideout(newGame = false, intro = false): Promise<void> {
    if (!this.handle || this.explore || this.styleFrame) return;
    this.sound.unlock();
    this.sound.confirm();
    if (this.fsm.state === 'boot') this.fsm.go('title');
    this.boot?.dispose();
    this.boot = null;
    this.corridor?.dispose();
    this.corridor = null;
    this.host.querySelector('.np-screenfx')?.classList.add('is-play');
    this.showLoading();
    const ok = await this.prepareGame(newGame || new URLSearchParams(location.search).has('new'), (f) => this.setLoading(f));
    if (!ok) {
      this.setLoading(0, 'Could not load the game world. Check the console (F12) and reload.');
      return;
    }
    this.hideLoading();
    if (intro) await this.playIntro();
    else this.beginPlay();
  }

  /** Opens the game (the last save, or a new one) and loads the location the player is in. */
  private async prepareGame(newGame: boolean, onProgress: (f: number) => void): Promise<boolean> {
    if (!this.handle || this.explore || this.styleFrame) return false;
    const game = this.visit ? this.openVisit() : this.openGame(newGame);
    this.audio.voices.max = PRESETS[this.preset].maxVoices;
    this.resume();
    try {
      await this.loadLocation(game.location, game.place ? { ...game.place, doors: game.doors } : null, onProgress);
      window.addEventListener('pagehide', () => this.autosave('page closed'));
      return true;
    } catch (err) {
      console.error('[neon] failed to load the location', err);
      this.hooks.errors.push(String(err));
      return false;
    }
  }

  /** Builds the first-person controller for a location, with its terminals and mission flow. */
  private async loadLocation(id: LocationId, resume: ResumePoint | null, onProgress: (f: number) => void): Promise<void> {
    const game = this.game!;
    const explore = new ExploreController(LOCATIONS[id], this.host, this.handle!.renderer, PRESETS[this.preset], this.gpu, this.settings, this.systemReduced, this.sound, this.audio, {
      onTerminal: (item) => this.flow?.useConsole(item),
      onPause: () => this.openPause(),
      describe: (item) => ({ hideout: describeInteractable, datacenter: describeDataCenter, security: describeSecurity, network: describeNetwork, mainframe: describeMainframe })[id](item, this.worldView(game)),
      onAction: (item) => {
        const to = PASSAGES[item];
        if (to) void this.travel(to);
        else if (item === 'ops_board') this.openCodex('record', 'location');
        else if (item === 'mf_heart' && game.world.has('tower-morning')) this.showEnding(true);
        else this.flow?.worldAction(item);
      },
      onRead: (item) => {
        if (game.recordRead(item) && LORE.some((l) => 'read' in l.unlock && l.unlock.read === item)) this.explore?.toast('New codex entry', 'info');
        this.celebrate();
      },
      onRoom: (room) => game.rooms.add(room),
      onLook: (item) => {
        const feat = SIGHTS[item];
        if (feat) this.notice(feat);
      },
    });
    this.explore = explore;
    this.hooks.explore = explore.hooks;
    await explore.load(resume, onProgress);
    this.hooks.frame = explore.stats;
    if (!this.flow) {
      this.flow = new MissionFlow(this.host, game, this.sound, this.reducedMotion, this.flowHost(), this.settings.termFont, (px) => this.keepFontSize(px));
      this.hooks.game!.flow = this.flow.hooks;
    }
    void (this.offlineStarted ??= offline.start()); // after the first place, so as not to compete with it
    this.flow.init(); // shows the world reactions already earned, and the objective
    this.refreshOpsBoard();
  }

  private keepFontSize(px: number): void {
    this.settings = { ...this.settings, termFont: px };
    saveSettings(this.settings);
  }

  /**
   * Walks through the door to another location. The old one is taken out of memory before
   * the new one loads: with 4 GB of RAM and shared graphics memory, only one fits comfortably.
   * The game is saved on both sides; if the new location can't load, a reload returns to the old.
   */
  private async travel(to: LocationId): Promise<void> {
    const from = this.explore;
    const game = this.game;
    if (from && !navigator.onLine && !(await offline.hasPlace(to, this.preset === 'low'))) {
      this.sound.error();
      from.toast('You’re offline, and that place isn’t saved on this computer yet', 'info');
      return;
    }
    if (this.travelling || !from || !game || this.fsm.state !== 'location' || game.location === to) return;
    if (this.flow?.debriefDue) {
      this.sound.error();
      from.toast('Wait: a transmission is coming in', 'info');
      return;
    }
    this.autosave('leaving');
    this.travelling = true;
    this.hooks.travel!.busy = true;
    const lit = from.flashlightOn;
    from.playPassage();
    from.setActive(false);
    let failed = false;
    await transition(this.host, this.reducedMotion, async () => {
      this.showLoading(to);
      const here = from.resumePoint();
      game.doors = keepOtherDoors(game.doors, from.doorIds, here.doors);
      from.dispose();
      this.explore = null;
      releaseSurfaceTextures();
      const { textures, geometries } = this.handle!.renderer.info.memory;
      this.hooks.travel!.left = { textures, geometries }; // what the old location left on the graphics card (tests)
      const { x, z, yaw } = LOCATIONS[to].arrivalFrom?.[game.location] ?? LOCATIONS[to].arrival;
      try {
        await this.loadLocation(to, { x, z, yaw, doors: game.doors }, (f) => this.setLoading(f));
        game.location = to;
        this.hideLoading();
      } catch (err) {
        failed = true;
        console.error('[neon] failed to load the location', err);
        this.hooks.errors.push(String(err));
        this.setLoading(0, 'Could not load what is behind this door. Reload the page to go back to your last save.');
      }
    });
    this.travelling = false;
    this.hooks.travel!.busy = false;
    if (failed || !this.explore) return;
    this.hooks.travel!.trips++;
    const now = this.explore as ExploreController;
    now.skipControls();
    now.setActive(true);
    now.requestLook(); // allowed without a new click where the browser remembers the last capture
    if (lit) now.setFlashlight(true, false);
    this.autosave('arrived');
  }

  /** The style frame (fixed camera, mockups), now built from the full Hideout. */
  private async enterStyleFrame(): Promise<void> {
    if (!this.handle || this.styleFrame || this.explore) return;
    this.leaveBoot();
    const benchSeconds = Number(new URLSearchParams(location.search).get('bench')) || 30;
    this.styleFrame = new StyleFrameController(this.host, this.handle.renderer, PRESETS[this.preset], this.gpu, this.reducedMotion, benchSeconds);
    this.resume();
    try {
      await this.styleFrame.load('./models/hideout');
      this.hooks.frame = this.styleFrame.stats;
    } catch (err) {
      console.error('[neon] failed to load the Hideout', err);
      this.hooks.errors.push(String(err));
    }
  }

  // ---------------------------------------------------------------- game and saves
  /** ?scene=datacenter, security, network or mainframe: the acts before it finished, standing there. Never saved. */
  private openVisit(): GameSession {
    const game = GameSession.fresh();
    game.finishAct(0);
    for (const f of ['breaker-c-reset', 'hatch-opened']) game.world.add(f);
    const visit = this.visit ?? 'datacenter';
    if (visit !== 'datacenter') {
      game.finishAct(1);
      for (const f of ['tape-taken', 'valve-closed', 'relay-taken']) game.world.add(f);
    }
    if (visit === 'network' || visit === 'mainframe') {
      game.finishAct(2);
      game.world.add('ring-taken');
    }
    if (visit === 'mainframe') {
      game.finishAct(3);
      game.world.add('swan-unfolded');
    }
    game.location = visit;
    this.game = game;
    this.freshWorld = false;
    this.hooks.game = { slot: 0, xp: 0, missions: {}, lastSave: null, loadNote: 'Visiting: nothing here is saved' };
    this.hooks.travel = { busy: false, trips: 0, visit: true, left: null };
    this.refreshGameHooks();
    return game;
  }

  /** Continue the last save, or start a new game (into the first empty slot, else the oldest). */
  private openGame(newGame: boolean): GameSession {
    // "new" is a one-time instruction: drop it from the address so a reload continues this game
    const url = new URL(location.href);
    if (url.searchParams.has('new')) {
      url.searchParams.delete('new');
      history.replaceState(history.state, '', url.toString());
    }
    let note = '';
    let game: GameSession | null = null;
    const last = lastSlot(this.saves);
    this.freshWorld = newGame || !last;
    if (!newGame && last) {
      try {
        game = GameSession.fromSave(readSlot(this.saves, last)!);
        this.slot = last;
      } catch (err) {
        note = `Save slot ${last} could not be loaded (${err instanceof SaveError ? err.message : 'damaged'}). It was kept; this is a new game in another slot.`;
        this.freshWorld = true;
      }
    }
    if (!game) {
      game = GameSession.fresh();
      const sums = summaries(this.saves, (id) => id);
      const empty = SLOTS.find((s, i) => !sums[i] && s !== last);
      const oldest = [...SLOTS].filter((s) => s !== last).sort((a, b) => (sums[a - 1]?.savedAt ?? '').localeCompare(sums[b - 1]?.savedAt ?? ''))[0]!;
      this.slot = newGame || note ? (empty ?? oldest) : (last ?? 1);
      if (!last && !newGame) this.slot = 1;
    }
    this.game = game;
    this.hooks.travel = { busy: false, trips: 0, visit: false, left: null };
    this.hooks.game = { slot: this.slot, xp: game.xp, missions: {}, lastSave: null, loadNote: note };
    this.refreshGameHooks();
    return game;
  }

  /** What the world's interactables need to know about the game (texts change as the act goes on). */
  private worldView(game: GameSession): WorldView {
    const a = game.active();
    return { flags: game.world, active: a ? { id: a.def.id, objective: a.p.current } : null, overrideWritten: game.machine.vfs.exists('/srv/hatch/override') };
  }

  private flowHost() {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const app = this;
    return {
      get state() {
        return app.fsm.state;
      },
      go: (st: AppStateId) => {
        if (app.fsm.state !== st) app.fsm.go(st);
        this.hooks.terminalOpen = st === 'terminal';
      },
      setWorldActive: (on: boolean) => {
        app.explore?.setActive(on);
        app.dimWorld(!on);
      },
      autosave: (reason: string) => app.autosave(reason),
      react: (flag: string, animate: boolean) => app.explore?.react(flag, animate),
      setObjective: (o: { title: string; text: string; index: number; total: number } | null) => app.explore?.setObjective(o),
      toast: (text: string, kind?: 'good' | 'info') => app.explore?.toast(text, kind),
      reacting: () => app.explore?.reacting ?? false,
      actComplete: (act: Act) => app.showActComplete(act),
      ranCommand: () => app.celebrate(),
    };
  }

  /** Something that earns an achievement by itself. */
  private notice(feat: string): void {
    this.game?.feats.add(feat);
    this.celebrate();
  }

  /** Shows the achievements earned since the last time, and keeps them. A visit earns none. */
  private celebrate(save = true): void {
    if (!this.game || this.visit) return;
    const fresh = collect(this.game);
    if (!fresh.length) return;
    this.achievements ??= new AchievementNotice(this.host, () => !this.sandbox && (!!this.ending || this.travelling || !!this.goTo?.isOpen || !['location', 'terminal'].includes(this.fsm.state)), () => this.sound.achievement());
    // a save from before there were any: one card for all
    if (fresh.length > 3) this.achievements.show(`${fresh.length} are yours already`, 'For what you’ve done so far. They’re in the codex.');
    else for (const a of fresh) this.achievements.show(a.title, a.text);
    // on the title screen there may be no game begun yet: the next save has it
    if (save && this.fsm.state !== 'title') this.autosave('achievement');
  }

  /** Saves the whole game to the current slot. Returns false if it could not be written. */
  private autosave(reason: string): boolean {
    if (!this.game || !this.explore?.ready || this.leaving || this.visit || this.travelling) return false;
    const r = this.explore.resumePoint();
    this.game.doors = keepOtherDoors(this.game.doors, this.explore.doorIds, r.doors);
    this.celebrate(false);
    let bytes: number;
    try {
      bytes = writeSlot(this.saves, this.slot, this.game.toSave({ x: r.x, z: r.z, yaw: r.yaw }, this.game.doors));
    } catch (err) {
      console.error('[neon] save failed', err);
      this.hooks.errors.push(`save failed: ${String(err)}`);
      return false;
    }
    if (this.hooks.game) this.hooks.game.lastSave = { reason, bytes };
    this.freshWorld = false;
    this.refreshGameHooks();
    this.refreshOpsBoard();
    if (reason !== 'page closed' && reason !== 'hint' && reason !== 'title' && reason !== 'leaving' && reason !== 'achievement' && reason !== 'graphics lost') this.explore.toast(reason === 'manual' ? `Saved to slot ${this.slot}` : 'Progress saved', 'info');
    return true;
  }

  private refreshGameHooks(): void {
    const g = this.game;
    const h = this.hooks.game;
    if (!g || !h) return;
    h.slot = this.slot;
    h.xp = g.xp;
    h.missions = Object.fromEntries([...g.missions].map(([id, p]) => [id, { status: p.status, current: p.current }]));
  }

  private exportSlot(slot: Slot): void {
    const text = this.saves.get(`save:${slot}`);
    if (!text) return;
    let name = 'neon-protocol-save.json';
    try {
      name = exportName(parseSave(text));
    } catch {
      /* keep the plain name */
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    this.pauseMenu?.renderSlots(`Exported slot ${slot} as ${name}.`);
  }

  /** Checks a save file completely before it replaces anything. */
  private async importSave(file: File): Promise<string> {
    if (file.size > 400 * 1024) return 'That file is too large to be a NEON PROTOCOL save.';
    try {
      const data = parseSave(await file.text());
      GameSession.fromSave(data); // throws if any part is damaged
      writeSlot(this.saves, this.slot, data);
      this.leaving = true; // nothing may save over the imported file before the reload
    } catch (err) {
      return err instanceof SaveError ? err.message : 'That file could not be read as a save.';
    }
    window.setTimeout(() => this.reloadIntoHideout(), 600);
    return '';
  }

  /** Reload into the Hideout (continuing whichever slot is now the last used). */
  private reloadIntoHideout(extra: Record<string, string> = {}): void {
    this.reloadTo({ scene: 'hideout', ...extra });
  }

  /** Reloads the page with these URL options (one-time options like new/intro are dropped first). */
  private reloadTo(params: Record<string, string>): void {
    this.leaving = true;
    const url = new URL(location.href);
    for (const k of ['quality', 'new', 'intro', 'scene']) url.searchParams.delete(k);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    location.replace(url.toString());
  }

  private showLoading(to: LocationId = this.visit ?? this.savedLocation()): void {
    const name = LOCATIONS[to].name;
    const bar = h('div', { class: 'sf-loading__bar' });
    const note = h('div', { class: 'sf-loading__note' }, `Loading: ${name}`);
    this.loadingEl = h('div', { class: 'sf-loading', role: 'status' }, h('div', { class: 'sf-loading__title' }, name), h('div', { class: 'sf-loading__track' }, bar), note);
    this.host.append(this.loadingEl);
  }

  /** Where the save about to be loaded is (for the loading screen). */
  private savedLocation(): LocationId {
    const last = lastSlot(this.saves);
    if (!last || new URLSearchParams(location.search).has('new')) return 'hideout';
    try {
      return readSlot(this.saves, last)?.location ?? 'hideout';
    } catch {
      return 'hideout';
    }
  }

  private setLoading(fraction: number, message?: string): void {
    const bar = this.loadingEl?.querySelector<HTMLElement>('.sf-loading__bar');
    if (bar) bar.style.width = `${Math.max(3, Math.round(fraction * 100))}%`;
    const note = this.loadingEl?.querySelector('.sf-loading__note');
    if (note && message) note.textContent = message;
  }

  private hideLoading(): void {
    const el = this.loadingEl;
    this.loadingEl = null;
    if (!el) return;
    el.classList.add('is-done');
    window.setTimeout(() => el.remove(), 700);
  }

  // ---------------------------------------------------------------- pause menu
  private openPause(): void {
    if (!this.explore || this.fsm.state !== 'location') return;
    this.fsm.go('paused');
    this.explore.setActive(false);
    this.pauseMenu?.dispose(); // made anew each time: the settings may have been changed elsewhere (title, terminal)
    this.pauseMenu = new PauseMenu(this.host, this.settings, this.preset, {
      onResume: () => this.closePause(true),
      onChange: (s) => this.applySettings(s),
        offline: this.offlineActions(),
      onQuality: (id) => this.setQuality(id),
      onBenchmark: () => {
        this.closePause(false);
        this.explore?.startBenchmark(Number(new URLSearchParams(location.search).get('bench')) || 30);
      },
      slots: () => {
        const sums = summaries(this.saves, (id) => this.game?.def(id)?.title ?? id);
        return SLOTS.map((slot, i) => ({ slot, summary: sums[i] ?? null, current: slot === this.slot }));
      },
      onGoTo: () => {
        this.closePause(false);
        this.openGoTo();
      },
      onSaveTo: (slot) => {
        if (this.visit) return this.pauseMenu?.renderSlots('This is a visit: nothing here is saved. Start the game normally to play and save.');
        this.slot = slot as Slot;
        const ok = this.autosave('manual');
        this.pauseMenu?.renderSlots(ok ? `Saved to slot ${slot}. The game now saves there.` : 'Could not save: this browser is blocking storage.');
      },
      onLoad: (slot) => {
        writeSetting('save:last', String(slot));
        this.reloadIntoHideout();
      },
      onExport: (slot) => this.exportSlot(slot as Slot),
      onImport: (file) => this.importSave(file),
      onNewGame: () => {
        this.autosave('manual');
        this.reloadIntoHideout({ new: '1', intro: '1' });
      },
      onQuit: () => {
        if (this.visit) return this.reloadTo({ scene: 'title' }); // back to the player's own game
        this.autosave('title');
        this.pauseMenu?.close();
        this.dimWorld(false);
        this.hooks.paused = false;
        this.fsm.go('title');
        void transition(this.host, this.reducedMotion, () => {
          this.explore?.setTitleView(true);
          this.showTitle();
        });
      },
      onCodex: () => {
        this.pauseMenu?.close();
        this.openCodex('commands', 'pause');
      },
      onMove: () => this.sound.move(),
    });
    this.pauseMenu.open();
    this.dimWorld(true);
    this.pausedAt = performance.now();
    this.hooks.paused = true;
  }

  /** `capture`: ask for the mouse again (only works from a click or key press). */
  private closePause(capture: boolean): void {
    if (this.fsm.state !== 'paused') return;
    this.pauseMenu?.close();
    this.dimWorld(false);
    this.fsm.go('location');
    this.explore?.setActive(true);
    if (capture) this.explore?.requestLook();
    this.hooks.paused = false;
  }

  /** Darkens the 3D view behind the terminal and the pause menu. */
  private dimWorld(on: boolean): void {
    this.handle?.renderer.domElement.classList.toggle('is-dimmed', on);
  }

  /** What the settings change for every screen at once: motion, contrast, text size (styles/base.css, tokens.css). */
  private applyLook(): void {
    const root = document.documentElement;
    const s = this.settings;
    root.classList.toggle('np-reduced', wantsReducedMotion(s, this.systemReduced));
    root.classList.toggle('np-full', s.motion === 'full');
    root.classList.toggle('np-contrast', s.contrast || this.systemContrast);
    root.style.setProperty('--np-ui', String(s.uiScale));
  }

  private applySettings(s: Settings): void {
    this.settings = s;
    saveSettings(s);
    this.applyLook();
    this.audio.setVolumes(s);
    this.explore?.applySettings(s);
    this.terminal?.setFontSize(s.termFont);
    this.flow?.setFontSize(s.termFont);
  }

  private setQuality(id: QualityPresetId): void {
    writeSetting('quality', id);
    this.autosave('quality change'); // the reload continues from this save: same place, same files
    if (this.visit) this.reloadTo({ scene: this.visit });
    else this.reloadIntoHideout();
  }

  /** Location → terminal. The 3D view stops rendering while the terminal is open. */
  private openTerminal(canLeave: boolean): void {
    if (!this.terminal) {
      const machine = buildMachine(NULL_OPS, runningClock(HIDEOUT_START, () => Date.now()));
      const shell = new Shell(new Session(machine, 1000));
      this.terminal = new TerminalView(this.host, shell, {
        title: `${machine.hostname} // ops terminal`,
        banner: loginBanner(machine.vfs.readFile('/etc/motd', undefined, { peek: true })),
        onExit: canLeave ? () => this.closeTerminal() : undefined,
        sound: { key: () => this.sound.key(), enter: () => this.sound.enter(), error: () => this.sound.error() },
        fontSize: this.settings.termFont,
        onFontSize: (px) => {
          this.settings = { ...this.settings, termFont: px };
          saveSettings(this.settings);
        },
      });
    }
    this.sound.unlock();
    this.explore?.setActive(false);
    this.fsm.go('terminal');
    this.dimWorld(true);
    this.styleFrame?.setPaused(true);
    this.terminal.open();
    this.hooks.terminalOpen = true;
  }

  private closeTerminal(): void {
    if (!this.terminal?.isOpen || this.fsm.state !== 'terminal') return;
    this.terminal.close();
    this.dimWorld(false);
    this.fsm.go('location');
    this.styleFrame?.setPaused(false);
    this.explore?.setActive(true);
    this.hooks.terminalOpen = false;
  }

  private cycleQuality(): void {
    const order: QualityPresetId[] = ['low', 'medium', 'high'];
    this.preset = order[(order.indexOf(this.preset) + 1) % order.length] ?? 'low';
    this.presetSource = 'saved';
    writeSetting('quality', this.preset);
    this.sound.confirm();
    // Lights, particles and antialiasing are fixed at scene creation, so reload for a clean apply.
    this.systemCheck?.setStatus(`Quality set to ${PRESETS[this.preset].label}. Reloading to apply…`);
    const url = new URL(location.href);
    url.searchParams.delete('quality');
    if (this.styleFrame) url.searchParams.set('scene', 'opsfloor');
    url.searchParams.delete('new');
    url.searchParams.delete('intro');
    if (this.explore) {
      url.searchParams.set('scene', this.fsm.state === 'title' ? 'title' : this.visit ?? 'hideout');
      this.autosave(this.fsm.state === 'title' ? 'title' : 'quality change');
    }
    window.setTimeout(() => location.replace(url.toString()), 700);
  }

  private toggleSound(): void {
    this.sound.unlock();
    this.sound.setMuted(!this.sound.muted);
    writeSetting('muted', this.sound.muted ? '1' : '0');
    this.systemCheck?.setSoundLabel(this.sound.muted);
    this.sound.confirm();
    this.bus.emit('audio:muted', { muted: this.sound.muted });
  }

  private async copyReport(): Promise<void> {
    const text = formatReport(this.collectReport());
    let ok: boolean;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      ok = false;
    }
    if (!ok) {
      // Fallback for embedded views without clipboard permission.
      const ta = h('textarea', { 'aria-label': 'System report' });
      ta.value = text;
      ta.style.cssText = 'position:fixed;left:-9999px;top:0';
      document.body.append(ta);
      ta.select();
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }
      ta.remove();
    }
    this.sound.confirm();
    this.systemCheck?.setStatus(ok ? 'Report copied.' : 'Copy was blocked here. Press F3 for the numbers, or use the local build.');
    if (!ok) console.info(text);
  }

  // ---------------------------------------------------------------- input / perf
  private onKey(e: KeyboardEvent): void {
    if (this.travelling) return; // between locations: nothing to pause or close
    if (e.key === 'F3') {
      e.preventDefault();
      this.togglePerf();
    } else if ((e.key === 'm' || e.key === 'M') && this.fsm.state !== 'boot' && !this.sandbox) {
      this.toggleSound();
    } else if (this.modalOpen()) {
      // those screens handle their own keys; Esc reaches here only if the focus slipped outside them
      if (e.key === 'Escape') this.closeTopModal();
    } else if (this.fsm.state === 'dialog' && this.flow?.key(e)) {
      return;
    } else if (e.code === 'KeyG' && this.fsm.state === 'location' && this.explore && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      this.openGoTo();
    } else if (e.key === 'Escape' && this.explore) {
      if (this.fsm.state === 'location' && !this.explore.handleEscape()) this.openPause();
      else if (this.fsm.state === 'paused' && performance.now() - this.pausedAt > 300) this.pauseMenu?.back();
      else if (this.fsm.state === 'title' && this.titleMenu?.isOpen) this.titleMenu.back();
    } else if ((e.key === 'q' || e.key === 'Q') && this.styleFrame && !e.repeat) {
      this.cycleQuality();
    } else if ((e.key === 't' || e.key === 'T') && this.styleFrame?.ready && this.fsm.state === 'location' && !e.repeat) {
      e.preventDefault();
      this.openTerminal(true);
    }
  }

  private togglePerf(): void {
    if (this.perfEl) {
      this.perfEl.remove();
      this.perfEl = null;
      return;
    }
    this.perfEl = h('div', { class: 'np-perf', 'aria-hidden': 'true' });
    this.host.append(this.perfEl);
    this.updatePerf();
  }

  private updatePerf(): void {
    if (!this.perfEl || !this.handle) return;
    const info = this.handle.renderer.info;
    const mem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
    this.perfEl.textContent = [
      `${this.stats.averageFps().toFixed(0)} fps  (1% low ${this.stats.onePercentLowFps().toFixed(0)})`,
      `draw calls ${info.render.calls}  tris ${info.render.triangles}`,
      `textures ${info.memory.textures}  geometries ${info.memory.geometries}`,
      `preset ${this.preset}  px ratio ${this.handle.renderer.getPixelRatio().toFixed(2)}`,
      mem ? `js heap ${(mem.usedJSHeapSize / 1048576).toFixed(0)} MB` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  // ---------------------------------------------------------------- helpers
  private pickInitialPreset(): QualityPresetId {
    const fromUrl = new URLSearchParams(location.search).get('quality');
    if (isPresetId(fromUrl)) {
      this.presetSource = 'url';
      return fromUrl;
    }
    const saved = readSetting('quality');
    if (isPresetId(saved)) {
      this.presetSource = 'saved';
      return saved;
    }
    this.presetSource = 'auto';
    return 'low'; // refined once the GPU is known
  }

  private deviceMemory(): number | null {
    const m = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    return typeof m === 'number' ? m : null;
  }

  private collectReport(): SystemReport {
    const g = this.gpu;
    let embedded: boolean;
    try {
      embedded = window.self !== window.top;
    } catch {
      embedded = true;
    }
    return {
      build: BUILD_LABEL,
      userAgent: navigator.userAgent,
      renderer: g?.renderer ?? 'unknown',
      vendor: g?.vendor ?? 'unknown',
      webgl2: g?.webgl2 ?? false,
      software: g?.software ?? false,
      integrated: g?.integrated ?? false,
      maxTextureSize: g?.maxTextureSize ?? 0,
      screen: `${window.screen.width}x${window.screen.height}`,
      devicePixelRatio: window.devicePixelRatio,
      deviceMemoryGb: this.deviceMemory(),
      cpuCores: navigator.hardwareConcurrency || null,
      preset: this.preset,
      presetSource: this.presetSource,
      view: this.explore ? `the live ${LOCATIONS[this.explore.hooks.location].name} behind the menu` : 'no 3D view',
      avgFps: this.stats.averageFps(),
      lowFps: this.stats.onePercentLowFps(),
      storage: storageAvailable(),
      pointerLock: this.pointerResult,
      embedded,
    };
  }

  /** Without WebGL the terminal still works: offer it from the error panel. */
  private terminalFallbackButton(): HTMLButtonElement {
    const btn = h('button', { class: 'np-btn np-btn--primary', type: 'button' }, 'Open the terminal anyway');
    btn.addEventListener('click', () => {
      btn.closest('.fatal')?.remove();
      window.addEventListener('keydown', (e) => this.onKey(e));
      if (this.fsm.state === 'boot') this.fsm.go('title');
      if (this.fsm.state === 'title') this.fsm.go('location');
      this.openTerminal(false);
    });
    return btn;
  }

  /**
   * The system can take the graphics card away (too little memory, a driver that restarts). three.js draws everything again
   * when it comes back; until then there is only black, so say what is going on, and save.
   */
  private watchGraphics(canvas: HTMLCanvasElement): void {
    let note: HTMLElement | null = null;
    let timer = 0;
    canvas.addEventListener('webglcontextlost', () => {
      this.autosave('graphics lost');
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const again = h('button', { class: 'np-btn np-btn--primary', type: 'button' }, 'Reload the game');
        again.addEventListener('click', () => location.reload());
        note?.remove();
        note = h('section', { class: 'fatal np-panel', role: 'alert' }, h('h1', {}, 'THE PICTURE IS GONE'), h('p', {}, 'The graphics card has stopped for a moment, often because memory ran low. The picture usually comes back by itself.'), h('p', {}, 'If it doesn’t, reload: your progress is saved. Closing other tabs and the Low quality setting help.'), again);
        this.host.append(note);
      }, 700);
    });
    canvas.addEventListener('webglcontextrestored', () => {
      window.clearTimeout(timer);
      note?.remove();
      note = null;
    });
  }

  private showFatal(err: unknown): void {
    console.error('[neon] WebGL unavailable', err);
    this.hooks.errors.push(String(err));
    this.host.append(
      h(
        'section',
        { class: 'fatal np-panel', role: 'alert' },
        h('h1', {}, 'NO GRAPHICS LINK'),
        h('p', {}, 'Your browser could not start WebGL, which NEON PROTOCOL needs.'),
        h('p', {}, 'Try: update your browser; enable hardware acceleration in its settings; check chrome://gpu (Chrome) or about:support (Firefox).'),
        h('p', {}, 'The terminal does not need 3D graphics, so you can still practise Linux:'),
        this.terminalFallbackButton(),
      ),
    );
  }
}

/**
 * One list of open doors covers every location (ids never clash): replaces the part that belongs
 * to the location the player is in and keeps the others as they were left.
 */
export function keepOtherDoors(all: readonly string[], here: readonly string[], openHere: readonly string[]): string[] {
  const mine = new Set(here);
  return [...all.filter((d) => !mine.has(d)), ...openHere];
}
