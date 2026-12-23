/**
 * Top-level application state machine.
 * Only the transitions listed in TRANSITIONS are allowed; anything else throws,
 * so illegal flows (e.g. opening a terminal from the title screen) fail loudly in tests.
 */
export type AppStateId = 'boot' | 'title' | 'intro' | 'location' | 'terminal' | 'paused' | 'dialog';

/** dialog = a briefing or debrief screen. intro = the new-game cold open. */
export const TRANSITIONS: Readonly<Record<AppStateId, readonly AppStateId[]>> = {
  boot: ['title'],
  title: ['location', 'intro'],
  intro: ['location'],
  location: ['terminal', 'paused', 'title', 'dialog'],
  terminal: ['location', 'dialog'],
  paused: ['location', 'title'],
  dialog: ['location', 'terminal'],
};

export type TransitionListener = (from: AppStateId, to: AppStateId) => void;

export class StateMachine {
  private current: AppStateId;
  private listeners = new Set<TransitionListener>();

  constructor(initial: AppStateId = 'boot') {
    this.current = initial;
  }

  get state(): AppStateId {
    return this.current;
  }

  can(to: AppStateId): boolean {
    return TRANSITIONS[this.current].includes(to);
  }

  go(to: AppStateId): void {
    if (!this.can(to)) {
      throw new Error(`Illegal state transition: ${this.current} -> ${to}`);
    }
    const from = this.current;
    this.current = to;
    for (const l of [...this.listeners]) l(from, to);
  }

  onTransition(listener: TransitionListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
