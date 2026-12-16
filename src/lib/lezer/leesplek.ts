// The reading position to save (LZ-73). Normally that is where the page in view begins. After a
// jump it is the place jumped to, while that place is in view: the bar with the way back makes
// the page lower, so the page may begin with a line that falls on an earlier page once the bar is
// gone, and the book would open there, without the passage Jaap went to.
import type { Locatie } from '../vendor/foliate-js/view.js';

/** Where a jump went: the section, and its place in that section's document. */
export interface Sprongdoel {
  index: number;
  plek: Range | Element;
}

/** The part of foliate's View this needs; a fake in tests/leesplek.test.ts. */
export interface Plekzoeker {
  resolveNavigation(
    doel: string,
  ):
    | { index: number; anchor?: (doc: Document) => Range | Element | number | null }
    | null
    | undefined;
  renderer: { getContents(): { doc: Document; index: number }[] };
  getCFI(index: number, range?: Range): string;
}

/** The place `doel` points at, once its section is shown; null for a section as a whole. */
export function sprongdoel(view: Plekzoeker, doel: string | number): Sprongdoel | null {
  if (typeof doel === 'number') return null;
  try {
    const naar = view.resolveNavigation(doel);
    const doc = view.renderer.getContents().find((c) => c.index === naar?.index)?.doc;
    const plek = doc && naar?.anchor?.(doc);
    return naar && plek && typeof plek === 'object' ? { index: naar.index, plek } : null;
  } catch {
    return null;
  }
}

/**
 * The CFI to save for the location in view: from the jump's place to the end of the page when
 * that place is on it, otherwise the page itself. A range and not a point: a link often points at
 * an empty anchor, which has no box of its own for foliate to go to.
 */
export function leesplekCfi(
  view: Pick<Plekzoeker, 'getCFI'>,
  plek: Pick<Locatie, 'cfi' | 'range'>,
  sprong: Sprongdoel | null,
): string {
  const pagina = plek.range;
  if (!sprong || !pagina) return plek.cfi;
  try {
    const doc = pagina.startContainer.ownerDocument!;
    // The section was unloaded since: the jump is behind him.
    if (docVan(sprong.plek) !== doc) return plek.cfi;
    const range = doc.createRange();
    range.setStart(...beginVan(sprong.plek));
    if (pagina.comparePoint(range.startContainer, range.startOffset) !== 0) return plek.cfi;
    range.setEnd(pagina.endContainer, pagina.endOffset);
    return view.getCFI(sprong.index, range);
  } catch {
    return plek.cfi;
  }
}

/**
 * Where a place begins, inside the node itself: foliate's CFI of "the third child of body" drops
 * the third, and points at the beginning of the section.
 */
function beginVan(plek: Range | Element): [Node, number] {
  if (!('startContainer' in plek)) return [plek, 0];
  const kind =
    plek.startContainer.nodeType === 1 && plek.startContainer.childNodes[plek.startOffset];
  return kind ? [kind, 0] : [plek.startContainer, plek.startOffset];
}

const docVan = (plek: Range | Element) =>
  ('startContainer' in plek ? plek.startContainer : plek).ownerDocument;
