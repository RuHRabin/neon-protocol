/**
 * Interface sounds on the audio engine's "ui" bus. All synthesized: no files, nothing to license.
 *
 * Redesigned in v0.0.7 after play-testing ("the clicking needs improvements"): the old ticks were
 * a bare 2.2 kHz square wave (buzzy); now every click is a short filtered noise transient with a
 * soft sine body and a little random variation, so repeated clicks don't sound machine-identical.
 * Measured with tools/audio/render.mts (levels, clicks, high-frequency share).
 */
import { AudioEngine } from './audio';

export class UiSound {
  constructor(readonly engine: AudioEngine) {}

  get muted(): boolean {
    return this.engine.muted;
  }

  get started(): boolean {
    return this.engine.started;
  }

  /** Call from a user gesture (click / key). Safe to call repeatedly. */
  unlock(): void {
    this.engine.unlock();
  }

  setMuted(muted: boolean): void {
    this.engine.setMuted(muted);
  }

  private vary(spread = 0.08): number {
    return 1 - spread + Math.random() * spread * 2;
  }

  /** Boot-log line and reading: a soft data blip. */
  tick(): void {
    const e = this.engine;
    const k = this.vary();
    e.tone({ bus: 'ui', freq: 1320 * k, duration: 0.05, gain: 0.07, attack: 0.002, priority: 0.5 });
    e.burst({ bus: 'ui', filter: 'bandpass', freq: 2600 * k, q: 1.6, duration: 0.018, gain: 0.05, attack: 0.002, priority: 0.5, reverb: 0 });
  }

  /** A terminal key press: a muted mechanical "tock". */
  key(): void {
    const e = this.engine;
    const k = this.vary(0.12);
    e.burst({ bus: 'ui', filter: 'bandpass', freq: 1900 * k, q: 1.2, duration: 0.03, gain: 0.11, attack: 0.0015, priority: 0.5, reverb: 0 });
    e.tone({ bus: 'ui', freq: 210 * k, to: 160 * k, duration: 0.035, gain: 0.07, attack: 0.002, priority: 0.5, reverb: 0 });
  }

  /** Enter in the terminal: a deeper key and a quiet acknowledgement blip. */
  enter(): void {
    const e = this.engine;
    e.burst({ bus: 'ui', filter: 'bandpass', freq: 1500, q: 1.2, duration: 0.04, gain: 0.13, attack: 0.0015, priority: 1, reverb: 0 });
    e.tone({ bus: 'ui', freq: 170, to: 120, duration: 0.05, gain: 0.09, attack: 0.002, priority: 1, reverb: 0 });
    e.tone({ bus: 'ui', freq: 880, duration: 0.07, gain: 0.035, delay: 0.03, attack: 0.004, priority: 1 });
  }

  /** Error: two soft falling notes, not a buzz. */
  error(): void {
    const e = this.engine;
    e.tone({ bus: 'ui', freq: 220, to: 196, duration: 0.12, gain: 0.12, type: 'triangle', lowpass: 1400, attack: 0.004, priority: 2 });
    e.tone({ bus: 'ui', freq: 165, to: 147, duration: 0.16, gain: 0.12, type: 'triangle', lowpass: 1200, attack: 0.004, delay: 0.09, priority: 2 });
  }

  /** Two-tone confirm (rounded). */
  confirm(): void {
    const e = this.engine;
    e.tone({ bus: 'ui', freq: 660, duration: 0.1, gain: 0.12, type: 'triangle', lowpass: 2500, attack: 0.004, priority: 2 });
    e.tone({ bus: 'ui', freq: 990, duration: 0.14, gain: 0.1, type: 'triangle', lowpass: 3000, attack: 0.004, delay: 0.07, priority: 2 });
  }

  /** An objective completed: two rising notes, bright but short. */
  objective(): void {
    const e = this.engine;
    e.tone({ bus: 'ui', freq: 587.33, duration: 0.22, gain: 0.1, type: 'triangle', lowpass: 3000, attack: 0.005, priority: 3, reverb: 0.3 });
    e.tone({ bus: 'ui', freq: 880, duration: 0.4, gain: 0.1, type: 'triangle', lowpass: 3200, attack: 0.005, delay: 0.1, priority: 3, reverb: 0.4 });
  }

  /** An achievement: a small high bell with its fifth, quieter than an objective. */
  achievement(): void {
    const e = this.engine;
    e.tone({ bus: 'ui', freq: 1174.66, duration: 0.5, gain: 0.05, type: 'sine', attack: 0.004, priority: 2, reverb: 0.5 });
    e.tone({ bus: 'ui', freq: 1760, duration: 0.7, gain: 0.035, type: 'sine', attack: 0.004, delay: 0.09, priority: 2, reverb: 0.5 });
  }

  /** Mission complete: a short rising arpeggio landing on a full D chord (the sting). */
  missionComplete(): void {
    const e = this.engine;
    [293.66, 349.23, 440, 587.33].forEach((f, i) => e.tone({ bus: 'ui', freq: f, duration: 0.35, gain: 0.09, type: 'triangle', lowpass: 2800, attack: 0.005, delay: i * 0.09, priority: 4, reverb: 0.4 }));
    [146.83, 220, 293.66, 369.99, 440].forEach((f) => e.tone({ bus: 'ui', freq: f, duration: 2.2, gain: 0.05, type: 'triangle', lowpass: 1800, attack: 0.04, delay: 0.38, priority: 4, reverb: 0.6 }));
    e.tone({ bus: 'ui', freq: 73.42, to: 55, duration: 0.8, gain: 0.3, attack: 0.01, delay: 0.38, priority: 4 });
  }

  /** An incoming transmission: a little static, then the link tone. */
  transmission(): void {
    const e = this.engine;
    e.burst({ bus: 'ui', filter: 'bandpass', freq: 1800, q: 0.7, duration: 0.35, gain: 0.08, attack: 0.02, priority: 3 });
    e.tone({ bus: 'ui', freq: 440, duration: 0.12, gain: 0.06, type: 'triangle', lowpass: 2400, delay: 0.3, priority: 3 });
    e.tone({ bus: 'ui', freq: 659.25, duration: 0.2, gain: 0.06, type: 'triangle', lowpass: 2600, delay: 0.42, priority: 3 });
  }

  /**
   * The opening "link established" moment (connecting on the boot screen, opening the terminal):
   * a rising air swell, a D-minor chord blooming in as an arpeggio, a soft sub thump, a high glint.
   */
  connect(): void {
    const e = this.engine;
    e.burst({ bus: 'ui', filter: 'bandpass', freq: 280, sweepTo: 2200, q: 1.4, duration: 1.0, gain: 0.16, attack: 0.5, priority: 3, reverb: 0.4 });
    const notes = [146.83, 220, 293.66, 349.23, 440]; // D3 A3 D4 F4 A4
    notes.forEach((f, i) => {
      e.tone({ bus: 'ui', freq: f, duration: 1.7, gain: 0.055, type: 'triangle', lowpass: 1800, attack: 0.06, delay: 0.32 + i * 0.045, priority: 3, reverb: 0.5 });
    });
    e.tone({ bus: 'ui', freq: 72, to: 44, duration: 0.55, gain: 0.32, attack: 0.008, delay: 0.3, priority: 3, reverb: 0.2 });
    e.tone({ bus: 'ui', freq: 1760, duration: 0.9, gain: 0.022, attack: 0.01, delay: 0.55, priority: 3, reverb: 0.6 });
    e.tone({ bus: 'ui', freq: 2637, duration: 0.7, gain: 0.014, attack: 0.01, delay: 0.62, priority: 3, reverb: 0.6 });
  }

  // ---------------------------------------------------------------- menus
  /** Focus moved to another menu item: a very soft, short tick, quieter than a confirm. */
  move(): void {
    const e = this.engine;
    const k = this.vary(0.04);
    e.tone({ bus: 'ui', freq: 880 * k, duration: 0.035, gain: 0.035, type: 'sine', attack: 0.002, priority: 0.4 });
    e.burst({ bus: 'ui', filter: 'bandpass', freq: 3200 * k, q: 2, duration: 0.012, gain: 0.025, attack: 0.001, priority: 0.4, reverb: 0 });
  }

  /** Closing a page or backing out: a falling two-note, the mirror of confirm. */
  back(): void {
    const e = this.engine;
    e.tone({ bus: 'ui', freq: 740, duration: 0.08, gain: 0.08, type: 'triangle', lowpass: 2400, attack: 0.004, priority: 1.5 });
    e.tone({ bus: 'ui', freq: 494, duration: 0.12, gain: 0.07, type: 'triangle', lowpass: 2000, attack: 0.004, delay: 0.06, priority: 1.5 });
  }

  // ---------------------------------------------------------------- intro
  /** NEXUS's public-channel chime: three clean descending notes over a soft pad. */
  broadcast(): void {
    const e = this.engine;
    [1046.5, 783.99, 659.25].forEach((f, i) => e.tone({ bus: 'ui', freq: f, duration: 0.5, gain: 0.07, type: 'sine', attack: 0.01, delay: i * 0.22, priority: 3 }));
    e.tone({ bus: 'ui', freq: 261.63, duration: 1.6, gain: 0.04, type: 'triangle', lowpass: 1200, attack: 0.3, priority: 2 });
  }

  private staticNode: { gain: GainNode; filter: BiquadFilterNode; src: AudioBufferSourceNode } | null = null;

  /** Radio static, held at a level (0 stops it). Band-limited, never harsh. */
  static(level: number): void {
    const e = this.engine;
    const ctx = e.ctx;
    const out = e.bus('ui');
    if (!ctx || !out) return;
    if (level > 0 && !this.staticNode) {
      const src = e.noiseSource('white');
      if (!src) return;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1100;
      filter.Q.value = 0.9;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(out);
      this.staticNode = { gain, filter, src };
    }
    const n = this.staticNode;
    if (!n) return;
    const t = ctx.currentTime;
    n.gain.gain.setTargetAtTime(0.085 * level, t, 0.08);
    n.filter.frequency.setTargetAtTime(800 + level * 500, t, 0.1); // v0.0.10: was 1200 + 900 × level (10 % highs)
    if (level <= 0) {
      this.staticNode = null;
      n.src.stop(t + 0.6);
    }
  }

  /** Waking in the stairwell: a slow low heartbeat thump and a breath of air. */
  wake(): void {
    const e = this.engine;
    for (const d of [0, 0.9]) {
      e.tone({ bus: 'ui', freq: 62, to: 44, duration: 0.18, gain: 0.22, attack: 0.01, delay: d, priority: 3 });
      e.tone({ bus: 'ui', freq: 58, to: 42, duration: 0.14, gain: 0.14, attack: 0.01, delay: d + 0.22, priority: 3 });
    }
    e.burst({ bus: 'ui', filter: 'lowpass', freq: 600, sweepTo: 300, duration: 1.4, gain: 0.06, attack: 0.5, delay: 0.3, priority: 2, brown: true });
  }
}
