/**
 * First-person controller (pure maths, no three.js, no DOM): walking with acceleration and
 * braking, sprint, crouch, stairs/ramps, head-bob. The app turns the result into a camera.
 *
 * Conventions: three.js axes (y up). yaw 0 looks along −z; positive yaw turns left.
 */
import type { CollisionWorld } from './collision';

export interface MoveInput {
  /** −1..1 (W/S). */
  forward: number;
  /** −1..1 (D/A). */
  right: number;
  sprint: boolean;
  crouch: boolean;
}

export interface LookInput {
  /** Mouse movement in pixels since the last frame. */
  dx: number;
  dy: number;
}

export interface ControllerOptions {
  /** Look speed multiplier (1 = default). */
  sensitivity: number;
  invertY: boolean;
  headBob: boolean;
}

export const PLAYER = {
  radius: 0.3,
  eyeStanding: 1.62,
  eyeCrouched: 1.05,
  walk: 2.4,
  sprint: 4.0,
  crouchSpeed: 1.3,
  accel: 14,
  brake: 18,
  /** Radians per pixel at sensitivity 1. */
  look: 0.0022,
  /** Radians per second with the keys. */
  turnKeys: 1.7,
  maxPitch: Math.PI / 2 - 0.05,
  /** How fast the eye follows a change in floor height (stairs), per second. */
  stepFollow: 14,
  bobAmplitude: 0.02,
} as const;

export class PlayerController {
  x = 0;
  z = 0;
  /** Floor height under the player (smoothed). */
  floor = 0;
  yaw = 0;
  pitch = 0;
  vx = 0;
  vz = 0;
  /** 0 standing … 1 fully crouched. */
  crouch = 0;
  private bobPhase = 0;
  private bobWeight = 0;
  private stepIndex = 0;
  /** Counts footsteps; each one lands at the bottom of the head-bob (every half bob cycle). */
  steps = 0;

  constructor(public options: ControllerOptions) {}

  place(x: number, z: number, yaw: number, floor = 0): void {
    this.x = x;
    this.z = z;
    this.yaw = yaw;
    this.pitch = 0;
    this.vx = this.vz = 0;
    this.floor = floor;
  }

  look(input: LookInput): void {
    const k = PLAYER.look * this.options.sensitivity;
    this.yaw -= input.dx * k;
    this.pitch -= input.dy * k * (this.options.invertY ? -1 : 1);
    this.pitch = Math.max(-PLAYER.maxPitch, Math.min(PLAYER.maxPitch, this.pitch));
    // keep yaw in (−π, π] so it never grows without bound
    this.yaw = Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw));
  }

  /** Looking around with keys (−1..1 each): the same speed for everybody, whatever the mouse is set to. */
  turn(dt: number, right: number, down: number): void {
    this.yaw -= right * PLAYER.turnKeys * dt;
    this.pitch = Math.max(-PLAYER.maxPitch, Math.min(PLAYER.maxPitch, this.pitch - down * PLAYER.turnKeys * 0.6 * dt));
    this.yaw = Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw));
  }

  /** Advances the simulation by dt seconds. */
  step(dt: number, input: MoveInput, world: CollisionWorld): void {
    dt = Math.min(dt, 0.1);
    // crouch eases in and out
    this.crouch += ((input.crouch ? 1 : 0) - this.crouch) * Math.min(1, dt * 10);

    let f = Math.max(-1, Math.min(1, input.forward));
    let r = Math.max(-1, Math.min(1, input.right));
    const len = Math.hypot(f, r);
    if (len > 1) {
      f /= len;
      r /= len;
    }
    const speed = input.crouch ? PLAYER.crouchSpeed : input.sprint && f > 0 ? PLAYER.sprint : PLAYER.walk;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    // forward = (−sin, −cos), right = (cos, −sin)
    const tx = (-sin * f + cos * r) * speed;
    const tz = (-cos * f - sin * r) * speed;
    const rate = len > 0 ? PLAYER.accel : PLAYER.brake;
    const k = Math.min(1, dt * rate);
    this.vx += (tx - this.vx) * k;
    this.vz += (tz - this.vz) * k;
    if (Math.abs(this.vx) < 1e-4) this.vx = 0;
    if (Math.abs(this.vz) < 1e-4) this.vz = 0;

    // Move in small sub-steps so a fast frame can't tunnel through a thin wall.
    const dist = Math.hypot(this.vx, this.vz) * dt;
    const steps = Math.max(1, Math.ceil(dist / (PLAYER.radius * 0.5)));
    for (let i = 0; i < steps; i++) {
      const [nx, nz] = world.resolve(this.x + (this.vx * dt) / steps, this.z + (this.vz * dt) / steps, PLAYER.radius);
      this.x = nx;
      this.z = nz;
    }

    const ground = world.groundHeight(this.x, this.z);
    this.floor += (ground - this.floor) * Math.min(1, dt * PLAYER.stepFollow);

    const moving = Math.hypot(this.vx, this.vz);
    this.bobWeight += ((moving > 0.3 ? 1 : 0) - this.bobWeight) * Math.min(1, dt * 6);
    this.bobPhase += dt * (2.6 + moving * 1.15); // ≈ 1.8 steps/s walking, 2.4 sprinting
    // The bob dips once per π (|sin| = 0): that's where a foot lands.
    const idx = Math.floor(this.bobPhase / Math.PI);
    if (idx !== this.stepIndex) {
      this.stepIndex = idx;
      if (moving > 0.6) this.steps++;
    }
  }

  get speed(): number {
    return Math.hypot(this.vx, this.vz);
  }

  /** Eye position (x, y, z). */
  eye(reducedMotion = false): [number, number, number] {
    const base = PLAYER.eyeStanding + (PLAYER.eyeCrouched - PLAYER.eyeStanding) * this.crouch;
    // Highest mid-stride, lowest as each foot lands (matches the footstep sounds).
    const bob = this.options.headBob && !reducedMotion ? (Math.abs(Math.sin(this.bobPhase)) - 0.5) * 2 * PLAYER.bobAmplitude * this.bobWeight : 0;
    return [this.x, this.floor + base + bob, this.z];
  }

  /** Unit view direction (x, y, z). */
  forward(): [number, number, number] {
    const cp = Math.cos(this.pitch);
    return [-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp];
  }
}
