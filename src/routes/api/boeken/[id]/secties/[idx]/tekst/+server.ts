import { GRENZEN } from '../../../../../../../lib/grenzen.ts';
import { sectieTekst } from '../../../../../../../lib/server/boeken.ts';
import {
  api,
  binnenBoek,
  geheel,
  json,
  ongeldig,
  vereis,
} from '../../../../../../../lib/server/http.ts';

export const GET = api(({ locals, params, url }) => {
  binnenBoek(vereis(locals, 'apparaat', 'agent', 'taak', 'inhoudtaak'), params.id);
  const idx = geheel(params.idx, 'idx');
  const vanaf = geheel(url.searchParams.get('vanaf'), 'vanaf', 0);
  const lengte = geheel(url.searchParams.get('lengte'), 'lengte', GRENZEN.leesStandaard);
  if (lengte < 1 || lengte > GRENZEN.leesMax)
    throw ongeldig({ lengte: `van 1 tot en met ${GRENZEN.leesMax}` });
  return json(sectieTekst(params.id!, idx, vanaf, lengte));
});
