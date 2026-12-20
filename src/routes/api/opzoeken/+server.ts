// POST /api/opzoeken (LZ-62): what a selection in the reader means here, from `claude -p`
// without tools (src/lib/server/opzoeken/zoeker.ts). Paired devices only: an agent looks things up
// itself. Nothing is written: no annotation, no message, no seq.
import { actueleTaal, fouten } from '../../../lib/server/taal.ts';
import { GRENZEN } from '../../../lib/grenzen.ts';
import { vereisBoek } from '../../../lib/server/boeken.ts';
import { config } from '../../../lib/server/config.ts';
import { ApiFout, api, json, leesJson, ongeldig, vereis } from '../../../lib/server/http.ts';
import { ingesteldOpzoekmodel } from '../../../lib/server/opzoeken/instelling.ts';
import { maakOpzoekprompt } from '../../../lib/server/opzoeken/prompt.ts';
import { zoekerOpties, zoekOp } from '../../../lib/server/opzoeken/zoeker.ts';

interface Invoer {
  boek: string;
  sectie: number;
  selectie: string;
  voor: string;
  na: string;
}

const tekens = (n: number) => `tekst van hooguit ${n.toLocaleString('nl-NL')} tekens`;

function leesInvoer(invoer: unknown): Invoer {
  const o = (invoer && typeof invoer === 'object' ? invoer : {}) as Record<string, unknown>;
  const velden: Record<string, string> = {};
  const { boek, sectie, voor = '', na = '' } = o;
  const selectie = typeof o.selectie === 'string' ? o.selectie.replace(/\s+/g, ' ').trim() : null;
  if (typeof boek !== 'string' || !boek || boek.length > 64) velden.boek = 'id van een boek';
  if (typeof sectie !== 'number' || !Number.isInteger(sectie) || sectie < 0)
    velden.sectie = 'geheel getal van 0 of meer';
  if (!selectie || selectie.length > GRENZEN.opzoekSelectieTekens)
    velden.selectie = `1 tot ${tekens(GRENZEN.opzoekSelectieTekens)}`;
  if (typeof voor !== 'string' || voor.length > GRENZEN.opzoekContextTekens)
    velden.voor = tekens(GRENZEN.opzoekContextTekens);
  if (typeof na !== 'string' || na.length > GRENZEN.opzoekContextTekens)
    velden.na = tekens(GRENZEN.opzoekContextTekens);
  if (Object.keys(velden).length) throw ongeldig(velden);
  return { boek, sectie, selectie, voor, na } as Invoer;
}

export const POST = api(async ({ locals, request }) => {
  vereis(locals, 'apparaat');
  if (!config().modellen.opzoeken) throw new ApiFout('niet_toegestaan', fouten.aiUit);
  const invoer = leesInvoer(await leesJson(request, GRENZEN.jsonBytes));
  const boek = vereisBoek(invoer.boek);
  const sectie = boek.sectielijst.find((s) => s.idx === invoer.sectie);
  if (!sectie) throw new ApiFout('niet_gevonden', fouten.sectieNietGevonden(boek.secties));
  const o = zoekerOpties();
  const ingesteld = ingesteldOpzoekmodel();
  if (!config().modellen.opzoekKeuzes.includes(ingesteld))
    throw new ApiFout('model_onbeschikbaar', fouten.modelOnbeschikbaar);
  const uit = await zoekOp(o, {
    prompt: maakOpzoekprompt(
      {
        boek: { titel: boek.titel, auteur: boek.auteur, taal: boek.taal },
        sectie: sectie.titel,
        selectie: invoer.selectie,
        voor: invoer.voor.trim(),
        na: invoer.na.trim(),
      },
      actueleTaal(),
    ),
    model: ingesteld === 'standaard' ? o.model : ingesteld,
    selectieTekens: invoer.selectie.length,
    contextTekens: invoer.voor.length + invoer.na.length,
  });
  if (uit.status === 'vol') throw new ApiFout('even_wachten', fouten.evenWachten);
  if (uit.status === 'fout')
    throw new ApiFout('opzoeken_mislukt', fouten.opzoekenMislukt, { reden: uit.reden });
  return json({ tekst: uit.tekst });
});
