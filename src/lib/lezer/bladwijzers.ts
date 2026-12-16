// Bookmarks in the reader (LZ-26): where a bookmark goes on the page Jaap is on, and which
// bookmarks lie on that page. foliate's location is the visible range as a CFI; a bookmark stores
// a point, so a relayout that moves the page's end does not make it another place: the first text
// on the page (LZ-77), or the start of the visible range when there is none.
// tests/bladwijzers-offline.test.ts and tests/bladwijzers-plek.test.ts run this in Node.
import { BLOK, tekstknopen } from '../anker.ts';
import { collapse, compare } from '../vendor/foliate-js/epubcfi.js';
import { kort, zonderIds } from './navigatie.ts';

/** The start of the visible range. */
export function bladwijzerPlek(pagina: string): string {
  return collapse(pagina);
}

/** What a page can open with besides text. */
const BEELD = 'img, svg, picture, video, audio, canvas, object, embed, iframe, math';

/** Whether the layout gives this node a place; text in display:none is nowhere to jump to. */
function heeftPlek(knoop: Node): boolean {
  const range = knoop.ownerDocument!.createRange();
  range.selectNode(knoop);
  return range.getClientRects().length > 0;
}

/** The paragraph, heading or other block this text is in. */
function blokVan(knoop: Node): Element | null {
  let el = knoop.parentElement;
  while (el && !BLOK.has(el.localName)) el = el.parentElement;
  return el;
}

/**
 * Where the first text on the page begins, as a collapsed range; `pagina` is foliate's visible
 * range. That starts at the first element in view, and an empty anchor in front of a heading is
 * one too: from its CFI alone nothing tells that the page opens with the heading (LZ-77).
 *
 * Offset 0 says that the page opens with this text from its beginning, also when white space
 * comes first; a page that begins further on in a paragraph has another offset. A heading that
 * starts after a few words ("Hoofdstuk 2: " before the title) goes by that, see
 * groepeerOpPlek.
 *
 * Null when the page opens with a picture or with an element in the middle of a paragraph (a
 * page number's anchor), has no text, or foliate found nothing in view (the body).
 */
export function eersteTekst(
  pagina: Range,
  opPagina: (knoop: Node) => boolean = heeftPlek,
): Range | null {
  const { startContainer: van, startOffset, endContainer: tot, endOffset } = pagina;
  const doc = van.ownerDocument;
  if (!doc?.body || van === doc.body) return null;
  const knopen = tekstknopen(doc);
  for (const [i, knoop] of knopen.entries()) {
    const vanaf = knoop === van ? startOffset : 0;
    if (knoop !== van && pagina.comparePoint(knoop, 0) < 0) continue;
    // An element at the end of the range is in view as a whole, text only up to the offset.
    if (!tot.contains(knoop) && pagina.comparePoint(knoop, 0) > 0) return null;
    const teken = knoop.data.slice(vanaf).search(/\S/);
    if (teken < 0 || !opPagina(knoop)) continue;
    const plek = vanaf + teken;
    if (knoop === tot && plek >= endOffset) return null;
    const range = doc.createRange();
    range.setStart(van, startOffset);
    range.setEnd(knoop, plek);
    for (const beeld of doc.body.querySelectorAll(BEELD))
      if (range.intersectsNode(beeld) && !beeld.contains(knoop) && opPagina(beeld)) return null;
    if (knoop !== van) {
      const vorige = knopen.slice(0, i).findLast((k) => /\S/.test(k.data) && opPagina(k));
      const blok = blokVan(knoop);
      if (vorige && blok && blokVan(vorige) === blok) return null;
    }
    range.setEnd(knoop, vanaf && plek);
    range.collapse(false);
    return range;
  }
  return null;
}

/** The opening words of the page, for the list; whitespace collapsed, cut on a word. */
export const fragmentVan = (tekst: string | null | undefined, max = 120): string =>
  kort(tekst ?? '', max);

/**
 * The element at the end of the visible range as the beginning of every CFI in it, or null when
 * the range ends in text. Not for the body: foliate gives that when it found nothing in view.
 */
function heelInBeeld(eind: string): string | null {
  const pad = zonderIds(eind).slice(0, -1);
  return /!(?:\/\d+){2,}$/.test(pad) ? `${pad}/` : null;
}

/**
 * The bookmarks on the page with this visible range: from its start up to (not including) its
 * end, exactly at its start, or in the element it ends with, which is in view as a whole. A CFI
 * that does not parse is on no page.
 */
export function opDezePagina<T extends { cfi: string }>(
  bladwijzers: readonly T[],
  pagina: string | null,
): T[] {
  if (!pagina) return [];
  let begin: string;
  let eind: string;
  let laatste: string | null;
  try {
    begin = collapse(pagina);
    eind = collapse(pagina, true);
    laatste = heelInBeeld(eind);
  } catch {
    return [];
  }
  return bladwijzers.filter((b) => {
    try {
      return (
        compare(b.cfi, begin) === 0 ||
        (compare(begin, b.cfi) <= 0 && compare(b.cfi, eind) < 0) ||
        (laatste !== null && zonderIds(b.cfi).startsWith(laatste))
      );
    } catch {
      return false;
    }
  });
}
