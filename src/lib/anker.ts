// Readable text of a section document, the same on the server (jsdom) and in the reader (the
// section document in foliate's iframe). docs/reference/datamodel.md § Leesbare tekst en
// verankering is the contract. Quote anchoring lives here too (LZ-4): the server finds a quote
// in the stored section text and then in the section document, the reader in its iframe.
// No imports: this file runs unchanged in the browser.

/** Elements whose text is never book text. */
const OVERSLAAN = new Set(['script', 'style', 'noscript', 'template']);

/** Elements that end a paragraph: a blank line between them in the readable text. */
export const BLOK = new Set([
  'p',
  'div',
  'section',
  'article',
  'blockquote',
  'li',
  'ul',
  'ol',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'pre',
  'table',
  'tr',
  'figure',
  'figcaption',
  'header',
  'footer',
  'aside',
  'nav',
  'dl',
  'dt',
  'dd',
  'hr',
  'br',
]);

const TEKST = 3;
const CDATA = 4;
const ELEMENT = 1;

function wortel(doc: Document): Node {
  return doc.body ?? doc.documentElement;
}

/** Text and CDATA nodes under body in document order, skipping script, style and the like. */
export function tekstknopen(doc: Document): Text[] {
  const uit: Text[] = [];
  const loop = (knoop: Node) => {
    for (const kind of Array.from(knoop.childNodes)) {
      if (kind.nodeType === TEKST || kind.nodeType === CDATA) uit.push(kind as Text);
      else if (kind.nodeType === ELEMENT && !OVERSLAAN.has((kind as Element).localName)) loop(kind);
    }
  };
  const start = wortel(doc);
  if (start) loop(start);
  return uit;
}

/** What `lees` returns: whitespace collapsed to one space, a blank line between blocks. */
export function leesbareTekst(doc: Document): string {
  let uit = '';
  const loop = (knoop: Node) => {
    for (const kind of Array.from(knoop.childNodes)) {
      if (kind.nodeType === TEKST || kind.nodeType === CDATA)
        uit += (kind.nodeValue ?? '').replace(/\s+/g, ' ');
      else if (kind.nodeType === ELEMENT) {
        const naam = (kind as Element).localName;
        if (OVERSLAAN.has(naam)) continue;
        const blok = BLOK.has(naam);
        if (blok) uit += '\n\n';
        loop(kind);
        if (blok) uit += '\n\n';
      }
    }
  };
  const start = wortel(doc);
  if (start) loop(start);
  return uit
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ---------------------------------------------------------------------------------------------
// Quote anchoring (LZ-4). The key of a text is the text folded: NFC per character cluster,
// typographic quotes and dashes straightened, ellipsis spelled out, soft hyphens and all
// whitespace removed. Case stays. A quote matches when its key occurs in the section's key.

const VOUW: Record<string, string> = {
  '‘': "'",
  '’': "'",
  '‚': "'",
  '‛': "'",
  '“': '"',
  '”': '"',
  '„': '"',
  '‟': '"',
  '‐': '-',
  '‑': '-',
  '–': '-',
  '—': '-',
  '…': '...',
  '­': '',
};

/** A base character with its combining marks (or loose marks), so NFC never splits a source. */
const CLUSTER = /\P{M}\p{M}*|\p{M}+/gu;
const WIT = /\s/u;

export interface Gevouwen {
  /** The key. */
  sleutel: string;
  /** Per key character: where its cluster starts and ends in the source text. */
  begin: number[];
  eind: number[];
}

/** Folds `tekst` and remembers for every key character where it came from. */
export function vouwMetKaart(tekst: string): Gevouwen {
  let sleutel = '';
  const begin: number[] = [];
  const eind: number[] = [];
  for (const treffer of tekst.matchAll(CLUSTER)) {
    const start = treffer.index;
    const stop = start + treffer[0].length;
    for (const teken of treffer[0].normalize('NFC')) {
      for (const uit of VOUW[teken] ?? teken) {
        if (WIT.test(uit)) continue;
        sleutel += uit;
        begin.push(start);
        eind.push(stop);
      }
    }
  }
  return { sleutel, begin, eind };
}

const VOUW_TEKEN = /[\u2018-\u201f\u2010\u2011\u2013\u2014\u2026\u00ad]|\s+/gu;

/**
 * The key alone, without the map: the same result as vouwMetKaart(tekst).sleutel, but fast
 * enough to fold a whole book on every mark. Text that is already NFC (nearly all of it) skips
 * the per-cluster normalisation.
 */
export function vouw(tekst: string): string {
  const nfc =
    tekst.normalize('NFC') === tekst
      ? tekst
      : tekst.replace(CLUSTER, (cluster) => cluster.normalize('NFC'));
  return nfc.replace(VOUW_TEKEN, (teken) => VOUW[teken] ?? '');
}

export interface Citaat {
  exact: string;
  voor?: string | undefined;
  na?: string | undefined;
}

/**
 * Positions of the quote's key in `sleutel`, at most `max` of them: the server counts no further
 * than it can use (GRENZEN.trefferPlafond), so a one-letter quote never lists millions.
 */
export function posities(sleutel: string, exact: string, max = Infinity): number[] {
  const uit: number[] = [];
  if (!exact) return uit;
  for (
    let i = sleutel.indexOf(exact);
    i !== -1 && uit.length < max;
    i = sleutel.indexOf(exact, i + 1)
  )
    uit.push(i);
  return uit;
}

/** Does the position `plek` (of a quote key `lengte` long) have this context? */
export function pastContext(
  sleutel: string,
  plek: number,
  lengte: number,
  voor: string,
  na: string,
): boolean {
  return (
    (!voor || sleutel.slice(0, plek).endsWith(voor)) &&
    (!na || sleutel.startsWith(na, plek + lengte))
  );
}

/**
 * How much of the quote matches somewhere: the longest folded prefix of `exact` that occurs in
 * one of `sleutels`, given back as characters of the quote as it was sent.
 */
export function gevondenTot(sleutels: string[], exact: string): number {
  const gevouwen = vouwMetKaart(exact);
  const komtVoor = (n: number) => {
    const stuk = gevouwen.sleutel.slice(0, n);
    return sleutels.some((s) => s.includes(stuk));
  };
  let laag = 0;
  let hoog = gevouwen.sleutel.length;
  while (laag < hoog) {
    const midden = Math.ceil((laag + hoog) / 2);
    if (komtVoor(midden)) laag = midden;
    else hoog = midden - 1;
  }
  return laag === 0 ? 0 : gevouwen.eind[laag - 1]!;
}

/** The key of a section document, with the text node and offsets of every key character. */
export function documentSleutel(doc: Document): {
  sleutel: string;
  knoop: Text[];
  begin: number[];
  eind: number[];
} {
  let sleutel = '';
  const knoop: Text[] = [];
  const begin: number[] = [];
  const eind: number[] = [];
  for (const tekst of tekstknopen(doc)) {
    const v = vouwMetKaart(tekst.nodeValue ?? '');
    sleutel += v.sleutel;
    for (let i = 0; i < v.sleutel.length; i++) {
      knoop.push(tekst);
      begin.push(v.begin[i]!);
      eind.push(v.eind[i]!);
    }
  }
  return { sleutel, knoop, begin, eind };
}

/** Count UTF-16 offsets the same way in the stored text and across the book's text nodes. */
export const zonderWitruimte = (tekst: string): string => tekst.replace(/\s+/gu, '');

/** Map a span of the readable text without whitespace to the original document. */
export function rangeVoorZoekanker(doc: Document, vanaf: number, tot: number): Range | null {
  if (vanaf < 0 || tot <= vanaf) return null;
  const range = doc.createRange();
  let positie = 0;
  for (const knoop of tekstknopen(doc)) {
    for (const stuk of knoop.data.matchAll(/\S+/gu)) {
      const volgend = positie + stuk[0].length;
      if (positie <= vanaf && vanaf < volgend) range.setStart(knoop, stuk.index + vanaf - positie);
      if (positie < tot && tot <= volgend) {
        range.setEnd(knoop, stuk.index + tot - positie);
        return range;
      }
      positie = volgend;
    }
  }
  return null;
}

export type Anker =
  | { status: 'ok'; range: Range }
  | { status: 'dubbel'; aantal: number; ranges: Range[] }
  | { status: 'niet_gevonden'; gevonden_tot: number };

/**
 * Anchors a quote in a section document: its key, narrowed by `voor`/`na` when it occurs more
 * than once. Never guesses: `dubbel` and `niet_gevonden` are answers, not errors.
 */
export function anker(doc: Document, citaat: Citaat): Anker {
  const d = documentSleutel(doc);
  const exact = vouw(citaat.exact);
  let treffers = posities(d.sleutel, exact);
  if (!treffers.length)
    return { status: 'niet_gevonden', gevonden_tot: gevondenTot([d.sleutel], citaat.exact) };
  const voor = vouw(citaat.voor ?? '');
  const na = vouw(citaat.na ?? '');
  if (treffers.length > 1 && (voor || na)) {
    const smal = treffers.filter((p) => pastContext(d.sleutel, p, exact.length, voor, na));
    if (smal.length) treffers = smal;
  }
  const range = (p: number): Range => {
    const r = doc.createRange();
    const laatste = p + exact.length - 1;
    r.setStart(d.knoop[p]!, d.begin[p]!);
    r.setEnd(d.knoop[laatste]!, d.eind[laatste]!);
    return r;
  };
  if (treffers.length === 1) return { status: 'ok', range: range(treffers[0]!) };
  return { status: 'dubbel', aantal: treffers.length, ranges: treffers.map(range) };
}
