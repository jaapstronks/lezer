import { fouten } from '../../../lib/server/taal.ts';
import { GRENZEN } from '../../../lib/grenzen.ts';
import { boekenLijst, boekVoorApi } from '../../../lib/server/boeken.ts';
import { ApiFout, api, json, leesBytes, vereis } from '../../../lib/server/http.ts';
import { importeer } from '../../../lib/server/import.ts';

export const GET = api(({ locals }) => {
  vereis(locals, 'apparaat', 'agent');
  return json({ boeken: boekenLijst() });
});

// Body = the EPUB bytes. 201 with the new book, 200 when the same file (sha256) was already in.
export const POST = api(async ({ locals, request }) => {
  vereis(locals, 'apparaat', 'agent');
  const bytes = await leesBytes(
    request,
    GRENZEN.uploadBytes,
    () =>
      new ApiFout('te_groot', fouten.uploadTeGroot(GRENZEN.uploadBytes), {
        max_bytes: GRENZEN.uploadBytes,
      }),
  );
  const { boek, nieuw } = await importeer(bytes);
  return json({ boek: boekVoorApi(boek), nieuw }, nieuw ? 201 : 200);
});
