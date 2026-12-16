// Marking (docs/reference/api.md § Annotatie maken): an agent on a quote, the reader on a quote
// plus its CFI. 201 for a new annotation, 200 for one that already existed.
import { GRENZEN } from '../../../lib/grenzen.ts';
import { leesNieuweAnnotatie, maakAnnotatie } from '../../../lib/server/annotaties.ts';
import { api, json, leesJson, vereis } from '../../../lib/server/http.ts';
import { metLink } from '../../../lib/server/links.ts';

export const POST = api(async ({ locals, request, url }) => {
  const houder = vereis(locals, 'apparaat', 'agent');
  const invoer = leesNieuweAnnotatie(await leesJson(request, GRENZEN.jsonBytes));
  const { annotatie, nieuw } = await maakAnnotatie(houder, invoer);
  return json({ annotatie: metLink(annotatie, url), nieuw }, nieuw ? 201 : 200);
});
