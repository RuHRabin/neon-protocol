/**
 * Screen transitions ("short glitch wipes and fades, all under 600 ms, with a
 * reduced-motion option"). A wipe covers the screen, runs `swap` at the moment it is fully covered
 * (so the cut is never seen), then uncovers. In: 220 ms, out: 260 ms (glitch); 150 + 150 ms plain
 * fade with reduced motion. Time spent inside `swap` (loading) is extra and shows a dark screen.
 */
import { h, wait } from './dom';

export const WIPE_MS = { in: 220, out: 260, fadeIn: 150, fadeOut: 150 } as const;

/** Total animation time of one transition (without the swap's own work). */
export function transitionMs(reduced: boolean): number {
  return reduced ? WIPE_MS.fadeIn + WIPE_MS.fadeOut : WIPE_MS.in + WIPE_MS.out;
}

let busy = false;

/** Runs `swap` behind a wipe. If a transition is already running, `swap` runs at once. */
export async function transition(host: HTMLElement, reduced: boolean, swap: () => void | Promise<void>): Promise<void> {
  if (busy) {
    await swap();
    return;
  }
  busy = true;
  const el = h('div', { class: `np-wipe${reduced ? ' is-fade' : ''}`, 'aria-hidden': 'true' }, ...Array.from({ length: 6 }, () => h('span')));
  host.append(el);
  try {
    void el.offsetWidth;
    el.classList.add('is-in');
    await wait(reduced ? WIPE_MS.fadeIn : WIPE_MS.in);
    await swap();
    el.classList.remove('is-in');
    el.classList.add('is-out');
    await wait(reduced ? WIPE_MS.fadeOut : WIPE_MS.out);
  } finally {
    el.remove();
    busy = false;
  }
}
