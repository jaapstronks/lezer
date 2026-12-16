// Pages need a paired device (LZ-5). Since LZ-11 hooks.server.ts enforces it for every route
// outside /api except OPEN_PAGINAS: it sets locals.houder from the device cookie (never from a
// bearer token, so an agent cannot open the reader's pages) and without one redirects to
// /koppel, with the way back (LZ-6: a link from a push arrives without the SameSite=Strict
// cookie, src/lib/terug.ts). vereisApparaat stays in the page loads that use the device: it
// gives them the typed holder, and is a second lock behind the hook.
import { redirect } from '@sveltejs/kit';
import { naarKoppel } from '../terug.ts';
import type { Houder } from './auth.ts';

/**
 * Routes outside /api that need no paired device, by route id (what SvelteKit runs, so an
 * encoded path cannot dress up as one): pairing is how a device gets in, and /health is the
 * open liveness check. /api has its own auth in the hook.
 */
export const OPEN_PAGINAS: ReadonlySet<string> = new Set(['/koppel', '/health']);

export function vereisApparaat(
  locals: App.Locals,
  url: URL,
): Extract<Houder, { soort: 'apparaat' }> {
  const houder = locals.houder;
  if (houder?.soort !== 'apparaat') redirect(303, naarKoppel(url));
  return houder;
}
