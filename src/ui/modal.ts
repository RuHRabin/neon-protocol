/** Keeps Tab inside the dialog that is open: it goes round, and never into what lies behind. */
const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])';

const shown = (e: HTMLElement) => e.checkVisibility?.({ visibilityProperty: true }) ?? e.offsetParent !== null;

/** The dialog that has the keyboard, or the last one on screen if the focus got lost. */
function topDialog(): HTMLElement | null {
  const mine = document.activeElement?.closest<HTMLElement>('[role="dialog"][aria-modal="true"]');
  if (mine) return mine;
  return [...document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]')].filter(shown).at(-1) ?? null;
}

/** For the window's keydown: takes care of Tab if a dialog is open. */
export function tabInside(e: KeyboardEvent): void {
  if (e.key !== 'Tab' || e.ctrlKey || e.altKey || e.metaKey || e.defaultPrevented) return;
  const dialog = topDialog();
  if (!dialog) return;
  const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => !x.classList.contains('np-sr-only') && shown(x));
  if (!items.length) {
    e.preventDefault();
    return;
  }
  const i = items.indexOf(document.activeElement as HTMLElement);
  const next = e.shiftKey ? (i <= 0 ? items.length - 1 : null) : i === items.length - 1 || i === -1 ? 0 : null;
  if (next === null) return; // the browser's own next one is inside
  e.preventDefault();
  items[next]!.focus();
}
