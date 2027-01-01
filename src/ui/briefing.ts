/**
 * Briefing: Kestrel's holographic transmission before a mission.
 * Text types out with soft ticks, then the objectives appear one by one. Space or a click finishes
 * the typing at once; Enter accepts; Esc postpones. Reduced motion shows everything immediately.
 * A live briefing (from Mission 4: the relay channel is open) is marked LIVE instead of recorded.
 */
import { h } from './dom';
import type { MissionDef } from '../game/missions/types';

export interface BriefingHandlers {
  onAccept(): void;
  onLater(): void;
  tick?: () => void;
}

export class Briefing {
  readonly root: HTMLElement;
  private backdrop = h('div', { class: 'np-backdrop', 'aria-hidden': 'true' });
  private timer = 0;
  private done = false;
  private lineEls: HTMLElement[] = [];
  private objEls: HTMLElement[] = [];
  private accept: HTMLButtonElement;

  constructor(host: HTMLElement, def: MissionDef, reduced: boolean, private readonly handlers: BriefingHandlers) {
    const bars = h('div', { class: 'tx-wave', 'aria-hidden': 'true' }, ...Array.from({ length: 9 }, () => h('span')));
    const body = h('div', { class: 'brief__lines' });
    for (const line of def.briefing.lines) {
      const p = h('p', { class: 'brief__line' });
      p.dataset.full = line;
      this.lineEls.push(p);
      body.append(p);
    }
    const objs = h('ol', { class: 'brief__objs' });
    for (const o of def.objectives) {
      const li = h('li', { class: 'brief__obj' }, o.text);
      this.objEls.push(li);
      objs.append(li);
    }
    this.accept = h('button', { class: 'np-btn np-btn--primary', type: 'button' }, 'Accept  [Enter]');
    const later = h('button', { class: 'np-btn', type: 'button' }, 'Not yet  [Esc]');
    this.accept.addEventListener('click', () => this.handlers.onAccept());
    later.addEventListener('click', () => this.handlers.onLater());

    const live = def.briefing.live === true;
    this.root = h(
      'section',
      { class: `brief np-panel${live ? ' is-live' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': `Briefing: ${def.title}${live ? ' (live)' : ''}` },
      h(
        'div', { class: 'brief__tx' },
        bars,
        h('div', { class: 'brief__from' }, def.briefing.from.toUpperCase()),
        h('div', { class: 'brief__chan' }, live ? 'RELAY SYNC // LIVE CHANNEL' : 'NULL SECTOR // ENCRYPTED RELAY'),
        ...(live ? [h('div', { class: 'brief__live' }, h('span', { class: 'brief__dot', 'aria-hidden': 'true' }), 'LIVE')] : []),
      ),
      h(
        'div', { class: 'brief__main' },
        h('div', { class: 'brief__act' }, `${def.act} · ${live ? 'live transmission' : 'incoming transmission'}`),
        h('h2', { class: 'brief__title' }, def.title),
        body,
        h('div', { class: 'brief__objhead' }, 'Objectives'),
        objs,
        h('div', { class: 'brief__actions' }, this.accept, later),
        h('div', { class: 'brief__skip' }, 'Space or click: show all text'),
      ),
    );
    // the text types itself: a screen reader gets it whole
    this.root.setAttribute('aria-description', [...def.briefing.lines, 'Objectives:', ...def.objectives.map((o) => `${o.text}.`)].join(' '));
    this.root.addEventListener('click', (e) => {
      if (!(e.target as HTMLElement).closest('button')) this.finish();
    });
    host.append(this.backdrop, this.root);
    requestAnimationFrame(() => this.root.classList.add('is-on'));
    if (reduced) this.finish();
    else this.typeLine(0, 0);
  }

  /** Keyboard while the briefing is open. Returns true if handled. */
  key(e: KeyboardEvent): boolean {
    if (e.key === ' ') {
      e.preventDefault();
      this.finish();
      return true;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!this.done) this.finish();
      else this.handlers.onAccept();
      return true;
    }
    if (e.key === 'Escape') {
      this.handlers.onLater();
      return true;
    }
    return false;
  }

  get typingDone(): boolean {
    return this.done;
  }

  private typeLine(i: number, ch: number): void {
    const el = this.lineEls[i];
    if (!el) {
      this.revealObjectives(0);
      return;
    }
    const full = el.dataset.full ?? '';
    el.textContent = full.slice(0, ch);
    el.classList.add('is-typing');
    if (ch % 3 === 0) this.handlers.tick?.();
    if (ch >= full.length) {
      el.classList.remove('is-typing');
      this.timer = window.setTimeout(() => this.typeLine(i + 1, 0), 380);
    } else {
      this.timer = window.setTimeout(() => this.typeLine(i, ch + 2), 34);
    }
  }

  private revealObjectives(i: number): void {
    const el = this.objEls[i];
    if (!el) {
      this.done = true;
      this.root.classList.add('is-done');
      this.accept.focus({ preventScroll: true });
      return;
    }
    el.classList.add('is-on');
    this.handlers.tick?.();
    this.timer = window.setTimeout(() => this.revealObjectives(i + 1), 260);
  }

  /** Show everything at once. */
  finish(): void {
    if (this.done) return;
    window.clearTimeout(this.timer);
    for (const el of this.lineEls) {
      el.textContent = el.dataset.full ?? '';
      el.classList.remove('is-typing');
    }
    for (const el of this.objEls) el.classList.add('is-on');
    this.done = true;
    this.root.classList.add('is-done');
    this.accept.focus();
  }

  dispose(): void {
    window.clearTimeout(this.timer);
    this.root.remove();
    this.backdrop.remove();
  }
}
