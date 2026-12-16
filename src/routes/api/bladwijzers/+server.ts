// Setting a bookmark (LZ-26, docs/reference/api.md § Bladwijzers): only a paired device; an
// agent reads bookmarks and never sets them. 201 for a new one, 200 for one that existed.
import { GRENZEN } from '../../../lib/grenzen.ts';
import { leesNieuweBladwijzer, maakBladwijzer } from '../../../lib/server/bladwijzers.ts';
import { api, json, leesJson, vereis } from '../../../lib/server/http.ts';

export const POST = api(async ({ locals, request }) => {
  const houder = vereis(locals, 'apparaat');
  const invoer = leesNieuweBladwijzer(await leesJson(request, GRENZEN.jsonBytes));
  const { bladwijzer, nieuw } = maakBladwijzer(houder, invoer);
  return json({ bladwijzer, nieuw }, nieuw ? 201 : 200);
});
