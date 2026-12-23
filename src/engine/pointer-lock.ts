/**
 * Mouse-capture (pointer lock) check. First-person look needs it; some embedded
 * previews block it. Must be called from a click handler.
 */
export type PointerLockResult = 'locked' | 'blocked' | 'unsupported';

export function testPointerLock(target: HTMLElement, timeoutMs = 1500): Promise<PointerLockResult> {
  if (typeof target.requestPointerLock !== 'function') return Promise.resolve('unsupported');
  return new Promise((resolve) => {
    let settled = false;
    const finish = (r: PointerLockResult) => {
      if (settled) return;
      settled = true;
      document.removeEventListener('pointerlockchange', onChange);
      document.removeEventListener('pointerlockerror', onError);
      if (document.pointerLockElement) document.exitPointerLock();
      resolve(r);
    };
    const onChange = () => finish(document.pointerLockElement === target ? 'locked' : 'blocked');
    const onError = () => finish('blocked');
    document.addEventListener('pointerlockchange', onChange);
    document.addEventListener('pointerlockerror', onError);
    try {
      const p = target.requestPointerLock() as unknown;
      if (p instanceof Promise) p.catch(() => finish('blocked'));
    } catch {
      finish('blocked');
    }
    setTimeout(() => finish('blocked'), timeoutMs);
  });
}
