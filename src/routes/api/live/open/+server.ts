import { fouten } from '../../../../lib/server/taal.ts';
import { GRENZEN } from '../../../../lib/grenzen.ts';
import { levendeAnnotatie } from '../../../../lib/server/annotaties.ts';
import { vereisBoek } from '../../../../lib/server/boeken.ts';
import { ApiFout, api, json, leesJson, vereis } from '../../../../lib/server/http.ts';
import { leesOpen, openOp } from '../../../../lib/server/live.ts';

// Make an open reader jump (LZ-8): to a mark, or to a CFI. With a mark the server adds its CFI,
// so the reader can go there before its sync has the new mark.
export const POST = api(async ({ locals, request }) => {
  vereis(locals, 'apparaat', 'agent');
  const { apparaat, ...opdracht } = leesOpen(await leesJson(request, GRENZEN.jsonBytes));
  vereisBoek(opdracht.boek);
  if (opdracht.annotatie) {
    const rij = levendeAnnotatie(opdracht.annotatie);
    if (rij.boek_id !== opdracht.boek)
      throw new ApiFout('niet_gevonden', fouten.annotatieNietInBoek);
    opdracht.cfi ??= rij.cfi;
  }
  return json({ apparaat: openOp(opdracht, apparaat) });
});
