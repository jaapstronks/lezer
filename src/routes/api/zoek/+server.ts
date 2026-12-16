import { GRENZEN } from '../../../lib/grenzen.ts';
import { zoek } from '../../../lib/server/boeken.ts';
import { api, binnenBoek, json, ongeldig, vereis } from '../../../lib/server/http.ts';

export const GET = api(({ locals, url }) => {
  const houder = vereis(locals, 'apparaat', 'agent', 'taak', 'inhoudtaak');
  const q = url.searchParams.get('q') ?? '';
  if (q.length > GRENZEN.zoekVraagTekens)
    throw ongeldig({ q: `max ${GRENZEN.zoekVraagTekens} tekens` });
  const boek = url.searchParams.get('boek') || undefined;
  // A task searches its own book only; without `boek` it would search the whole library.
  binnenBoek(houder, boek);
  return json({ treffers: zoek(q, boek) });
});
