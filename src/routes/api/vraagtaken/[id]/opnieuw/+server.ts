// "Opnieuw vragen" under a failed question (LZ-6): the task waits again and its `fout` message
// leaves the thread. Only the reader; the id is that of the question (berichten.vraag_id of the
// `fout`).
import { api, json, vereis } from '../../../../../lib/server/http.ts';
import { opnieuw } from '../../../../../lib/server/vraag/taken.ts';
import { wekWerker } from '../../../../../lib/server/vraag/wekker.ts';

export const POST = api(({ locals, params }) => {
  vereis(locals, 'apparaat');
  const taak = opnieuw(params.id!);
  wekWerker();
  return json({ vraagtaak: { id: taak.id, status: taak.status } });
});
