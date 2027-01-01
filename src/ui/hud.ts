/**
 * In-game HUD for first-person play (ART_BIBLE section 10): crosshair, the [E] prompt with a
 * hold ring, one-line notes, the zone name on entry, the "click to look" hint, a controls card,
 * and a reading panel for notes and boards. Built with textContent only (dom.ts).
 */
import { h } from './dom';

export interface Prompt {
  verb: string;
  label: string;
  /** 0..1 while E is held on a heavy door; undefined otherwise. */
  hold?: number;
}

export class Hud {
  readonly root: HTMLElement;
  private crosshair: HTMLElement;
  private prompt: HTMLElement;
  private promptVerb: HTMLElement;
  private promptLabel: HTMLElement;
  private ring: SVGCircleElement;
  private note: HTMLElement;
  private noteTimer = 0;
  private zone: HTMLElement;
  private zoneName: HTMLElement;
  private zoneTimer = 0;
  private hint: HTMLElement;
  private controls: HTMLElement;
  private reader: HTMLElement;
  private readerTitle: HTMLElement;
  private readerBody: HTMLElement;
  private lastPrompt = '';
  private pulseTimer = 0;
  private objective: HTMLElement;
  private objTitle: HTMLElement;
  private objText: HTMLElement;
  private objCount: HTMLElement;
  private toastEl: HTMLElement;
  private toastTimer = 0;

  constructor(host: HTMLElement, place = 'Underground Hideout') {
    this.crosshair = h('div', { class: 'hud-cross', 'aria-hidden': 'true' });

    const svgNs = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNs, 'svg');
    svg.setAttribute('viewBox', '0 0 36 36');
    svg.setAttribute('class', 'hud-prompt__ring');
    svg.setAttribute('aria-hidden', 'true');
    this.ring = document.createElementNS(svgNs, 'circle');
    for (const [k, v] of Object.entries({ cx: '18', cy: '18', r: '15', pathLength: '100' })) this.ring.setAttribute(k, v);
    svg.append(this.ring);

    this.promptVerb = h('span', { class: 'hud-prompt__verb' });
    this.promptLabel = h('span', { class: 'hud-prompt__label' });
    const key = h('span', { class: 'hud-key' }, 'E');
    const keyWrap = h('span', { class: 'hud-prompt__keywrap' }, key);
    keyWrap.append(svg);
    this.prompt = h('div', { class: 'hud-prompt', role: 'status', 'aria-live': 'polite' }, keyWrap, h('span', { class: 'hud-prompt__text' }, this.promptVerb, this.promptLabel));

    this.note = h('div', { class: 'hud-note', role: 'status', 'aria-live': 'polite' });
    this.zoneName = h('div', { class: 'hud-zone__name' });
    this.zone = h('div', { class: 'hud-zone', role: 'status' }, h('div', { class: 'hud-zone__over' }, place), this.zoneName);
    this.hint = h('div', { class: 'hud-hint' });

    const row = (k: string, v: string) => h('div', { class: 'hud-controls__row' }, h('span', { class: 'hud-key hud-key--wide' }, k), h('span', {}, v));
    this.controls = h(
      'div',
      { class: 'hud-controls np-panel' },
      h('div', { class: 'hud-controls__title' }, 'Controls'),
      row('W A S D', 'move'),
      row('Mouse', 'look around'),
      row('Shift', 'sprint'),
      row('C', 'crouch'),
      row('E', 'use / read'),
      row('G', 'list and go to'),
      row('F', 'flashlight'),
      row('Esc', 'pause and settings'),
    );

    this.readerTitle = h('h2', { class: 'hud-reader__title' });
    this.readerBody = h('div', { class: 'hud-reader__body', 'aria-live': 'polite' });
    this.reader = h(
      'section',
      { class: 'hud-reader np-panel', role: 'dialog', 'aria-modal': 'false', 'aria-label': 'Reading' },
      this.readerTitle,
      this.readerBody,
      h('div', { class: 'hud-reader__close' }, 'Press E or Esc to close'),
    );

    this.objTitle = h('div', { class: 'hud-objective__title' });
    this.objCount = h('span', { class: 'hud-objective__count' });
    this.objText = h('div', { class: 'hud-objective__text' });
    this.objective = h('div', { class: 'hud-objective', role: 'status', 'aria-live': 'polite' }, h('div', { class: 'hud-objective__head' }, h('span', { class: 'hud-diamond', 'aria-hidden': 'true' }), this.objTitle, this.objCount), this.objText);
    this.toastEl = h('div', { class: 'hud-toast', role: 'status', 'aria-live': 'polite' });

    this.root = h('div', { class: 'hud', role: 'region', 'aria-label': 'Around you' }, this.crosshair, this.prompt, this.note, this.zone, this.hint, this.controls, this.reader, this.objective, this.toastEl);
    host.append(this.root);
  }

  setPrompt(p: Prompt | null): void {
    const key = p ? `${p.verb}|${p.label}` : '';
    if (key !== this.lastPrompt) {
      this.lastPrompt = key;
      this.prompt.classList.toggle('is-on', !!p);
      this.crosshair.classList.toggle('is-target', !!p);
      if (p) {
        this.promptVerb.textContent = p.verb;
        this.promptLabel.textContent = p.label;
      }
    }
    const hold = p?.hold ?? 0;
    this.prompt.classList.toggle('is-holding', hold > 0);
    this.ring.style.strokeDashoffset = String(100 - hold * 100);
  }

  /** Feedback when E is used: the key presses in, the crosshair pulses. */
  pulse(): void {
    this.prompt.classList.add('is-pressed');
    this.crosshair.classList.remove('is-pulse');
    void this.crosshair.offsetWidth;
    this.crosshair.classList.add('is-pulse');
    window.clearTimeout(this.pulseTimer);
    this.pulseTimer = window.setTimeout(() => this.prompt.classList.remove('is-pressed'), 160);
  }

  /** The active mission's current objective (null hides the tracker). */
  setObjective(o: { title: string; text: string; index: number; total: number } | null): void {
    this.objective.classList.toggle('is-on', !!o);
    if (!o) return;
    this.objTitle.textContent = o.title;
    this.objCount.textContent = `${Math.min(o.index + 1, o.total)}/${o.total}`;
    if (this.objText.textContent !== o.text) {
      this.objText.textContent = o.text;
      this.objective.classList.remove('is-new');
      void this.objective.offsetWidth;
      this.objective.classList.add('is-new');
    }
  }

  /** A short banner at the top: "Objective complete", "Saved". */
  toast(text: string, kind: 'good' | 'info' = 'info'): void {
    this.toastEl.textContent = text;
    this.toastEl.dataset.kind = kind;
    this.toastEl.classList.remove('is-on');
    void this.toastEl.offsetWidth;
    this.toastEl.classList.add('is-on');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('is-on'), 3200);
  }

  showNote(text: string, seconds = 5): void {
    this.note.textContent = text;
    this.note.classList.add('is-on');
    window.clearTimeout(this.noteTimer);
    this.noteTimer = window.setTimeout(() => this.note.classList.remove('is-on'), seconds * 1000);
  }

  showZone(label: string): void {
    this.zoneName.textContent = label;
    this.zone.classList.remove('is-on');
    void this.zone.offsetWidth; // restart the fade
    this.zone.classList.add('is-on');
    window.clearTimeout(this.zoneTimer);
    this.zoneTimer = window.setTimeout(() => this.zone.classList.remove('is-on'), 3200);
  }

  /** '' hides the hint. */
  setHint(text: string): void {
    if (this.hint.textContent !== text) this.hint.textContent = text;
    this.hint.classList.toggle('is-on', text !== '');
  }

  setControlsVisible(on: boolean): void {
    this.controls.classList.toggle('is-on', on);
  }

  openReader(title: string, text: string): void {
    this.readerTitle.textContent = title;
    this.readerBody.replaceChildren(...text.split('\n\n').map((p) => h('p', {}, p)));
    this.reader.classList.add('is-on');
  }

  closeReader(): void {
    this.reader.classList.remove('is-on');
  }

  get readerOpen(): boolean {
    return this.reader.classList.contains('is-on');
  }

  setVisible(on: boolean): void {
    this.root.classList.toggle('is-hidden', !on);
    if (!on) {
      // a note belongs to the moment: don't bring it back after the terminal or the pause menu
      window.clearTimeout(this.noteTimer);
      this.note.classList.remove('is-on');
    }
  }

  dispose(): void {
    window.clearTimeout(this.noteTimer);
    window.clearTimeout(this.zoneTimer);
    this.root.remove();
  }
}
