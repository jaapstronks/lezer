import { api, json, vereis } from '../../../../../lib/server/http.ts';
import { positiesVan } from '../../../../../lib/server/posities.ts';

// Every device's position in the book, newest first: "verder waar je was".
export const GET = api(({ locals, params }) => {
  vereis(locals, 'apparaat');
  return json({ posities: positiesVan(params.id!) });
});
