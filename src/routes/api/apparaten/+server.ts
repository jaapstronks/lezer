import { apparatenLijst } from '../../../lib/server/apparaten.ts';
import { api, json, vereis } from '../../../lib/server/http.ts';

export const GET = api(({ locals }) => {
  const houder = vereis(locals, 'apparaat');
  return json({ apparaten: apparatenLijst(), dit_apparaat: houder.id });
});
