/**
 * Keyboard navigation for a menu column: ↑/↓ (and W/S) move between its buttons, Home/End jump,
 * Enter/Space use the focused one (the browser does that for buttons). Each move calls `onMove`
 * (the menu sound). Mouse hover also moves the focus, so keyboard and mouse never disagree.
 */
export function menuNav(container: HTMLElement, onMove?: () => void): () => void {
  const items = () =>
    [...container.querySelectorAll<HTMLButtonElement>('button')].filter((b) => !b.disabled && !b.hidden && b.offsetParent !== null);
  const focus = (b: HTMLButtonElement | undefined) => {
    if (!b || b === document.activeElement) return;
    b.focus();
    onMove?.();
  };
  const key = (e: KeyboardEvent) => {
    // sliders, lists and text fields use these keys themselves
    if ((e.target as HTMLElement).closest('input, select, textarea')) return;
    const list = items();
    if (!list.length) return;
    const i = list.indexOf(document.activeElement as HTMLButtonElement);
    let next: HTMLButtonElement | undefined;
    if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') next = list[(i + 1 + list.length) % list.length];
    else if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') next = list[(i - 1 + list.length) % list.length];
    else if (e.key === 'Home') next = list[0];
    else if (e.key === 'End') next = list[list.length - 1];
    else return;
    e.preventDefault();
    focus(next);
  };
  const hover = (e: PointerEvent) => {
    const b = (e.target as HTMLElement).closest('button');
    if (b && container.contains(b) && !b.disabled) focus(b);
  };
  container.addEventListener('keydown', key);
  container.addEventListener('pointerover', hover);
  return () => {
    container.removeEventListener('keydown', key);
    container.removeEventListener('pointerover', hover);
  };
}
