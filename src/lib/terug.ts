// Where /koppel sends you back to (LZ-6). A page without the device cookie redirects to
// /koppel?terug=<path>; the cookie is SameSite=Strict, so a link from outside the reader (the
// push of an answered question) arrives without it even on a paired device. /koppel then asks
// the server itself (same origin, the cookie travels along) and, when paired, goes back to that
// path. Only a path on this origin, never /koppel itself: no open redirect.

/** The path and query to return to, or null when `waarde` is not a safe path on `origin`. */
export function veiligTerug(waarde: string | null | undefined, origin: string): string | null {
  if (!waarde || waarde.length > 2_000) return null;
  if (!waarde.startsWith('/') || waarde.startsWith('//') || waarde.includes('\\')) return null;
  let url: URL;
  try {
    url = new URL(waarde, origin);
  } catch {
    return null;
  }
  if (url.origin !== origin || url.pathname === '/koppel' || url.hash) return null;
  // The parser drops dot segments, so `/.//elders.test` (or `/%2e//…`) comes out as the path
  // `//elders.test`: on this origin as a URL, but a link to another host once it is used as a
  // redirect on its own. What goes back is the normalised path, so that is what must be safe.
  if (url.pathname.startsWith('//')) return null;
  return url.pathname + url.search;
}

/** /koppel, with the way back when there is one worth keeping. */
export function naarKoppel(url: URL): string {
  const terug = veiligTerug(url.pathname + url.search, url.origin);
  return terug && terug !== '/' ? `/koppel?terug=${encodeURIComponent(terug)}` : '/koppel';
}
