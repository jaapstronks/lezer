import { wijzigTegel } from '../../../../lib/server/plank.ts';
import { boekVoorApi, vereisBoek, verwijderBoek } from '../../../../lib/server/boeken.ts';
import { api, binnenBoek, json, leesJson, vereis } from '../../../../lib/server/http.ts';

export const GET = api(({ locals, params }) => {
  binnenBoek(vereis(locals, 'apparaat', 'agent', 'taak', 'inhoudtaak'), params.id);
  return json({ boek: boekVoorApi(vereisBoek(params.id!)) });
});

// A tombstone (docs/reference/datamodel.md § Sync); only a paired device may delete a book.
export const DELETE = api(({ locals, params }) => {
  vereis(locals, 'apparaat');
  verwijderBoek(params.id!);
  return json({ verwijderd: params.id });
});

export const PATCH = api(async ({ locals, request, params }) => {
  vereis(locals, 'apparaat');
  wijzigTegel(params.id!, await leesJson(request, 1024));
  return json({ id: params.id });
});
