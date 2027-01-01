/**
 * Keyboard and mouse for first-person play.
 *
 * Look uses pointer lock when the browser allows it. Where it is blocked (some embedded
 * previews), dragging with the left button looks around instead, so the game stays playable.
 * Keys are read by `code` (physical position), so WASD works on any keyboard layout.
 */

export type LookMode = 'locked' | 'drag' | 'none';

const MOVE: Record<string, [number, number]> = {
  KeyW: [1, 0], ArrowUp: [1, 0],
  KeyS: [-1, 0], ArrowDown: [-1, 0],
  KeyA: [0, -1], ArrowLeft: [0, -1],
  KeyD: [0, 1], ArrowRight: [0, 1],
};

export class Input {
  private down = new Set<string>();
  private dx = 0;
  private dy = 0;
  private dragging = false;
  private lockBlocked = false;
  /** After one success, a later refusal is Chrome's short cool-down after Esc, not a block. */
  private everLocked = false;
  /** Locked right now (tracked here so only a real locked → unlocked change counts as "lost"). */
  private locked = false;
  private requesting = false;
  private pressedOnce = new Set<string>();
  enabled = false;
  /** The arrow keys look around instead of walking. */
  arrowsLook = false;
  /** Called when pointer lock is lost while playing (the player pressed Esc). */
  onLockLost: (() => void) | null = null;

  constructor(private readonly target: HTMLElement) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.clear);
    target.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    document.addEventListener('pointerlockchange', this.onLockChange);
    document.addEventListener('pointerlockerror', this.onLockError);
  }

  get mode(): LookMode {
    if (document.pointerLockElement === this.target) return 'locked';
    return this.lockBlocked ? 'drag' : 'none';
  }

  /** Asks for pointer lock. Must run inside a user gesture (click or key). */
  requestLock(): void {
    if (this.lockBlocked || this.requesting || document.pointerLockElement === this.target) return;
    this.requesting = true;
    try {
      const p = this.target.requestPointerLock() as unknown;
      if (p instanceof Promise) p.catch(() => this.onLockError()).finally(() => (this.requesting = false));
      else this.requesting = false;
    } catch {
      this.requesting = false;
      this.onLockError();
    }
  }

  releaseLock(): void {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  /** Movement axes from the keys held now. */
  move(): { forward: number; right: number; sprint: boolean; crouch: boolean } {
    let forward = 0;
    let right = 0;
    if (this.enabled) {
      for (const code of this.down) {
        const m = MOVE[code];
        if (m && !(this.arrowsLook && code.startsWith('Arrow'))) {
          forward += m[0];
          right += m[1];
        }
      }
    }
    return {
      forward: Math.sign(forward),
      right: Math.sign(right),
      sprint: this.enabled && (this.down.has('ShiftLeft') || this.down.has('ShiftRight')),
      crouch: this.enabled && (this.down.has('KeyC') || this.down.has('ControlLeft')),
    };
  }

  /** Looking around with keys: I J K L always, the arrows if the player wants that. −1..1 each. */
  keyLook(): { right: number; down: number } {
    const on = (key: string, arrow: string) => (this.isDown(key) || (this.arrowsLook && this.isDown(arrow)) ? 1 : 0);
    return { right: on('KeyL', 'ArrowRight') - on('KeyJ', 'ArrowLeft'), down: on('KeyK', 'ArrowDown') - on('KeyI', 'ArrowUp') };
  }

  isDown(code: string): boolean {
    return this.enabled && this.down.has(code);
  }

  /** True once per physical press. */
  pressed(code: string): boolean {
    if (!this.enabled || !this.pressedOnce.has(code)) return false;
    this.pressedOnce.delete(code);
    return true;
  }

  /** Mouse movement since the last call. */
  takeLook(): { dx: number; dy: number } {
    const r = { dx: this.dx, dy: this.dy };
    this.dx = this.dy = 0;
    return this.enabled ? r : { dx: 0, dy: 0 };
  }

  clear = (): void => {
    this.down.clear();
    this.pressedOnce.clear();
    this.dx = this.dy = 0;
    this.dragging = false;
  };

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.clear);
    this.target.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    document.removeEventListener('pointerlockchange', this.onLockChange);
    document.removeEventListener('pointerlockerror', this.onLockError);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (!this.enabled) return;
    if (MOVE[e.code] || e.code === 'Space') e.preventDefault();
    if (!e.repeat) this.pressedOnce.add(e.code);
    this.down.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.down.delete(e.code);
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (!this.enabled || e.button !== 0) return;
    // Drag looks around at once; if capture is granted, locked look takes over.
    this.dragging = true;
    if (!this.lockBlocked) this.requestLock();
  };

  private onMouseUp = (): void => {
    this.dragging = false;
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (!this.enabled) return;
    if (document.pointerLockElement === this.target || this.dragging) {
      // Some Linux/Chrome setups report a huge jump on the first locked event: ignore outliers.
      if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
      this.dx += e.movementX;
      this.dy += e.movementY;
    }
  };

  private onLockChange = (): void => {
    if (document.pointerLockElement === this.target) {
      this.everLocked = this.locked = true;
      this.requesting = false;
      return;
    }
    if (!this.locked) return;
    this.locked = false;
    this.clear();
    if (this.enabled) this.onLockLost?.();
  };

  private onLockError = (): void => {
    this.requesting = false;
    if (!this.everLocked) this.lockBlocked = true;
  };
}
