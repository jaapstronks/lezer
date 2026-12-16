// What the reader sends for a lookup (LZ-62): the selected text and the book text around it, so
// Claude can tell which meaning is meant here. The context is the rest of the block the selection
// stands in (paragraph, list item, quote, heading, cell, caption), then the blocks before and
// after it, up to about GRENZEN.opzoekRondTekens per side, cut at a word boundary. It walks the
// text nodes outward from the selection, so it reads no more of the section than it needs and
// puts a space where one block ends and the next begins (`<p>a</p><p>b</p>` is "a b", not "ab").
// Pure DOM logic, no server imports; tested with jsdom in tests/opzoeken-lezer.test.ts.
import { GRENZEN } from '../grenzen.ts';

export type Opzoekinvoer =
  | { status: 'ok'; selectie: string; voor: string; na: string }
  | { status: 'leeg' }
  | { status: 'te_lang' };

/** Elements whose start or end separates text, as a line break does on the page. */
const GRENS = [
  'p, li, blockquote, h1, h2, h3, h4, h5, h6, td, th, dd, dt, figcaption',
  'div, section, article, aside, header, footer, nav, figure, ul, ol, dl, table, tr, pre, body',
].join(', ');

// NodeFilter.SHOW_TEXT; no NodeFilter global outside a browser.
const TEKST = 4;

type Stuk = [Text, string];

const normaal = (tekst: string) => tekst.replace(/\s+/g, ' ');

function laatsteAfstammeling(knoop: Node): Node {
  while (knoop.lastChild) knoop = knoop.lastChild;
  return knoop;
}

/** The text nodes before a boundary point, nearest first, each with its text up to the point. */
function* ervoor(doc: Document, knoop: Node, offset: number): Generator<Stuk> {
  const loper = doc.createTreeWalker(doc.body, TEKST);
  if (knoop.nodeType === 3) {
    yield [knoop as Text, (knoop as Text).data.slice(0, offset)];
    loper.currentNode = knoop;
  } else {
    const kind = knoop.childNodes[offset];
    if (kind) loper.currentNode = kind;
    else {
      const laatste = laatsteAfstammeling(knoop);
      if (laatste.nodeType === 3) yield [laatste as Text, (laatste as Text).data];
      loper.currentNode = laatste;
    }
  }
  for (let t = loper.previousNode(); t; t = loper.previousNode())
    yield [t as Text, (t as Text).data];
}

/** The text nodes after a boundary point, nearest first, each with its text from the point. */
function* erna(doc: Document, knoop: Node, offset: number): Generator<Stuk> {
  const loper = doc.createTreeWalker(doc.body, TEKST);
  if (knoop.nodeType === 3) {
    yield [knoop as Text, (knoop as Text).data.slice(offset)];
    loper.currentNode = knoop;
  } else {
    const kind = knoop.childNodes[offset];
    if (kind?.nodeType === 3) yield [kind as Text, (kind as Text).data];
    loper.currentNode = kind ?? laatsteAfstammeling(knoop);
  }
  for (let t = loper.nextNode(); t; t = loper.nextNode()) yield [t as Text, (t as Text).data];
}

/** Pieces in reading order as one line: a space where one block ends and another begins. */
function voeg(stukken: Stuk[]): string {
  let uit = '';
  let vorig: Element | null | undefined;
  for (const [knoop, tekst] of stukken) {
    const blok = knoop.parentElement?.closest(GRENS) ?? null;
    if (vorig !== undefined && blok !== vorig) uit += ' ';
    uit += tekst;
    vorig = blok;
  }
  return normaal(uit);
}

/** Pieces from `bron` until there are more than `max` characters (whitespace collapsed). */
function neem(bron: Iterable<Stuk>, max: number): Stuk[] {
  const uit: Stuk[] = [];
  let lengte = 0;
  for (const stuk of bron) {
    uit.push(stuk);
    lengte += normaal(stuk[1]).length;
    if (lengte > max) break;
  }
  return uit;
}

/** The last `max` characters, from the start of a word, with `…` before. */
function staart(tekst: string, max: number): string {
  if (tekst.length <= max) return tekst;
  let stuk = tekst.slice(tekst.length - max);
  // The cut fell inside a word: drop the rest of that word.
  if (!/\s/.test(tekst[tekst.length - max - 1]!) && stuk.includes(' '))
    stuk = stuk.slice(stuk.indexOf(' ') + 1);
  return `…${stuk.trimStart()}`;
}

/** The first `max` characters, up to the end of a word, with `…` after. */
function kop(tekst: string, max: number): string {
  if (tekst.length <= max) return tekst;
  let stuk = tekst.slice(0, max);
  if (!/\s/.test(tekst[max]!) && stuk.includes(' ')) stuk = stuk.slice(0, stuk.lastIndexOf(' '));
  return `${stuk.trimEnd()}…`;
}

/** The text of `range`, a space between blocks, read no further than just past `max`. */
function selectietekst(doc: Document, range: Range, max: number): string {
  const stukken: Stuk[] = [];
  let lengte = 0;
  for (const [knoop, tekst] of erna(doc, range.startContainer, range.startOffset)) {
    if (range.comparePoint(knoop, 0) > 0) break;
    const begin = knoop === range.startContainer ? range.startOffset : 0;
    const stuk = knoop === range.endContainer ? tekst.slice(0, range.endOffset - begin) : tekst;
    stukken.push([knoop, stuk]);
    lengte += normaal(stuk).length;
    if (lengte > max + 1) break;
  }
  return voeg(stukken).trim();
}

/**
 * The selection `range` in the section document `doc`, as a lookup: its text (whitespace
 * collapsed), and the text before and after it.
 */
export function opzoekInvoer(
  doc: Document,
  range: Range,
  max: number = GRENZEN.opzoekSelectieTekens,
  rond: number = GRENZEN.opzoekRondTekens,
): Opzoekinvoer {
  const selectie = selectietekst(doc, range, max);
  if (!selectie) return { status: 'leeg' };
  if (selectie.length > max) return { status: 'te_lang' };
  const voor = voeg(neem(ervoor(doc, range.startContainer, range.startOffset), rond).reverse());
  const na = voeg(neem(erna(doc, range.endContainer, range.endOffset), rond));
  return { status: 'ok', selectie, voor: staart(voor, rond).trim(), na: kop(na, rond).trim() };
}

/** Same selection at the same place: the key of the page's in-memory answers. */
export const opzoekSleutel = (
  boek: string,
  sectie: number,
  i: { selectie: string; voor: string; na: string },
): string => JSON.stringify([boek, sectie, i.selectie, i.voor, i.na]);
