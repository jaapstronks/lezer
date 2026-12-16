import { GRENZEN } from '../../../lib/grenzen.ts';
import { api, geheel, json, ongeldig, vereis } from '../../../lib/server/http.ts';
import { sync } from '../../../lib/server/sync.ts';

// Only a paired device keeps a local copy; agents ask the API directly.
export const GET = api(({ locals, url }) => {
  vereis(locals, 'apparaat');
  const sinds = geheel(url.searchParams.get('sinds'), 'sinds', 0);
  const limiet = geheel(url.searchParams.get('limiet'), 'limiet', GRENZEN.syncStandaard);
  if (limiet < 1 || limiet > GRENZEN.syncMax)
    throw ongeldig({ limiet: `van 1 tot en met ${GRENZEN.syncMax}` });
  return json(sync(sinds, limiet));
});
