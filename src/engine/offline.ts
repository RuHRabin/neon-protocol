/**
 * Playing without a connection (tools/build/service-worker.js does the serving). What the player has visited is kept by
 * itself; the whole game only when they ask for it, because it is some megabytes.
 *
 * Off where it can't work or would be in the way: in development, without https, inside another page's frame.
 */
declare const __MODELS__: Record<string, [version: string, bytes: number]>;

const MODELS = typeof __MODELS__ === 'undefined' ? {} : __MODELS__;
const STORE = 'neon-files';

const framed = (): boolean => {
  try {
    return window.top !== window;
  } catch {
    return true;
  }
};

const possible = typeof window !== 'undefined' && Object.keys(MODELS).length > 0 && window.isSecureContext && 'serviceWorker' in navigator && 'caches' in window && !framed();

/** The address of one of the game's files. With offline play it says which version, so an old one is never taken for it. */
export function fileUrl(url: string, on = possible, models: typeof MODELS = MODELS): string {
  const v = on ? models[url.replace(/^\.\//, '')]?.[0] : undefined;
  return v ? `${url}?v=${v}` : url;
}

/** The files a place, or all of them, needs: on Low the small light maps, otherwise the large ones. */
export function filesFor(low: boolean, place = '', models: typeof MODELS = MODELS): { url: string; bytes: number }[] {
  return Object.entries(models)
    .filter(([path]) => path.startsWith(`models/${place}`) && (!path.endsWith('.png') || path.endsWith('-low.png') === low))
    .map(([path, [v, bytes]]) => ({ url: `./${path}?v=${v}`, bytes }));
}

export interface OfflineState {
  possible: boolean;
  /** Bytes of all places, and of those not here yet. */
  total: number;
  missing: number;
}

const has = async (store: Cache, url: string) => (await store.match(new URL(url, document.baseURI).href)) !== undefined;

/** Keeps the version that is running: its files first, then the page, and only then goes what an older one left. */
async function keep(store: Cache): Promise<void> {
  const home = new URL('./', document.baseURI).href;
  const loaded = performance.getEntriesByType('resource').map((e) => e.name).filter((u) => u.startsWith(`${home}assets/`) || (u.startsWith(`${home}models/`) && u.includes('?v=')));
  for (const url of new Set(loaded)) if (!(await has(store, url))) await store.add(url);
  const page = await fetch(home);
  const script = document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.getAttribute('src') ?? '';
  if (!page.ok || !(await page.clone().text()).includes(script)) return; // a newer version is out: the next visit brings it
  await store.put(home, page);
  const valid = new Set([home, ...loaded, ...Object.entries(MODELS).map(([path, [v]]) => `${home}${path}?v=${v}`)]);
  for (const old of await store.keys()) if (!valid.has(old.url)) await store.delete(old);
}

export const offline = {
  possible,

  /** Starts it, and gives it what this visit has already loaded. */
  async start(): Promise<void> {
    if (!possible) return;
    try {
      await navigator.serviceWorker.register('./sw.js');
      await navigator.serviceWorker.ready;
      await keep(await caches.open(STORE));
    } catch {
      /* the game works without it */
    }
  },

  async state(low: boolean): Promise<OfflineState> {
    if (!possible) return { possible, total: 0, missing: 0 };
    const files = filesFor(low);
    let missing = 0;
    try {
      const store = await caches.open(STORE);
      for (const f of files) if (!(await has(store, f.url))) missing += f.bytes;
    } catch {
      return { possible: false, total: 0, missing: 0 };
    }
    return { possible, total: files.reduce((a, f) => a + f.bytes, 0), missing };
  },

  /** Is everything here that a place needs? */
  async hasPlace(place: string, low: boolean): Promise<boolean> {
    if (!possible) return true; // nobody knows: try it
    try {
      const store = await caches.open(STORE);
      for (const f of filesFor(low, `${place}/`)) if (!(await has(store, f.url))) return false;
      return true;
    } catch {
      return true;
    }
  },

  /** Gets what is missing, one file after another. Throws if the connection or the disk gives up. */
  async save(low: boolean, onProgress: (done: number, total: number) => void): Promise<void> {
    const store = await caches.open(STORE);
    const files = filesFor(low);
    const total = files.reduce((a, f) => a + f.bytes, 0);
    let done = 0;
    for (const f of files) {
      if (!(await has(store, f.url))) await store.add(f.url);
      done += f.bytes;
      onProgress(done, total);
    }
    void navigator.storage?.persist?.().catch(() => false); // asks the browser not to clean it away
  },

  /** Deletes the places again. The page itself stays: it is small, and here anyway. */
  async remove(): Promise<void> {
    const store = await caches.open(STORE);
    for (const r of await store.keys()) if (r.url.includes('/models/')) await store.delete(r);
  },
};
