// Pairing a device (docs/reference/api.md § Auth): the pairing token, typed once per device,
// buys the device its own secret in an HttpOnly cookie. The token itself opens nothing else.
import { fouten } from '../../../lib/server/taal.ts';
import { GRENZEN } from '../../../lib/grenzen.ts';
import {
  COOKIE,
  koppelTokenKlopt,
  maakApparaat,
  telKoppelpoging,
} from '../../../lib/server/auth.ts';
import { ApiFout, api, json, leesJson, ongeldig } from '../../../lib/server/http.ts';

const BEWAARTERMIJN_S = 400 * 24 * 60 * 60;

export const POST = api(async ({ request, cookies, url }) => {
  // Login CSRF: a browser always sends Origin on POST; it must be our own.
  const origin = request.headers.get('origin');
  if (origin !== null && origin !== url.origin)
    throw new ApiFout('niet_toegestaan', fouten.verkeerdeOrigin);
  telKoppelpoging();
  const body = await leesJson(request, GRENZEN.jsonBytes);
  const { token, naam } = (body ?? {}) as { token?: unknown; naam?: unknown };
  if (typeof token !== 'string' || !token) throw ongeldig({ token: 'verplicht' });
  const schoon = typeof naam === 'string' ? naam.replace(/\s+/g, ' ').trim() : '';
  if (!schoon || schoon.length > GRENZEN.apparaatNaamTekens)
    throw new ApiFout('ongeldig', fouten.koppelNaam, { velden: { naam: '1 tot 64 tekens' } });
  if (!koppelTokenKlopt(token)) throw new ApiFout('niet_ingelogd', fouten.koppelTokenFout);
  const apparaat = maakApparaat(schoon);
  cookies.set(COOKIE, apparaat.geheim, {
    path: '/',
    httpOnly: true,
    secure: url.protocol === 'https:' || url.hostname !== '127.0.0.1',
    sameSite: 'strict',
    maxAge: BEWAARTERMIJN_S,
  });
  return json({ apparaat: { id: apparaat.id, naam: apparaat.naam } }, 201);
});
