import { GRENZEN } from '../../../../lib/grenzen.ts';
import { api, json, leesJson, ongeldig, vereis } from '../../../../lib/server/http.ts';
import { vraagmodelInstelling, zetVraagmodel } from '../../../../lib/server/vraag/instelling.ts';
import { isVraagmodel, VRAAGMODELLEN } from '../../../../lib/vraagmodel.ts';

export const GET = api(({ locals }) => {
  vereis(locals, 'apparaat');
  return json(vraagmodelInstelling());
});

export const PUT = api(async ({ locals, request }) => {
  vereis(locals, 'apparaat');
  const invoer = await leesJson(request, GRENZEN.jsonBytes);
  const model = invoer && typeof invoer === 'object' && 'model' in invoer ? invoer.model : null;
  if (!isVraagmodel(model)) throw ongeldig({ model: VRAAGMODELLEN.join(', ') });
  zetVraagmodel(model);
  return json(vraagmodelInstelling());
});
