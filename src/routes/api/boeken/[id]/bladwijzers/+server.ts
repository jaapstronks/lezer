// The bookmarks of a book in reading order (LZ-26): the reader, an agent, and the task of a
// question in its own book may read them.
import { bladwijzersVan } from '../../../../../lib/server/bladwijzers.ts';
import { api, binnenBoek, json, vereis } from '../../../../../lib/server/http.ts';

export const GET = api(({ locals, params }) => {
  binnenBoek(vereis(locals, 'apparaat', 'agent', 'taak'), params.id);
  return json({ bladwijzers: bladwijzersVan(params.id!) });
});
