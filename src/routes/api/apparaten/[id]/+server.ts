import { COOKIE } from '../../../../lib/server/auth.ts';
import { trekIn } from '../../../../lib/server/apparaten.ts';
import { api, json, vereis } from '../../../../lib/server/http.ts';
import { sluitApparaat } from '../../../../lib/server/live.ts';

// Revoke a paired device, this one included: its secret stops working at once, and its live
// connections close (LZ-8). Revoking itself with the cookie also deletes the cookie (LZ-6), so
// a dead secret no longer travels with every request of this browser.
export const DELETE = api(({ cookies, locals, params, url }) => {
  const houder = vereis(locals, 'apparaat');
  trekIn(params.id!);
  sluitApparaat(params.id!);
  if (houder.via === 'cookie' && houder.id === params.id)
    cookies.delete(COOKIE, {
      path: '/',
      httpOnly: true,
      // As POST /api/koppel set it: plain http only on 127.0.0.1 (local development).
      secure: url.protocol === 'https:' || url.hostname !== '127.0.0.1',
      sameSite: 'strict',
    });
  return json({ ingetrokken: params.id });
});
