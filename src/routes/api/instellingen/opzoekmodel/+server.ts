import { config } from '../../../../lib/server/config.ts';
import { fouten } from '../../../../lib/server/taal.ts';
import { GRENZEN } from '../../../../lib/grenzen.ts';
import { isOpzoekmodel } from '../../../../lib/opzoekmodel.ts';
import { ApiFout, api, json, leesJson, ongeldig, vereis } from '../../../../lib/server/http.ts';
import {
  opzoekmodelInstelling,
  zetOpzoekmodel,
} from '../../../../lib/server/opzoeken/instelling.ts';

export const GET = api(({ locals }) => {
  vereis(locals, 'apparaat');
  if (!config().modellen.opzoeken) throw new ApiFout('niet_toegestaan', fouten.aiUit);
  return json(opzoekmodelInstelling());
});

export const PUT = api(async ({ locals, request }) => {
  vereis(locals, 'apparaat');
  if (!config().modellen.opzoeken) throw new ApiFout('niet_toegestaan', fouten.aiUit);
  const invoer = await leesJson(request, GRENZEN.jsonBytes);
  const model = invoer && typeof invoer === 'object' && 'model' in invoer ? invoer.model : null;
  const keuzes = config().modellen.opzoekKeuzes;
  if (!isOpzoekmodel(model) || !keuzes.includes(model))
    throw ongeldig({ model: keuzes.join(', ') });
  zetOpzoekmodel(model);
  return json(opzoekmodelInstelling());
});
