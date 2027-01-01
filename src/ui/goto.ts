/**
 * The map page: the way through the five acts, the floor plan, and "Go to": what can be used in this room, its doors, and the
 * rooms that can be walked to. Choosing one puts the player there, looking at it. The list says everything in words, for
 * everybody who can't or doesn't want to use the mouse, and for screen readers.
 */
import { h } from './dom';
import { MapView, type Plan } from './map-view';
import { menuNav } from './menu-nav';

export interface Stop {
  id: string;
  name: string;
  done: number;
  total: number;
  /** Where the player is now. */
  here: boolean;
  /** Where the next operation is. */
  next: boolean;
}

export interface Journey {
  stops: Stop[];
  /** One line: what comes next, and where. */
  line: string;
  /** The terminal of the next operation, and the place it is in; null when all is done. */
  goal: { place: string; terminal: string } | null;
}

export interface Place {
  id: string;
  label: string;
  /** What E does there ("Read"), or how far a room is. */
  note: string;
}

export interface Places {
  room: string;
  plan: Plan;
  way: Journey;
  here: Place[];
  doors: Place[];
  rooms: Place[];
}

export class GoTo {
  readonly root: HTMLElement;
  private readonly body = h('div', { class: 'goto__body' });
  private readonly title = h('h2', { class: 'pm-title goto__title', id: 'goto-title' }, 'Map');
  private readonly way = h('ol', { class: 'way', 'aria-label': 'The five acts' });
  private readonly line = h('p', { class: 'pm-note goto__line' });
  private readonly map: MapView;

  constructor(host: HTMLElement, private readonly actions: { onPick(id: string): void; onClose(): void; onMove(): void }) {
    this.map = new MapView((id) => actions.onPick(`room:${id}`));
    const close = h('button', { class: 'np-btn', type: 'button' }, 'Stay here  [Esc]');
    close.addEventListener('click', () => actions.onClose());
    this.root = h('div', { class: 'pm goto', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'goto-title' }, h('div', { class: 'pm-panel np-panel goto__panel' }, this.title, this.way, this.line, h('div', { class: 'goto__cols' }, this.map.root, this.body), close));
    menuNav(this.root, () => actions.onMove());
    this.body.addEventListener('focusin', (e) => this.map.mark((e.target as HTMLElement).dataset.id ?? ''));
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
    const parts = [group(`In this room: ${p.room}`, p.here), group('Doors', p.doors), group('Rooms you can walk to', p.rooms)];
    this.body.replaceChildren(...parts.filter((x) => x !== null));
    this.line.textContent = p.way.line;
    this.way.replaceChildren(
      ...p.way.stops.map((s) =>
        h(
          'li',
          { class: `way__stop${s.here ? ' is-here' : ''}${s.done === s.total ? ' is-done' : ''}`, ...(s.here ? { 'aria-current': 'location' } : {}) },
          h('b', {}, s.name),
          h('span', { class: 'way__dots', 'aria-hidden': 'true' }, ...Array.from({ length: s.total }, (_, i) => h('i', { class: i < s.done ? 'is-on' : '' }))),
          h('span', { class: 'way__state' }, `${s.done} of ${s.total}${s.here ? ' · you’re here' : ''}${s.next && !s.here ? ' · next' : ''}`),
        ),
      ),
    );
    this.root.classList.add('is-on');
    this.map.show(p.plan);
    this.body.scrollTop = 0;
    (this.body.querySelector('button') ?? this.root.querySelector('button'))?.focus({ preventScroll: true });
  }

  close(): void {
    this.root.classList.remove('is-on');
  }
}
