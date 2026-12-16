// From a selection in the reader to what POST /api/annotaties needs (LZ-5). The reader anchors
// the selected text with the same anker() the server uses, and takes the occurrence that lies
// under the selection: so when the quote occurs more often, the CFI it sends is exactly one the
// server computes for one of the hits, and the server keeps it (docs/reference/api.md § Annotatie
// maken). Browser and tests only; no server imports.
import { anker, vouw } from './anker.ts';

export type Selectiekeuze =
  | { status: 'ok'; exact: string; range: Range }
  | { status: 'leeg' }
  | { status: 'te_lang' }
  | { status: 'niet_gevonden' };

/** Does `binnen` contain the point, boundaries included? */
function bevat(binnen: Range, knoop: Node, offset: number): boolean {
  try {
    return binnen.comparePoint(knoop, offset) === 0;
  } catch {
    return false;
  }
}

/** Two ranges share text: one starts inside the other. */
function overlapt(a: Range, b: Range): boolean {
  return bevat(a, b.startContainer, b.startOffset) || bevat(b, a.startContainer, a.startOffset);
}

/**
 * The quote under `selectie` in the section document `doc`: its text (whitespace collapsed) and
 * the range anker() gives for the occurrence the selection covers.
 */
export function citaatUitSelectie(doc: Document, selectie: Range, max: number): Selectiekeuze {
  const exact = selectie.toString().replace(/\s+/g, ' ').trim();
  if (!vouw(exact)) return { status: 'leeg' };
  if (exact.length > max) return { status: 'te_lang' };
  const uitkomst = anker(doc, { exact });
  if (uitkomst.status === 'niet_gevonden') return { status: 'niet_gevonden' };
  if (uitkomst.status === 'ok') return { status: 'ok', exact, range: uitkomst.range };
  const range = uitkomst.ranges.find((r) => overlapt(r, selectie));
  return range ? { status: 'ok', exact, range } : { status: 'niet_gevonden' };
}
