import { GRENZEN } from '../../../../lib/grenzen.ts';
import { isOpzoekmodel, OPZOEKMODELLEN } from '../../../../lib/opzoekmodel.ts';
import { api, json, leesJson, ongeldig, vereis } from '../../../../lib/server/http.ts';
import {
  opzoekmodelInstelling,
  zetOpzoekmodel,
} from '../../../../lib/server/opzoeken/instelling.ts';

export const GET = api(({ locals }) => {
  vereis(locals, 'apparaat');
  return json(opzoekmodelInstelling());
});

export const PUT = api(async ({ locals, request }) => {
  vereis(locals, 'apparaat');
  const invoer = await leesJson(request, GRENZEN.jsonBytes);
  const model = invoer && typeof invoer === 'object' && 'model' in invoer ? invoer.model : null;
  if (!isOpzoekmodel(model)) throw ongeldig({ model: OPZOEKMODELLEN.join(', ') });
  zetOpzoekmodel(model);
  return json(opzoekmodelInstelling());
});
