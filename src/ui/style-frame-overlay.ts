/**
 * Style-frame overlay: view switching (clean / HUD mockup / title mockup),
 * the benchmark panel and its report. Mockups are static and labelled as such.
 */
import { h } from './dom';

export type FrameView = 'clean' | 'hud' | 'title';

export interface OverlayActions {
  onBenchmark(): void;
  onCopyBenchmark(): void;
  onView(view: FrameView): void;
}

export class StyleFrameOverlay {
  private root: HTMLElement;
  private tag: HTMLElement;
  private hud: HTMLElement;
  private title: HTMLElement;
  private bench: HTMLElement;
  private benchBody: HTMLElement;
  private benchStatus: HTMLElement;
  private progress: HTMLElement;
  private progressBar: HTMLElement;
  private loading: HTMLElement;
  private loadingBar: HTMLElement;
  view: FrameView = 'clean';

  constructor(parent: HTMLElement, buildLabel: string, presetLabel: string, actions: OverlayActions) {
    // ---- loading screen (shown until the scene is ready)
    this.loadingBar = h('div', { class: 'sf-loading__bar' });
    this.loading = h('div', { class: 'sf-loading', role: 'status' },
      h('div', { class: 'sf-loading__title' }, 'Linking to the Hideout'),
      h('div', { class: 'sf-loading__track' }, this.loadingBar),
    );

    // ---- corner tag + key legend
    this.tag = h('aside', { class: 'sf-tag np-panel' },
      h('div', { class: 'sf-tag__title' }, 'Hideout // Ops floor'),
      h('div', { class: 'sf-tag__sub' }, `Style frame (M1 composition) · ${presetLabel} · ${buildLabel}`),
      h('div', { class: 'sf-tag__sub sf-tag__warn' }, 'Interim code-drawn materials: CC0 scans pending'),
      h('div', { class: 'sf-keys' },
        h('span', {}, h('kbd', {}, '1'), 'clean'), h('span', {}, h('kbd', {}, '2'), 'HUD mockup'),
        h('span', {}, h('kbd', {}, '3'), 'title mockup'), h('span', {}, h('kbd', {}, 'B'), 'benchmark'),
        h('span', {}, h('kbd', {}, 'T'), 'terminal'), h('span', {}, h('kbd', {}, 'F3'), 'performance'),
        h('span', {}, h('kbd', {}, 'Q'), 'quality'),
      ),
    );

    this.hud = this.buildHud();
    this.title = this.buildTitle(buildLabel);

    // ---- benchmark
    this.progressBar = h('div', { class: 'sf-progress__bar' });
    this.progress = h('div', { class: 'sf-progress', 'aria-hidden': 'true' }, h('span', {}, 'Benchmark running'), h('div', { class: 'sf-progress__track' }, this.progressBar));
    this.benchBody = h('pre', { class: 'sf-bench__body' });
    this.benchStatus = h('div', { class: 'diag__status', role: 'status' });
    const again = h('button', { class: 'np-btn', type: 'button' }, 'Run again');
    const copy = h('button', { class: 'np-btn', type: 'button' }, 'Copy report');
    const close = h('button', { class: 'np-btn', type: 'button' }, 'Close');
    again.addEventListener('click', () => actions.onBenchmark());
    copy.addEventListener('click', () => actions.onCopyBenchmark());
    close.addEventListener('click', () => this.hideBenchmark());
    this.bench = h('section', { class: 'sf-bench np-panel', 'aria-label': 'Benchmark result' },
      h('h2', { class: 'diag__title' }, 'Benchmark result'),
      h('p', { class: 'diag__note' }, 'Measured on this computer, in this browser.'),
      this.benchBody,
      h('div', { class: 'diag__actions' }, again, copy, close),
      this.benchStatus,
    );

    this.root = h('div', { class: 'sf' }, this.loading, this.tag, this.hud, this.title, this.progress, this.bench);
    parent.append(this.root);
    window.addEventListener('keydown', (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === '1') actions.onView('clean');
      else if (e.key === '2') actions.onView('hud');
      else if (e.key === '3') actions.onView('title');
      else if (e.key === 'b' || e.key === 'B') actions.onBenchmark();
    });
  }

  setLoading(fraction: number): void {
    this.loadingBar.style.width = `${Math.round(Math.max(0.03, Math.min(1, fraction)) * 100)}%`;
  }

  ready(): void {
    this.loading.classList.add('is-done');
    this.root.classList.add('is-ready');
  }

  setView(view: FrameView): void {
    this.view = view;
    this.root.dataset.view = view;
  }

  setBenchmarkProgress(p: number | null): void {
    this.root.classList.toggle('is-benching', p !== null);
    if (p !== null) this.progressBar.style.width = `${Math.round(p * 100)}%`;
  }

  showBenchmark(report: string): void {
    this.benchBody.textContent = report;
    this.benchStatus.textContent = '';
    this.bench.classList.add('is-open');
  }

  hideBenchmark(): void {
    this.bench.classList.remove('is-open');
  }

  setBenchStatus(text: string): void {
    this.benchStatus.textContent = text;
  }

  // ------------------------------------------------------------------ mockups
  private buildHud(): HTMLElement {
    return h('div', { class: 'mock mock--hud', 'aria-hidden': 'true' },
      h('div', { class: 'mock__label' }, 'HUD mockup — not interactive'),
      h('div', { class: 'hud-obj' },
        h('div', { class: 'hud-obj__op' }, 'Operation 02 · Lights out'),
        h('div', { class: 'hud-obj__goal' }, 'Bring the generator bay back online'),
        h('div', { class: 'hud-obj__step' }, h('span', { class: 'hud-diamond' }), 'Find the breaker config on the bay terminal', h('b', {}, '12 m')),
      ),
      h('div', { class: 'hud-status' },
        h('div', { class: 'hud-status__row' }, h('span', {}, 'Operator · LV 3'), h('span', { class: 'hud-status__xp' }, '340 / 600 XP')),
        h('div', { class: 'hud-xp' }, h('div', { class: 'hud-xp__fill' })),
        h('div', { class: 'hud-status__row hud-status__link' }, h('span', { class: 'hud-dot' }), 'ECHO link stable'),
      ),
      h('div', { class: 'hud-cross' }, h('div', { class: 'hud-cross__ring' }), h('div', { class: 'hud-cross__dot' })),
      h('div', { class: 'hud-prompt' }, h('kbd', {}, 'E'), 'Access ECHO core terminal'),
      h('div', { class: 'hud-toast np-panel' },
        h('div', { class: 'hud-toast__kicker' }, 'New command learned'),
        h('div', { class: 'hud-toast__cmd' }, 'ls -l'),
        h('div', { class: 'hud-toast__desc' }, 'List files with permissions, owner and size'),
      ),
    );
  }

  private buildTitle(buildLabel: string): HTMLElement {
    const item = (label: string, extra?: HTMLElement) =>
      h('li', { class: extra ? 'tm-item tm-item--active' : 'tm-item' }, h('span', { class: 'tm-item__label' }, label), extra ?? null);
    return h('div', { class: 'mock mock--title', 'aria-hidden': 'true' },
      h('div', { class: 'mock__label' }, 'Title screen mockup — not interactive'),
      h('div', { class: 'tm' },
        h('div', { class: 'tm__kicker' }, 'A Null Sector transmission'),
        h('div', { class: 'tm__logo' }, 'NEON ', h('span', {}, 'PROTOCOL')),
        h('ul', { class: 'tm__menu' },
          item('Continue', h('div', { class: 'tm-save' },
            h('div', { class: 'tm-save__where' }, 'Hideout · Op 02 Lights out'),
            h('div', { class: 'tm-save__meta' }, '34 % · 1 h 12 m · today 21:40'),
          )),
          item('New operation'), item('Codex'), item('Settings'), item('Credits'),
        ),
        h('div', { class: 'tm__foot' }, `${buildLabel} · Null Sector secure relay`),
      ),
    );
  }
}
