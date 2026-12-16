// The questions in a thread (LZ-15), shared by the server (`open_vraag`, which kind an agent's
// message gets), the offline copy and the panel, so all three agree. A thread can hold more
// than one question at a time; each is its own task (`vraagtaken.id` = the question's id).

/** What a message needs for this: an `antwoord` or `fout` of a task names its question. */
export interface DraadBericht {
  id: string;
  soort: 'vraag' | 'antwoord' | 'reactie' | 'fout';
  vraag_id?: string | null;
}

/**
 * The questions without an answer, oldest first. A task's `antwoord` answers its own question
 * (`vraag_id`); an `antwoord` without one (an agent writing in the thread itself) answers every
 * question asked before it. A `fout` does not answer: the question still stands.
 */
export function openVragen<T extends DraadBericht>(berichten: readonly T[]): T[] {
  let open: T[] = [];
  for (const b of berichten) {
    if (b.soort === 'vraag') open.push(b);
    else if (b.soort === 'antwoord')
      open = b.vraag_id ? open.filter((v) => v.id !== b.vraag_id) : [];
  }
  return open;
}

export const heeftOpenVraag = (berichten: readonly DraadBericht[]): boolean =>
  openVragen(berichten).length > 0;

/**
 * The open questions an agent is still (about to be) on: those without a `fout` for them. A
 * failed one waits for "Opnieuw vragen", which takes its `fout` out of the thread again.
 */
export function lopendeVragen<T extends DraadBericht>(berichten: readonly T[]): T[] {
  const mislukt = new Set(
    berichten.filter((b) => b.soort === 'fout' && b.vraag_id).map((b) => b.vraag_id),
  );
  return openVragen(berichten).filter((v) => !mislukt.has(v.id));
}
