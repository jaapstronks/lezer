import { herstelBoek } from '../../../../../lib/server/boeken.ts';
import { api, json, vereis } from '../../../../../lib/server/http.ts';

export const POST = api(({ locals, params }) => {
  vereis(locals, 'apparaat', 'agent');
  herstelBoek(params.id!);
  return json({ hersteld: params.id });
});
