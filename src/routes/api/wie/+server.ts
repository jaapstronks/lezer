import { api, json, vereis } from '../../../lib/server/http.ts';

// Who am I: the MCP server (LZ-4) offers only the tools this holder may use, and fixes a task
// (LZ-6) on its book and thread, a contents task (LZ-72) on its book.
export const GET = api(({ locals }) => {
  const houder = vereis(locals, 'apparaat', 'agent', 'taak', 'inhoudtaak');
  if (houder.soort === 'taak')
    return json({
      houder: houder.soort,
      naam: houder.naam,
      boek_id: houder.boek_id,
      annotatie_id: houder.annotatie_id,
    });
  if (houder.soort === 'inhoudtaak')
    return json({ houder: houder.soort, naam: houder.naam, boek_id: houder.boek_id });
  return json({ houder: houder.soort, naam: houder.naam });
});
