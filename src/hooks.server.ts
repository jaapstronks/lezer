// Auth for every route (docs/reference/api.md § Auth). /health and /api/koppel are open;
// everything else under /api needs a holder. Pages know only the device cookie (LZ-5): since
// LZ-11 the hook demands it for every route outside /api except /koppel and /health, so a page,
// layout load, form action or endpoint without a check of its own is closed too. Without a
// paired device it redirects to /koppel, with the way back (src/lib/terug.ts). A remote function
// call is never open and never /api: its route id comes from a header the client writes. A write
// with the device cookie needs our own Origin on every route, inside /api and out (LZ-17).
import { redirect } from '@sveltejs/kit';
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { fouten, verzoekTaal } from './lib/server/taal.ts';
import { isTaal, voorkeur, TAAL_COOKIE } from './i18n/taal.ts';
import { bepaalHouder, COOKIE, type Houder } from './lib/server/auth.ts';
import { config } from './lib/server/config.ts';
import { db } from './lib/server/db.ts';
import { ApiFout, foutAntwoord, intern, logOnverwacht } from './lib/server/http.ts';
import { sluitAlles } from './lib/server/live.ts';
import { controleerZoeker, zoekerOpties } from './lib/server/opzoeken/zoeker.ts';
import { OPEN_PAGINAS } from './lib/server/pagina.ts';
import {
  controleerVraagClaude,
  optiesUitOmgeving,
  startWerker,
} from './lib/server/vraag/werker.ts';
import { naarKoppel } from './lib/terug.ts';

const OPEN = new Set(['/api/koppel']);
const LEZEN = new Set(['GET', 'HEAD', 'OPTIONS']);

// Refuses to start without valid tokens (config) and opens the database (migrations) before
// the first request, so a broken setup fails at boot instead of on first use. On SIGTERM (a
// systemd stop or restart) the live connections (LZ-8) close first: adapter-node waits for open
// requests, and an SSE stream would otherwise hold the restart for its 30 s shutdown timeout.
// Only SIGTERM: adapter-node also handles SIGINT, and in dev Ctrl-C must stay Node's own. The
// question worker (LZ-6) starts here too: it picks up what waited or ran when the server stopped.
export const init: ServerInit = () => {
  config();
  db();
  process.once('SIGTERM', sluitAlles);
  const werker = optiesUitOmgeving();
  void controleerZoeker(zoekerOpties());
  void controleerVraagClaude(werker);
  void controleerVraagClaude(werker, werker.inhoudModel, 'inhoud');
  startWerker(werker);
};

const onderApi = (pad: string) => pad === '/api' || pad.startsWith('/api/');

/**
 * SvelteKit routes on the decoded path while event.url.pathname stays encoded, so
 * `/%61pi/wie` reaches the /api/wie route. Both the decoded path and the matched route decide.
 */
function apiPad(event: Parameters<Handle>[0]['event']): string | null {
  const ruw = event.url.pathname;
  let pad = ruw;
  try {
    pad = decodeURI(ruw);
  } catch {
    // Malformed escapes: SvelteKit cannot route it either; judge the raw path.
  }
  const route = event.route.id;
  if (route !== null && onderApi(route)) return route;
  return onderApi(pad) || onderApi(ruw) ? pad : null;
}

/**
 * Whether SvelteKit can decode the path (its own decode_pathname). For one it cannot, respond()
 * calls the hook outside the try that turns a thrown redirect into a response.
 */
function misvormd(pad: string): boolean {
  try {
    pad.split('%25').map(decodeURI);
    return false;
  } catch {
    return true;
  }
}

/**
 * CSRF: a cookie travels with cross-site requests, a bearer token does not. SameSite=Strict alone
 * is not enough: a page of another service on the same host name (another port) is the same site.
 * SvelteKit checks the Origin itself only for form content and remote calls, and not in dev; a
 * JSON write to a +server.ts outside /api would lean on the browser's preflight alone. So this
 * check holds for every route, whatever the content type (LZ-17).
 */
function vreemdeOrigin(event: Parameters<Handle>[0]['event'], houder: Houder): ApiFout | null {
  if (
    houder.soort === 'apparaat' &&
    houder.via === 'cookie' &&
    !LEZEN.has(event.request.method) &&
    event.request.headers.get('origin') !== event.url.origin
  )
    return new ApiFout('niet_toegestaan', fouten.verkeerdeOrigin);
  return null;
}

/**
 * Every answer says its Content-Type is final. In the reader script-src 'self' is the only thing
 * between a book and a running script (foliate's iframes need allow-scripts), and 'self' includes
 * /api/boeken/:id/bestand: bytes the book's author chose. With nosniff the browser refuses a
 * `<script src>` or style sheet whose type is not one.
 */
function dicht(antwoord: Response): Response {
  antwoord.headers.set('X-Content-Type-Options', 'nosniff');
  return antwoord;
}

export const handle: Handle = async (invoer) => {
  const { event } = invoer;
  const header = event.request.headers.get('x-lezer-taal');
  // The optional presentation preference does not affect the holder or permissions.
  const taal = isTaal(header) ? header : 'nl';
  return verzoekTaal.run(taal, async () => dicht(await behandel(invoer)));
};

function paginaAntwoord(
  event: Parameters<Handle>[0]['event'],
  resolve: Parameters<Handle>[0]['resolve'],
) {
  const taal = voorkeur(
    event.cookies.get(TAAL_COOKIE),
    event.locals.houder?.soort === 'apparaat',
    event.request.headers.get('accept-language') ?? '',
  );
  return verzoekTaal.run(taal, () =>
    resolve(event, {
      transformPageChunk: ({ html }) => html.replace('<html lang="nl">', `<html lang="${taal}">`),
    }),
  );
}

const behandel: Handle = async ({ event, resolve }) => {
  // A remote function call names its page in x-sveltekit-pathname, and SvelteKit takes event.url
  // and route.id from that header: with /koppel or /api/koppel in it the call would be open. So
  // it always needs the device cookie, whatever route it claims.
  const remote = event.isRemoteRequest;
  const pad = remote ? null : apiPad(event);
  if (pad === null) {
    // Only the cookie, never a bearer token: an agent cannot open the reader's pages.
    const cookie = event.cookies.get(COOKIE);
    if (cookie) {
      let houder: Houder | undefined;
      try {
        houder = bepaalHouder(new Request(event.url), cookie);
      } catch (fout) {
        if (!(fout instanceof ApiFout)) throw fout;
      }
      if (houder) {
        const fout = vreemdeOrigin(event, houder);
        if (fout) return foutAntwoord(fout);
        event.locals.houder = houder;
      }
    }
    // An unknown path (route id null) is closed too: no 404 page tells a stranger what exists.
    const open = !remote && event.route.id !== null && OPEN_PAGINAS.has(event.route.id);
    if (!open && event.locals.houder?.soort !== 'apparaat') {
      const naar = naarKoppel(event.url);
      // Thrown, so SvelteKit answers a data request or an action in its own JSON form. A path
      // it cannot decode gets the plain response: there the throw would surface as a 500.
      if (misvormd(event.url.pathname))
        return new Response(null, { status: 303, headers: { location: naar } });
      redirect(303, naar);
    }
    return paginaAntwoord(event, resolve);
  }
  try {
    if (!OPEN.has(pad)) {
      const houder = bepaalHouder(event.request, event.cookies.get(COOKIE));
      const fout = vreemdeOrigin(event, houder);
      if (fout) throw fout;
      event.locals.houder = houder;
    }
    if (event.route.id === null) throw new ApiFout('niet_gevonden', fouten.nietGevonden);
  } catch (fout) {
    if (fout instanceof ApiFout) return foutAntwoord(fout);
    logOnverwacht(event.request.method, null, fout);
    return foutAntwoord(intern());
  }
  return resolve(event);
};
