import { api, vereis } from '../../../lib/server/http.ts';
import { verbind } from '../../../lib/server/live.ts';

// The live channel of a paired device (LZ-8): `wijziging` after every write, `open` on request.
export const GET = api(({ locals }) => {
  const houder = vereis(locals, 'apparaat');
  return verbind(houder);
});
