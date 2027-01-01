/**
 * "Go to": what can be used in this room, its doors, and the rooms that can be walked to. Choosing one puts the player
 * there, looking at it. For everybody who can't or doesn't want to use the mouse, and for screen readers.
 */
import { h } from './dom';
import { menuNav } from './menu-nav';

export interface Place {
  id: string;
  label: string;
  /** What E does there ("Read"), or how far a room is. */
  note: string;
}

export interface Places {
  room: string;
  /** What to do now, or '' without an operation. */
  objective: string;
  here: Place[];
  doors: Place[];
  rooms: Place[];
}

export class GoTo {
  readonly root: HTMLElement;
  private readonly body = h('div', { class: 'goto__body' });
  private readonly title = h('h2', { class: 'pm-title goto__title', id: 'goto-title' }, 'Go to');

  constructor(host: HTMLElement, private readonly actions: { onPick(id: string): void; onClose(): void; onMove(): void }) {
    const close = h('button', { class: 'np-btn', type: 'button' }, 'Stay here  [Esc]');
    close.addEventListener('click', () => actions.onClose());
    this.root = h('div', { class: 'pm goto', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'goto-title' }, h('div', { class: 'pm-panel np-panel goto__panel' }, this.title, this.body, close));
    menuNav(this.root, () => actions.onMove());
    this.root.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' && e.key !== 'g' && e.key !== 'G') return;
      e.preventDefault();
      e.stopPropagation();
      actions.onClose();
    });
    host.append(this.root);
  }

  get isOpen(): boolean {
    return this.root.classList.contains('is-on');
  }

  open(p: Places): void {
    const group = (name: string, places: Place[]) =>
      places.length
        ? h(
            'section',
            { class: 'goto__group' },
            h('h3', { class: 'pm-h' }, name),
            h(
              'ul',
              {},
              ...places.map((x) => {
                const b = h('button', { class: 'goto__item', type: 'button', 'data-id': x.id }, h('span', {}, x.label), h('span', { class: 'goto__note' }, x.note));
                b.addEventListener('click', () => this.actions.onPick(x.id));
                return h('li', {}, b);
              }),
            ),
          )
        : null;
    const parts = [h('p', { class: 'pm-note' }, `You’re in: ${p.room}.${p.objective ? ` To do: ${p.objective}.` : ''}`), group('In this room', p.here), group('Doors', p.doors), group('Rooms you can walk to', p.rooms)];
    this.body.replaceChildren(...parts.filter((x) => x !== null));
    this.root.classList.add('is-on');
    this.body.scrollTop = 0;
    (this.body.querySelector('button') ?? this.root.querySelector('button'))?.focus({ preventScroll: true });
  }

  close(): void {
    this.root.classList.remove('is-on');
  }
}
