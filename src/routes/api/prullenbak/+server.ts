import { prullenbak } from '../../../lib/server/boeken.ts';
import { api, json, vereis } from '../../../lib/server/http.ts';

export const GET = api(({ locals }) => {
  vereis(locals, 'apparaat', 'agent');
  return json({ boeken: prullenbak() });
});
