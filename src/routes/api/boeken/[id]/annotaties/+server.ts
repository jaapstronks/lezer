import { annotatiesVan } from '../../../../../lib/server/annotaties.ts';
import { api, binnenBoek, geheel, json, vereis } from '../../../../../lib/server/http.ts';
import { metLink } from '../../../../../lib/server/links.ts';

export const GET = api(({ locals, params, url }) => {
  binnenBoek(vereis(locals, 'apparaat', 'agent', 'taak'), params.id);
  const ruw = url.searchParams.get('sectie');
  const sectie = ruw === null || ruw === '' ? undefined : geheel(ruw, 'sectie');
  return json({ annotaties: annotatiesVan(params.id!, sectie).map((a) => metLink(a, url)) });
});
