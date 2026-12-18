import { beschikbaarheid } from '../lib/server/config.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals }) => {
  return {
    ai:
      locals.houder?.soort === 'apparaat'
        ? beschikbaarheid()
        : { vraag: false, opzoeken: false, inhoud: false },
  };
};
