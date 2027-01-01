/**
 * Debrief: the mission-complete screen: XP with the bonus and hints,
 * operator rank, the commands learned, and what changed in the world.
 * The total XP counts up from before the mission (ticking), the rank bar fills with it.
 */
import { h } from './dom';
import type { MissionDef, MissionProgress } from '../game/missions/types';
import { HINT_COST, hintsUsed, rankFor } from '../game/missions/engine';

export class Debrief {
  readonly root: HTMLElement;
  private backdrop = h('div', { class: 'np-backdrop', 'aria-hidden': 'true' });

  private raf = 0;

  constructor(host: HTMLElement, def: MissionDef, p: MissionProgress, totalXp: number, onContinue: () => void, opts: { where?: string; reduced?: boolean; tick?: () => void } = {}) {
    const used = hintsUsed(p);
    const bonus = Math.max(0, (p.awardedXp ?? def.xp.base) - def.xp.base);
    const rank = rankFor(totalXp);
    const pct = rank.next === null ? 100 : Math.round(((totalXp - rank.floor) / (rank.next - rank.floor)) * 100);
    const mins = Math.max(1, Math.round(p.playedMs / 60000));
    const cont = h('button', { class: 'np-btn np-btn--primary', type: 'button' }, 'Continue  [Enter]');
    cont.addEventListener('click', onContinue);
    const bar = h('div', { class: 'deb__bar' }, h('span'));
    const fill = bar.firstChild as HTMLElement;
    const totalEl = h('b', {}, `${totalXp} XP`);
    const gained = p.awardedXp ?? def.xp.base;
    const from = Math.max(0, totalXp - gained);
    const widthAt = (xp: number) => (rank.next === null ? 100 : Math.max(0, Math.min(100, ((xp - rank.floor) / (rank.next - rank.floor)) * 100)));
    fill.style.width = `${opts.reduced ? pct : widthAt(from)}%`;
    this.root = h(
      'section',
      { class: 'deb np-panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': `Mission complete: ${def.title}` },
      h('div', { class: 'deb__head' }, h('div', { class: 'deb__tag' }, 'Mission complete'), h('h2', { class: 'deb__title' }, def.title), h('div', { class: 'deb__act' }, `${def.act} · ${mins} min`)),
      h('div', { class: 'deb__from' }, ...def.debrief.lines.map((l) => h('p', {}, l)), h('p', { class: 'deb__sig' }, `— ${def.briefing.from}`)),
      h(
        'div', { class: 'deb__grid' },
        h(
          'div', { class: 'deb__xp' },
          h('div', { class: 'deb__h' }, 'XP'),
          h('div', { class: 'deb__row' }, h('span', {}, 'Mission'), h('b', {}, `+${def.xp.base}`)),
          h('div', { class: 'deb__row' }, h('span', {}, used ? `Bonus (${used} hint${used === 1 ? '' : 's'}, −${Math.min(def.xp.bonus, used * HINT_COST)})` : 'Bonus (no hints)'), h('b', {}, `+${bonus}`)),
          h('div', { class: 'deb__row deb__row--total' }, h('span', {}, 'Total'), totalEl),
          h('div', { class: 'deb__rank' }, `Rank: ${rank.title}`, rank.next === null ? '' : ` · ${rank.next - totalXp} XP to next`),
          bar,
        ),
        h(
          'div', { class: 'deb__learned' },
          h('div', { class: 'deb__h' }, 'You learned'),
          ...def.learned.map((l) => h('div', { class: 'deb__cmd' }, h('code', {}, l.command), h('span', {}, l.what))),
        ),
      ),
      h('div', { class: 'deb__world' }, h('div', { class: 'deb__h' }, opts.where ?? 'In the Hideout'), h('p', {}, def.debrief.consequence)),
      h('div', { class: 'deb__actions' }, cont),
    );
    this.root.setAttribute('aria-description', [...def.debrief.lines, `${gained} XP.`, def.debrief.consequence].join(' '));
    host.append(this.backdrop, this.root);
    requestAnimationFrame(() => {
      this.root.classList.add('is-on');
      cont.focus({ preventScroll: true }); // a long message starts at its beginning
    });
    if (!opts.reduced) {
      // count up after the panel has appeared: about 1 s, ticking every ~25 XP
      totalEl.textContent = `${from} XP`;
      const t0 = performance.now() + 450;
      let lastTick = from;
      const step = (now: number) => {
        const k = Math.max(0, Math.min(1, (now - t0) / 1000));
        const e = 1 - (1 - k) ** 3;
        const xp = Math.round(from + (totalXp - from) * e);
        totalEl.textContent = `${xp} XP`;
        fill.style.width = `${widthAt(xp)}%`;
        if (xp - lastTick >= 25) {
          lastTick = xp;
          opts.tick?.();
        }
        if (k < 1) this.raf = requestAnimationFrame(step);
      };
      this.raf = requestAnimationFrame(step);
    }
    this.root.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onContinue();
      }
    });
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.root.remove();
    this.backdrop.remove();
  }
}
