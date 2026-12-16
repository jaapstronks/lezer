import { leesZoekanker } from '../bibliotheekzoeken.ts';

// What the service worker (src/service-worker.ts) may answer from its cache (LZ-7). Plain logic,
// tested in tests/cachebeleid.test.ts.
//
// The device cookie stays the gate. Pages and books are fetched from the network first, and
// only when there is no network at all does the worker fall back to the copy this device stored
// the last time the server let it in. An answer from the server, also a 401 or a redirect to
// /koppel, always goes through as is and is never replaced by a cached copy. /koppel, /health
// and every other /api route are never cached: an unpaired device sees /koppel or a 401 from
// the server, never a stored page. When /koppel opens and the server confirms that this device
// is not paired (GET /api/wie gives 401), the page deletes the cache and the local copy
// (wisLokaal).
//
// A stored page is the render of one build and asks for that build's files. When a new build
// takes over, the worker fetches the stored pages again (verversPaginas), so they never depend
// on files it no longer keeps.

/** Pages and books of this device; pages are rendered anew per build, deleted when unpairing. */
export const DATA_CACHE = 'lezer-data';
/** Prefix of the cache with the app's own files; one per build. */
export const SCHIL_PREFIX = 'lezer-schil-';
/** Shown for a page that has no copy on this device while offline. */
export const OFFLINE_PAGINA = '/offline.html';

export type Beleid =
  /** The app's own built files and static assets: cache first, they never change in place. */
  | 'schil'
  /** The library and a book page: network first, a stored copy only without network. */
  | 'pagina'
  /** The EPUB bytes of a book: network first, a stored copy only without network. */
  | 'boek'
  /** Any other navigation: network only, the offline page without network. */
  | 'navigatie'
  /** Everything else (API, data requests, /koppel): straight to the network, never cached. */
  | 'netwerk';

const BOEKPAGINA = /^\/boek\/[0-9a-f-]{36}$/;
const BOEKBESTAND = /^\/api\/boeken\/[0-9a-f-]{36}\/bestand$/;

/** The pages that are stored: the library and a book page. */
const isPagina = (pad: string): boolean => pad === '/' || BOEKPAGINA.test(pad);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * A book page may carry where to jump to (LZ-6: the link in the push of an answered question is
 * /boek/<id>?annotatie=<id>): `annotatie` as a uuid, or `cfi`; or a search to go on with (LZ-34:
 * a hit in the library search is /boek/<id>?sectie=<n>&zoek=<query>). The page the server renders
 * does not depend on them, so the stored copy (key: the path) serves offline too; the reader
 * reads them from the address itself. Any other query stays a plain navigation.
 */
function alleenSprong(url: URL): boolean {
  if (!url.search) return true;
  if (!BOEKPAGINA.test(url.pathname)) return false;
  for (const [sleutel, waarde] of url.searchParams) {
    if (sleutel === 'annotatie' && UUID.test(waarde)) continue;
    if (sleutel === 'cfi' && waarde.startsWith('epubcfi(') && waarde.length <= 2_000) continue;
    if (sleutel === 'sectie' && /^\d{1,6}$/.test(waarde)) continue;
    if (sleutel === 'zoek' && waarde.length >= 1 && waarde.length <= 200) continue;
    if (sleutel === 'treffer' && leesZoekanker(waarde)) continue;
    return false;
  }
  return true;
}

export function beleid(
  methode: string,
  url: URL,
  modus: string,
  eigenOrigin: string,
  schil: ReadonlySet<string>,
): Beleid {
  if (methode !== 'GET' || url.origin !== eigenOrigin) return 'netwerk';
  const pad = url.pathname;
  if (modus === 'navigate') return isPagina(pad) && alleenSprong(url) ? 'pagina' : 'navigatie';
  if (BOEKBESTAND.test(pad) && !url.search) return 'boek';
  if (schil.has(pad)) return 'schil';
  return 'netwerk';
}

/**
 * Whether an answer from the network may be stored: only a plain 200 from this origin for the
 * same address (not a redirect to /koppel, not an error).
 */
export const magBewaren = (antwoord: Response): boolean =>
  antwoord.status === 200 && antwoord.type === 'basic' && !antwoord.redirected;

/** The part of the Cache API the refresh needs: the real cache in the worker, a map in tests. */
export interface Paginacache {
  keys(): Promise<readonly { url: string }[]>;
  put(sleutel: string, antwoord: Response): Promise<void>;
  delete(sleutel: string): Promise<boolean>;
}

/**
 * Books that were deleted, here or on another device (LZ-79): their stored page and EPUB bytes
 * go, so they do not open offline any more, and the stored library is fetched again, so it does
 * not show them offline. Without a connection the stored library stays as it is.
 */
export async function wisBoeken(
  cache: Paginacache,
  ids: readonly string[],
  haal: (pad: string) => Promise<Response>,
): Promise<void> {
  for (const id of ids) {
    await cache.delete(`/boek/${id}`);
    await cache.delete(`/api/boeken/${id}/bestand`);
  }
  const bewaard = (await cache.keys()).some(({ url }) => new URL(url).pathname === '/');
  if (!ids.length || !bewaard) return;
  const antwoord = await haal('/').catch(() => null);
  if (antwoord && magBewaren(antwoord)) await cache.put('/', antwoord);
}

/**
 * For a worker that takes over from an older build. The stored pages were rendered by that
 * build and ask for its scripts and styles, which this worker no longer keeps: fetches each
 * stored page again and stores the new render. A page the server no longer gives (the device
 * is unpaired, the book is gone) is dropped, so the reader shows the offline page instead of a
 * page without its scripts. Without a connection the old copy stays as it is. Stored books
 * (the EPUB bytes) do not depend on the build and are left alone.
 */
export async function verversPaginas(
  cache: Paginacache,
  haal: (pad: string) => Promise<Response>,
): Promise<void> {
  for (const { url } of await cache.keys()) {
    const pad = new URL(url).pathname;
    if (!isPagina(pad)) continue;
    let antwoord: Response;
    try {
      antwoord = await haal(pad);
    } catch {
      continue;
    }
    try {
      if (magBewaren(antwoord)) await cache.put(pad, antwoord);
      else await cache.delete(pad);
    } catch {
      // A full disk or a cache that is being deleted: the next build tries again.
    }
  }
}
