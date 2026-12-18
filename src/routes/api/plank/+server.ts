import { api, json, vereis } from '../../../lib/server/http.ts';
import { plank } from '../../../lib/server/plank.ts';

export const GET = api(async ({ locals }) => {
  const apparaat = vereis(locals, 'apparaat');
  return json({ boeken: await plank(apparaat.id) });
});
