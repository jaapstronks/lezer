// Removing a bookmark (a tombstone): only a paired device.
import { verwijderBladwijzer } from '../../../../lib/server/bladwijzers.ts';
import { tijdVeld } from '../../../../lib/server/annotaties.ts';
import { api, json, ongeldig, vereis } from '../../../../lib/server/http.ts';

export const DELETE = api(({ locals, params, url }) => {
  const houder = vereis(locals, 'apparaat');
  const fout: Record<string, string> = {};
  const bijgewerkt = tijdVeld(url.searchParams.get('bijgewerkt_op'), 'bijgewerkt_op', fout);
  if (Object.keys(fout).length) throw ongeldig(fout);
  verwijderBladwijzer(houder, params.id!, bijgewerkt);
  return json({ verwijderd: params.id });
});
