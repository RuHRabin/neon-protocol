/**
 * The Security Facility's changing lights as pure functions of time, shared by the picture and
 * the sound. No three.js here: unit-tested.
 */

/** Seconds from one swell of the alarm lamps to the next. Slow on purpose: a wash, not a strobe. */
export const ALARM_PERIOD = 2.8;

/** The alarm lamps: a slow swell, 0.35 … 1. */
export function alarmPulse(t: number): number {
  const p = (t % ALARM_PERIOD) / ALARM_PERIOD;
  return 0.35 + 0.65 * Math.sin(Math.PI * p) ** 2;
}

/** How far the red wash on the walls breathes with the lamps: 0.88 … 1 (whole rooms, so barely). */
export function washLevel(t: number): number {
  return 0.88 + 0.12 * ((alarmPulse(t) - 0.35) / 0.65);
}

/** The ring of keys: a light runs round it, one key every half second. 0.35 … 1. */
export function keyGlow(t: number): number {
  return 0.72 + 0.28 * Math.sin(t * 0.9) * Math.sin(t * 0.37 + 1);
}

/**
 * Where a security camera points: towards `target` if it is within reach, else sweeping. Angles in
 * radians round the vertical axis, 0 along `rest`. `prev` is last frame's angle; it turns at most `speed` rad/s.
 */
export function cameraTurn(prev: number, wanted: number, dt: number, speed = 0.9): number {
  const d = Math.atan2(Math.sin(wanted - prev), Math.cos(wanted - prev));
  const step = Math.max(-speed * dt, Math.min(speed * dt, d));
  return prev + step;
}
