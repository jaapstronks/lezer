// The service worker of the reader (LZ-7): the app's own files from a cache per build, and the
// library page, book pages and EPUB bytes this device opened, for reading without a connection.
// What may come from the cache, and why the device cookie stays the gate: lib/offline/cachebeleid.ts.
// Writes never pass through here; the reader queues them itself (lib/offline/lokaal.ts).
// Type-checked on its own with the WebWorker library: tsconfig.service-worker.json.
import { assets, immutable } from '$app/manifest';
import { self as werker } from '$app/service-worker';
import {
  beleid,
  DATA_CACHE,
  magBewaren,
  OFFLINE_PAGINA,
  SCHIL_PREFIX,
  verversPaginas,
} from './lib/offline/cachebeleid.ts';

const SCHIL = [...immutable, ...assets].map((b) => b.path.replace(/^\/?/, '/'));
const SCHIL_SET = new Set(SCHIL);

// One shell cache per build: the hashed file names change with every build.
let h = 0;
for (const teken of SCHIL.join('|')) h = (Math.imul(h, 31) + teken.charCodeAt(0)) | 0;
const SCHIL_CACHE = `${SCHIL_PREFIX}${(h >>> 0).toString(36)}`;

werker.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SCHIL_CACHE);
      await cache.addAll(SCHIL);
      await werker.skipWaiting();
    })(),
  );
});

werker.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const naam of await caches.keys())
        if (naam.startsWith(SCHIL_PREFIX) && naam !== SCHIL_CACHE) await caches.delete(naam);
      await werker.clients.claim();
      // The stored pages ask for the files of the build that rendered them: render them anew.
      await verversPaginas(await caches.open(DATA_CACHE), (pad) =>
        fetch(pad, { headers: { Accept: 'text/html' }, cache: 'no-store' }),
      );
    })(),
  );
});

/** Network first; the stored copy only when the network cannot be reached at all. */
async function netwerkEerst(
  event: FetchEvent,
  sleutel: string,
  terugval: string | null,
): Promise<Response> {
  try {
    const antwoord = await fetch(event.request);
    if (magBewaren(antwoord)) {
      const kopie = antwoord.clone();
      // waitUntil: the worker stays alive until the copy is stored, also for a large book.
      event.waitUntil(
        caches
          .open(DATA_CACHE)
          .then((c) => c.put(sleutel, kopie))
          .catch(() => {}),
      );
    }
    return antwoord;
  } catch (fout) {
    const opgeslagen = await caches.match(sleutel, { cacheName: DATA_CACHE });
    if (opgeslagen) return opgeslagen;
    const offline = terugval && (await caches.match(terugval, { cacheName: SCHIL_CACHE }));
    if (offline) return offline;
    throw fout;
  }
}

werker.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  const soort = beleid(request.method, url, request.mode, werker.location.origin, SCHIL_SET);
  if (soort === 'netwerk') return;
  if (soort === 'schil') {
    event.respondWith(
      caches
        .match(url.pathname, { cacheName: SCHIL_CACHE })
        .then((opgeslagen) => opgeslagen ?? fetch(request)),
    );
  } else if (soort === 'navigatie') {
    event.respondWith(
      fetch(request).catch(async (fout) => {
        const offline = await caches.match(OFFLINE_PAGINA, { cacheName: SCHIL_CACHE });
        if (offline) return offline;
        throw fout;
      }),
    );
  } else {
    event.respondWith(
      netwerkEerst(event, url.pathname, soort === 'pagina' ? OFFLINE_PAGINA : null),
    );
  }
});
