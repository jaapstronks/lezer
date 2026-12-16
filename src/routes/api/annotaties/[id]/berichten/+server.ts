// A message in the thread of an annotation: the reader asks or reacts, an agent answers, and the
// task of a question (LZ-6) answers in its own thread only.
import { GRENZEN } from '../../../../../lib/grenzen.ts';
import { leesNieuwBericht, plaatsBericht } from '../../../../../lib/server/annotaties.ts';
import { api, binnenDraad, json, leesJson, vereis } from '../../../../../lib/server/http.ts';

export const POST = api(async ({ locals, params, request }) => {
  const houder = vereis(locals, 'apparaat', 'agent', 'taak');
  binnenDraad(houder, params.id!);
  const invoer = leesNieuwBericht(await leesJson(request, GRENZEN.jsonBytes));
  const { bericht, nieuw } = plaatsBericht(houder, params.id!, invoer);
  return json({ bericht, nieuw }, nieuw ? 201 : 200);
});
