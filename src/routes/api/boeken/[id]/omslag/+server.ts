import { api, vereis } from '../../../../../lib/server/http.ts';
import { db } from '../../../../../lib/server/db.ts';

export const GET = api(({ locals, params }) => {
  vereis(locals, 'apparaat');
  const rij = db()
    .prepare('SELECT omslag FROM boeken WHERE id = ? AND verwijderd_op IS NULL')
    .get(params.id!);
  if (!rij?.omslag) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(rij.omslag as Uint8Array), {
    headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'private, no-store' },
  });
});
