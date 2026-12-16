import { boekVoorApi } from '../../../../../lib/server/boeken.ts';
import { api, binnenBoek, json, leesJson, vereis } from '../../../../../lib/server/http.ts';
import { leesKoppen, wisInhoud, zetInhoud } from '../../../../../lib/server/inhoud.ts';
import { GRENZEN } from '../../../../../lib/grenzen.ts';

// A contents of our own (LZ-70). Not for the task of a question, which only reads its book. The
// contents task of an import (LZ-72) may set that of its own book, once; not remove one.
export const PUT = api(async ({ locals, request, params }) => {
  const houder = vereis(locals, 'apparaat', 'agent', 'inhoudtaak');
  binnenBoek(houder, params.id);
  const taakId = houder.soort === 'inhoudtaak' ? houder.id : undefined;
  const koppen = leesKoppen(await leesJson(request, GRENZEN.eigenInhoudBytes));
  return json({ boek: boekVoorApi(await zetInhoud(params.id!, koppen, taakId)) });
});

export const DELETE = api(({ locals, params }) => {
  vereis(locals, 'apparaat', 'agent');
  return json({ boek: boekVoorApi(wisInhoud(params.id!)) });
});
