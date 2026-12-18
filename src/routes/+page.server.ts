import { plank } from '../lib/server/plank.ts';
import { vereisApparaat } from '../lib/server/pagina.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
  const apparaat = vereisApparaat(locals, url);
  return { boeken: await plank(apparaat.id) };
};
