import { apparatenLijst } from '../../lib/server/apparaten.ts';
import { vereisApparaat } from '../../lib/server/pagina.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
  const apparaat = vereisApparaat(locals, url);
  return { apparaten: apparatenLijst(), dit: apparaat.id };
};
