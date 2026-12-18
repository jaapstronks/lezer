import { config } from '../../../../lib/server/config.ts';
import { fouten } from '../../../../lib/server/taal.ts';
import { GRENZEN } from '../../../../lib/grenzen.ts';
import { ApiFout, api, json, leesJson, ongeldig, vereis } from '../../../../lib/server/http.ts';
import { vraagmodelInstelling, zetVraagmodel } from '../../../../lib/server/vraag/instelling.ts';
import { isVraagmodel, VRAAGMODELLEN } from '../../../../lib/vraagmodel.ts';

export const GET = api(({ locals }) => {
  vereis(locals, 'apparaat');
  if (!config().modellen.vraag) throw new ApiFout('niet_toegestaan', fouten.aiUit);
  return json(vraagmodelInstelling());
});

export const PUT = api(async ({ locals, request }) => {
  vereis(locals, 'apparaat');
  if (!config().modellen.vraag) throw new ApiFout('niet_toegestaan', fouten.aiUit);
  const invoer = await leesJson(request, GRENZEN.jsonBytes);
  const model = invoer && typeof invoer === 'object' && 'model' in invoer ? invoer.model : null;
  if (!isVraagmodel(model)) throw ongeldig({ model: VRAAGMODELLEN.join(', ') });
  zetVraagmodel(model);
  return json(vraagmodelInstelling());
});
