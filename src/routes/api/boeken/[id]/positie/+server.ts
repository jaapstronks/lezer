import { GRENZEN } from '../../../../../lib/grenzen.ts';
import { api, json, leesJson, vereis } from '../../../../../lib/server/http.ts';
import { leesPositie, zetPositie } from '../../../../../lib/server/posities.ts';

// This device's reading position in the book; only a paired device has one.
export const PUT = api(async ({ locals, params, request }) => {
  const houder = vereis(locals, 'apparaat');
  const invoer = leesPositie(await leesJson(request, GRENZEN.jsonBytes));
  return json({ positie: zetPositie(houder, params.id!, invoer) });
});
