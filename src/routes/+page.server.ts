import { plank } from '../lib/server/plank.ts';
import { vereisApparaat } from '../lib/server/pagina.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url, depends }) => {
  const apparaat = vereisApparaat(locals, url);
  depends('lezer:plank');
  return { boeken: await plank(apparaat.id) };
};
