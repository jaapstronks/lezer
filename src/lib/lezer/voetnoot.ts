// A footnote as text (LZ-24). foliate's FootnoteHandler finds the note a reference points to and
// cuts it out of its section; this turns what it cut out into paragraphs of plain text, so the
// reader shows the note without {@html}: the note is book text, so data. Links in the note stay
// only when they lead somewhere else inside the book; a link out of the book and the note's link
// back to its reference become plain text. Pure over a small node interface (node:test covers it
// with a fake), so no DOM is needed here.

/** The part of a DOM node this reads. */
export interface NootKnoop {
  nodeType: number;
  nodeValue: string | null;
  localName?: string;
  childNodes: ArrayLike<NootKnoop>;
  getAttribute?(naam: string): string | null;
  getAttributeNS?(ns: string, naam: string): string | null;
}

/** A piece of a paragraph: text, or text that is a link to `href` inside the book. */
export interface NootStuk {
  tekst: string;
  href?: string;
}

export type NootAlinea = NootStuk[];

/** The kinds foliate names (getReferencedType in footnotes.js); null when the note says nothing. */
export type NootSoort = 'footnote' | 'endnote' | 'note' | 'biblioentry' | 'definition' | null;

export interface NootOpties {
  /**
   * The note link's target in the book, resolved against the note's section, or null when it
   * leaves the book or is not a link the reader follows.
   */
  intern: (href: string) => string | null;
  /** True for a target that is the reference itself: the way back, pointless in a pop-over. */
  isTerug: (href: string) => boolean;
}

const OPS = 'http://www.idpf.org/2007/ops';
const TEKST = 3;
const ELEMENT = 1;

/** Elements that start a paragraph of their own. */
const BLOKKEN = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'dd',
  'div',
  'dl',
  'dt',
  'figcaption',
  'figure',
  'footer',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'li',
  'ol',
  'p',
  'pre',
  'section',
  'table',
  'tr',
  'ul',
]);

/** Never text: not in a note, and not shown when a book puts it there anyway. */
const OVERSLAAN = new Set(['script', 'style', 'template', 'head', 'noscript']);

const woorden = (el: NootKnoop, ns: string | null, naam: string) =>
  ((ns ? el.getAttributeNS?.(ns, naam) : el.getAttribute?.(naam)) ?? '').split(/\s+/);

/** A link that says it goes back to its reference (EPUB3 backlink or the ARIA role). */
function isTerugLink(el: NootKnoop): boolean {
  return (
    woorden(el, OPS, 'type').includes('backlink') ||
    woorden(el, null, 'role').includes('doc-backlink')
  );
}

/**
 * The note as paragraphs. Whitespace is folded the way a browser shows it; empty paragraphs go,
 * and so does a paragraph that held nothing but a link back.
 */
export function nootAlineas(wortel: NootKnoop, opties: NootOpties): NootAlinea[] {
  const alineas: NootAlinea[] = [];
  let huidig: NootStuk[] = [];

  const sluit = () => {
    const schoon = vouw(huidig);
    if (schoon.length) alineas.push(schoon);
    huidig = [];
  };

  const voegToe = (tekst: string, href?: string) => {
    if (!tekst) return;
    const vorige = huidig.at(-1);
    if (vorige && vorige.href === href) vorige.tekst += tekst;
    else huidig.push(href ? { tekst, href } : { tekst });
  };

  const loop = (knoop: NootKnoop, href?: string) => {
    if (knoop.nodeType === TEKST) {
      voegToe(knoop.nodeValue ?? '', href);
      return;
    }
    if (knoop.nodeType !== ELEMENT && knoop.nodeType !== 11 && knoop.nodeType !== 9) return;
    const naam = (knoop.localName ?? '').toLowerCase();
    if (OVERSLAAN.has(naam)) return;
    if (naam === 'br') {
      sluit();
      return;
    }
    if (naam === 'img') {
      voegToe(knoop.getAttribute?.('alt') ?? '', href);
      return;
    }
    let link = href;
    if (naam === 'a' && link === undefined) {
      const ruw = knoop.getAttribute?.('href');
      if (ruw && !isTerugLink(knoop)) {
        const doel = opties.intern(ruw);
        if (doel && !opties.isTerug(doel)) link = doel;
      }
    }
    const blok = BLOKKEN.has(naam);
    if (blok) sluit();
    for (let i = 0; i < knoop.childNodes.length; i++) loop(knoop.childNodes[i]!, link);
    if (blok) sluit();
  };

  loop(wortel);
  sluit();
  return alineas;
}

/** Folds whitespace across the pieces and trims the paragraph's ends. */
function vouw(stukken: NootStuk[]): NootStuk[] {
  const uit: NootStuk[] = [];
  let spatie = true; // at the start, leading whitespace goes
  for (const stuk of stukken) {
    let tekst = stuk.tekst.replace(/\s+/g, ' ');
    if (spatie) tekst = tekst.replace(/^ /, '');
    if (!tekst) continue;
    spatie = tekst.endsWith(' ');
    uit.push({ ...stuk, tekst });
  }
  const laatste = uit.at(-1);
  if (laatste) {
    laatste.tekst = laatste.tekst.replace(/ $/, '');
    if (!laatste.tekst) uit.pop();
  }
  // A link of only spaces or punctuation of the paragraph is still text; a paragraph that is
  // empty after trimming is no paragraph.
  return uit.some((s) => s.tekst.trim()) ? uit : [];
}

/** The text of the note, for a test or an accessible name. */
export const nootTekst = (alineas: NootAlinea[]): string =>
  alineas.map((a) => a.map((s) => s.tekst).join('')).join('\n');
