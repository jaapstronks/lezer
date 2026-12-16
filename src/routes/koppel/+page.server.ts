import { redirect } from '@sveltejs/kit';
import { veiligTerug } from '../../lib/terug.ts';
import type { PageServerLoad } from './$types';

// Open page: pairing is how a device gets in. Already paired: back to where you came from
// (?terug=, src/lib/terug.ts), or to the library.
export const load: PageServerLoad = ({ locals, url }) => {
  const terug = veiligTerug(url.searchParams.get('terug'), url.origin);
  if (locals.houder?.soort === 'apparaat') redirect(303, terug ?? '/');
  return { terug };
};
