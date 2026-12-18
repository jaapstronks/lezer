import { voorkeur, TAAL_COOKIE } from '../i18n/taal.ts';
import { beschikbaarheid } from '../lib/server/config.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals, cookies, request }) => {
  return {
    taal: voorkeur(
      cookies.get(TAAL_COOKIE),
      locals.houder?.soort === 'apparaat',
      request.headers.get('accept-language') ?? '',
    ),
    ai:
      locals.houder?.soort === 'apparaat'
        ? beschikbaarheid()
        : { vraag: false, opzoeken: false, inhoud: false },
  };
};
