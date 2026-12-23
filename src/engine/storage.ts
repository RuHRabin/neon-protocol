/**
 * Safe key/value settings storage. localStorage can be missing, full or throw
 * (private windows, sandboxed iframes), so every access is guarded and the
 * game keeps working in memory if it fails.
 */
const PREFIX = 'neon-protocol:';
const memory = new Map<string, string>();

function backend(): Storage | null {
  try {
    const s = globalThis.localStorage;
    const probe = `${PREFIX}probe`;
    s.setItem(probe, '1');
    s.removeItem(probe);
    return s;
  } catch {
    return null;
  }
}

let cached: Storage | null | undefined;
function store(): Storage | null {
  if (cached === undefined) cached = backend();
  return cached;
}

export function storageAvailable(): boolean {
  return store() !== null;
}

export function readSetting(key: string): string | null {
  const s = store();
  try {
    return s ? s.getItem(PREFIX + key) : memory.get(key) ?? null;
  } catch {
    return memory.get(key) ?? null;
  }
}

export function writeSetting(key: string, value: string): void {
  memory.set(key, value);
  try {
    store()?.setItem(PREFIX + key, value);
  } catch {
    /* in-memory copy is kept */
  }
}

export function removeSetting(key: string): void {
  memory.delete(key);
  try {
    store()?.removeItem(PREFIX + key);
  } catch {
    /* nothing to remove */
  }
}
