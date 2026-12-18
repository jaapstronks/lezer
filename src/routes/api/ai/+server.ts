import { beschikbaarheid } from '../../../lib/server/config.ts';
import { api, json, vereis } from '../../../lib/server/http.ts';

export const GET = api(({ locals }) => {
  vereis(locals, 'apparaat');
  return json(beschikbaarheid());
});
