// The links the server hands out (LZ-44): an annotation in an answer to an agent carries `link`,
// the address that opens the book on it with the note in view. One rule for the base, shared
// with the push of an answered question (vraag/werker.ts).
import { annotatieLink, zonderSlash } from '../links.ts';

/**
 * LEZER_PUBLIEKE_URL when set, otherwise the origin of the request, which adapter-node takes from
 * ORIGIN: an agent on the server talks to loopback, but its link has to work on every device.
 */
export const publiekeBasis = (
  verzoek: URL,
  env: Record<string, string | undefined> = process.env,
): string => zonderSlash(env.LEZER_PUBLIEKE_URL || verzoek.origin);

/** The annotation with its `link`, as the API returns it to every holder. */
export const metLink = <A extends { id: string; boek_id: string }>(
  a: A,
  verzoek: URL,
  env?: Record<string, string | undefined>,
): A & { link: string } => ({
  ...a,
  link: annotatieLink(publiekeBasis(verzoek, env), a.boek_id, a.id),
});
