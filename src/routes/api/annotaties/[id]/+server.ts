// Changing colour or note, and deleting (a tombstone with its thread). An agent only touches
// its own annotations; the reader touches every one.
import { GRENZEN } from '../../../../lib/grenzen.ts';
import {
  leesWijziging,
  tijdVeld,
  verwijderAnnotatie,
  wijzigAnnotatie,
} from '../../../../lib/server/annotaties.ts';
import { api, json, leesJson, ongeldig, vereis } from '../../../../lib/server/http.ts';
import { metLink } from '../../../../lib/server/links.ts';

export const PATCH = api(async ({ locals, params, request, url }) => {
  const houder = vereis(locals, 'apparaat', 'agent');
  const wijziging = leesWijziging(await leesJson(request, GRENZEN.jsonBytes));
  return json({ annotatie: metLink(wijzigAnnotatie(houder, params.id!, wijziging), url) });
});

export const DELETE = api(({ locals, params, url }) => {
  const houder = vereis(locals, 'apparaat', 'agent');
  const fout: Record<string, string> = {};
  const bijgewerkt = tijdVeld(url.searchParams.get('bijgewerkt_op'), 'bijgewerkt_op', fout);
  if (Object.keys(fout).length) throw ongeldig(fout);
  verwijderAnnotatie(houder, params.id!, bijgewerkt);
  return json({ verwijderd: params.id });
});
