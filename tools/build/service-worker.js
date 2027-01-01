/*
 * Offline play. The build copies this file to dist/sw.js and puts the list of files in (tools/build/plugins.ts).
 *
 * A file's address says which version it is: assets/ have a hash in the name, models a ?v=. What has such an address is taken
 * from the store if it is there, and never changes. The page itself is asked for on the network first, so a new version
 * of the game is there at the next visit; without a connection the last complete one is used. Everything else is left alone.
 *
 * The game itself puts the page in the store, after the files it needs, and throws away what an older version left
 * (src/engine/offline.ts): so a visit that was cut short never leaves half a version behind.
 */
const FILES = __FILES__;
const STORE = 'neon-files';
const HOME = new URL('./', self.location.href).href;

/** Every address this version uses. */
const mine = new Set(Object.entries(FILES).map(([path, hash]) => HOME + path + (path.startsWith('assets/') ? '' : `?v=${hash}`)));

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

async function page(request) {
  try {
    return await fetch(request);
  } catch (err) {
    const last = await (await caches.open(STORE)).match(HOME);
    if (last) return last;
    throw err;
  }
}

async function file(request) {
  const store = await caches.open(STORE);
  const kept = await store.match(request.url);
  if (kept) return kept;
  const fresh = await fetch(request);
  // a full disk must not stop the game
  if (fresh.ok && fresh.status === 200) await store.put(request.url, fresh.clone()).catch(() => undefined);
  return fresh;
}

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const at = url.origin + url.pathname;
  if (request.mode === 'navigate') {
    if (at === HOME || at === `${HOME}index.html`) e.respondWith(page(request));
  } else if (mine.has(request.url)) e.respondWith(file(request));
});
