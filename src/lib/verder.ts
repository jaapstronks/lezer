// "Op iPhone was je verder" (LZ-19): which other device's position the reader offers, if any.
// Recomputed whenever this device moves or the positions change, so the offer disappears once
// it no longer holds and follows the other device while the book is open.

import { collapse } from './vendor/foliate-js/epubcfi.js';

/**
 * Whether two locations begin at the same place. foliate's location is the visible range, so a
 * relayout (the offer above the book, the way back of LZ-23, the panel) changes its end while
 * the page still begins where it did: that is not reading on, and saving it as such made this
 * device the newest and took the offer away again 1.5 s after it appeared.
 */
export function zelfdeBegin(a: string | null, b: string | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  try {
    return collapse(a) === collapse(b);
  } catch {
    return false;
  }
}

/** What the offer needs of a position (`GET /api/boeken/:id/posities`, newest first). */
export interface AanbodPositie {
  apparaat_id: string;
  cfi: string;
  fractie: number;
  bijgewerkt_op: string;
  seq: number;
}

/** Where this device is now: its current place, null until the book has been laid out. */
export interface Hier {
  cfi: string | null;
  fractie: number | null;
}

/**
 * The position to offer: the newest one, if it is another device's, more recent than this
 * device's own, and further on in the book than where this device is now. "Was je verder" is
 * the promise, so a newer position that lies behind (rereading an earlier page) is not offered.
 */
export function verderAanbod<P extends AanbodPositie>(
  posities: readonly P[],
  apparaat: string,
  hier: Hier,
): P | null {
  const nieuwste = posities[0];
  if (!nieuwste || nieuwste.apparaat_id === apparaat) return null;
  const eigen = posities.find((p) => p.apparaat_id === apparaat);
  if (eigen && eigen.bijgewerkt_op >= nieuwste.bijgewerkt_op) return null;
  if (hier.cfi !== null && nieuwste.cfi === hier.cfi) return null;
  if (hier.fractie !== null && nieuwste.fractie <= hier.fractie) return null;
  return nieuwste;
}

/** Identifies one offer, so "Blijf hier" dismisses that one and not a later move. */
export const aanbodSleutel = (p: AanbodPositie) => `${p.apparaat_id}:${p.seq}`;
